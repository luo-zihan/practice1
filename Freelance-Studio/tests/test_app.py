"""使用獨立暫存資料庫驗證首頁、新增表單與案件清單。"""

import importlib.util
from datetime import date
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch

from src import database, projects


STREAMLIT_AVAILABLE = importlib.util.find_spec("streamlit") is not None

if STREAMLIT_AVAILABLE:
    from streamlit.testing.v1 import AppTest


@unittest.skipUnless(STREAMLIT_AVAILABLE, "未安裝 Streamlit，首頁內容未驗證")
class HomePageTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.temp_path = Path(temp.name).resolve()
        self.database_path = self.temp_path / "ui.db"
        database.initialize_database(self.database_path)

        original_connect = projects.get_connection

        def isolate(function):
            original = getattr(projects, function)

            def use_test_database(*args, **kwargs):
                kwargs["database_path"] = self.database_path
                return original(*args, **kwargs)

            return self.enterContext(patch.object(projects, function, side_effect=use_test_database))

        def guarded_connect(database_path=database.DATABASE_PATH, *, read_only=False, require_existing=False):
            path = Path(database_path).resolve()
            if not path.is_relative_to(self.temp_path):
                raise AssertionError("UI 測試不允許連線到暫存目錄以外的資料庫")
            return original_connect(path, read_only=read_only, require_existing=require_existing)

        self.creator = isolate("create_project")
        isolate("list_projects")
        self.reader = isolate("get_project")
        self.updater = isolate("update_project")
        self.status_updater = isolate("update_project_status")
        self.connect = self.enterContext(
            patch.object(projects, "get_connection", side_effect=guarded_connect)
        )
        self.enterContext(patch.object(database, "get_connection", side_effect=guarded_connect))
        self.app = AppTest.from_file(str(Path(__file__).resolve().parents[1] / "app.py")).run()
        self.assertEqual(len(self.app.exception), 0)

    def enterContext(self, manager):
        # Python 3.10 的 unittest 尚未提供 enterContext()。
        value = manager.__enter__()
        self.addCleanup(manager.__exit__, None, None, None)
        return value

    def records(self):
        connection = database.get_connection(self.temp_path / "ui.db")
        try:
            return connection.execute("SELECT id, client_name, title, quote_amount, status, deadline FROM projects ORDER BY id").fetchall()
        finally:
            connection.close()

    def seed_projects(self, rows):
        connection = database.get_connection(self.database_path)
        try:
            with connection:
                connection.executemany(
                    "INSERT INTO projects (client_name, title, status, quote_amount, deadline) "
                    "VALUES (?, ?, ?, 5000, '2026-11-17')", rows,
                )
        finally:
            connection.close()
        self.app.run()
        self.assertEqual(len(self.app.exception), 0)

    def displayed_titles(self):
        self.assertEqual(len(self.app.exception), 0)
        return self.app.dataframe[0].value["案件名稱"].tolist()

    def fill_form(self, client_name="測試客戶", title="測試案件", quote="5000", deadline=date(2024, 2, 29)):
        self.app.text_input(key="client_name").set_value(client_name)
        self.app.text_input(key="project_title").set_value(title)
        self.app.text_area(key="description").set_value("第一行\n第二行")
        self.app.text_input(key="quote_amount").set_value(quote)
        if deadline is not None:
            self.app.date_input(key="deadline").set_value(deadline)

    def submit(self):
        self.app.button[0].click().run()
        self.assertEqual(len(self.app.exception), 0)

    def assert_failed(self):
        self.assertEqual(len(self.app.error), 1)
        self.assertEqual(len(self.app.success), 0)
        self.assertEqual(self.records(), [])
        self.assertEqual(len(self.app.text_input), 4)
        self.assertNotIn("案件 ID", self.app.error[0].value)

    def test_homepage_content(self):
        app = self.app

        self.assertEqual(len(app.exception), 0)
        self.assertEqual(len(app.title), 1)
        self.assertEqual(app.title[0].value, "Freelance Studio")
        self.assertIn(
            "個人接案管理與收入分析系統",
            [element.value for element in app.markdown],
        )
        self.assertEqual(len(app.info), 1)
        self.assertEqual(app.info[0].value, "目前正在開發中")

    def test_form_and_empty_deadline(self):
        self.assertEqual(self.app.subheader[0].value, "新增案件")
        self.assertEqual(len(self.app.text_input), 4)
        self.assertEqual(len(self.app.text_area), 1)
        self.assertIsNone(self.app.date_input[0].value)
        self.assertEqual(self.app.button[0].label, "新增案件")
        self.creator.assert_not_called()

    def test_empty_project_list(self):
        self.assertEqual(self.app.subheader[1].value, "案件清單")
        self.assertIn("目前尚無案件", [element.value for element in self.app.markdown])
        self.assertEqual(len(self.app.dataframe), 0)
        self.connect.assert_called_once_with(self.database_path, read_only=True)
        self.app.text_input(key="project_search_keyword").set_value("影片").run()
        self.assertEqual(len(self.app.exception), 0)
        messages = [element.value for element in self.app.markdown]
        self.assertIn("目前尚無案件", messages)
        self.assertNotIn("沒有符合搜尋條件的案件", messages)

    def test_default_list_and_every_status_filter(self):
        statuses = ["待開始", "製作中", "待交付", "已完成", "已取消"]
        titles = [f"{status}的案件" for status in statuses]
        self.seed_projects([("客戶", title, status) for title, status in zip(titles, statuses)])
        status_filter = self.app.selectbox(key="project_filter_status")
        self.assertEqual(status_filter.options, ["全部案件", *statuses])
        self.assertEqual(status_filter.value, "全部案件")
        self.assertEqual(self.displayed_titles(), titles[::-1])
        for status, title in zip(statuses, titles):
            with self.subTest(status=status):
                self.app.selectbox(key="project_filter_status").select(status).run()
                self.assertEqual(self.displayed_titles(), [title])

    def test_keyword_matches_partial_client_or_title_and_ignores_blank(self):
        self.seed_projects([
            ("北城咖啡", "商品照", "待開始"),
            ("日光工作室", "咖啡品牌影片", "已完成"),
            ("南城商店", "活動海報", "已取消"),
        ])
        for keyword, titles in (
            ("北城", ["商品照"]),
            ("品牌影", ["咖啡品牌影片"]),
            ("咖啡", ["咖啡品牌影片", "商品照"]),
            ("　 ", ["活動海報", "咖啡品牌影片", "商品照"]),
        ):
            with self.subTest(keyword=keyword):
                self.app.text_input(key="project_search_keyword").set_value(keyword).run()
                self.assertEqual(self.displayed_titles(), titles)

    def test_combined_filters_no_match_and_clear(self):
        self.seed_projects([
            ("客戶甲", "品牌影片", "製作中"),
            ("客戶乙", "活動影片", "已完成"),
            ("客戶丙", "活動海報", "製作中"),
        ])
        before = self.records()
        self.app.text_input(key="project_search_keyword").set_value("影片")
        self.app.selectbox(key="project_filter_status").select("製作中").run()
        self.assertEqual(self.displayed_titles(), ["品牌影片"])
        self.app.text_input(key="project_search_keyword").set_value("不存在").run()
        self.assertEqual(len(self.app.exception), 0)
        self.assertEqual(len(self.app.dataframe), 0)
        messages = [element.value for element in self.app.markdown]
        self.assertIn("沒有符合搜尋條件的案件", messages)
        self.assertNotIn("目前尚無案件", messages)
        self.app.button(key="clear_project_filters").click().run()
        self.assertEqual(self.app.text_input(key="project_search_keyword").value, "")
        self.assertEqual(self.app.selectbox(key="project_filter_status").value, "全部案件")
        self.assertEqual(self.displayed_titles(), ["活動海報", "活動影片", "品牌影片"])
        self.assertEqual(self.records(), before)
        self.creator.assert_not_called()

    def test_create_refreshes_filtered_list_without_resetting_filters(self):
        self.app.text_input(key="project_search_keyword").set_value("影片")
        self.app.selectbox(key="project_filter_status").select("待開始").run()
        self.fill_form(title="新影片")
        self.submit()
        self.assertEqual(self.displayed_titles(), ["新影片"])
        self.assertEqual(self.app.text_input(key="project_search_keyword").value, "影片")
        self.assertEqual(self.app.selectbox(key="project_filter_status").value, "待開始")
        self.app.button[0].click().run()
        self.assertEqual(self.displayed_titles(), ["新影片"])
        self.assertEqual(self.app.text_input(key="client_name").value, "")
        self.creator.assert_called_once()

    def test_create_keeps_nonmatching_project_hidden_until_filters_clear(self):
        self.app.selectbox(key="project_filter_status").select("已完成").run()
        self.fill_form(title="新影片")
        self.submit()
        self.assertEqual(len(self.app.success), 1)
        self.assertEqual(self.app.selectbox(key="project_filter_status").value, "已完成")
        self.assertEqual(len(self.app.dataframe), 0)
        self.assertIn("沒有符合搜尋條件的案件", [element.value for element in self.app.markdown])

        self.app.button(key="clear_project_filters").click().run()
        self.assertEqual(self.displayed_titles(), ["新影片"])
        self.creator.assert_called_once()
        self.assertEqual(len(self.records()), 1)

    def test_connection_guards_reject_formal_database(self):
        for connect in (projects.get_connection, database.get_connection):
            for read_only in (False, True):
                with self.subTest(connect=connect, read_only=read_only):
                    with self.assertRaisesRegex(AssertionError, "不允許連線"):
                        connect(database.DATABASE_PATH, read_only=read_only)
            with self.assertRaisesRegex(AssertionError, "不允許連線"):
                connect(database.DATABASE_PATH, require_existing=True)

    def test_submit_saves_one_and_shows_real_id(self):
        self.fill_form()
        self.submit()
        rows = self.records()
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0][1:], ("測試客戶", "測試案件", 5000, "待開始", "2024-02-29"))
        self.assertEqual(self.app.success[0].value, f"案件新增成功！案件 ID：{rows[0][0]}")
        self.creator.assert_called_once()
        self.connect.assert_any_call(self.database_path)
        self.connect.assert_any_call(self.database_path, read_only=True)
        self.assertEqual(self.app.dataframe[0].value.to_dict("records"), [{
            "案件 ID": str(rows[0][0]), "客戶代稱": "測試客戶",
            "案件名稱": "測試案件", "案件報價": "NT$ 5,000",
            "案件狀態": "待開始", "截止日期": "2024-02-29",
        }])
        self.assertNotIn("目前尚無案件", [element.value for element in self.app.markdown])

    def test_success_hides_form(self):
        self.fill_form()
        self.submit()
        self.assertEqual(len(self.app.text_input), 1)
        self.assertEqual(self.app.text_input[0].key, "project_search_keyword")
        self.assertEqual(len(self.app.date_input), 0)
        self.assertEqual(self.app.button[0].label, "新增另一件")

    def test_reruns_do_not_resubmit(self):
        self.app.run()
        self.creator.assert_not_called()
        self.fill_form()
        self.submit()
        self.app.run()
        self.app.run()
        self.creator.assert_called_once()
        self.assertEqual(len(self.records()), 1)
        self.assertEqual(len(self.app.dataframe[0].value), 1)

    def test_another_project_reopens_clean_form(self):
        self.fill_form()
        self.submit()
        self.app.button[0].click().run()
        self.assertEqual(len(self.app.exception), 0)
        self.assertEqual(self.app.text_input(key="client_name").value, "")
        self.assertIsNone(self.app.date_input[0].value)
        self.assertEqual(len(self.app.success), 0)
        self.assertEqual(len(self.records()), 1)
        self.fill_form(title="另一個案件")
        self.submit()
        rows = self.records()
        self.assertEqual(len(rows), 2)
        self.assertEqual(self.app.dataframe[0].value["案件 ID"].tolist(),
                         [str(rows[1][0]), str(rows[0][0])])

    def test_blank_client_rejected(self):
        self.fill_form(client_name="\u3000\t")
        self.submit()
        self.assert_failed()

    def test_blank_title_rejected(self):
        self.fill_form(title=" ")
        self.submit()
        self.assert_failed()

    def test_negative_quote_rejected(self):
        self.fill_form(quote="-1")
        self.submit()
        self.assert_failed()
        self.creator.assert_not_called()

    def test_fractional_quote_rejected(self):
        self.fill_form(quote="1.5")
        self.submit()
        self.assert_failed()

    def test_nonnumeric_quote_rejected(self):
        self.fill_form(quote="abc")
        self.submit()
        self.assert_failed()

    def test_missing_deadline_rejected(self):
        self.fill_form(deadline=None)
        self.submit()
        self.assert_failed()
        self.creator.assert_not_called()

    def test_zero_quote_accepted(self):
        self.fill_form(quote="0")
        self.submit()
        self.assertEqual(self.records()[0][3], 0)

    def test_maximum_integer_preserved(self):
        self.fill_form(quote=str(2 ** 63 - 1))
        self.submit()
        self.assertEqual(self.records()[0][3], 2 ** 63 - 1)
        self.assertEqual(self.app.dataframe[0].value["案件報價"].tolist(),
                         ["NT$ 9,223,372,036,854,775,807"])

    def test_quote_overflow_rejected(self):
        self.fill_form(quote=str(2 ** 63))
        self.submit()
        self.assert_failed()

    def test_missing_database_errors_for_list_and_create(self):
        self.database_path = self.temp_path / "missing.db"
        self.app.run()
        self.assertEqual(len(self.app.exception), 0)
        self.assertEqual(len(self.app.error), 1)
        self.assertIn("案件清單：找不到資料庫", self.app.error[0].value)
        self.assertNotIn(str(self.temp_path), self.app.error[0].value)
        self.assertEqual(len(self.app.dataframe), 0)
        self.fill_form()
        self.submit()
        self.assertEqual(len(self.app.success), 0)
        self.assertEqual(len(self.app.error), 2)
        self.assertIn("再手動送出", self.app.error[0].value)
        for error in self.app.error:
            self.assertNotIn(str(self.temp_path), error.value)
        self.assertEqual(self.records(), [])
        self.assertFalse(self.database_path.exists())

    def test_read_failure_hides_previous_rows_without_exposing_details(self):
        self.fill_form()
        self.submit()
        self.assertEqual(len(self.app.dataframe[0].value), 1)
        with patch.object(projects, "get_connection", side_effect=sqlite3.OperationalError("secret-system-path")):
            self.app.run()
        self.assertEqual(len(self.app.exception), 0)
        self.assertEqual(len(self.app.error), 1)
        self.assertIn("案件清單讀取失敗", self.app.error[0].value)
        self.assertNotIn("secret-system-path", self.app.error[0].value)
        self.assertEqual(len(self.app.dataframe), 0)
        self.assertNotIn("目前尚無案件", [element.value for element in self.app.markdown])
        self.assertEqual(len(self.records()), 1)

    def test_sqlite_failure_keeps_input_and_does_not_retry(self):
        guarded_connect = self.connect.side_effect

        def fail_write(database_path, *, read_only=False):
            if read_only:
                return guarded_connect(database_path, read_only=True)
            raise sqlite3.OperationalError("secret-system-path")

        self.fill_form()
        with patch.object(projects, "get_connection", side_effect=fail_write):
            self.submit()
        self.assert_failed()
        self.assertIn("資料庫操作失敗", self.app.error[0].value)
        self.assertNotIn("secret-system-path", self.app.error[0].value)
        self.assertEqual(self.app.text_input(key="client_name").value, "測試客戶")
        self.assertEqual(self.app.text_area[0].value, "第一行\n第二行")
        self.assertEqual(self.app.date_input[0].value, date(2024, 2, 29))
        self.app.run()
        self.creator.assert_called_once()
        self.assertEqual(self.records(), [])

    def test_oserror_is_sanitized(self):
        self.creator.side_effect = PermissionError("secret-system-path")
        self.fill_form()
        self.submit()
        self.assert_failed()
        self.assertIn("存取權限", self.app.error[0].value)
        self.assertNotIn("secret-system-path", self.app.error[0].value)

    def test_sqlite_rejects_actual_insert(self):
        guarded_connect = projects.get_connection

        def reject_insert(database_path, *, read_only=False):
            connection = guarded_connect(database_path, read_only=read_only)
            connection.set_authorizer(
                lambda action, *args: sqlite3.SQLITE_DENY
                if action == sqlite3.SQLITE_INSERT else sqlite3.SQLITE_OK
            )
            return connection

        self.fill_form()
        with patch.object(projects, "get_connection", side_effect=reject_insert):
            self.submit()
        self.assert_failed()
        self.assertIn("資料庫操作失敗", self.app.error[0].value)

    def test_value_error_is_sanitized(self):
        self.creator.side_effect = ValueError("secret-system-path")
        self.fill_form()
        self.submit()
        self.assert_failed()
        self.assertNotIn("secret-system-path", self.app.error[0].value)

    def test_schema_and_triggers_unchanged(self):
        connection = database.get_connection(self.database_path)
        try:
            before = connection.execute("SELECT type, name, sql FROM sqlite_master ORDER BY type, name").fetchall()
            self.fill_form()
            self.submit()
            after = connection.execute("SELECT type, name, sql FROM sqlite_master ORDER BY type, name").fetchall()
            self.assertEqual(before, after)
        finally:
            connection.close()


    def select_edit_project(self, index=0):
        project_id = self.records()[index][0]
        self.app.selectbox(key="edit_project_id").select(project_id).run()
        self.assertEqual(len(self.app.exception), 0)
        self.assertEqual(self.app.selectbox(key="edit_project_id").value, project_id)
        return project_id

    def save_edit(self):
        next(button for button in self.app.button if button.label == "儲存修改").click().run()
        self.assertEqual(len(self.app.exception), 0)

    def select_status_project(self, index=0):
        project_id = self.records()[index][0]
        self.app.selectbox(key="status_project_id").select(project_id).run()
        self.assertEqual(len(self.app.exception), 0)
        self.assertEqual(
            self.app.selectbox(key="status_project_id").value,
            project_id,
        )
        return project_id

    def save_status(self):
        next(
            button for button in self.app.button
            if button.label == "儲存狀態"
        ).click().run()
        self.assertEqual(len(self.app.exception), 0)

    def test_edit_empty_database_has_no_form(self):
        self.assertIn("修改案件", [item.value for item in self.app.subheader])
        self.assertIn("目前沒有可修改的案件。", [item.value for item in self.app.markdown])
        self.assertNotIn("儲存修改", [button.label for button in self.app.button])
        self.reader.assert_not_called()
        self.updater.assert_not_called()

    def test_edit_selector_lists_all_statuses_independently_of_filters(self):
        rows = [(f"客戶{i}", "同名案件", status) for i, status in enumerate(projects.PROJECT_STATUSES, 1)]
        self.seed_projects(rows)
        self.app.text_input(key="project_search_keyword").set_value("查無結果").run()
        selector = self.app.selectbox(key="edit_project_id")
        self.assertIsNone(selector.value)
        self.assertEqual(selector.options, [f"#{row[0]}｜{row[1]}｜{row[2]}" for row in self.records()[::-1]])
        self.select_edit_project(4)

    def test_edit_loads_original_values_and_switch_discards_draft(self):
        self.seed_projects([("客戶甲", "案件甲", "待開始"), ("客戶乙", "案件乙", "已完成")])
        first = self.records()[0][0]
        with database.get_connection(self.database_path) as connection:
            connection.execute("UPDATE projects SET description = ? WHERE id = ?", ("第一行\n第二行", first))
        connection.close()
        self.select_edit_project()
        for field, value in (("client_name", "客戶甲"), ("title", "案件甲"), ("quote_amount", "5000"),
                             ("deadline", "2026-11-17")):
            self.assertEqual(self.app.text_input(key=f"edit_{first}_{field}").value, value)
        self.assertEqual(self.app.text_area(key=f"edit_{first}_description").value, "第一行\n第二行")
        before = self.records()
        self.app.text_input(key=f"edit_{first}_title").set_value("未儲存草稿")
        self.assertEqual(self.app.text_input(key=f"edit_{first}_title").value, "未儲存草稿")
        self.assertEqual(self.records(), before)
        second = self.select_edit_project(1)
        self.assertEqual(self.app.text_input(key=f"edit_{second}_title").value, "案件乙")
        self.select_edit_project()
        self.assertEqual(self.app.text_input(key=f"edit_{first}_title").value, "案件甲")
        self.assertEqual(self.records(), before)
        self.updater.assert_not_called()

    def test_edit_success_shows_diff_and_refreshes_without_resubmitting(self):
        self.seed_projects([("原客戶", "原案件", "已完成")])
        project_id = self.select_edit_project()
        with database.get_connection(self.database_path) as connection:
            schema = connection.execute("SELECT * FROM sqlite_master ORDER BY name").fetchall()
        self.addCleanup(connection.close)
        for field, value in (("client_name", " 新客戶 "), ("title", "新案件"),
                             ("quote_amount", str(2 ** 63 - 1)), ("deadline", "2024-02-29")):
            self.app.text_input(key=f"edit_{project_id}_{field}").set_value(value)
        self.app.text_area(key=f"edit_{project_id}_description").set_value("第一行\n第二行")
        self.save_edit()
        self.assertEqual(len(self.app.error), 0)
        self.assertIn(f"案件修改成功！案件 ID：{project_id}", [item.value for item in self.app.success])
        self.assertEqual(self.displayed_titles(), ["新案件"])
        self.assertEqual(self.records(), [(project_id, "新客戶", "新案件", 2 ** 63 - 1, "已完成", "2024-02-29")])
        comparison = self.app.table[0].value
        self.assertEqual(len(comparison), 5)
        self.assertEqual(comparison.iloc[1].tolist(), ["案件名稱", "原案件", "新案件"])
        self.assertEqual(comparison.iloc[3]["修改後"], str(2 ** 63 - 1))
        self.assertEqual(connection.execute("SELECT * FROM sqlite_master ORDER BY name").fetchall(), schema)
        self.app.run()
        self.assertEqual(self.app.selectbox(key="edit_project_id").value, project_id)
        self.updater.assert_called_once()
        self.connect.assert_any_call(self.database_path, require_existing=True)

    def test_edit_same_values_show_no_change(self):
        self.seed_projects([("客戶", "案件", "待開始")])
        self.select_edit_project()
        before = self.records()
        self.save_edit()
        self.assertIn("沒有變更", [item.value for item in self.app.info])
        self.assertFalse(self.app.success)
        self.assertEqual(self.records(), before)

    def test_edit_conflict_preserves_draft_until_explicit_reload(self):
        self.seed_projects([("客戶", "原案件", "待開始")])
        project_id = self.select_edit_project()
        connection = database.get_connection(self.database_path)
        self.addCleanup(connection.close)
        with connection:
            connection.execute("UPDATE projects SET description = ? WHERE id = ?", ("其他操作已儲存", project_id))
        self.app.text_input(key=f"edit_{project_id}_title").set_value("我的草稿")
        self.save_edit()
        self.assertIn("案件資料已被其他操作修改", self.app.warning[0].value)
        self.assertFalse(self.app.success)
        self.assertEqual(self.app.text_input(key=f"edit_{project_id}_title").value, "我的草稿")
        self.assertEqual(self.records()[0][2], "原案件")
        self.app.run()
        self.assertEqual(self.app.text_input(key=f"edit_{project_id}_title").value, "我的草稿")
        self.app.button(key="reload_edit_project").click().run()
        self.assertFalse(self.app.warning)
        self.assertEqual(self.app.text_input(key=f"edit_{project_id}_title").value, "原案件")
        self.assertEqual(self.app.text_area(key=f"edit_{project_id}_description").value, "其他操作已儲存")
        self.updater.assert_called_once()

    def test_edit_invalid_values_and_quote_below_payments(self):
        self.seed_projects([("客戶", "案件", "待開始")])
        project_id = self.select_edit_project()
        connection = database.get_connection(self.database_path)
        self.addCleanup(connection.close)
        with connection:
            connection.execute("INSERT INTO payments (project_id, amount, payment_date) VALUES (?, 500, '2024-02-29')",
                               (project_id,))
        before = self.records()
        for field, bad, original in (("title", "　\t", "案件"), ("client_name", "", "客戶"),
                                     ("quote_amount", "1.5", "5000"), ("deadline", "2023-02-29", "2026-11-17"),
                                     ("quote_amount", "499", "5000")):
            with self.subTest(field=field, value=bad):
                key = f"edit_{project_id}_{field}"
                self.app.text_input(key=key).set_value(bad)
                self.save_edit()
                self.assertTrue(self.app.error)
                if bad == "499":
                    self.assertIn("新報價不得低於累積已收款", self.app.error[0].value)
                self.assertFalse(self.app.success)
                self.assertEqual(self.records(), before)
                self.app.text_input(key=key).set_value(original)

    def test_edit_handles_missing_project_and_sanitizes_storage_errors(self):
        self.seed_projects([("客戶", "案件", "待開始")])
        with patch.object(projects, "get_project", side_effect=projects.ProjectNotFoundError):
            self.select_edit_project()
            self.assertIn("案件不存在", self.app.warning[0].value)
            self.assertNotIn("儲存修改", [button.label for button in self.app.button])
        self.app.run()
        before = self.records()
        for error, message in ((projects.ProjectNotFoundError, "案件不存在"),
                               (FileNotFoundError, "找不到資料庫"), (OSError, "無法儲存修改"),
                               (sqlite3.OperationalError, "無法儲存修改")):
            with self.subTest(error=error), patch.object(projects, "update_project", side_effect=error("secret-system-path")):
                self.save_edit()
                self.assertIn(message, self.app.error[0].value)
                self.assertNotIn("secret-system-path", self.app.error[0].value)
                self.assertFalse(self.app.success)
                self.assertEqual(self.records(), before)

    def test_status_empty_database_and_selector_options(self):
        self.assertIn(
            "案件狀態管理",
            [item.value for item in self.app.subheader],
        )
        self.assertIn(
            "目前沒有可管理狀態的案件。",
            [item.value for item in self.app.markdown],
        )
        self.status_updater.assert_not_called()

        self.seed_projects([
            ("客戶甲", "案件甲", "待開始"),
            ("客戶乙", "案件乙", "已完成"),
        ])
        selector = self.app.selectbox(key="status_project_id")
        records = self.records()
        self.assertEqual(
            selector.options,
            [
                f"#{record[0]}｜{record[1]}｜{record[2]}"
                for record in records[::-1]
            ],
        )
        project_id = self.select_status_project()
        status_key = f"status_{project_id}_draft"
        self.assertEqual(
            self.app.selectbox(key=status_key).options,
            list(projects.PROJECT_STATUSES),
        )
        self.assertEqual(
            self.app.selectbox(key=status_key).value,
            "待開始",
        )

    def test_status_not_submitted_does_not_write_and_rerun_is_safe(self):
        self.seed_projects([("客戶", "案件", "待開始")])
        project_id = self.select_status_project()
        draft_key = f"status_{project_id}_draft"
        self.app.session_state[draft_key] = "製作中"
        self.app.run()
        before = self.records()
        self.app.run()
        self.app.run()
        self.assertEqual(self.records(), before)
        self.status_updater.assert_not_called()
        self.assertEqual(
            self.app.selectbox(key=draft_key).value,
            "製作中",
        )

    def test_status_success_updates_database_and_preserves_filter(self):
        self.seed_projects([("客戶", "案件", "待開始")])
        project_id = self.records()[0][0]
        self.app.selectbox(key="project_filter_status").select("待開始").run()
        self.select_status_project()
        draft_key = f"status_{project_id}_draft"
        self.app.session_state[draft_key] = "已完成"
        self.app.run()
        self.save_status()

        self.assertIn(
            f"案件狀態更新成功！案件 ID：{project_id}",
            [item.value for item in self.app.success],
        )
        self.assertIn("原狀態：待開始｜新狀態：已完成",
                      [item.value for item in self.app.markdown])
        self.assertEqual(
            self.app.selectbox(key="project_filter_status").value,
            "待開始",
        )
        self.assertEqual(
            self.records()[0][4],
            "已完成",
        )
        self.status_updater.assert_called_once()
        self.assertEqual(
            len([item for item in self.app.dataframe]),
            0,
        )

    def test_status_same_value_has_no_change(self):
        self.seed_projects([("客戶", "案件", "待開始")])
        self.select_status_project()
        before = self.records()
        self.save_status()
        self.assertIn(
            "狀態沒有變更",
            [item.value for item in self.app.info],
        )
        self.assertFalse(self.app.success)
        self.assertEqual(self.records(), before)
        self.status_updater.assert_called_once()

    def test_status_switching_project_discards_old_draft(self):
        self.seed_projects([
            ("客戶甲", "案件甲", "待開始"),
            ("客戶乙", "案件乙", "已完成"),
        ])
        first = self.select_status_project()
        first_draft = f"status_{first}_draft"
        self.app.session_state[first_draft] = "製作中"
        self.app.run()
        second = self.select_status_project(1)
        second_draft = f"status_{second}_draft"
        self.assertEqual(
            self.app.selectbox(key=second_draft).value,
            "已完成",
        )
        self.select_status_project()
        self.assertEqual(
            self.app.selectbox(key=first_draft).value,
            "待開始",
        )
        self.status_updater.assert_not_called()

    def test_status_stale_conflict_preserves_draft_and_reload(self):
        self.seed_projects([("客戶", "案件", "待開始")])
        project_id = self.select_status_project()
        draft_key = f"status_{project_id}_draft"
        with database.get_connection(self.database_path) as connection:
            connection.execute(
                "UPDATE projects SET status = ? WHERE id = ?",
                ("製作中", project_id),
            )
        connection.close()
        self.app.session_state[draft_key] = "已完成"
        self.app.run()
        self.save_status()
        self.assertIn(
            "案件狀態已被其他操作更新",
            self.app.warning[0].value,
        )
        self.assertEqual(
            self.app.selectbox(key=draft_key).value,
            "已完成",
        )
        save_button = next(
            button for button in self.app.button
            if button.label == "儲存狀態"
        )
        self.assertTrue(save_button.disabled)
        self.app.run()
        self.assertEqual(
            self.app.selectbox(key=draft_key).value,
            "已完成",
        )
        self.app.button(key="reload_status_project").click().run()
        self.assertFalse(self.app.warning)
        self.assertEqual(
            self.app.selectbox(key=draft_key).value,
            "製作中",
        )
        self.status_updater.assert_called_once()

    def test_status_missing_project_and_storage_errors_are_safe(self):
        self.seed_projects([("客戶", "案件", "待開始")])
        with patch.object(
            projects,
            "get_project",
            side_effect=projects.ProjectNotFoundError,
        ):
            self.select_status_project()
            self.assertIn("案件不存在", self.app.warning[0].value)
            self.assertNotIn(
                "儲存狀態",
                [button.label for button in self.app.button],
            )
        self.app.run()

        before = self.records()
        for error, message in (
            (projects.ProjectNotFoundError, "案件不存在"),
            (FileNotFoundError, "找不到資料庫"),
            (OSError, "無法儲存案件狀態"),
            (sqlite3.OperationalError, "無法儲存案件狀態"),
        ):
            with self.subTest(error=error), patch.object(
                projects,
                "update_project_status",
                side_effect=error("secret-system-path"),
            ):
                self.select_status_project()
                draft_key = f"status_{before[0][0]}_draft"
                self.app.session_state[draft_key] = "製作中"
                self.app.run()
                self.save_status()
                self.assertIn(message, self.app.error[0].value)
                self.assertNotIn(
                    "secret-system-path",
                    self.app.error[0].value,
                )
                self.assertFalse(self.app.success)
                self.assertEqual(self.records(), before)

    def test_status_and_basic_edit_do_not_overwrite_fields(self):
        self.seed_projects([("原客戶", "原案件", "待開始")])
        project_id = self.select_status_project()
        self.app.session_state[f"status_{project_id}_draft"] = "製作中"
        self.app.run()
        self.save_status()

        project_id = self.select_edit_project()
        self.app.text_input(
            key=f"edit_{project_id}_title",
        ).set_value("新案件")
        self.save_edit()

        row = self.records()[0]
        self.assertEqual(row[2], "新案件")
        self.assertEqual(row[4], "製作中")


if __name__ == "__main__":
    unittest.main()
