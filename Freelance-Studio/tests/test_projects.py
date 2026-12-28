"""所有寫入均使用 TemporaryDirectory 內的獨立資料庫。"""

from datetime import datetime
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import Mock, patch

from src import database
from src import projects


class CreateProjectTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name) / "projects.db"
        database.initialize_database(self.path)

    def create(self, **changes):
        values = dict(
            client_name="測試客戶", title="測試案件", description="剪輯內容",
            quote_amount=5000, deadline="2026-11-17", database_path=self.path,
        )
        values.update(changes)
        return projects.create_project(**values)

    def rows(self):
        connection = database.get_connection(self.path)
        try:
            return connection.execute(
                "SELECT id, client_name, title, description, quote_amount, "
                "status, deadline, created_at FROM projects ORDER BY id"
            ).fetchall()
        finally:
            connection.close()

    def assert_invalid(self, **changes):
        with self.assertRaises(ValueError):
            self.create(**changes)
        self.assertEqual(self.rows(), [])

    def test_normal_creation(self):
        project_id = self.create()
        row = self.rows()[0]
        self.assertEqual(row[:7], (
            project_id, "測試客戶", "測試案件", "剪輯內容", 5000,
            "待開始", "2026-11-17",
        ))

    def test_unique_generated_ids(self):
        first = self.create()
        second = self.create()
        self.assertIs(type(first), int)
        self.assertGreater(first, 0)
        self.assertNotEqual(first, second)
        self.assertEqual([row[0] for row in self.rows()], [first, second])

    def test_blank_client_name(self):
        for value in ("", "   ", None, 123):
            with self.subTest(value=value):
                self.assert_invalid(client_name=value)

    def test_blank_title(self):
        for value in ("", "   ", None, 123):
            with self.subTest(value=value):
                self.assert_invalid(title=value)

    def test_unicode_whitespace_and_tabs(self):
        for field in ("client_name", "title"):
            for value in ("\u3000", "\t", "\t\n \u3000"):
                with self.subTest(field=field, value=value):
                    self.assert_invalid(**{field: value})

    def test_names_are_trimmed(self):
        self.create(client_name="\u3000 客戶\t", title="\t 案件\n")
        self.assertEqual(self.rows()[0][1:3], ("客戶", "案件"))

    def test_zero_quote(self):
        self.create(quote_amount=0)
        self.assertEqual(self.rows()[0][4], 0)

    def test_negative_quote(self):
        self.assert_invalid(quote_amount=-1)

    def test_float_quote(self):
        for value in (1.5, 100.0, float("inf"), float("nan")):
            with self.subTest(value=value):
                self.assert_invalid(quote_amount=value)

    def test_text_quote(self):
        for value in ("abc", "100", None):
            with self.subTest(value=value):
                self.assert_invalid(quote_amount=value)

    def test_bool_quote(self):
        for value in (True, False):
            with self.subTest(value=value):
                self.assert_invalid(quote_amount=value)

    def test_quote_above_sqlite_maximum(self):
        self.assert_invalid(quote_amount=2 ** 63)

    def test_sqlite_maximum_quote(self):
        self.create(quote_amount=2 ** 63 - 1)
        self.assertEqual(self.rows()[0][4], 2 ** 63 - 1)

    def test_valid_dates_and_leap_year(self):
        for value in ("2026-11-17", "2024-02-29", "2000-02-29", "2000-01-01"):
            with self.subTest(value=value):
                project_id = self.create(deadline=value)
                self.assertEqual(self.rows()[-1][0], project_id)
                self.assertEqual(self.rows()[-1][6], value)

    def test_invalid_dates(self):
        for value in ("2026-02-29", "1900-02-29", "2026-02-30", "2026-13-01",
                      "2026-1-01", "2026/11/17", "2026-11-17 ", "", None, 123):
            with self.subTest(value=value):
                self.assert_invalid(deadline=value)

    def test_empty_description(self):
        self.create(description="")
        self.assertEqual(self.rows()[0][3], "")

    def test_description_preserves_newlines(self):
        value = "  第一行\r\n第二行\n\t第三行\u3000 "
        self.create(description=value)
        self.assertEqual(self.rows()[0][3], value)

    def test_description_requires_string(self):
        for value in (None, 123):
            with self.subTest(value=value):
                self.assert_invalid(description=value)

    def test_default_status(self):
        self.create()
        self.assertEqual(self.rows()[0][5], "待開始")

    def test_created_at_uses_taiwan_time(self):
        before = datetime.now(database.TAIWAN_TIMEZONE).replace(microsecond=0)
        self.create()
        value = self.rows()[0][7]
        self.assertEqual(database.valid_timestamp(value), 1)
        created = datetime.strptime(value, "%Y-%m-%d %H:%M:%S").replace(
            tzinfo=database.TAIWAN_TIMEZONE
        )
        self.assertLessEqual(before, created)
        self.assertLessEqual(created, datetime.now(database.TAIWAN_TIMEZONE))

    def test_persistent_after_connection_closes(self):
        project_id = self.create()
        # rows() 使用全新連線，能看見資料代表交易已提交。
        self.assertEqual(self.rows()[0][0], project_id)
        database.initialize_database(self.path)
        self.assertEqual(self.rows()[0][0], project_id)

    def test_missing_database_does_not_create_files(self):
        missing = self.path.parent / "missing" / "missing.db"
        with patch.object(projects, "get_connection") as connect:
            with self.assertRaisesRegex(FileNotFoundError, "資料庫不存在"):
                self.create(database_path=missing)
            connect.assert_not_called()
        self.assertFalse(missing.parent.exists())

    def test_directory_is_not_database(self):
        with self.assertRaises(FileNotFoundError):
            self.create(database_path=self.path.parent)

    def test_success_commits_and_closes(self):
        real = database.get_connection(self.path)
        self.addCleanup(real.close)
        tracked = Mock(wraps=real)
        with patch.object(projects, "get_connection", return_value=tracked):
            project_id = self.create()
        tracked.commit.assert_called_once_with()
        tracked.rollback.assert_not_called()
        tracked.close.assert_called_once_with()
        self.assertEqual(self.rows()[0][0], project_id)
        with self.assertRaises(sqlite3.ProgrammingError):
            real.execute("SELECT 1")

    def test_write_failure_rolls_back_and_closes(self):
        real = database.get_connection(self.path)
        self.addCleanup(real.close)
        real.set_authorizer(
            lambda action, *args: sqlite3.SQLITE_DENY
            if action == sqlite3.SQLITE_INSERT else sqlite3.SQLITE_OK
        )
        tracked = Mock(wraps=real)
        with patch.object(projects, "get_connection", return_value=tracked):
            with self.assertRaises(sqlite3.DatabaseError):
                self.create()
        tracked.rollback.assert_called_once_with()
        tracked.commit.assert_not_called()
        tracked.close.assert_called_once_with()
        self.assertEqual(self.rows(), [])

    def test_commit_failure_rolls_back_insert(self):
        preserved = self.create(title="既有資料")
        real = database.get_connection(self.path)
        self.addCleanup(real.close)
        tracked = Mock(wraps=real)
        tracked.commit.side_effect = sqlite3.OperationalError("simulated commit failure")
        with patch.object(projects, "get_connection", return_value=tracked):
            with self.assertRaisesRegex(sqlite3.OperationalError, "commit failure"):
                self.create()
        tracked.rollback.assert_called_once_with()
        tracked.close.assert_called_once_with()
        self.assertEqual([row[0] for row in self.rows()], [preserved])

    def test_connection_failure_is_propagated(self):
        with patch.object(projects, "get_connection", side_effect=sqlite3.OperationalError("cannot connect")):
            with self.assertRaisesRegex(sqlite3.OperationalError, "cannot connect"):
                self.create()
        self.assertEqual(self.rows(), [])

    def test_sql_special_text_is_saved_safely(self):
        value = "O'Brien'); DROP TABLE projects; --"
        self.create(client_name=value, title=value, description=value)
        self.assertEqual(self.rows()[0][1:4], (value, value, value))

    def test_schema_is_unchanged(self):
        connection = database.get_connection(self.path)
        try:
            before = connection.execute(
                "SELECT type, name, sql FROM sqlite_master ORDER BY type, name"
            ).fetchall()
            self.create()
            after = connection.execute(
                "SELECT type, name, sql FROM sqlite_master ORDER BY type, name"
            ).fetchall()
            self.assertEqual(before, after)
        finally:
            connection.close()

    def test_uninitialized_database_is_not_rebuilt(self):
        path = self.path.parent / "empty.db"
        sqlite3.connect(path).close()
        with self.assertRaises(sqlite3.OperationalError):
            self.create(database_path=path)
        connection = sqlite3.connect(path)
        try:
            self.assertEqual(connection.execute("SELECT * FROM sqlite_master").fetchall(), [])
        finally:
            connection.close()


class ListProjectsTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name) / "list.db"
        database.initialize_database(self.path)

    def create(self, client_name="合作客戶", title="品牌影片", status="待開始"):
        project_id = projects.create_project(
            client_name, title, "不顯示的工作內容", 5000, "2026-11-17",
            database_path=self.path,
        )
        if status != "待開始":
            connection = database.get_connection(self.path)
            try:
                with connection:
                    connection.execute(
                        "UPDATE projects SET status = ? WHERE id = ?", (status, project_id),
                    )
            finally:
                connection.close()
        return project_id

    def list(self, **filters):
        return projects.list_projects(database_path=self.path, **filters)

    def ids(self, **filters):
        return [row["id"] for row in self.list(**filters)]

    def test_empty_database(self):
        self.assertEqual(self.list(), [])

    def test_single_project_has_exact_fields(self):
        self.assertEqual(self.list(), [])
        project_id = self.create()
        self.assertEqual(self.list(), [{
            "id": project_id, "client_name": "合作客戶", "title": "品牌影片",
            "quote_amount": 5000, "status": "待開始", "deadline": "2026-11-17",
        }])

    def test_multiple_projects_ordered_by_descending_id_and_all_statuses_included(self):
        statuses = ("待開始", "製作中", "待交付", "已完成", "已取消")
        ids = [self.create(status=status) for status in statuses]
        self.assertEqual(self.ids(status=None), ids[::-1])
        for status, project_id in zip(statuses, ids):
            with self.subTest(status=status):
                self.assertEqual(self.ids(status=status), [project_id])

    def test_invalid_status_and_keyword(self):
        for status in ("", "全部案件", "取消", 1):
            with self.subTest(status=status), self.assertRaises(ValueError):
                self.list(status=status)
        with self.assertRaises(ValueError):
            self.list(keyword=42)

    def test_partial_search_in_each_column_and_case_sensitivity(self):
        client_match = self.create(client_name="Alpha 工作室")
        title_match = self.create(title="Alpha 宣傳片")
        lowercase_match = self.create(title="alpha")
        self.create()
        self.assertEqual(self.ids(keyword="工作"), [client_match])
        self.assertEqual(self.ids(keyword="宣傳"), [title_match])
        self.assertEqual(self.ids(keyword="  Alph　"), [title_match, client_match])
        self.assertEqual(self.ids(keyword="alpha"), [lowercase_match])
        self.assertEqual(self.list(keyword="ALPHA"), [])

    def test_blank_keyword_and_combined_filters(self):
        match = self.create(title="活動影片", status="製作中")
        other_status = self.create(title="活動照片")
        other_title = self.create(title="品牌影片", status="製作中")
        for keyword in (None, "", "　\t\n"):
            with self.subTest(keyword=keyword):
                self.assertEqual(self.ids(keyword=keyword), [other_title, other_status, match])
        self.assertEqual(self.ids(status="製作中", keyword="活動"), [match])
        self.assertEqual(self.list(status="已完成", keyword="活動"), [])

    def test_sql_special_text_is_literal(self):
        special = "O'Brien 100%_"
        match = self.create(title=special)
        self.create(title="OBrien 100XY")
        for keyword in (special, "%", "_", "'"):
            with self.subTest(keyword=keyword):
                self.assertEqual(self.ids(keyword=keyword), [match])
        self.assertEqual(self.list(keyword="' OR 1=1 --"), [])

    def test_queries_preserve_all_rows_and_database_objects(self):
        project_id = self.create()
        connection = database.get_connection(self.path)
        self.addCleanup(connection.close)
        with connection:
            connection.execute(
                "INSERT INTO payments (project_id, amount, payment_date) VALUES (?, ?, ?)",
                (project_id, 500, "2026-11-17"),
            )
            connection.execute(
                "INSERT INTO work_logs (project_id, minutes, work_date) VALUES (?, ?, ?)",
                (project_id, 60, "2026-11-17"),
            )
        queries = (
            "SELECT * FROM projects ORDER BY id",
            "SELECT * FROM payments ORDER BY id",
            "SELECT * FROM work_logs ORDER BY id",
            "SELECT type, name, sql FROM sqlite_master ORDER BY type, name",
        )
        before = [connection.execute(sql).fetchall() for sql in queries]
        self.assertEqual(self.ids(), [project_id])
        self.assertEqual(self.ids(status="待開始", keyword="影片"), [project_id])
        self.assertEqual([connection.execute(sql).fetchall() for sql in queries], before)

    def test_missing_database_does_not_create_files(self):
        missing = self.path.parent / "missing" / "list.db"
        with self.assertRaises(FileNotFoundError):
            projects.list_projects(database_path=missing)
        self.assertFalse(missing.parent.exists())

    def test_invalid_database_reports_error_without_rebuilding(self):
        path = self.path.with_name("invalid.db")
        contents = b"invalid SQLite file" * 100
        path.write_bytes(contents)
        with self.assertRaises(sqlite3.DatabaseError):
            projects.list_projects(database_path=path)
        self.assertEqual(path.read_bytes(), contents)

    def test_connection_closes_after_success_or_query_error(self):
        for query_fails in (False, True):
            with self.subTest(query_fails=query_fails):
                connection = database.get_connection(self.path, read_only=True)
                self.addCleanup(connection.close)
                if query_fails:
                    connection.set_authorizer(
                        lambda action, *args: sqlite3.SQLITE_DENY
                        if action == sqlite3.SQLITE_SELECT else sqlite3.SQLITE_OK
                    )
                with patch.object(projects, "get_connection", return_value=connection) as connect:
                    if query_fails:
                        with self.assertRaises(sqlite3.DatabaseError):
                            self.list()
                    else:
                        self.assertEqual(self.list(), [])
                    connect.assert_called_once_with(self.path.resolve(), read_only=True)
                with self.assertRaises(sqlite3.ProgrammingError):
                    connection.execute("SELECT 1")


class GetProjectTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name).resolve() / "project.db"
        database.initialize_database(self.path)
        self.project_id = projects.create_project(
            "客戶", "影片", "第一行\n第二行", 5000, "2024-02-29",
            database_path=self.path,
        )

    def test_reads_all_eight_fields_without_changing_database(self):
        before = self.path.read_bytes()
        result = projects.get_project(self.project_id, database_path=self.path)
        created_at = result["created_at"]
        self.assertTrue(database.valid_timestamp(created_at))
        self.assertEqual(result, {
            "id": self.project_id, "client_name": "客戶", "title": "影片",
            "description": "第一行\n第二行", "quote_amount": 5000,
            "status": "待開始", "deadline": "2024-02-29", "created_at": created_at,
        })
        self.assertEqual(self.path.read_bytes(), before)

    def test_invalid_id_is_rejected_before_connecting(self):
        with patch.object(projects, "get_connection") as connect:
            for project_id in (True, False, 1.0, "1", 0, -1, 2 ** 63):
                with self.subTest(project_id=project_id), self.assertRaises(ValueError):
                    projects.get_project(project_id, database_path=self.path)
            connect.assert_not_called()

    def test_missing_database_is_not_created(self):
        missing = self.path.parent / "missing" / "project.db"
        with self.assertRaises(FileNotFoundError):
            projects.get_project(self.project_id, database_path=missing)
        self.assertFalse(missing.parent.exists())

    def test_read_only_connection_closes_for_each_outcome(self):
        for outcome in ("success", "not_found", "sql_error"):
            with self.subTest(outcome=outcome):
                connection = database.get_connection(self.path, read_only=True)
                self.addCleanup(connection.close)
                with patch.object(projects, "get_connection", return_value=connection) as connect:
                    if outcome == "not_found":
                        with self.assertRaises(projects.ProjectNotFoundError):
                            projects.get_project(2 ** 63 - 1, database_path=self.path)
                    elif outcome == "sql_error":
                        connection.set_authorizer(lambda *args: sqlite3.SQLITE_DENY)
                        with self.assertRaises(sqlite3.DatabaseError):
                            projects.get_project(self.project_id, database_path=self.path)
                    else:
                        projects.get_project(self.project_id, database_path=self.path)
                    connect.assert_called_once_with(self.path, read_only=True)
                with self.assertRaises(sqlite3.ProgrammingError):
                    connection.execute("SELECT 1")


class UpdateProjectTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name).resolve() / "update.db"
        database.initialize_database(self.path)
        self.connection = database.get_connection(self.path)
        self.addCleanup(self.connection.close)
        self.project_id = projects.create_project(
            "原客戶", "原案件", "原內容", 5000, "2026-11-17", database_path=self.path,
        )
        projects.create_project("其他客戶", "其他案件", "", 0, "2026-11-18", database_path=self.path)
        self.original = projects.get_project(self.project_id, database_path=self.path)

    def update(self, **changes):
        options = {
            "project_id": self.project_id, "client_name": self.original["client_name"],
            "title": self.original["title"], "description": self.original["description"],
            "quote_amount": self.original["quote_amount"], "deadline": self.original["deadline"],
            "expected_values": self.original, "database_path": self.path,
        }
        options.update(changes)
        return projects.update_project(**options)

    def snapshot(self):
        return tuple(self.connection.execute(sql).fetchall() for sql in (
            "SELECT * FROM projects ORDER BY id",
            "SELECT * FROM payments ORDER BY id",
            "SELECT * FROM work_logs ORDER BY id",
            "SELECT type, name, sql FROM sqlite_master ORDER BY type, name",
        ))

    def assert_rejected_without_changes(self, error, **changes):
        before = self.snapshot()
        with self.assertRaises(error):
            self.update(**changes)
        self.assertEqual(self.snapshot(), before)

    def add_payments(self):
        with self.connection:
            self.connection.executemany(
                "INSERT INTO payments (project_id, amount, payment_date) VALUES (?, ?, ?)",
                [(self.project_id, amount, "2026-11-17") for amount in (200, 300)],
            )

    def test_updates_only_target_fields_and_persists(self):
        self.add_payments()
        with self.connection:
            self.connection.execute(
                "UPDATE projects SET status = '製作中', created_at = '2026-11-17 12:00:00' WHERE id = ?",
                (self.project_id,),
            )
            self.connection.execute(
                "INSERT INTO work_logs (project_id, minutes, work_date) VALUES (?, 60, '2026-11-17')",
                (self.project_id,),
            )
        before = self.snapshot()
        special_title = "O'Brien 100%_'; --"
        result = self.update(
            client_name="\t 新客戶　", title=f"  {special_title} ", description=" 第一行\n第二行\n",
            quote_amount=2 ** 63 - 1, deadline="2024-02-29",
        )
        self.assertEqual(result, {"project_id": self.project_id, "changed": True})
        self.assertEqual(projects.get_project(self.project_id, database_path=self.path), {
            "id": self.project_id, "client_name": "新客戶", "title": special_title,
            "description": " 第一行\n第二行\n", "quote_amount": 2 ** 63 - 1,
            "status": "製作中", "deadline": "2024-02-29", "created_at": "2026-11-17 12:00:00",
        })
        after = self.snapshot()
        self.assertEqual(after[0][1:], before[0][1:])
        self.assertEqual(after[1:], before[1:])
        self.assertEqual(len(after[0]), len(before[0]))
        rows = projects.list_projects(keyword=special_title, database_path=self.path)
        self.assertEqual([row["id"] for row in rows], [self.project_id])

    def test_invalid_ids_and_missing_project_leave_rows_intact(self):
        for project_id in (True, 1.0, "1", 0, -1, 2 ** 63):
            with self.subTest(project_id=project_id):
                self.assert_rejected_without_changes(ValueError, project_id=project_id)
        self.assert_rejected_without_changes(projects.ProjectNotFoundError, project_id=2 ** 63 - 1)

    def test_invalid_fields_leave_rows_intact(self):
        for field, values in (
            ("client_name", ("", "　\t", None)), ("title", ("", "　\t", 123)),
            ("description", (None,)), ("quote_amount", (-1, 2 ** 63, True, 1.0, "5000")),
            ("deadline", ("2023-02-29", "2024-2-29", "2024-04-31", None)),
        ):
            for value in values:
                with self.subTest(field=field, value=value):
                    self.assert_rejected_without_changes(ValueError, **{field: value})

    def test_expected_values_must_include_all_five_original_fields(self):
        for field in ("client_name", "title", "description", "quote_amount", "deadline"):
            with self.subTest(field=field):
                incomplete = self.original.copy()
                del incomplete[field]
                self.assert_rejected_without_changes(ValueError, expected_values=incomplete)
        self.assert_rejected_without_changes(ValueError, expected_values=None)

    def test_zero_quote_and_empty_description_are_allowed(self):
        result = self.update(quote_amount=0, description="")
        self.assertTrue(result["changed"])
        current = projects.get_project(self.project_id, database_path=self.path)
        self.assertEqual((current["quote_amount"], current["description"]), (0, ""))

    def test_same_values_skip_update(self):
        before = self.snapshot()
        connection = database.get_connection(self.path, require_existing=True)
        self.addCleanup(connection.close)
        connection.set_authorizer(
            lambda action, *args: sqlite3.SQLITE_DENY
            if action == sqlite3.SQLITE_UPDATE else sqlite3.SQLITE_OK
        )
        with patch.object(projects, "get_connection", return_value=connection):
            self.assertEqual(self.update(title=" 原案件 "), {"project_id": self.project_id, "changed": False})
        self.assertEqual(self.snapshot(), before)

    def test_quote_limit_uses_sum_of_payments(self):
        self.add_payments()
        self.assert_rejected_without_changes(projects.QuoteBelowPaymentsError, quote_amount=499, title="不應儲存")
        self.assertTrue(self.update(quote_amount=500)["changed"])
        self.assertEqual(projects.get_project(self.project_id, database_path=self.path)["quote_amount"], 500)

    def test_snapshot_from_second_connection_cannot_overwrite_newer_values(self):
        second = database.get_connection(self.path)
        self.addCleanup(second.close)
        with second:
            second.execute("UPDATE projects SET title = ? WHERE id = ?", ("另一視窗的名稱", self.project_id))
        for title in ("過期表單的名稱", "另一視窗的名稱"):
            with self.subTest(title=title):
                self.assert_rejected_without_changes(projects.ProjectConflictError, title=title)

    def test_missing_database_is_not_created_even_if_precheck_succeeds(self):
        missing = self.path.with_name("missing.db")
        self.assert_rejected_without_changes(FileNotFoundError, database_path=missing)
        with patch.object(Path, "is_file", return_value=True):
            self.assert_rejected_without_changes(sqlite3.OperationalError, database_path=missing)
        self.assertFalse(missing.exists())

    def test_update_or_commit_failure_rolls_back_and_closes(self):
        for stage in ("update", "commit"):
            with self.subTest(stage=stage):
                connection = database.get_connection(self.path, require_existing=True)
                self.addCleanup(connection.close)
                tracked = Mock(wraps=connection)
                if stage == "update":
                    connection.set_authorizer(
                        lambda action, *args: sqlite3.SQLITE_DENY
                        if action == sqlite3.SQLITE_UPDATE else sqlite3.SQLITE_OK
                    )
                else:
                    tracked.commit.side_effect = sqlite3.OperationalError("模擬提交失敗")
                with patch.object(projects, "get_connection", return_value=tracked) as connect:
                    self.assert_rejected_without_changes(sqlite3.DatabaseError, title="不應儲存")
                connect.assert_called_once_with(self.path, require_existing=True)
                tracked.execute.assert_any_call("BEGIN IMMEDIATE")
                tracked.rollback.assert_called_once_with()
                tracked.close.assert_called_once_with()
                self.assertEqual(tracked.commit.call_count, int(stage == "commit"))

    def test_unexpected_update_rowcount_rolls_back(self):
        # 暫存資料庫的測試觸發器略過 UPDATE，使 rowcount 為 0。
        with self.connection:
            self.connection.execute(
                "CREATE TRIGGER skip_update BEFORE UPDATE ON projects BEGIN SELECT RAISE(IGNORE); END"
            )
        self.assert_rejected_without_changes(sqlite3.DatabaseError, title="不應儲存")

    def test_unrelated_integrity_error_is_not_converted_to_quote_error(self):
        with self.connection:
            self.connection.execute(
                "CREATE TRIGGER reject_update BEFORE UPDATE ON projects "
                "BEGIN SELECT RAISE(ABORT, 'Unrelated constraint'); END"
            )
        self.assert_rejected_without_changes(sqlite3.IntegrityError, title="不應儲存")


class UpdateProjectStatusTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name).resolve() / "status.db"
        database.initialize_database(self.path)
        self.project_id = projects.create_project(
            "原客戶", "原案件", "原內容", 5000, "2026-11-17",
            database_path=self.path,
        )
        self.other_project_id = projects.create_project(
            "其他客戶", "其他案件", "其他內容", 3000, "2026-11-18",
            database_path=self.path,
        )
        self.connection = database.get_connection(self.path)
        self.addCleanup(self.connection.close)
        with self.connection:
            self.connection.execute(
                "INSERT INTO payments (project_id, amount, payment_date) "
                "VALUES (?, ?, ?)",
                (self.project_id, 500, "2026-11-17"),
            )
            self.connection.execute(
                "INSERT INTO work_logs (project_id, minutes, work_date) "
                "VALUES (?, ?, ?)",
                (self.project_id, 120, "2026-11-17"),
            )

    def status(self, project_id=None):
        if project_id is None:
            project_id = self.project_id
        return projects.get_project(project_id, database_path=self.path)["status"]

    def update_status(self, new_status, expected_status="待開始", **changes):
        options = {
            "project_id": self.project_id,
            "new_status": new_status,
            "expected_status": expected_status,
            "database_path": self.path,
        }
        options.update(changes)
        return projects.update_project_status(**options)

    def test_all_statuses_and_bidirectional_switches(self):
        current = "待開始"
        for status in projects.PROJECT_STATUSES:
            with self.subTest(status=status):
                result = self.update_status(status, expected_status=current)
                self.assertEqual(
                    result,
                    {"project_id": self.project_id, "changed": status != current},
                )
                self.assertEqual(self.status(), status)
                current = status
        for status in reversed(projects.PROJECT_STATUSES):
            with self.subTest(status=status):
                previous = self.status()
                result = self.update_status(status, expected_status=previous)
                self.assertEqual(
                    result,
                    {"project_id": self.project_id, "changed": status != previous},
                )
                self.assertEqual(self.status(), status)

    def test_same_status_skips_update_and_still_checks_expected_status(self):
        connection = database.get_connection(self.path, require_existing=True)
        self.addCleanup(connection.close)
        connection.set_authorizer(
            lambda action, *args: sqlite3.SQLITE_DENY
            if action == sqlite3.SQLITE_UPDATE else sqlite3.SQLITE_OK
        )
        with patch.object(projects, "get_connection", return_value=connection):
            self.assertEqual(
                self.update_status("待開始"),
                {"project_id": self.project_id, "changed": False},
            )

        with self.assertRaises(projects.ProjectStatusConflictError):
            self.update_status("製作中", expected_status="已完成")

    def test_invalid_statuses_and_project_ids(self):
        for project_id in (True, 1.0, "1", 0, -1, 2 ** 63):
            with self.subTest(project_id=project_id):
                with self.assertRaises(ValueError):
                    projects.update_project_status(
                        project_id,
                        new_status="製作中",
                        expected_status="待開始",
                        database_path=self.path,
                    )
        for field in ("new_status", "expected_status"):
            for value in ("", "進行中", None, True, 1, 1.0):
                with self.subTest(field=field, value=value):
                    values = {"new_status": "製作中", "expected_status": "待開始"}
                    values[field] = value
                    with self.assertRaises(ValueError):
                        projects.update_project_status(
                            self.project_id,
                            database_path=self.path,
                            **values,
                        )

    def test_missing_project_is_rejected_without_changes(self):
        before = self.connection.execute(
            "SELECT id, status FROM projects ORDER BY id"
        ).fetchall()
        with self.assertRaises(projects.ProjectNotFoundError):
            projects.update_project_status(
                2 ** 63 - 1,
                new_status="製作中",
                expected_status="待開始",
                database_path=self.path,
            )
        self.assertEqual(
            self.connection.execute(
                "SELECT id, status FROM projects ORDER BY id"
            ).fetchall(),
            before,
        )

    def test_status_update_preserves_other_fields_cases_and_history(self):
        target_before = projects.get_project(
            self.project_id, database_path=self.path,
        )
        other_before = projects.get_project(
            self.other_project_id, database_path=self.path,
        )
        payment_before = self.connection.execute(
            "SELECT * FROM payments ORDER BY id"
        ).fetchall()
        work_before = self.connection.execute(
            "SELECT * FROM work_logs ORDER BY id"
        ).fetchall()

        self.update_status("已取消")

        target_after = projects.get_project(
            self.project_id, database_path=self.path,
        )
        other_after = projects.get_project(
            self.other_project_id, database_path=self.path,
        )
        self.assertEqual(target_after["status"], "已取消")
        for field in (
            "id", "client_name", "title", "description",
            "quote_amount", "deadline", "created_at",
        ):
            self.assertEqual(target_after[field], target_before[field])
        self.assertEqual(other_after, other_before)
        self.assertEqual(
            self.connection.execute(
                "SELECT * FROM payments ORDER BY id"
            ).fetchall(),
            payment_before,
        )
        self.assertEqual(
            self.connection.execute(
                "SELECT * FROM work_logs ORDER BY id"
            ).fetchall(),
            work_before,
        )

    def test_cancelled_project_can_switch_back_and_pays_and_work_remain(self):
        self.update_status("已取消")
        self.assertEqual(self.status(), "已取消")
        self.update_status("製作中", expected_status="已取消")
        self.assertEqual(self.status(), "製作中")
        self.assertEqual(
            self.connection.execute(
                "SELECT SUM(amount) FROM payments WHERE project_id = ?",
                (self.project_id,),
            ).fetchone(),
            (500,),
        )
        self.assertEqual(
            self.connection.execute(
                "SELECT SUM(minutes) FROM work_logs WHERE project_id = ?",
                (self.project_id,),
            ).fetchone(),
            (120,),
        )

    def test_stale_status_is_rejected_with_project_status_conflict(self):
        second = database.get_connection(self.path)
        self.addCleanup(second.close)
        with second:
            second.execute(
                "UPDATE projects SET status = ? WHERE id = ?",
                ("製作中", self.project_id),
            )
        with self.assertRaises(projects.ProjectStatusConflictError) as context:
            self.update_status("已完成", expected_status="待開始")
        self.assertIsInstance(context.exception, projects.ProjectConflictError)
        self.assertEqual(self.status(), "製作中")

    def test_update_or_commit_failure_rolls_back_and_closes(self):
        for stage in ("update", "commit"):
            with self.subTest(stage=stage):
                connection = database.get_connection(
                    self.path, require_existing=True,
                )
                self.addCleanup(connection.close)
                tracked = Mock(wraps=connection)
                if stage == "update":
                    connection.set_authorizer(
                        lambda action, *args: sqlite3.SQLITE_DENY
                        if action == sqlite3.SQLITE_UPDATE else sqlite3.SQLITE_OK
                    )
                else:
                    tracked.commit.side_effect = sqlite3.OperationalError(
                        "模擬提交失敗",
                    )
                with patch.object(
                    projects,
                    "get_connection",
                    return_value=tracked,
                ) as connect:
                    with self.assertRaises((sqlite3.DatabaseError, sqlite3.OperationalError)):
                        self.update_status(
                            "製作中",
                            expected_status="待開始",
                        )
                connect.assert_called_once_with(
                    self.path, require_existing=True,
                )
                tracked.execute.assert_any_call("BEGIN IMMEDIATE")
                tracked.rollback.assert_called_once_with()
                tracked.close.assert_called_once_with()
                self.assertEqual(self.status(), "待開始")

    def test_unexpected_update_rowcount_rolls_back(self):
        with self.connection:
            self.connection.execute(
                "CREATE TRIGGER skip_status_update "
                "BEFORE UPDATE OF status ON projects "
                "BEGIN SELECT RAISE(IGNORE); END"
            )
        with self.assertRaises(sqlite3.DatabaseError):
            self.update_status("製作中")
        self.assertEqual(self.status(), "待開始")

    def test_missing_database_is_not_created(self):
        missing = self.path.with_name("missing-status.db")
        with self.assertRaises(FileNotFoundError):
            projects.update_project_status(
                self.project_id,
                new_status="製作中",
                expected_status="待開始",
                database_path=missing,
            )
        self.assertFalse(missing.exists())

    def test_basic_edit_and_status_update_do_not_overwrite_each_other(self):
        original = projects.get_project(
            self.project_id, database_path=self.path,
        )
        projects.update_project_status(
            self.project_id,
            new_status="製作中",
            expected_status="待開始",
            database_path=self.path,
        )
        projects.update_project(
            self.project_id,
            client_name="新客戶",
            title="新案件",
            description="新內容",
            quote_amount=6000,
            deadline="2024-02-29",
            expected_values=original,
            database_path=self.path,
        )
        updated = projects.get_project(
            self.project_id, database_path=self.path,
        )
        self.assertEqual(updated["status"], "製作中")
        self.assertEqual(updated["client_name"], "新客戶")
        self.assertEqual(updated["title"], "新案件")
        self.assertEqual(updated["description"], "新內容")
        self.assertEqual(updated["quote_amount"], 6000)
        self.assertEqual(updated["deadline"], "2024-02-29")


if __name__ == "__main__":
    unittest.main()
