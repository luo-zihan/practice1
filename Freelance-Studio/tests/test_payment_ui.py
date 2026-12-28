import importlib
import os
from pathlib import Path
import sqlite3
import tempfile
import unittest
from contextlib import closing, ExitStack
from copy import deepcopy
from datetime import date, timedelta
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit
from urllib.request import url2pathname
from uuid import UUID, uuid4

import streamlit as st
from streamlit.testing.v1 import AppTest

from src import database, migrations, payments, projects


def _overview_app(database_path=None, synthetic_root=None, operator=None, operation_source=None):
    from src.payment_ui import render_payment_overview

    render_payment_overview(database_path, synthetic_root=synthetic_root,
                            operator=operator, operation_source=operation_source)


class PaymentOverviewTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name).resolve()
        self.path = self.root / "overview.sqlite"
        self.options = {"synthetic_root": self.root}
        self.file_modes = []
        real_connect = sqlite3.connect

        def guarded_connect(filename, *args, **kwargs):
            if filename != ":memory:":
                uri = urlsplit(filename) if kwargs.get("uri") else None
                path = url2pathname(uri.path) if uri else filename
                migrations._authorized_path(path, **self.options)
                self.file_modes.append(parse_qs(uri.query).get("mode") if uri else None)
            return real_connect(filename, *args, **kwargs)

        guard = patch.object(sqlite3, "connect", side_effect=guarded_connect)
        guard.start()
        self.addCleanup(guard.stop)
        migrations.create_v2(self.path, **self.options)

    def app(self, **overrides):
        config = {"database_path": str(self.path), "synthetic_root": str(self.root)}
        return self.run_app(AppTest.from_function(_overview_app, default_timeout=10, kwargs=config | overrides))

    def run_app(self, app, *, allow_write=False):
        self.file_modes.clear()
        app.run()
        self.assertEqual(len(app.exception), 0)
        allowed = (["ro"], ["rw"]) if allow_write else (["ro"],)
        self.assertTrue(all(mode in allowed for mode in self.file_modes), self.file_modes)
        return app

    def choose(self, app, project_id):
        app.selectbox(key="payment_overview_project").select(project_id)
        return self.run_app(app)

    def click(self, app, key):
        app.button(key=key).click()
        return self.run_app(app)

    def project(self, title, quote, *, path=None):
        return projects.create_project("合成客戶", title, "", quote, "2026-12-31", path or self.path)

    def write(self, api, **options):
        defaults = {
            "database_path": self.path, **self.options, "request_id": str(uuid4()),
            "operator": "驗收操作者", "operation_source": "概覽測試資料",
        }
        return api(**(defaults | options))

    def record(self, project, amount):
        return self.write(payments.record_payment, project_id=project, amount=amount,
                          payment_date="2026-01-01")

    def plan(self, project, terms, *, active=False):
        result = self.write(payments.create_payment_plan_draft, project_id=project, schedules=terms)
        if active:
            self.write(payments.activate_payment_plan, payment_plan_id=result["plan_id"])
        return result

    def change_fixture_plan_status(self, plan, status, operation):
        request = str(uuid4())
        with closing(database.get_connection(self.path)) as connection, connection:
            connection.execute("UPDATE payment_plans SET status=?, last_operation_id=? WHERE id=?",
                               (status, request, plan))
            connection.execute(
                """INSERT INTO operation_events
                   (request_id, operation_type, created_at, operation_source, payload_version,
                    canonical_payload, target_type, target_id, result_json)
                   VALUES (?, ?, taiwan_now(), '概覽測試資料', 1, '{}', 'plan', ?, '{}')""",
                (request, operation, plan),
            )

    @staticmethod
    def metrics(app):
        # 既有 E2E 共用此 helper，維持其財務口徑的斷言名稱。
        labels = {"已收到": "累計已收", "尚未收到": "一般未收"}
        return {labels.get(item.label, item.label): item.value for item in app.metric}

    @staticmethod
    def table(app, index=0):
        frame = app.table[index].value
        if "實收日期" in frame.columns:
            # 既有 E2E 共用此 helper，繼續核對相同的歷史金額及欄位。
            frame = frame.rename(columns={"實收日期": "收款日期", "已對應到付款期別": "已分配金額",
                                          "尚未對應到期別": "未分配金額"})
        return frame.to_dict(orient="records")

    def test_t01_to_t06_metrics_history_and_explicit_scoped_apis(self):
        project = self.project("一號案", 1000)
        plan = self.plan(project, [
            {"sequence_no": 1, "amount": 1000, "installment_type": "final",
             "condition_type": "none", "due_rule": "net_30"},
        ], active=True)
        payment = self.record(project, 600)
        self.write(payments.allocate_payment, payment_id=payment["payment_id"],
                   allocations=[{"schedule_id": plan["schedule_ids"][0], "amount": 250}])

        from src import payment_ui

        with ExitStack() as stack:
            names = ("list_projects", "get_project_payment_summary", "list_payment_history", "list_payment_schedules")
            spies = [stack.enter_context(patch.object(payment_ui, name, wraps=getattr(payment_ui, name)))
                     for name in names]
            app = self.app()
            self.assertIn(f"#{project}｜合成客戶｜一號案", app.selectbox[0].options)
            self.assertEqual(len(app.metric), 0)
            self.choose(app, project)
            for index, spy in enumerate(spies):
                self.assertTrue(spy.call_args_list)
                for call in spy.call_args_list:
                    self.assertEqual(call.kwargs["database_path"], self.path)
                    if index:
                        self.assertEqual(Path(call.kwargs["synthetic_root"]), self.root)
                        self.assertEqual(call.kwargs["project_id"], project)
        self.assertEqual(self.metrics(app), {
            "案件報價": "NT$ 1,000", "累計已收": "NT$ 600",
            "一般未收": "NT$ 400", "實收未分配": "NT$ 350",
        })
        self.assertEqual(self.table(app), [{
            "收款 ID": str(payment["payment_id"]), "收款日期": "2026-01-01",
            "實收金額": "NT$ 600", "已分配金額": "NT$ 250", "未分配金額": "NT$ 350",
            "請求識別": self.request_for_payment(payment["payment_id"]),
        }])
        history = app.table[0].value
        self.assertEqual(list(history.columns)[:3], ["實收日期", "實收金額", "收款 ID"])
        self.assertEqual((history.iloc[0]["已對應到付款期別"], history.iloc[0]["尚未對應到期別"]),
                         ("NT$ 250", "NT$ 350"))
        self.assertEqual(self.table(app, 1)[0]["期別剩餘"], "NT$ 750")

    def request_for_payment(self, payment):
        with closing(database.get_connection(self.path, read_only=True)) as connection:
            return connection.execute("SELECT request_id FROM payments WHERE id = ?", (payment,)).fetchone()[0]

    def test_t02_t08_t09_t10_pages_and_project_switch_do_not_leak_rows(self):
        first = self.project("多筆案", 1000)
        other = self.project("另一案", 2000)
        ids = [self.record(first, 1)["payment_id"] for _ in range(12)]
        other_id = self.record(other, 200)["payment_id"]
        app = self.choose(self.app(), first)
        page_one = [int(row["收款 ID"]) for row in self.table(app)]
        self.click(app, "payment_overview_next")
        page_two = [int(row["收款 ID"]) for row in self.table(app)]
        self.assertEqual(page_one + page_two, list(reversed(ids)))
        self.assertEqual(len(page_one), 10)
        self.assertEqual(len(page_two), 2)
        self.assertTrue(app.button(key="payment_overview_next").disabled)
        self.assertTrue(any("最後一頁" in item.value for item in app.caption))
        self.click(app, "payment_overview_previous")
        self.assertEqual([int(row["收款 ID"]) for row in self.table(app)], page_one)
        self.click(app, "payment_overview_next")
        self.choose(app, other)
        self.assertEqual([row["收款 ID"] for row in self.table(app)], [str(other_id)])
        self.assertEqual(self.metrics(app)["案件報價"], "NT$ 2,000")
        self.choose(app, first)
        self.assertEqual([int(row["收款 ID"]) for row in self.table(app)], page_one)

    def test_t07_legacy_receipt_has_clear_null_uuid_label(self):
        path = self.root / "legacy.sqlite"
        database.initialize_database(path)
        project = self.project("合成歷史案", 1000, path=path)
        with closing(database.get_connection(path)) as connection, connection:
            connection.execute("INSERT INTO payments VALUES (10, ?, 150, '2026-01-01')", (project,))
        migrations.migrate_v1_to_v2(path, **self.options)
        app = self.choose(self.app(database_path=str(path)), project)
        self.assertEqual((self.table(app)[0]["收款 ID"], self.table(app)[0]["請求識別"]), ("10", "歷史收款"))

    def test_t11_to_t14_groups_versions_and_shows_actual_conditions_without_overdue(self):
        project = self.project("多版本期別案", 1000)
        active = self.plan(project, [{
            "sequence_no": 2, "amount": 1000, "installment_type": "milestone",
            "condition_type": "milestone", "condition_description": "待交付", "due_rule": "custom_date",
            "custom_due_date": "2099-02-01",
        }], active=True)
        self.plan(project, [{"sequence_no": 1}])
        cancelled = self.plan(project, [{"sequence_no": 1, "amount": 1200}])
        self.change_fixture_plan_status(cancelled["plan_id"], "cancelled", "payment_plan_cancel")
        app = self.choose(self.app(), project)
        labels = [item.value for item in app.markdown if item.value.startswith("計畫版本")]
        self.assertEqual(labels, ["計畫版本 1｜已生效", "計畫版本 2｜草稿", "計畫版本 3｜已取消"])
        first, draft, cancelled = (self.table(app, i)[0] for i in range(3))
        self.assertEqual((first["期別順序"], first["一般應收"], first["條件確認"], first["到期日"]),
                         ("2", "列入", "里程碑｜待確認", "2099-02-01"))
        self.assertEqual((draft["一般應收"], draft["期別剩餘"], cancelled["一般應收"]),
                         ("不列入", "未設定", "不列入"))
        self.assertNotIn("逾期", str(first))
        self.change_fixture_plan_status(active["plan_id"], "frozen", "payment_plan_freeze")
        self.click(app, "payment_overview_refresh")
        self.assertIn("計畫版本 1｜已凍結", [item.value for item in app.markdown])
        self.assertEqual(self.table(app)[0]["一般應收"], "列入")

    def test_t15_cancelled_project_retains_history_and_zero_general_outstanding(self):
        project = self.project("取消案件", 1000)
        self.record(project, 350)
        self.plan(project, [{
            "sequence_no": 1, "amount": 1000, "installment_type": "final",
            "condition_type": "none", "due_rule": "net_7",
        }], active=True)
        projects.update_project_status(project, new_status="已取消", expected_status="待開始",
                                       database_path=self.path)
        app = self.choose(self.app(), project)
        self.assertEqual(self.metrics(app)["一般未收"], "NT$ 0")
        self.assertEqual(self.metrics(app)["累計已收"], "NT$ 350")
        self.assertEqual(self.table(app)[0]["實收金額"], "NT$ 350")
        self.assertEqual(self.table(app, 1)[0]["一般應收"], "不列入")

    def test_t16_no_projects_receipts_or_schedules_has_clear_empty_messages(self):
        initial = self.app()
        self.assertEqual([row.value for row in initial.info], ["目前沒有可選擇的案件。"])
        project = self.project("空案件", 1000)
        app = self.choose(self.app(), project)
        self.assertEqual(len(app.table), 0)
        self.assertEqual(self.metrics(app)["累計已收"], "NT$ 0")
        messages = [row.value for row in app.info]
        self.assertIn("目前沒有收款紀錄。", messages)
        self.assertTrue(any("沒有可顯示的付款期別" in message and "尚未建立付款計畫" in message
                            for message in messages))

    def test_t17_missing_file_wrong_schema_and_query_errors_are_sanitized(self):
        missing = self.root / "missing.sqlite"
        self.assertEqual(self.app(database_path=str(missing)).error[0].value, "找不到合成資料庫。")
        self.assertFalse(missing.exists())
        empty = self.root / "empty.sqlite"
        empty.touch()
        self.assertIn("需要已核准的合成 V2", self.app(database_path=str(empty)).error[0].value)
        self.assertEqual(empty.read_bytes(), b"")

        from src import payment_ui

        first = self.project("有收款案", 1000)
        self.record(first, 100)
        second = self.project("查詢失敗案", 2000)
        app = self.choose(self.app(), first)
        self.assertEqual(len(app.table), 1)
        with patch.object(payment_ui, "list_payment_schedules",
                          side_effect=sqlite3.OperationalError(r"C:\private\fixture.sqlite SQL detail")):
            self.choose(app, second)
        self.assertEqual(len(app.table), 0)
        self.assertEqual(len(app.metric), 0)
        self.assertEqual(app.error[0].value, "無法查詢所選案件的收款資料，請重新整理後再試。")
        with patch.object(payment_ui, "get_project_payment_summary", side_effect=projects.ProjectNotFoundError):
            self.run_app(app)
        self.assertIn("案件已不存在", app.warning[0].value)
        self.assertEqual(len(app.metric), 0)

    def test_t18_t21_t22_refresh_requeries_without_writes_or_migrations(self):
        from src import payment_ui

        project = self.project("重新整理案", 1000)
        app = self.choose(self.app(), project)
        self.record(project, 200)  # An external fixture update, not an AppTest action.
        before = self.path.read_bytes()
        with ExitStack() as stack:
            summary = stack.enter_context(patch.object(payment_ui, "get_project_payment_summary",
                                                       wraps=payment_ui.get_project_payment_summary))
            for module, names in (
                (payments, ("record_payment", "allocate_payment", "create_payment_plan_draft",
                            "activate_payment_plan", "confirm_payment_condition")),
                (database, ("initialize_database",)),
                (migrations, ("create_v2", "migrate_v1_to_v2")),
            ):
                for name in names:
                    stack.enter_context(patch.object(module, name, side_effect=AssertionError))
            self.click(app, "payment_overview_refresh")
            summary.assert_called_once()
        self.assertEqual(self.metrics(app)["累計已收"], "NT$ 200")
        self.assertEqual(self.path.read_bytes(), before)

    def test_t19_t20_invalid_or_absent_context_fails_before_any_sqlite_connection(self):
        with tempfile.TemporaryDirectory() as outside:
            other = Path(outside).resolve()
            alias = self.root / "redirect"
            if os.name == "nt":
                from _winapi import CreateJunction
                CreateJunction(str(other), str(alias))
            else:
                alias.symlink_to(other, target_is_directory=True)
            invalid = (database.DATABASE_PATH, Path("relative.sqlite"), other / "external.sqlite",
                       self.root / ".." / "escape.sqlite", alias / "redirected.sqlite")
            with patch.object(sqlite3, "connect") as connect:
                for path in invalid:
                    with self.subTest(path=path):
                        app = self.app(database_path=str(path))
                        self.assertIn("路徑未授權", app.error[0].value)
                        self.assertEqual(len(app.selectbox), 0)
                for config in ({"database_path": None}, {"synthetic_root": None}):
                    app = self.app(**config)
                    self.assertIn("尚未提供", app.warning[0].value)
                    self.assertEqual(len(app.metric), 0)
                connect.assert_not_called()

    def test_module_import_does_not_render_or_connect(self):
        from src import payment_ui

        with patch.object(st, "header") as header, patch.object(sqlite3, "connect") as connect:
            importlib.reload(payment_ui)
            header.assert_not_called()
            connect.assert_not_called()

    def receipt_app(self, project):
        return self.choose(self.app(operator="可信測試操作者", operation_source="可信測試入口"), project)

    @staticmethod
    def receipt_submit_button(app):
        return next((button for button in app.button if button.label == "送出收款"), None)

    def submit_receipt(self, app, amount, payment_day=date(2026, 1, 1), *, allow_write=True):
        app.text_input[0].set_value(amount)
        app.date_input[0].set_value(payment_day)
        self.receipt_submit_button(app).click()
        return self.run_app(app, allow_write=allow_write)

    def retry_receipt(self, app):
        app.button(key="payment_receipt_retry").click()
        return self.run_app(app, allow_write=True)

    def receipt_rows(self):
        with closing(database.get_connection(self.path, read_only=True)) as connection:
            return (
                connection.execute("SELECT id, project_id, amount, payment_date, request_id "
                                   "FROM payments ORDER BY id").fetchall(),
                connection.execute("SELECT request_id, operation_type, target_type, target_id "
                                   "FROM operation_events ORDER BY rowid").fetchall(),
                connection.execute("SELECT * FROM payment_allocations").fetchall(),
            )

    def test_quick_receipt_is_primary_and_uses_taiwan_default_without_a_plan(self):
        from src import payment_ui

        project = self.project("快速收款案", 1000)
        today = date(2026, 1, 2)
        with patch.object(payment_ui, "taiwan_now", return_value="2026-01-02 00:05:00"), \
                patch.object(payment_ui, "record_payment", wraps=payments.record_payment) as record, \
                patch.object(payment_ui, "allocate_payment", side_effect=AssertionError) as allocate:
            app = self.receipt_app(project)
            self.assertEqual([item.value for item in app.subheader[:5]], [
                "收款摘要", "記錄收款", "付款安排", "收款歷史", "付款期別",
            ])
            self.assertEqual([(item.label, item.value) for item in app.metric[:3]], [
                ("案件報價", "NT$ 1,000"), ("已收到", "NT$ 0"), ("尚未收到", "NT$ 1,000"),
            ])
            self.assertEqual(app.date_input[0].value, today)
            self.assertEqual(app.date_input[0].proto.format, "YYYY-MM-DD")
            submit = self.receipt_submit_button(app)
            self.assertEqual(submit.proto.type, "primary")
            record.assert_not_called()
            app.text_input[0].set_value("125")
            submit.click()
            self.run_app(app, allow_write=True)

        record.assert_called_once()
        allocate.assert_not_called()
        self.assertEqual(record.call_args.kwargs["payment_date"], "2026-01-02")
        self.assertEqual(app.success[0].value, "收款已保存，收款 ID：1｜NT$ 125｜2026-01-02")
        self.assertEqual([(item.label, item.value) for item in app.metric[1:3]],
                         [("已收到", "NT$ 125"), ("尚未收到", "NT$ 875")])
        self.assertEqual(self.table(app)[0]["實收金額"], "NT$ 125")
        self.assertEqual(tuple(map(len, self.receipt_rows())), (1, 1, 0))
        self.assertEqual(payments.list_payment_schedules(self.path, project_id=project, **self.options), [])

    def test_receipt_t01_t02_t05_t06_t07_t09_t10_t11_exact_int_and_single_commit(self):
        from src import payment_ui

        project = self.project("精確金額案", 2**63 - 1)
        app = self.receipt_app(project)
        self.assertIsNotNone(self.receipt_submit_button(app))
        self.assertTrue(any("精確金額案" in item.value for item in app.markdown))
        self.assertTrue(any(item.value == f"目前可收金額：NT$ {2**63 - 1:,}" for item in app.caption))
        amount = 2**53 + 1
        with patch.object(payment_ui, "record_payment", wraps=payments.record_payment) as record, \
             patch.object(database, "initialize_database", side_effect=AssertionError), \
             patch.object(migrations, "migrate_v1_to_v2", side_effect=AssertionError):
            self.submit_receipt(app, str(amount))
            self.assertEqual(self.file_modes.count(["rw"]), 1)
            record.assert_called_once()
            call = record.call_args
            self.assertEqual(call.args, (self.path,))
            self.assertEqual(Path(call.kwargs["synthetic_root"]), self.root)
            self.assertIs(type(call.kwargs["amount"]), int)
            self.assertEqual(call.kwargs["amount"], amount)
            self.assertEqual(call.kwargs["operator"], "可信測試操作者")
            self.assertEqual(call.kwargs["operation_source"], "可信測試入口")
            request = call.kwargs["request_id"]
            self.assertEqual(UUID(request).version, 4)
            self.assertIsNone(self.receipt_submit_button(app))
            self.run_app(app)
            self.click(app, "payment_overview_refresh")
            record.assert_called_once()
        self.assertEqual(self.metrics(app), {
            "案件報價": f"NT$ {2**63 - 1:,}", "累計已收": f"NT$ {amount:,}",
            "一般未收": f"NT$ {2**63 - 1 - amount:,}", "實收未分配": f"NT$ {amount:,}",
        })
        receipts, events, allocations = self.receipt_rows()
        self.assertEqual(receipts, [(1, project, amount, "2026-01-01", request)])
        self.assertEqual(events, [(request, "payment_create", "payment", 1)])
        self.assertEqual(allocations, [])
        self.assertIn("收款 ID：1", app.success[0].value)
        self.assertEqual(self.table(app)[0]["實收金額"], f"NT$ {amount:,}")

    def test_receipt_t03_t04_invalid_amounts_and_future_date_never_create_receipts(self):
        from src import payment_ui

        app = self.receipt_app(self.project("輸入驗證案", 1000))
        with patch.object(payment_ui, "record_payment", wraps=payments.record_payment) as record:
            for text in ("", "0", "-1", "1.5", "1e2", "一百", "１２", str(2**63)):
                with self.subTest(text=text):
                    self.submit_receipt(app, text, allow_write=False)
                    self.assertTrue(any("整數" in item.value for item in app.error))
            tomorrow = date.fromisoformat(database.taiwan_now()[:10]) + timedelta(days=1)
            # The API validates the Taiwan date inside BEGIN IMMEDIATE; it must
            # reject the value without leaving a payment or operation event.
            self.submit_receipt(app, "10", payment_day=tomorrow)
            self.assertEqual(self.file_modes.count(["rw"]), 1)
            self.assertTrue(any("臺灣當日" in item.value for item in app.error))
            record.assert_called_once()
        self.assertEqual(self.receipt_rows(), ([], [], []))

    def test_receipt_t08_success_returns_history_to_first_page(self):
        project = self.project("多筆收款案", 1000)
        ids = [self.record(project, 1)["payment_id"] for _ in range(11)]
        app = self.receipt_app(project)
        self.click(app, "payment_overview_next")
        self.assertEqual([row["收款 ID"] for row in self.table(app)], [str(ids[0])])
        self.submit_receipt(app, "20")
        self.assertEqual(self.table(app)[0]["收款 ID"], str(ids[-1] + 1))
        self.assertTrue(app.button(key="payment_overview_previous").disabled)
        self.assertTrue(any("第 1 頁" in item.value for item in app.caption))

    def test_receipt_t12_t13_t16_actual_commit_then_lost_result_replays_same_uuid(self):
        from src import payment_ui

        app = self.receipt_app(self.project("回傳中斷案", 1000))
        calls = []

        def commit_then_interrupt(*args, **kwargs):
            calls.append(kwargs.copy())
            result = payments.record_payment(*args, **kwargs)
            if len(calls) == 1:
                raise TimeoutError("simulated response loss after actual SQLite commit")
            return result

        with patch.object(payment_ui, "record_payment", side_effect=commit_then_interrupt):
            self.assertEqual(len(app.success), 0)
            self.submit_receipt(app, "120")
            self.assertEqual(len(app.success), 0)
            self.assertEqual(len(app.error), 0)
            self.assertTrue(any("目前無法確認這筆收款是否已保存。" in item.value
                                and "請勿另建相同收款" in item.value for item in app.warning))
            intent = deepcopy(app.session_state["payment_receipt_intent"])
            self.assertEqual(intent["status"], "unknown")
            self.assertEqual(intent["source"], str(self.path))
            self.assertEqual(intent["payload"], {
                key: value for key, value in calls[0].items() if key not in ("request_id", "synthetic_root")
            })
            self.assertEqual(intent["request_id"], calls[0]["request_id"])
            self.assertIsNone(self.receipt_submit_button(app))
            committed = self.receipt_rows()
            self.assertEqual(tuple(map(len, committed)), (1, 1, 0))
            self.assertEqual(committed[0][0][-1], calls[0]["request_id"])
            self.assertEqual(committed[1], [(calls[0]["request_id"], "payment_create", "payment", 1)])
            self.run_app(app)
            self.assertEqual(len(calls), 1)
            self.assertEqual(app.session_state["payment_receipt_intent"], intent)
            self.retry_receipt(app)
        self.assertEqual(len(calls), 2)
        self.assertEqual(calls[0], calls[1])
        self.assertEqual(self.receipt_rows(), committed)
        self.assertIn("收款 ID：1", app.success[0].value)
        self.assertEqual(self.metrics(app)["累計已收"], "NT$ 120")

    def test_receipt_t14_real_uuid_conflict_locks_intent_and_preserves_evidence(self):
        from src import payment_ui

        project = self.project("衝突案", 1000)
        existing = self.record(project, 100)
        request = self.request_for_payment(existing["payment_id"])
        app = self.receipt_app(project)
        before = self.receipt_rows()
        with patch.object(payment_ui, "uuid4", return_value=UUID(request)) as generator:
            self.submit_receipt(app, "120")
            generator.assert_called_once()
        self.assertTrue(any(item.value == "此請求識別已對應不同內容，請停止重送並核對原紀錄。"
                            for item in app.warning))
        self.assertTrue(any(request in item.value for item in app.caption))
        self.assertEqual(app.session_state["payment_receipt_intent"]["request_id"], request)
        self.assertIsNone(self.receipt_submit_button(app))
        self.assertNotIn("payment_receipt_retry", [button.key for button in app.button])
        self.assertEqual(self.receipt_rows(), before)

    def test_receipt_t15_t19_rejected_limit_then_edited_content_gets_new_request(self):
        from src import payment_ui

        app = self.receipt_app(self.project("可收上限案", 100))
        with patch.object(payment_ui, "record_payment", wraps=payments.record_payment) as record:
            self.submit_receipt(app, "101")
            self.assertTrue(any(item.value == "這筆收款未保存。金額超過案件目前可收金額。"
                                for item in app.error))
            self.assertEqual(self.receipt_rows(), ([], [], []))
            self.submit_receipt(app, "99")
            self.assertNotEqual(record.call_args_list[0].kwargs["request_id"],
                                record.call_args_list[1].kwargs["request_id"])
            with patch.object(payment_ui, "taiwan_now", return_value="2026-01-02 00:05:00"):
                self.click(app, "payment_receipt_new")
                self.assertEqual(app.text_input[0].value, "")
                self.assertEqual(app.date_input[0].value, date(2026, 1, 2))
                self.assertNotIn("payment_receipt_intent", app.session_state)
            self.submit_receipt(app, "1", payment_day=date(2026, 1, 2))
            self.assertEqual(len({call.kwargs["request_id"] for call in record.call_args_list}), 3)
        self.assertEqual(self.metrics(app)["一般未收"], "NT$ 0")
        self.assertEqual(tuple(map(len, self.receipt_rows())), (2, 2, 0))

    def test_receipt_t17_success_stays_visible_when_overview_reload_fails(self):
        from src import payment_ui

        app = self.receipt_app(self.project("查詢暫停案", 1000))
        stored = []

        def record_then_flag(*args, **kwargs):
            result = payments.record_payment(*args, **kwargs)
            stored.append(result)
            return result

        def fail_after_record(**kwargs):
            if stored:
                raise sqlite3.OperationalError(r"C:\private\fixture.sqlite")
            return payments.get_project_payment_summary(**kwargs)

        with patch.object(payment_ui, "record_payment", side_effect=record_then_flag) as record:
            with patch.object(payment_ui, "get_project_payment_summary", side_effect=fail_after_record):
                self.submit_receipt(app, "40")
                self.assertIn("收款已保存", app.success[0].value)
                self.assertEqual(app.error[0].value, "收款已保存，但重新查詢失敗。請重新整理收款資料。")
                self.assertIsNone(self.receipt_submit_button(app))
                self.assertNotIn("payment_receipt_new", [button.key for button in app.button])
                self.assertNotIn("payment_receipt_retry", [button.key for button in app.button])
                self.run_app(app)
                self.click(app, "payment_overview_refresh")
            self.click(app, "payment_overview_refresh")
            record.assert_called_once()
        self.assertIn("收款 ID：1", app.success[0].value)
        self.assertEqual(self.metrics(app)["累計已收"], "NT$ 40")
        self.assertEqual(tuple(map(len, self.receipt_rows())), (1, 1, 0))

    def test_receipt_attention_survives_query_failure_and_reopened_page_guides_review(self):
        from src import payment_ui

        project = self.project("重新開啟核對案", 1000)
        app = self.receipt_app(project)

        with patch.object(payment_ui, "record_payment", side_effect=ValueError("unexpected result")) as record:
            self.submit_receipt(app, "55", allow_write=False)
            intent = deepcopy(app.session_state["payment_receipt_intent"])
            self.assertEqual(intent["status"], "unknown")
            with patch.object(payment_ui, "get_project_payment_summary", side_effect=sqlite3.OperationalError):
                self.click(app, "payment_overview_refresh")
                self.assertTrue(any("目前無法確認這筆收款是否已保存。" in item.value for item in app.warning))
                self.assertFalse(any("未保存" in item.value for item in app.error))
                self.assertIsNone(self.receipt_submit_button(app))
            self.click(app, "payment_overview_refresh")
            self.assertEqual(app.button(key="payment_receipt_retry").label, "使用原請求重試")
            self.assertEqual(app.session_state["payment_receipt_intent"], intent)

            reopened = self.receipt_app(project)
            self.assertNotIn("payment_receipt_intent", reopened.session_state)
            self.assertTrue(any("請先查看收款紀錄並人工核對" in item.value for item in reopened.caption))
            record.assert_called_once()
        self.assertEqual(self.receipt_rows(), ([], [], []))

    def test_receipt_t18_t20_cancelled_or_missing_trusted_identity_has_no_submit(self):
        from src import payment_ui

        project = self.project("取消案", 1000)
        other = self.project("唯讀案", 1000)
        projects.update_project_status(project, new_status="已取消", expected_status="待開始",
                                       database_path=self.path)
        with patch.object(payment_ui, "record_payment", side_effect=AssertionError) as record:
            cancelled = self.receipt_app(project)
            self.assertIsNone(self.receipt_submit_button(cancelled))
            self.assertTrue(any("已取消，無法登錄" in item.value for item in cancelled.info))
            readonly = self.choose(self.app(operator="只有操作者"), other)
            readonly.session_state["operation_source"] = "非可信的 Session State"
            readonly.query_params["operator"] = "非可信的 URL"
            self.run_app(readonly)
            self.assertIsNone(self.receipt_submit_button(readonly))
            self.assertTrue(any("提交已停用" in item.value for item in readonly.info))
            record.assert_not_called()
        self.assertEqual(self.receipt_rows(), ([], [], []))

    def test_receipt_missing_case_at_submit_never_creates_rows(self):
        from src import payment_ui

        project = self.project("送出時已失效案", 1000)
        app = self.receipt_app(project)

        def remove_case_before_record(path, **kwargs):
            with closing(database.get_connection(path, require_existing=True)) as connection, connection:
                connection.execute("DELETE FROM projects WHERE id = ?", (project,))
            return payments.record_payment(path, **kwargs)

        with patch.object(payment_ui, "record_payment", side_effect=remove_case_before_record):
            self.submit_receipt(app, "20")
        self.assertEqual(app.session_state["payment_receipt_intent"]["status"], "rejected")
        self.assertTrue(any("案件已不存在" in item.value for item in app.warning))
        self.assertEqual(self.receipt_rows(), ([], [], []))

    def test_receipt_t12_t16_t21_busy_retry_stays_in_original_case_and_preserves_request(self):
        from src import payment_ui

        first = self.project("原案件", 1000)
        other = self.project("另一案件", 1000)
        app = self.receipt_app(first)
        calls = []

        def busy_once(*args, **kwargs):
            calls.append(kwargs.copy())
            if len(calls) == 1:
                raise sqlite3.OperationalError(r"C:\private\db.sqlite: database is locked")
            return payments.record_payment(*args, **kwargs)

        with patch.object(payment_ui, "record_payment", side_effect=busy_once):
            self.submit_receipt(app, "80")
            self.assertTrue(any("暫時忙碌" in item.value for item in app.warning))
            self.assertFalse(any("private" in item.value for item in app.warning))
            self.assertEqual(self.receipt_rows(), ([], [], []))
            self.choose(app, other)
            self.assertIsNone(self.receipt_submit_button(app))
            self.assertNotIn("payment_receipt_retry", [button.key for button in app.button])
            self.assertEqual(len(calls), 1)
            self.choose(app, first)
            self.retry_receipt(app)
            self.assertEqual(calls[0], calls[1])
            self.choose(app, other)
            self.submit_receipt(app, "60")
        self.assertEqual((calls[0]["project_id"], calls[2]["project_id"]), (first, other))
        self.assertNotEqual(calls[0]["request_id"], calls[2]["request_id"])
        self.assertEqual(tuple(map(len, self.receipt_rows())), (2, 2, 0))

    def test_receipt_t22_t23_t24_trusted_identity_cannot_override_path_guards(self):
        from src import payment_ui

        with tempfile.TemporaryDirectory() as outside:
            outside = Path(outside).resolve()
            alias = self.root / "redirect"
            if os.name == "nt":
                from _winapi import CreateJunction
                CreateJunction(str(outside), str(alias))
            else:
                alias.symlink_to(outside, target_is_directory=True)
            with patch.object(sqlite3, "connect") as connect, \
                 patch.object(payment_ui, "record_payment", side_effect=AssertionError) as record, \
                 patch.object(database, "initialize_database", side_effect=AssertionError), \
                 patch.object(migrations, "migrate_v1_to_v2", side_effect=AssertionError):
                for path in (database.DATABASE_PATH, Path("relative.sqlite"), outside / "outside.sqlite",
                             alias / "link.sqlite", self.root / ".." / "escape.sqlite", None):
                    with self.subTest(path=path):
                        app = self.app(database_path=str(path) if path is not None else None,
                                       operator="可信測試操作者", operation_source="可信測試入口")
                        self.assertIsNone(self.receipt_submit_button(app))
                connect.assert_not_called()
                record.assert_not_called()

    @staticmethod
    def draft_widget_key(app, row, field):
        project = app.selectbox(key="payment_overview_project").value
        revision = app.session_state["payment_plan_draft_editor"]["revision"]
        return f"payment_plan_{project}_{revision}_{row}_{field}"

    def draft_text(self, app, row, field, value):
        app.text_input(key=self.draft_widget_key(app, row, field)).set_value(value)

    def draft_option(self, app, row, field, value):
        app.selectbox(key=self.draft_widget_key(app, row, field)).select(value)

    def submit_draft(self, app, *, allow_write=True):
        app.button(key="payment_plan_submit").click()
        return self.run_app(app, allow_write=allow_write)

    def draft_rows(self):
        with closing(database.get_connection(self.path, read_only=True)) as connection:
            return tuple(connection.execute(query).fetchall() for query in (
                """SELECT id, project_id, version, status, activated_at, activation_request_id,
                          created_request_id, last_operation_id FROM payment_plans ORDER BY id""",
                """SELECT id, project_id, plan_id, sequence_no, amount, installment_type,
                          condition_type, condition_description, due_rule, custom_due_date, last_operation_id
                   FROM payment_schedules ORDER BY id""",
                """SELECT request_id, operation_type, target_type, target_id, operation_source
                   FROM operation_events ORDER BY rowid""",
                "SELECT * FROM payments ORDER BY id",
                "SELECT * FROM payment_allocations ORDER BY id",
                "SELECT * FROM payment_condition_confirmations ORDER BY id",
            ))

    def test_plan_t01_t02_t03_t08_to_t15_multi_period_draft_and_sqlite_audit(self):
        from src import payment_ui

        project = self.project("多期草稿案", 1000)
        app = self.receipt_app(project)
        self.assertTrue(any(item.value == "付款安排" for item in app.subheader))
        self.assertEqual(app.button(key="payment_plan_submit").label, "儲存付款安排草稿")
        self.assertTrue(any("案件當前報價：NT$ 1,000" in item.value for item in app.caption))
        self.assertTrue(app.button(key="payment_plan_remove").disabled)
        self.draft_text(app, 0, "amount", "400")
        self.click(app, "payment_plan_add")
        self.draft_text(app, 1, "amount", "999")
        self.click(app, "payment_plan_remove")
        self.assertTrue(app.button(key="payment_plan_remove").disabled)
        self.assertEqual(app.text_input(key=self.draft_widget_key(app, 0, "amount")).value, "400")
        self.click(app, "payment_plan_add")
        self.assertEqual(app.text_input(key=self.draft_widget_key(app, 1, "amount")).value, "")
        self.draft_text(app, 1, "amount", "600")
        self.draft_option(app, 0, "type", "deposit")
        self.draft_option(app, 1, "type", "milestone")
        self.draft_option(app, 1, "condition", "milestone")
        self.draft_text(app, 1, "description", "交付確認")
        self.draft_option(app, 1, "rule", "custom_date")
        self.run_app(app)
        self.draft_text(app, 1, "due", "2028-02-29")
        self.run_app(app)
        self.assertTrue(any("已填期別合計：NT$ 1,000｜金額完整" in item.value for item in app.caption))
        self.assertTrue(any("與報價差額（報價－已填）：NT$ 0" in item.value for item in app.caption))
        self.assertEqual(self.draft_rows(), ([], [], [], [], [], []))

        with patch.object(payment_ui, "create_payment_plan_draft", wraps=payments.create_payment_plan_draft) as create:
            self.submit_draft(app)
            self.assertEqual(self.file_modes.count(["rw"]), 1)
            self.run_app(app)
            create.assert_called_once()
            call = create.call_args
        self.assertEqual(call.args, (self.path,))
        self.assertEqual(Path(call.kwargs["synthetic_root"]), self.root)
        request = call.kwargs["request_id"]
        self.assertEqual(UUID(request).version, 4)
        self.assertEqual(call.kwargs["project_id"], project)
        self.assertEqual(call.kwargs["operator"], "可信測試操作者")
        self.assertEqual(call.kwargs["operation_source"], "可信測試入口")
        self.assertEqual(call.kwargs["schedules"], [
            {"sequence_no": 1, "amount": 400, "installment_type": "deposit",
             "condition_type": None, "condition_description": None, "due_rule": None,
             "custom_due_date": None},
            {"sequence_no": 2, "amount": 600, "installment_type": "milestone",
             "condition_type": "milestone", "condition_description": "交付確認",
             "due_rule": "custom_date", "custom_due_date": "2028-02-29"},
        ])
        self.assertTrue(all(type(row["amount"]) is int for row in call.kwargs["schedules"]))
        self.assertEqual(self.draft_rows(), (
            [(1, project, 1, "draft", None, None, request, request)],
            [(1, project, 1, 1, 400, "deposit", None, None, None, None, request),
             (2, project, 1, 2, 600, "milestone", "milestone", "交付確認",
              "custom_date", "2028-02-29", request)],
            [(request, "payment_plan_create", "plan", 1, "可信測試入口")], [], [], [],
        ))
        self.assertTrue(any("計畫 ID：1｜版本 1｜草稿" in item.value for item in app.success))
        self.assertTrue(any("期別 ID：1、2" in item.value for item in app.caption))
        self.assertEqual([row["原定金額"] for row in self.table(app)], ["NT$ 400", "NT$ 600"])
        self.assertTrue(all(row["一般應收"] == "不列入" for row in self.table(app)))
        result = app.session_state["payment_plan_draft_intent"]["result"]
        self.assertEqual((result["schedule_total"], result["matches_quote"]), (1000, True))

    def test_plan_t04_t05_invalid_sequence_amount_and_date_stop_before_api(self):
        from src import payment_ui

        app = self.receipt_app(self.project("草稿欄位檢核案", 1000))
        self.click(app, "payment_plan_add")
        with patch.object(payment_ui, "create_payment_plan_draft", side_effect=AssertionError) as create:
            self.draft_text(app, 1, "sequence", "01")
            self.submit_draft(app, allow_write=False)
            self.assertTrue(any("序號不得重複" in item.value for item in app.error))
            self.draft_text(app, 1, "sequence", "2")
            for amount in ("0", "-1", "1.5", "1e3", "１２", str(2**63)):
                with self.subTest(amount=amount):
                    self.draft_text(app, 0, "amount", amount)
                    self.submit_draft(app, allow_write=False)
                    self.assertTrue(any("期別金額須為有效" in item.value for item in app.error))
            self.draft_text(app, 0, "amount", "20")
            self.draft_option(app, 0, "rule", "custom_date")
            self.run_app(app)
            self.draft_text(app, 0, "due", "2027-02-29")
            self.submit_draft(app, allow_write=False)
            self.assertTrue(any("有效的 YYYY-MM-DD" in item.value for item in app.error))
            create.assert_not_called()
        self.assertEqual(self.draft_rows(), ([], [], [], [], [], []))

    def test_plan_t06_t07_t09_nullable_and_unequal_totals_are_saved_without_balancing(self):
        project = self.project("金額比對案", 1000)
        app = self.receipt_app(project)
        self.click(app, "payment_plan_add")
        self.draft_text(app, 0, "amount", "300")
        self.run_app(app)
        self.assertTrue(any("已填期別合計：NT$ 300｜金額未填齊" in item.value for item in app.caption))
        self.submit_draft(app)
        result = app.session_state["payment_plan_draft_intent"]["result"]
        self.assertEqual((result["schedule_total"], result["matches_quote"]), (None, None))
        self.assertNotIn("payment_activation_followup", [button.key for button in app.button])
        self.assertTrue(any("草稿金額尚未填齊" in item.value for item in app.info))
        for amount, difference in ((900, "NT$ 100"), (1200, "NT$ -200")):
            with self.subTest(amount=amount):
                self.click(app, "payment_plan_new")
                self.draft_text(app, 0, "amount", str(amount))
                self.run_app(app)
                self.assertTrue(any(f"與報價差額（報價－已填）：{difference}" in item.value
                                    for item in app.caption))
                self.assertTrue(any("尚不符合啟用金額要求" in item.value for item in app.warning))
                self.submit_draft(app)
                result = app.session_state["payment_plan_draft_intent"]["result"]
                self.assertEqual((result["schedule_total"], result["matches_quote"]), (amount, False))
                self.assertNotIn("payment_activation_followup", [button.key for button in app.button])
        plans, terms, events, receipts, allocations, confirmations = self.draft_rows()
        self.assertEqual([row[3] for row in plans], ["draft"] * 3)
        self.assertEqual([row[4] for row in terms], [300, None, 900, 1200])
        self.assertEqual(len(events), 3)
        self.assertEqual((receipts, allocations, confirmations), ([], [], []))

    def test_plan_t16_t18_to_t20_committed_draft_retries_with_same_uuid(self):
        from src import payment_ui

        app = self.receipt_app(self.project("草稿回傳中斷案", 1000))
        calls = []

        def commit_then_interrupt(*args, **kwargs):
            calls.append(deepcopy(kwargs))
            result = payments.create_payment_plan_draft(*args, **kwargs)
            if len(calls) == 1:
                raise TimeoutError("simulated loss of response after actual SQLite commit")
            return result

        with patch.object(payment_ui, "create_payment_plan_draft", side_effect=commit_then_interrupt):
            self.click(app, "payment_plan_add")
            self.draft_text(app, 0, "amount", "400")
            self.draft_text(app, 1, "amount", "600")
            self.submit_draft(app)
            self.assertTrue(any("未能確認草稿是否已保存" in item.value for item in app.warning))
            self.assertNotIn("payment_plan_submit", [button.key for button in app.button])
            self.assertNotIn("payment_activation_followup", [button.key for button in app.button])
            self.assertNotIn("payment_activation_plan", [select.key for select in app.selectbox])
            before_retry = self.draft_rows()
            self.assertEqual(tuple(map(len, before_retry)), (1, 2, 1, 0, 0, 0))
            self.assertEqual(before_retry[0][0][6], calls[0]["request_id"])
            self.assertEqual(before_retry[2][0][:4], (calls[0]["request_id"], "payment_plan_create", "plan", 1))
            self.click(app, "payment_overview_refresh")
            self.assertEqual(len(calls), 1)
            app.button(key="payment_plan_retry").click()
            self.run_app(app, allow_write=True)
            self.run_app(app)
        self.assertEqual(calls[0], calls[1])
        self.assertEqual(len(calls), 2)
        self.assertEqual(self.draft_rows(), before_retry)
        self.assertTrue(any("付款計畫草稿已保存" in item.value for item in app.success))

    def test_plan_t17_actual_uuid_collision_keeps_original_request_and_data(self):
        from src import payment_ui

        project = self.project("草稿 UUID 衝突案", 1000)
        original = self.plan(project, [{"sequence_no": 1, "amount": 500}])
        before = self.draft_rows()
        request = before[0][0][6]
        app = self.receipt_app(project)
        with patch.object(payment_ui, "uuid4", return_value=UUID(request)) as generate:
            self.draft_text(app, 0, "amount", "100")
            self.submit_draft(app)
            generate.assert_called_once()
        self.assertTrue(any("已對應不同內容" in item.value for item in app.warning))
        self.assertTrue(any(request in item.value for item in app.caption))
        self.assertNotIn("payment_plan_retry", [button.key for button in app.button])
        self.assertEqual(app.session_state["payment_plan_draft_intent"]["request_id"], request)
        self.assertEqual(before[0][0][0], original["plan_id"])
        self.assertEqual(self.draft_rows(), before)

    def test_plan_t21_receipt_and_draft_intents_do_not_override_each_other(self):
        app = self.receipt_app(self.project("獨立意圖案", 1000))
        self.submit_receipt(app, "70")
        receipt = deepcopy(app.session_state["payment_receipt_intent"])
        self.draft_text(app, 0, "amount", "1000")
        self.submit_draft(app)
        draft = deepcopy(app.session_state["payment_plan_draft_intent"])
        self.assertEqual(app.session_state["payment_receipt_intent"], receipt)
        self.assertNotEqual(receipt["request_id"], draft["request_id"])
        self.click(app, "payment_receipt_new")
        self.assertEqual(app.session_state["payment_plan_draft_intent"], draft)
        self.assertEqual(tuple(map(len, self.draft_rows())), (1, 1, 2, 1, 0, 0))

    def test_plan_t22_busy_retry_stays_bound_to_original_case(self):
        from src import payment_ui

        first = self.project("原草稿案件", 1000)
        other = self.project("另一草稿案件", 900)
        app = self.receipt_app(first)
        calls = []

        def busy_once(*args, **kwargs):
            calls.append(deepcopy(kwargs))
            if len(calls) == 1:
                raise sqlite3.OperationalError(r"C:\private\db.sqlite: database is locked")
            return payments.create_payment_plan_draft(*args, **kwargs)

        with patch.object(payment_ui, "create_payment_plan_draft", side_effect=busy_once):
            self.draft_text(app, 0, "amount", "100")
            self.submit_draft(app, allow_write=False)
            self.assertTrue(any("暫時忙碌" in item.value for item in app.warning))
            self.assertFalse(any("private" in item.value for item in app.warning))
            self.choose(app, other)
            self.assertNotIn("payment_plan_submit", [button.key for button in app.button])
            self.assertNotIn("payment_plan_retry", [button.key for button in app.button])
            self.assertEqual(len(calls), 1)
            self.choose(app, first)
            app.button(key="payment_plan_retry").click()
            self.run_app(app, allow_write=True)
            self.assertEqual(calls[0], calls[1])
            self.choose(app, other)
            self.draft_text(app, 0, "amount", "900")
            self.submit_draft(app)
        self.assertEqual([entry["project_id"] for entry in calls], [first, first, other])
        self.assertNotEqual(calls[0]["request_id"], calls[2]["request_id"])
        self.assertEqual(tuple(map(len, self.draft_rows())), (2, 2, 2, 0, 0, 0))

    def test_plan_t23_t24_cancelled_and_missing_identity_disable_draft_submit(self):
        from src import payment_ui

        first = self.project("取消草稿案", 1000)
        other = self.project("可讀案", 1000)
        projects.update_project_status(first, new_status="已取消", expected_status="待開始",
                                       database_path=self.path)
        with patch.object(payment_ui, "create_payment_plan_draft", side_effect=AssertionError) as create:
            cancelled = self.receipt_app(first)
            self.assertNotIn("payment_plan_submit", [button.key for button in cancelled.button])
            self.assertTrue(any("已取消，無法建立付款計畫草稿" in item.value for item in cancelled.info))
            readonly = self.choose(self.app(operator="只有操作者"), other)
            self.assertNotIn("payment_plan_submit", [button.key for button in readonly.button])
            self.assertTrue(any("草稿提交已停用" in item.value for item in readonly.info))
            create.assert_not_called()
        self.assertEqual(self.draft_rows(), ([], [], [], [], [], []))

    def test_plan_t25_t26_t27_path_guard_and_no_initialization_or_migration(self):
        from src import payment_ui

        with tempfile.TemporaryDirectory() as outside:
            outside = Path(outside).resolve()
            alias = self.root / "draft-alias"
            if os.name == "nt":
                from _winapi import CreateJunction
                CreateJunction(str(outside), str(alias))
            else:
                alias.symlink_to(outside, target_is_directory=True)
            with patch.object(sqlite3, "connect") as connect, \
                 patch.object(payment_ui, "create_payment_plan_draft", side_effect=AssertionError) as create:
                for path in (database.DATABASE_PATH, Path("relative.sqlite"), outside / "outside.sqlite",
                             alias / "redirect.sqlite", self.root / ".." / "escape.sqlite"):
                    with self.subTest(path=path):
                        app = self.app(database_path=str(path), operator="可信測試操作者",
                                       operation_source="可信測試入口")
                        self.assertNotIn("payment_plan_submit", [button.key for button in app.button])
                connect.assert_not_called()
                create.assert_not_called()
        app = self.receipt_app(self.project("合法草稿案", 1000))
        with patch.object(database, "initialize_database", side_effect=AssertionError) as initialize, \
             patch.object(migrations, "migrate_v1_to_v2", side_effect=AssertionError) as migrate, \
             patch.object(payments, "activate_payment_plan", side_effect=AssertionError) as activate:
            self.submit_draft(app)
            initialize.assert_not_called()
            migrate.assert_not_called()
            activate.assert_not_called()
        self.assertEqual(tuple(map(len, self.draft_rows())), (1, 1, 1, 0, 0, 0))

    def test_plan_saved_result_survives_reload_failure_without_resubmission(self):
        from src import payment_ui

        app = self.receipt_app(self.project("草稿刷新失敗案", 1000))
        stored = []

        def store(*args, **kwargs):
            result = payments.create_payment_plan_draft(*args, **kwargs)
            stored.append(result)
            return result

        def fail_after_save(**kwargs):
            if stored:
                raise sqlite3.OperationalError(r"C:\private\draft.sqlite")
            return payments.list_payment_schedules(**kwargs)

        with patch.object(payment_ui, "create_payment_plan_draft", side_effect=store) as create, \
             patch.object(payment_ui, "list_payment_schedules", side_effect=fail_after_save):
            self.submit_draft(app)
            self.assertTrue(any("付款計畫草稿已保存" in item.value for item in app.success))
            self.assertEqual(app.error[0].value, "付款計畫草稿已保存，但重新查詢失敗。請重新整理收款資料。")
            self.run_app(app)
            create.assert_called_once()
        self.click(app, "payment_overview_refresh")
        self.assertEqual(self.table(app)[0]["一般應收"], "不列入")
        self.assertEqual(tuple(map(len, self.draft_rows())), (1, 1, 1, 0, 0, 0))

    def activation_draft(self, project, amounts=(400, 600)):
        return self.plan(project, [
            {"sequence_no": ordinal, "amount": amount, "installment_type": "final",
             "condition_type": "none", "due_rule": "custom_date", "custom_due_date": "2026-12-31"}
            for ordinal, amount in enumerate(amounts, 1)
        ])

    def choose_activation(self, app, plan):
        app.selectbox(key="payment_activation_plan").select(plan["plan_id"])
        return self.run_app(app)

    def submit_activation(self, app, key="payment_activation_submit", *, allow_write=True):
        app.button(key=key).click()
        return self.run_app(app, allow_write=allow_write)

    def activation_snapshot(self):
        with closing(database.get_connection(self.path, read_only=True)) as connection:
            return tuple(connection.execute(f"SELECT * FROM {table} ORDER BY 1").fetchall()
                         for table in ("payment_plans", "payment_schedules", "operation_events", "payments",
                                       "payment_allocations", "payment_condition_confirmations"))

    def test_plan_followup_uses_saved_id_and_retries_committed_activation(self):
        from src import payment_ui

        project = self.project("接續啟用案", 1000)
        other = self.project("其他案件", 1000)
        other_plan = self.activation_draft(other)
        self.write(payments.activate_payment_plan, payment_plan_id=other_plan["plan_id"])
        other_payment = self.record(other, 100)
        self.write(payments.allocate_payment, payment_id=other_payment["payment_id"],
                   allocations=[{"schedule_id": other_plan["schedule_ids"][0], "amount": 100}])
        self.record(project, 150)
        app = self.receipt_app(project)
        self.draft_text(app, 0, "amount", "1000")
        self.draft_option(app, 0, "type", "deposit")
        self.draft_option(app, 0, "condition", "none")
        self.draft_option(app, 0, "rule", "on_condition")
        original = self.draft_rows()
        calls = []

        def commit_then_interrupt(*args, **kwargs):
            calls.append(deepcopy(kwargs))
            result = payments.activate_payment_plan(*args, **kwargs)
            if len(calls) == 1:
                raise TimeoutError("AppTest lost activation response after SQLite commit")
            return result

        with patch.object(payment_ui, "activate_payment_plan", side_effect=commit_then_interrupt) as activate:
            self.submit_draft(app)
            intent = deepcopy(app.session_state["payment_plan_draft_intent"])
            saved = intent["result"]
            plan_id = saved["plan_id"]
            self.assertNotEqual(plan_id, saved["version"])
            self.assertEqual(app.button(key="payment_activation_followup").label, "啟用這份付款安排")
            self.assertTrue(any(f"計畫 ID：{plan_id}｜版本 {saved['version']}｜草稿" in m.value for m in app.success))
            draft = self.draft_rows()
            self.assertEqual(draft[0][-1][3], "draft")
            self.assertEqual(draft[2][:-1], original[2])
            self.assertEqual(draft[2][-1][:4], (intent["request_id"], "payment_plan_create", "plan", plan_id))
            # Even if a newer draft exists, the follow-up stays bound to the saved response.
            self.activation_draft(project)
            self.click(app, "payment_overview_refresh")
            activate.assert_not_called()
            before = self.draft_rows()
            self.submit_activation(app, "payment_activation_followup")
            pending = deepcopy(app.session_state["payment_plan_activation_intent"])
            self.assertEqual(pending["status"], "unknown")
            self.assertEqual(calls[0]["payment_plan_id"], plan_id)
            self.assertNotEqual(pending["request_id"], intent["request_id"])
            self.assertNotIn("payment_activation_followup", [button.key for button in app.button])
            committed = self.draft_rows()
            self.choose(app, other)
            self.assertNotIn("payment_activation_retry", [button.key for button in app.button])
            activate.assert_called_once()
            self.choose(app, project)
            self.submit_activation(app, "payment_activation_retry")
            self.click(app, "payment_overview_refresh")

        self.assertEqual(calls, [calls[0], calls[0]])
        self.assertEqual(app.session_state["payment_plan_draft_intent"], intent)
        self.assertEqual(self.draft_rows(), committed)
        before_target = next(row for row in before[0] if row[0] == plan_id)
        target = next(row for row in committed[0] if row[0] == plan_id)
        self.assertEqual(target, (*before_target[:3], "active", target[4], pending["request_id"],
                                  before_target[6], pending["request_id"]))
        self.assertIsNotNone(target[4])
        self.assertEqual([row for row in committed[0] if row[0] != plan_id],
                         [row for row in before[0] if row[0] != plan_id])
        self.assertEqual(committed[1], before[1])
        self.assertEqual(committed[2][:-1], before[2])
        self.assertEqual(committed[2][-1][:4], (pending["request_id"], "payment_plan_activate", "plan", plan_id))
        self.assertEqual(committed[3:], original[3:])

    def test_plan_followup_rejection_preserves_draft_and_blocks_stale_amounts(self):
        from src import payment_ui

        project = self.project("接續啟用報價已變更案", 1000)
        app = self.receipt_app(project)
        self.draft_text(app, 0, "amount", "1000")
        self.draft_option(app, 0, "type", "deposit")
        self.draft_option(app, 0, "condition", "none")
        self.draft_option(app, 0, "rule", "on_condition")
        self.submit_draft(app)
        draft = deepcopy(app.session_state["payment_plan_draft_intent"])
        before = self.draft_rows()

        def change_quote_before_activate(path, **kwargs):
            original = projects.get_project(project, database_path=path)
            projects.update_project(
                project, client_name=original["client_name"], title=original["title"], description="",
                quote_amount=900, deadline=original["deadline"], expected_values=original, database_path=path,
            )
            return payments.activate_payment_plan(path, **kwargs)

        with patch.object(payment_ui, "activate_payment_plan", side_effect=change_quote_before_activate) as activate:
            self.submit_activation(app, "payment_activation_followup")
            rejected = deepcopy(app.session_state["payment_plan_activation_intent"])
            self.assertEqual(rejected["status"], "rejected")
            self.assertEqual(rejected["payload"]["payment_plan_id"], draft["result"]["plan_id"])
            self.assertTrue(any("與當前報價不符" in message.value for message in app.error))
            self.assertNotIn("payment_activation_followup", [button.key for button in app.button])
            self.click(app, "payment_overview_refresh")
            activate.assert_called_once()

        self.assertEqual(self.draft_rows(), before)
        self.assertEqual(app.session_state["payment_plan_draft_intent"], draft)
        self.assertEqual(app.session_state["payment_plan_activation_intent"], rejected)

    def test_activation_t01_to_t04_t07_to_t10_t13_t14_t19_t21_real_plan_id_and_audit(self):
        from src import payment_ui

        project = self.project("待啟用案", 1000)
        other = self.project("不同案件", 1000)
        self.activation_draft(other)
        target = self.activation_draft(project)
        alternate = self.activation_draft(project)
        payment = self.record(project, 150)
        before = self.activation_snapshot()
        app = self.receipt_app(project)
        selector = app.selectbox(key="payment_activation_plan")
        self.assertEqual(selector.options, [
            f"計畫 ID：{target['plan_id']}｜版本 1｜草稿",
            f"計畫 ID：{alternate['plan_id']}｜版本 2｜草稿",
        ])
        self.assertNotEqual(target["plan_id"], target["version"])
        with patch.object(payment_ui, "activate_payment_plan", wraps=payments.activate_payment_plan) as activate:
            self.choose_activation(app, target)
            preview = self.table(app, len(app.table) - 1)
            self.assertEqual([(row["期別序號"], row["期別金額"], row["付款條件"], row["到期日"])
                              for row in preview],
                             [("1", "NT$ 400", "無須確認", "2026-12-31"),
                              ("2", "NT$ 600", "無須確認", "2026-12-31")])
            self.assertTrue(any("已填期別總額：NT$ 1,000｜金額完整" in item.value
                                and "與報價差額（報價－已填）：NT$ 0" in item.value for item in app.caption))
            self.assertTrue(any("符合等額要求" in item.value for item in app.caption))
            self.click(app, "payment_overview_refresh")
            self.run_app(app)
            activate.assert_not_called()
            self.submit_activation(app)
            self.run_app(app)
            self.click(app, "payment_overview_refresh")
            activate.assert_called_once()
            call = activate.call_args
        self.assertEqual(call.args, (self.path,))
        self.assertEqual(Path(call.kwargs["synthetic_root"]), self.root)
        self.assertEqual(call.kwargs["payment_plan_id"], target["plan_id"])
        self.assertEqual(call.kwargs["operator"], "可信測試操作者")
        self.assertEqual(call.kwargs["operation_source"], "可信測試入口")
        request = call.kwargs["request_id"]
        self.assertEqual(UUID(request).version, 4)
        after = self.activation_snapshot()
        self.assertEqual(after[1], before[1])
        self.assertEqual(after[3:], before[3:])
        self.assertEqual(after[3][0][0], payment["payment_id"])
        old_plans = {row[0]: row for row in before[0]}
        self.assertTrue(all(old_plans[row[0]] == row for row in after[0] if row[0] != target["plan_id"]))
        with closing(database.get_connection(self.path, read_only=True)) as connection:
            plan = connection.execute(
                "SELECT status, activated_at, activation_request_id, last_operation_id FROM payment_plans WHERE id = ?",
                (target["plan_id"],),
            ).fetchone()
            events = connection.execute(
                """SELECT request_id, target_type, target_id, created_at FROM operation_events
                   WHERE operation_type = 'payment_plan_activate'"""
            ).fetchall()
        result = app.session_state["payment_plan_activation_intent"]["result"]
        self.assertEqual(plan, ("active", result["activated_at"], request, request))
        self.assertEqual(events, [(request, "plan", target["plan_id"], result["activated_at"])])
        self.assertTrue(any(f"案件 ID：{project}｜版本 1｜已生效｜啟用時間：{result['activated_at']}"
                            in item.value for item in app.success))
        self.assertEqual(app.selectbox(key="payment_activation_plan").options,
                         [f"計畫 ID：{alternate['plan_id']}｜版本 2｜草稿"])
        self.assertTrue(any("計畫版本 1｜已生效" in item.value for item in app.markdown))
        self.assertEqual(self.metrics(app)["累計已收"], "NT$ 150")

    def test_activation_t05_t06_incomplete_and_unequal_drafts_cannot_submit(self):
        from src import payment_ui

        project = self.project("金額預檢案", 1000)
        incomplete = self.activation_draft(project, (400, None))
        unequal = self.activation_draft(project, (400, 800))
        app = self.receipt_app(project)
        before = self.activation_snapshot()
        with patch.object(payment_ui, "activate_payment_plan", side_effect=AssertionError) as activate:
            self.choose_activation(app, incomplete)
            self.assertTrue(app.button(key="payment_activation_submit").disabled)
            self.assertTrue(any("金額未填齊，目前不可啟用" in item.value for item in app.warning))
            self.assertTrue(any("已填期別總額：NT$ 400" in item.value for item in app.caption))
            self.choose_activation(app, unequal)
            self.assertTrue(app.button(key="payment_activation_submit").disabled)
            self.assertTrue(any("總額不等於報價" in item.value for item in app.warning))
            self.assertTrue(any("與報價差額（報價－已填）：NT$ -200" in item.value for item in app.caption))
            activate.assert_not_called()
        self.assertEqual(self.activation_snapshot(), before)

    def test_activation_t11_t12_t23_active_frozen_cancelled_and_missing_identity_block_new_write(self):
        from src import payment_ui

        project = self.project("已有生效計畫案", 1000)
        effective = self.activation_draft(project)
        self.write(payments.activate_payment_plan, payment_plan_id=effective["plan_id"])
        next_plan = self.activation_draft(project)
        cancelled = self.project("取消案", 1000)
        self.activation_draft(cancelled)
        projects.update_project_status(cancelled, new_status="已取消", expected_status="待開始",
                                       database_path=self.path)
        with patch.object(payment_ui, "activate_payment_plan", side_effect=AssertionError) as activate:
            app = self.receipt_app(project)
            self.choose_activation(app, next_plan)
            self.assertTrue(app.button(key="payment_activation_submit").disabled)
            self.assertTrue(any("已有生效或凍結計畫" in item.value for item in app.warning))
            self.change_fixture_plan_status(effective["plan_id"], "frozen", "payment_plan_freeze")
            self.click(app, "payment_overview_refresh")
            self.assertTrue(app.button(key="payment_activation_submit").disabled)
            self.assertTrue(any("計畫版本 1｜已凍結" in item.value for item in app.markdown))
            self.choose(app, cancelled)
            self.assertTrue(any("案件已取消，無法啟用" in item.value for item in app.info))
            self.assertNotIn("payment_activation_submit", [button.key for button in app.button])
            readonly = self.choose(self.app(operator="只有操作者"), project)
            self.assertTrue(any("計畫啟用已停用" in item.value for item in readonly.info))
            self.assertNotIn("payment_activation_submit", [button.key for button in readonly.button])
            activate.assert_not_called()

    def test_activation_t15_t17_t18_t20_true_commit_lost_response_and_retry_on_active(self):
        from src import payment_ui

        project = self.project("啟用回傳中斷案", 1000)
        other = self.project("切換案件", 1000)
        plan = self.activation_draft(project)
        self.activation_draft(other)
        app = self.choose_activation(self.receipt_app(project), plan)
        calls = []

        def commit_then_interrupt(*args, **kwargs):
            calls.append(kwargs.copy())
            result = payments.activate_payment_plan(*args, **kwargs)
            if len(calls) == 1:
                raise TimeoutError("simulated response loss after actual SQLite commit")
            return result

        with patch.object(payment_ui, "activate_payment_plan", side_effect=commit_then_interrupt):
            self.submit_activation(app)
            self.assertTrue(any("未能確認付款計畫是否已啟用" in item.value for item in app.warning))
            self.assertTrue(any("計畫版本 1｜已生效" in item.value for item in app.markdown))
            committed = self.activation_snapshot()
            with closing(database.get_connection(self.path, read_only=True)) as connection:
                self.assertEqual(connection.execute(
                    """SELECT status, activation_request_id, activated_at IS NOT NULL
                       FROM payment_plans WHERE id = ?""", (plan["plan_id"],)
                ).fetchone(), ("active", calls[0]["request_id"], 1))
                self.assertEqual(connection.execute(
                    """SELECT target_id, request_id FROM operation_events
                       WHERE operation_type = 'payment_plan_activate'"""
                ).fetchall(), [(plan["plan_id"], calls[0]["request_id"])])
            self.choose(app, other)
            self.assertNotIn("payment_activation_retry", [button.key for button in app.button])
            self.assertNotIn("payment_activation_submit", [button.key for button in app.button])
            self.choose(app, project)
            self.click(app, "payment_overview_refresh")
            self.assertEqual(len(calls), 1)
            self.submit_activation(app, "payment_activation_retry")
        self.assertEqual(calls[0], calls[1])
        self.assertEqual(len(calls), 2)
        self.assertEqual(self.activation_snapshot(), committed)
        self.assertTrue(any("付款計畫已啟用" in item.value for item in app.success))

    def test_activation_t16_real_uuid_conflict_preserves_original_plan_and_request(self):
        from src import payment_ui

        project = self.project("UUID 衝突案", 1000)
        plan = self.activation_draft(project)
        other = self.project("已啟用的另一案", 1000)
        existing = self.activation_draft(other)
        self.write(payments.activate_payment_plan, payment_plan_id=existing["plan_id"])
        with closing(database.get_connection(self.path, read_only=True)) as connection:
            request = connection.execute("SELECT activation_request_id FROM payment_plans WHERE id = ?",
                                         (existing["plan_id"],)).fetchone()[0]
        app = self.choose_activation(self.receipt_app(project), plan)
        before = self.activation_snapshot()
        with patch.object(payment_ui, "uuid4", return_value=UUID(request)) as generator:
            self.submit_activation(app)
            generator.assert_called_once()
        self.assertTrue(any("已對應不同內容" in item.value for item in app.warning))
        self.assertTrue(any(request in item.value for item in app.caption))
        self.assertEqual(app.session_state["payment_plan_activation_intent"]["request_id"], request)
        self.assertNotIn("payment_activation_retry", [button.key for button in app.button])
        self.assertEqual(self.activation_snapshot(), before)

    def test_activation_t22_saved_result_survives_query_failure_without_resubmission(self):
        from src import payment_ui

        project = self.project("啟用後刷新失敗案", 1000)
        plan = self.activation_draft(project)
        app = self.choose_activation(self.receipt_app(project), plan)
        saved = []

        def store(*args, **kwargs):
            result = payments.activate_payment_plan(*args, **kwargs)
            saved.append(result)
            return result

        def fail_after_save(**kwargs):
            if saved:
                raise sqlite3.OperationalError(r"C:\private\activation.sqlite")
            return payments.list_payment_schedules(**kwargs)

        with patch.object(payment_ui, "activate_payment_plan", side_effect=store) as activate, \
             patch.object(payment_ui, "list_payment_schedules", side_effect=fail_after_save):
            self.submit_activation(app)
            self.assertTrue(any("付款計畫已啟用" in item.value for item in app.success))
            self.assertEqual(app.error[0].value, "付款計畫已啟用，但重新查詢失敗。請重新整理收款資料。")
            self.run_app(app)
            activate.assert_called_once()
        self.click(app, "payment_overview_refresh")
        self.assertTrue(any("計畫版本 1｜已生效" in item.value for item in app.markdown))
        self.assertNotIn("payment_activation_submit", [button.key for button in app.button])

    def test_activation_event_failure_rolls_back_before_retry_and_reports_busy_safely(self):
        from src import payment_ui

        project = self.project("啟用交易失敗案", 1000)
        plan = self.activation_draft(project)
        app = self.choose_activation(self.receipt_app(project), plan)
        before = self.activation_snapshot()
        calls = []

        def fail_event_once(*args, **kwargs):
            calls.append(kwargs.copy())
            if len(calls) > 1:
                return payments.activate_payment_plan(*args, **kwargs)

            def guarded_failure(path, **connection_options):
                connection = database.get_connection(path, **connection_options)
                connection.set_authorizer(
                    lambda action, table, *_: sqlite3.SQLITE_DENY
                    if action == sqlite3.SQLITE_INSERT and table == "operation_events"
                    else sqlite3.SQLITE_OK
                )
                return connection

            with patch.object(payments, "get_connection", side_effect=guarded_failure):
                try:
                    return payments.activate_payment_plan(*args, **kwargs)
                except sqlite3.DatabaseError as error:
                    raise sqlite3.OperationalError(r"C:\private\db.sqlite: database is locked") from error

        with patch.object(payment_ui, "activate_payment_plan", side_effect=fail_event_once):
            self.submit_activation(app)
            self.assertEqual(self.activation_snapshot(), before)
            self.assertTrue(any("暫時忙碌" in item.value for item in app.warning))
            self.assertFalse(any("private" in item.value for item in app.warning))
            self.submit_activation(app, "payment_activation_retry")
        self.assertEqual(calls[0], calls[1])
        self.assertTrue(any("付款計畫已啟用" in item.value for item in app.success))

    def test_activation_backend_rechecks_quote_when_preview_is_stale(self):
        from src import payment_ui

        project = self.project("報價競態案", 1000)
        plan = self.activation_draft(project)
        app = self.choose_activation(self.receipt_app(project), plan)

        def change_quote_before_activate(path, **kwargs):
            original = projects.get_project(project, database_path=path)
            projects.update_project(
                project, client_name=original["client_name"], title=original["title"], description="",
                quote_amount=900, deadline=original["deadline"], expected_values=original, database_path=path,
            )
            return payments.activate_payment_plan(path, **kwargs)

        before = self.activation_snapshot()
        with patch.object(payment_ui, "activate_payment_plan", side_effect=change_quote_before_activate):
            self.submit_activation(app)
        self.assertTrue(any("與當前報價不符" in item.value for item in app.error))
        self.assertTrue(app.button(key="payment_activation_submit").disabled)
        self.assertEqual(self.activation_snapshot(), before)

    def test_activation_t24_t25_t26_path_guard_and_no_automatic_setup(self):
        from src import payment_ui

        with tempfile.TemporaryDirectory() as outside:
            outside = Path(outside).resolve()
            alias = self.root / "activation-alias"
            if os.name == "nt":
                from _winapi import CreateJunction
                CreateJunction(str(outside), str(alias))
            else:
                alias.symlink_to(outside, target_is_directory=True)
            with patch.object(sqlite3, "connect") as connect, \
                 patch.object(payment_ui, "activate_payment_plan", side_effect=AssertionError) as activate:
                for path in (database.DATABASE_PATH, Path("relative.sqlite"), outside / "outside.sqlite",
                             alias / "redirect.sqlite", self.root / ".." / "escape.sqlite", None):
                    with self.subTest(path=path):
                        app = self.app(database_path=str(path) if path is not None else None,
                                       operator="可信測試操作者", operation_source="可信測試入口")
                        self.assertNotIn("payment_activation_submit", [button.key for button in app.button])
                connect.assert_not_called()
                activate.assert_not_called()
        project = self.project("合法啟用案", 1000)
        plan = self.activation_draft(project)
        app = self.choose_activation(self.receipt_app(project), plan)
        with patch.object(database, "initialize_database", side_effect=AssertionError) as initialize, \
             patch.object(migrations, "migrate_v1_to_v2", side_effect=AssertionError) as migrate:
            self.submit_activation(app)
            initialize.assert_not_called()
            migrate.assert_not_called()
        self.assertTrue(any("付款計畫已啟用" in item.value for item in app.success))

    @staticmethod
    def confirmation_terms(condition="milestone", rule="net_30"):
        return [{"sequence_no": 3, "amount": 1000, "installment_type": "milestone",
                 "condition_type": condition, "condition_description": "交付核對", "due_rule": rule}]

    def condition_plan(self, project, *, condition="milestone", rule="net_30", active=True):
        return self.plan(project, self.confirmation_terms(condition, rule), active=active)

    def choose_condition(self, app, schedule):
        app.selectbox(key="payment_condition_schedule").select(schedule)
        return self.run_app(app)

    def submit_condition(self, app, schedule, *, met="2026-01-01", basis="2026-01-04",
                         evidence="", note="", allow_write=True):
        project = app.selectbox(key="payment_overview_project").value
        prefix = f"payment_condition_{project}_{schedule}"
        app.text_input(key=f"{prefix}_met").set_value(met)
        app.text_input(key=f"{prefix}_basis").set_value(basis)
        app.text_input(key=f"{prefix}_evidence").set_value(evidence)
        app.text_area(key=f"{prefix}_note").set_value(note)
        next(button for button in app.button if button.label == "確認付款條件").click()
        return self.run_app(app, allow_write=allow_write)

    def retry_condition(self, app):
        app.button(key="payment_condition_retry").click()
        return self.run_app(app, allow_write=True)

    def test_condition_t01_to_t03_t10_to_t17_t22_t26_real_schedule_and_audit(self):
        from src import payment_ui

        other = self.project("他案", 1000)
        other_schedule = self.condition_plan(other)["schedule_ids"][0]
        project = self.project("條件驗收案", 1000)
        schedule = self.condition_plan(project)["schedule_ids"][0]
        self.record(project, 200)
        before = self.activation_snapshot()

        app = self.receipt_app(project)
        self.assertEqual(app.selectbox(key="payment_condition_schedule").options,
                         [f"期別 ID：{schedule}｜版本 1｜已生效｜第 3 期"])
        self.assertNotEqual(schedule, other_schedule)
        self.choose_condition(app, schedule)
        self.assertTrue(any("付款條件：里程碑｜待確認" in item.value for item in app.caption))
        self.assertTrue(any("到期規則：Net 30｜已儲存到期日：尚未確定" in item.value for item in app.caption))
        with patch.object(payment_ui, "confirm_payment_condition", wraps=payments.confirm_payment_condition) as call:
            self.submit_condition(app, schedule, evidence="附件 A-01", note="待核對原件")
            self.run_app(app)
            self.click(app, "payment_overview_refresh")
            call.assert_called_once()
            sent = call.call_args.kwargs
        self.assertEqual(sent["schedule_id"], schedule)
        self.assertEqual((sent["condition_met_date"], sent["basis_date"]), ("2026-01-01", "2026-01-04"))
        self.assertEqual((sent["evidence_reference"], sent["note"]), ("附件 A-01", "待核對原件"))
        self.assertEqual(UUID(sent["request_id"]).version, 4)
        self.assertTrue(any(f"期別 ID：{schedule}" in item.value for item in app.success))
        self.assertTrue(any("計算基準日：2026-01-04｜已保存到期日：2026-02-03" in item.value
                            for item in app.caption))
        self.assertEqual([item.value for item in app.text],
                         ["證據參照：附件 A-01", "備註：待核對原件"])
        self.assertNotIn("payment_condition_schedule", [item.key for item in app.selectbox])
        period = self.table(app, 1)[0]
        self.assertEqual((period["條件確認"], period["到期日"]), ("里程碑｜已確認（2026-01-01）", "2026-02-03"))
        after = self.activation_snapshot()
        self.assertEqual(after[:2], before[:2])
        self.assertEqual(after[3:5], before[3:5])
        self.assertEqual(len(after[2]), len(before[2]) + 1)
        self.assertEqual(len(after[5]), len(before[5]) + 1)
        with closing(database.get_connection(self.path, read_only=True)) as connection:
            self.assertEqual(connection.execute(
                """SELECT project_id, schedule_id, condition_met_date, basis_date, due_date,
                          evidence_reference, note, request_id FROM payment_condition_confirmations"""
            ).fetchall(), [(project, schedule, "2026-01-01", "2026-01-04", "2026-02-03",
                            "附件 A-01", "待核對原件", sent["request_id"])])
            self.assertEqual(connection.execute(
                """SELECT request_id, target_type, target_id FROM operation_events
                   WHERE operation_type = 'payment_condition_confirm'"""
            ).fetchall(), [(sent["request_id"], "schedule", schedule)])
        self.choose(app, other)
        self.assertEqual(app.selectbox(key="payment_condition_schedule").options,
                         [f"期別 ID：{other_schedule}｜版本 1｜已生效｜第 3 期"])
        self.assertEqual(len(app.success), 0)

    def test_condition_t04_to_t07_t27_status_type_and_trusted_context_gate_writes(self):
        from src import payment_ui

        frozen = self.project("凍結條件案", 1000)
        plan = self.condition_plan(frozen, condition="contract_signing", rule="on_condition")
        self.change_fixture_plan_status(plan["plan_id"], "frozen", "payment_plan_freeze")
        blocked = self.project("草稿取消及非條件案", 1000)
        self.condition_plan(blocked, active=False)
        cancelled_plan = self.condition_plan(blocked, active=False)
        self.change_fixture_plan_status(cancelled_plan["plan_id"], "cancelled", "payment_plan_cancel")
        self.condition_plan(blocked, condition="none")
        cancelled = self.project("取消案件", 1000)
        self.condition_plan(cancelled)
        projects.update_project_status(cancelled, new_status="已取消", expected_status="待開始",
                                       database_path=self.path)

        with patch.object(payment_ui, "confirm_payment_condition", side_effect=AssertionError) as confirm:
            app = self.receipt_app(blocked)
            self.assertNotIn("payment_condition_schedule", [item.key for item in app.selectbox])
            self.assertTrue(any("沒有待確認" in item.value for item in app.info))
            self.choose(app, cancelled)
            self.assertTrue(any("案件已取消，無法確認" in item.value for item in app.info))
            self.assertNotIn("payment_condition_schedule", [item.key for item in app.selectbox])
            restricted = self.choose(self.app(operator="只有操作者"), frozen)
            self.assertTrue(any("付款條件確認已停用" in item.value for item in restricted.info))
            self.assertNotIn("payment_condition_schedule", [item.key for item in restricted.selectbox])
            confirm.assert_not_called()
        schedule = plan["schedule_ids"][0]
        app = self.choose_condition(self.receipt_app(frozen), schedule)
        self.assertIn("已凍結", app.selectbox(key="payment_condition_schedule").options[0])
        self.submit_condition(app, schedule)
        result = app.session_state["payment_condition_intent"]["result"]
        self.assertEqual(result["due_date"], "2026-01-04")
        self.assertTrue(any("計畫版本 1｜已凍結" in item.value for item in app.markdown))

    def test_condition_t08_t09_invalid_dates_and_future_met_date_do_not_write(self):
        from src import payment_ui

        project = self.project("日期驗證案", 1000)
        schedule = self.condition_plan(project)["schedule_ids"][0]
        app = self.choose_condition(self.receipt_app(project), schedule)
        before = self.activation_snapshot()
        with patch.object(payment_ui, "confirm_payment_condition", wraps=payments.confirm_payment_condition) as call:
            self.submit_condition(app, schedule, met="2026-02-29", allow_write=False)
            self.assertTrue(any("有效的條件達成日" in item.value for item in app.error))
            self.submit_condition(app, schedule, basis="", allow_write=False)
            self.assertTrue(any("獨立輸入有效的計算基準日" in item.value for item in app.error))
            tomorrow = (date.fromisoformat(database.taiwan_now()[:10]) + timedelta(days=1)).isoformat()
            self.submit_condition(app, schedule, met=tomorrow)
            self.assertTrue(any("不得晚於臺灣當日" in item.value for item in app.error))
            call.assert_called_once()
        self.assertEqual(self.activation_snapshot(), before)

    def test_condition_t18_t20_t21_t24_commit_then_lost_response_retries_same_uuid(self):
        from src import payment_ui

        project = self.project("確認回傳中斷案", 1000)
        schedule = self.condition_plan(project)["schedule_ids"][0]
        other = self.project("另一待確認案件", 1000)
        self.condition_plan(other)
        app = self.choose_condition(self.receipt_app(project), schedule)
        calls = []

        def commit_then_interrupt(*args, **kwargs):
            calls.append(kwargs.copy())
            result = payments.confirm_payment_condition(*args, **kwargs)
            if len(calls) == 1:
                raise TimeoutError("response lost after actual confirmation commit")
            return result

        with patch.object(payment_ui, "confirm_payment_condition", side_effect=commit_then_interrupt):
            self.submit_condition(app, schedule, evidence="原確認參照")
            self.assertTrue(any("未能確認付款條件紀錄" in item.value for item in app.warning))
            self.assertEqual(self.table(app)[0]["條件確認"], "里程碑｜已確認（2026-01-01）")
            committed = self.activation_snapshot()
            self.assertEqual(len(committed[5]), 1)
            self.assertEqual(committed[5][0][-1], calls[0]["request_id"])
            with closing(database.get_connection(self.path, read_only=True)) as connection:
                self.assertEqual(connection.execute(
                    "SELECT request_id, target_id FROM operation_events WHERE operation_type='payment_condition_confirm'"
                ).fetchall(), [(calls[0]["request_id"], schedule)])
            self.choose(app, other)
            self.assertNotIn("payment_condition_retry", [item.key for item in app.button])
            self.assertNotIn("payment_condition_schedule", [item.key for item in app.selectbox])
            self.choose(app, project)
            self.click(app, "payment_overview_refresh")
            self.assertEqual(len(calls), 1)
            self.retry_condition(app)
        self.assertEqual(calls[0], calls[1])
        self.assertEqual(self.activation_snapshot(), committed)
        self.assertTrue(any("付款條件確認已保存" in item.value for item in app.success))

    def test_condition_t19_real_uuid_conflict_leaves_original_confirmation(self):
        from src import payment_ui

        project = self.project("待確認案件", 1000)
        schedule = self.condition_plan(project)["schedule_ids"][0]
        other = self.project("已有確認案", 1000)
        original = self.condition_plan(other)["schedule_ids"][0]
        existing = self.write(payments.confirm_payment_condition, schedule_id=original,
                              condition_met_date="2026-01-01", basis_date="2026-01-04")
        request = existing["request_id"]
        app = self.choose_condition(self.receipt_app(project), schedule)
        before = self.activation_snapshot()
        with patch.object(payment_ui, "uuid4", return_value=UUID(request)) as generator:
            self.submit_condition(app, schedule, evidence="不同參照")
            generator.assert_called_once()
        self.assertTrue(any("已對應不同內容" in item.value for item in app.warning))
        self.assertTrue(any(request in item.value for item in app.caption))
        self.assertNotIn("payment_condition_retry", [item.key for item in app.button])
        self.assertEqual(self.activation_snapshot(), before)

    def test_condition_t23_save_survives_refresh_failure_without_resending(self):
        from src import payment_ui

        project = self.project("確認後查詢失敗案", 1000)
        schedule = self.condition_plan(project)["schedule_ids"][0]
        app = self.choose_condition(self.receipt_app(project), schedule)
        stored = []

        def confirm(*args, **kwargs):
            result = payments.confirm_payment_condition(*args, **kwargs)
            stored.append(result)
            return result

        def fail_after_confirm(**kwargs):
            if stored:
                raise sqlite3.OperationalError(r"C:\private\condition.sqlite")
            return payments.list_payment_schedules(**kwargs)

        with patch.object(payment_ui, "confirm_payment_condition", side_effect=confirm) as call, \
             patch.object(payment_ui, "list_payment_schedules", side_effect=fail_after_confirm):
            self.submit_condition(app, schedule)
            self.assertTrue(any("付款條件確認已保存" in item.value for item in app.success))
            self.assertEqual(app.error[0].value, "付款條件確認已保存，但重新查詢失敗。請重新整理收款資料。")
            self.run_app(app)
            call.assert_called_once()
        self.click(app, "payment_overview_refresh")
        self.assertEqual(self.table(app)[0]["到期日"], "2026-02-03")
        self.assertNotIn("payment_condition_schedule", [item.key for item in app.selectbox])

    def test_condition_t25_all_four_operation_intents_remain_independent(self):
        project = self.project("四種意圖案", 1000)
        app = self.receipt_app(project)
        self.submit_receipt(app, "70")
        self.draft_text(app, 0, "amount", "1000")
        self.draft_option(app, 0, "type", "milestone")
        self.draft_option(app, 0, "condition", "milestone")
        self.draft_option(app, 0, "rule", "net_30")
        self.draft_text(app, 0, "description", "交付後請款")
        self.submit_draft(app)
        draft = deepcopy(app.session_state["payment_plan_draft_intent"]["result"])
        self.choose_activation(app, draft)
        self.submit_activation(app)
        keys = ("payment_receipt_intent", "payment_plan_draft_intent", "payment_plan_activation_intent")
        original = {key: deepcopy(app.session_state[key]) for key in keys}
        schedule = draft["schedule_ids"][0]
        self.choose_condition(app, schedule)
        self.submit_condition(app, schedule)
        self.assertEqual({key: app.session_state[key] for key in keys}, original)
        all_keys = (*keys, "payment_condition_intent")
        self.assertEqual(len({app.session_state[key]["request_id"] for key in all_keys}), 4)
        self.assertEqual(tuple(map(len, self.activation_snapshot())), (1, 1, 4, 1, 0, 1))

    def test_condition_real_sqlite_event_failure_rolls_back_and_busy_retry_is_safe(self):
        from src import payment_ui

        project = self.project("確認交易失敗案", 1000)
        schedule = self.condition_plan(project)["schedule_ids"][0]
        app = self.choose_condition(self.receipt_app(project), schedule)
        before = self.activation_snapshot()
        calls = []

        def fail_event_once(*args, **kwargs):
            calls.append(kwargs.copy())
            if len(calls) > 1:
                return payments.confirm_payment_condition(*args, **kwargs)

            def guarded_failure(path, **options):
                connection = database.get_connection(path, **options)
                connection.set_authorizer(
                    lambda action, table, *_: sqlite3.SQLITE_DENY
                    if action == sqlite3.SQLITE_INSERT and table == "operation_events"
                    else sqlite3.SQLITE_OK
                )
                return connection

            with patch.object(payments, "get_connection", side_effect=guarded_failure):
                try:
                    return payments.confirm_payment_condition(*args, **kwargs)
                except sqlite3.DatabaseError as error:
                    raise sqlite3.OperationalError(r"C:\private\db.sqlite: database is locked") from error

        with patch.object(payment_ui, "confirm_payment_condition", side_effect=fail_event_once):
            self.submit_condition(app, schedule)
            self.assertEqual(self.activation_snapshot(), before)
            self.assertTrue(any("暫時忙碌" in item.value for item in app.warning))
            self.assertFalse(any("private" in item.value for item in app.warning))
            self.retry_condition(app)
        self.assertEqual(calls[0], calls[1])
        self.assertEqual(len(self.activation_snapshot()[5]), 1)

    def test_condition_t28_to_t30_paths_and_no_automatic_setup(self):
        from src import payment_ui

        with tempfile.TemporaryDirectory() as outside:
            outside = Path(outside).resolve()
            alias = self.root / "condition-alias"
            if os.name == "nt":
                from _winapi import CreateJunction
                CreateJunction(str(outside), str(alias))
            else:
                alias.symlink_to(outside, target_is_directory=True)
            with patch.object(sqlite3, "connect") as connect, \
                 patch.object(payment_ui, "confirm_payment_condition", side_effect=AssertionError) as confirm:
                for path in (database.DATABASE_PATH, Path("relative.sqlite"), outside / "outside.sqlite",
                             alias / "redirect.sqlite", self.root / ".." / "escape.sqlite", None):
                    with self.subTest(path=path):
                        app = self.app(database_path=str(path) if path is not None else None,
                                       operator="可信測試操作者", operation_source="可信測試入口")
                        self.assertNotIn("payment_condition_schedule", [item.key for item in app.selectbox])
                connect.assert_not_called()
                confirm.assert_not_called()
        project = self.project("合法確認案", 1000)
        schedule = self.condition_plan(project)["schedule_ids"][0]
        app = self.choose_condition(self.receipt_app(project), schedule)
        with patch.object(database, "initialize_database", side_effect=AssertionError) as initialize, \
             patch.object(migrations, "migrate_v1_to_v2", side_effect=AssertionError) as migrate:
            self.submit_condition(app, schedule)
            initialize.assert_not_called()
            migrate.assert_not_called()

    def allocation_plan(self, project, *, conditions=("none", "none"), amounts=(400, 600), active=True):
        return self.plan(project, [
            {"sequence_no": index, "amount": amount, "installment_type": "final",
             "condition_type": condition, "condition_description": "等待交付" if condition == "milestone" else None,
             "due_rule": "net_30"}
            for index, (amount, condition) in enumerate(zip(amounts, conditions), 1)
        ], active=active)

    def choose_allocation(self, app, payment_id):
        app.selectbox(key="payment_allocation_payment").select(payment_id)
        return self.run_app(app)

    def enter_allocation(self, app, index, schedule, amount, *, payment=None):
        if payment is None:
            payment = app.selectbox(key="payment_allocation_payment").value
        revision = app.session_state["payment_allocation_editor"]["revision"]
        prefix = f"payment_allocation_{payment}_{revision}_{index}"
        app.selectbox(key=f"{prefix}_schedule").select(schedule)
        app.text_input(key=f"{prefix}_amount").set_value(amount)

    def submit_allocation(self, app, *, allow_write=True, retry=False):
        key = "payment_allocation_retry" if retry else "payment_allocation_submit"
        app.button(key=key).click()
        return self.run_app(app, allow_write=allow_write)

    def test_receipt_multi_shortcut_rolls_back_then_retries_committed_two_periods(self):
        from src import payment_ui

        project = self.project("多期捷徑交易案", 1000)
        plan = self.allocation_plan(project, conditions=("none", "milestone"))
        first, second = plan["schedule_ids"]
        self.write(payments.confirm_payment_condition, schedule_id=second,
                   condition_met_date="2026-01-01", basis_date="2026-01-04")
        app = self.receipt_app(project)
        self.submit_receipt(app, "600")
        receipt = deepcopy(app.session_state["payment_receipt_intent"])
        payment = receipt["result"]["payment_id"]
        before = self.activation_snapshot()
        calls = []

        def interrupt_allocation(*args, **kwargs):
            calls.append(deepcopy(kwargs))
            if len(calls) == 1:
                def reject_event(path, **options):
                    connection = database.get_connection(path, **options)
                    connection.set_authorizer(
                        lambda action, table, *_: sqlite3.SQLITE_DENY
                        if action == sqlite3.SQLITE_INSERT and table == "operation_events" else sqlite3.SQLITE_OK
                    )
                    return connection

                with patch.object(payments, "get_connection", side_effect=reject_event):
                    return payments.allocate_payment(*args, **kwargs)
            result = payments.allocate_payment(*args, **kwargs)
            if len(calls) == 2:
                raise TimeoutError("AppTest lost reply after SQLite commit")
            return result

        with (
            patch.object(payment_ui, "allocate_payment", side_effect=interrupt_allocation) as allocate,
            patch.object(payment_ui, "record_payment", side_effect=AssertionError) as record,
        ):
            self.click(app, "payment_allocation_shortcut_open")
            mode_key = f"payment_allocation_shortcut_mode_{payment}"
            self.assertEqual(app.radio(key=mode_key).value, "單期分配")
            app.radio(key=mode_key).set_value("多期分配")
            self.run_app(app)
            self.assertNotIn("payment_allocation_payment", [item.key for item in app.selectbox])
            self.assertIsNone(next(item for item in app.selectbox if item.label == "第 1 筆分配期別").value)
            self.assertEqual(next(item for item in app.text_input if item.label == "第 1 筆分配金額").value, "")
            self.assertTrue(any("付款目前未分配：NT$ 600" in item.value for item in app.caption))
            self.submit_allocation(app, allow_write=False)
            self.assertTrue(any("至少需要兩筆" in item.value for item in app.error))
            self.click(app, "payment_allocation_add")
            self.assertTrue(app.button(key="payment_allocation_add").disabled)
            self.click(app, "payment_allocation_remove")
            self.assertTrue(app.button(key="payment_allocation_remove").disabled)
            self.click(app, "payment_allocation_add")

            for first_amount, second_id, second_amount, message in (
                ("250", first, "150", "不得重複選擇期別"),
                ("250", second, "1.5", "正整數"),
                ("250", second, "601", "剩餘額不足"),
                ("250", second, "351", "付款未分配餘額不足"),
            ):
                with self.subTest(message=message):
                    self.enter_allocation(app, 0, first, first_amount, payment=payment)
                    self.enter_allocation(app, 1, second_id, second_amount, payment=payment)
                    self.submit_allocation(app, allow_write=False)
                    self.assertTrue(any(message in item.value for item in app.error))
            self.enter_allocation(app, 1, second, "150", payment=payment)
            self.run_app(app)
            self.assertTrue(any("本次分配合計：NT$ 400｜分配後預估付款餘額：NT$ 200" in item.value
                                for item in app.caption))
            allocate.assert_not_called()
            self.assertEqual(self.activation_snapshot(), before)

            self.submit_allocation(app)
            pending = deepcopy(app.session_state["payment_allocation_intent"])
            self.assertEqual(pending["status"], "unknown")
            self.assertEqual(self.activation_snapshot(), before)
            self.assertNotIn("payment_allocation_submit", [item.key for item in app.button])
            self.click(app, "payment_overview_refresh")
            self.assertEqual(app.session_state["payment_allocation_intent"], pending)
            self.submit_allocation(app, retry=True)
            self.assertEqual(app.session_state["payment_allocation_intent"]["status"], "unknown")
            committed = self.activation_snapshot()
            self.assertNotEqual(committed, before)
            self.run_app(app)
            self.assertEqual(allocate.call_count, 2)
            self.submit_allocation(app, retry=True)
            self.assertEqual(app.session_state["payment_allocation_intent"]["status"], "saved")
            self.assertEqual(self.metrics(app)["實收未分配"], "NT$ 200")
            self.assertTrue(any("付款目前未分配：NT$ 200" in item.value for item in app.caption))
            self.assertEqual(self.table(app)[0]["未分配金額"], "NT$ 200")
            self.assertEqual([row["期別剩餘"] for row in self.table(app, 1)], ["NT$ 150", "NT$ 450"])
            with patch.object(payment_ui, "list_payment_schedules", side_effect=sqlite3.OperationalError):
                self.click(app, "payment_overview_refresh")
                self.assertTrue(any("收款已保存" in item.value for item in app.success))
                self.assertTrue(any("收款分配已保存，但重新查詢失敗" in item.value for item in app.error))
                self.assertNotIn("payment_allocation_submit", [item.key for item in app.button])
            self.click(app, "payment_overview_refresh")
            record.assert_not_called()

        self.assertEqual(calls, [calls[0]] * 3)
        self.assertEqual(calls[0]["payment_id"], payment)
        self.assertEqual(calls[0]["request_id"], pending["request_id"])
        self.assertNotEqual(pending["request_id"], receipt["request_id"])
        self.assertEqual(calls[0]["allocations"], [
            {"schedule_id": first, "amount": 250}, {"schedule_id": second, "amount": 150},
        ])
        self.assertTrue(all(type(row["amount"]) is int for row in calls[0]["allocations"]))
        self.assertEqual(app.session_state["payment_receipt_intent"], receipt)
        self.assertEqual(self.activation_snapshot(), committed)
        for index in (0, 1, 3, 5):
            self.assertEqual(committed[index], before[index])
        self.assertEqual(len(committed[2]), len(before[2]) + 1)
        self.assertEqual(len(committed[4]), len(before[4]) + 2)
        with closing(database.get_connection(self.path, read_only=True)) as connection:
            self.assertEqual(connection.execute(
                "SELECT payment_id, schedule_id, amount FROM payment_allocations WHERE request_id = ? ORDER BY schedule_id",
                (pending["request_id"],),
            ).fetchall(), [(payment, first, 250), (payment, second, 150)])
            self.assertEqual(connection.execute(
                "SELECT operation_type, target_id FROM operation_events WHERE request_id IN (?, ?) ORDER BY rowid",
                (receipt["request_id"], pending["request_id"]),
            ).fetchall(), [("payment_create", payment), ("payment_allocate", payment)])

    def test_receipt_multi_shortcut_backend_rejects_both_stale_balance_cases(self):
        from src import payment_ui

        for limit, message in (("payment", "付款未分配餘額不足"), ("schedule", "期別剩餘額不足")):
            with self.subTest(limit=limit):
                project = self.project("多期捷徑額度競態案", 1000)
                first, second = self.allocation_plan(project)["schedule_ids"]
                competing_receipt = self.record(project, 400)["payment_id"] if limit == "schedule" else None
                app = self.receipt_app(project)
                self.submit_receipt(app, "600")
                payment = app.session_state["payment_receipt_intent"]["result"]["payment_id"]
                self.click(app, "payment_allocation_shortcut_open")
                app.radio(key=f"payment_allocation_shortcut_mode_{payment}").set_value("多期分配")
                self.run_app(app)
                self.click(app, "payment_allocation_add")
                self.enter_allocation(app, 0, first, "250", payment=payment)
                second_amount = "250" if limit == "schedule" else "150"
                self.enter_allocation(app, 1, second, second_amount, payment=payment)
                after_competition = []

                def compete(*args, **kwargs):
                    self.write(payments.allocate_payment, payment_id=competing_receipt or payment,
                               allocations=[{"schedule_id": second, "amount": 400 if competing_receipt else 250}])
                    after_competition.append(self.activation_snapshot())
                    return payments.allocate_payment(*args, **kwargs)

                with patch.object(payment_ui, "allocate_payment", side_effect=compete) as allocate:
                    self.submit_allocation(app)
                    allocate.assert_called_once()
                self.assertTrue(any(message in item.value for item in app.error))
                self.assertTrue(any("收款已保存" in item.value for item in app.success))
                self.assertEqual(app.session_state["payment_allocation_intent"]["status"], "rejected")
                self.assertEqual(self.activation_snapshot(), after_competition[0])

    def test_receipt_shortcut_finds_off_page_payment_and_retries_committed_allocation(self):
        from src import payment_ui

        project = self.project("收款捷徑案", 1000)
        other = self.project("不同案件", 1000)
        eligible, _ = self.allocation_plan(project, amounts=(60, 940),
                                           conditions=("none", "milestone"))["schedule_ids"]
        for _ in range(10):
            self.record(project, 1)
        app = self.receipt_app(project)
        self.assertNotIn("payment_allocation_shortcut_open", [button.key for button in app.button])
        initial = self.activation_snapshot()
        self.submit_receipt(app, "100")
        receipt = deepcopy(app.session_state["payment_receipt_intent"])
        payment_id = receipt["result"]["payment_id"]
        received = self.activation_snapshot()
        self.assertEqual(received[:2], initial[:2])
        self.assertEqual(received[4:], initial[4:])
        self.assertEqual(len(received[2]), len(initial[2]) + 1)
        self.assertEqual(len(received[3]), len(initial[3]) + 1)
        self.write(payments.allocate_payment, payment_id=payment_id,
                   allocations=[{"schedule_id": eligible, "amount": 10}])
        before = self.activation_snapshot()
        calls = []

        def commit_then_interrupt(*args, **kwargs):
            calls.append(deepcopy(kwargs))
            result = payments.allocate_payment(*args, **kwargs)
            if len(calls) == 1:
                raise TimeoutError("AppTest lost allocation response after SQLite commit")
            return result

        with (
            patch.object(payment_ui, "allocate_payment", side_effect=commit_then_interrupt) as allocate,
            patch.object(payment_ui, "list_payment_history", wraps=payments.list_payment_history) as history,
            patch.object(payment_ui, "record_payment", side_effect=AssertionError) as record,
        ):
            self.click(app, "payment_overview_next")
            self.assertNotIn(str(payment_id), [row["收款 ID"] for row in self.table(app)])
            self.click(app, "payment_allocation_shortcut_open")
            self.assertTrue(any(call.kwargs["before_payment_id"] == payment_id + 1
                                and call.kwargs["limit"] == 1 and call.kwargs["project_id"] == project
                                for call in history.call_args_list))
            revision = app.session_state["payment_allocation_editor"]["revision"]
            prefix = f"payment_allocation_{payment_id}_{revision}_0"
            self.assertEqual(app.selectbox(key=f"{prefix}_schedule").value, eligible)
            self.assertEqual(len(app.selectbox(key=f"{prefix}_schedule").options), 1)
            self.assertEqual(app.text_input(key=f"{prefix}_amount").value, "50")
            self.assertTrue(any("付款目前未分配：NT$ 90" in item.value for item in app.caption))
            allocate.assert_not_called()
            self.assertEqual(self.activation_snapshot(), before)
            self.submit_allocation(app)
            pending = deepcopy(app.session_state["payment_allocation_intent"])
            self.assertEqual(pending["status"], "unknown")
            self.assertNotEqual(pending["request_id"], receipt["request_id"])
            committed = self.activation_snapshot()
            self.choose(app, other)
            self.assertNotIn("payment_allocation_shortcut_open", [button.key for button in app.button])
            self.assertNotIn("payment_allocation_retry", [button.key for button in app.button])
            self.choose(app, project)
            self.run_app(app)
            allocate.assert_called_once()
            self.submit_allocation(app, retry=True)
            self.assertTrue(any("收款已保存" in item.value for item in app.success))
            self.assertTrue(any("收款分配已保存" in item.value for item in app.success))
            with patch.object(payment_ui, "list_payment_schedules", side_effect=sqlite3.OperationalError):
                self.click(app, "payment_overview_refresh")
                self.assertTrue(any("收款已保存" in item.value for item in app.success))
                self.assertTrue(any("收款分配已保存，但重新查詢失敗" in item.value for item in app.error))
            self.click(app, "payment_overview_refresh")
            record.assert_not_called()

        self.assertEqual(calls, [calls[0], calls[0]])
        self.assertEqual(calls[0]["allocations"], [{"schedule_id": eligible, "amount": 50}])
        self.assertEqual(calls[0]["payment_id"], payment_id)
        self.assertEqual(self.activation_snapshot(), committed)
        self.assertEqual(committed[:2], before[:2])
        self.assertEqual(committed[3], before[3])
        self.assertEqual(committed[5], before[5])
        self.assertEqual([row for row in committed[2] if row[0] != pending["request_id"]], before[2])
        self.assertEqual(committed[4][:-1], before[4])
        with closing(database.get_connection(self.path, read_only=True)) as connection:
            self.assertEqual(connection.execute(
                "SELECT payment_id, schedule_id, amount FROM payment_allocations WHERE request_id = ?",
                (pending["request_id"],),
            ).fetchall(), [(payment_id, eligible, 50)])
            self.assertEqual(connection.execute(
                "SELECT request_id, operation_type, target_id FROM operation_events "
                "WHERE request_id IN (?, ?) ORDER BY rowid", (receipt["request_id"], pending["request_id"]),
            ).fetchall(), [(receipt["request_id"], "payment_create", payment_id),
                           (pending["request_id"], "payment_allocate", payment_id)])
        self.assertEqual(app.session_state["payment_receipt_intent"], receipt)

    def test_receipt_shortcut_multiple_choices_and_backend_rejection_preserve_payment(self):
        from src import payment_ui

        project = self.project("付款餘額變動案", 1000)
        first, _ = self.allocation_plan(project)["schedule_ids"]
        app = self.receipt_app(project)
        self.submit_receipt(app, "1001")
        self.assertNotIn("payment_allocation_shortcut_open", [button.key for button in app.button])
        with patch.object(payment_ui, "record_payment", side_effect=TimeoutError):
            self.submit_receipt(app, "100", allow_write=False)
            self.assertNotIn("payment_allocation_shortcut_open", [button.key for button in app.button])
        self.retry_receipt(app)
        receipt = deepcopy(app.session_state["payment_receipt_intent"])
        payment_id = receipt["result"]["payment_id"]
        self.click(app, "payment_allocation_shortcut_open")
        revision = app.session_state["payment_allocation_editor"]["revision"]
        prefix = f"payment_allocation_{payment_id}_{revision}_0"
        selector = app.selectbox(key=f"{prefix}_schedule")
        self.assertEqual(len(selector.options), 2)
        self.assertIsNone(selector.value)
        self.assertEqual(app.text_input(key=f"{prefix}_amount").value, "")
        selector.select(first)
        self.run_app(app)
        self.assertTrue(any("建議對應金額：NT$ 100" in item.value for item in app.caption))
        app.text_input(key=f"{prefix}_amount").set_value("100")
        before = self.activation_snapshot()

        def competing_allocation_then_submit(*args, **kwargs):
            self.write(payments.allocate_payment, payment_id=payment_id,
                       allocations=[{"schedule_id": first, "amount": 75}])
            return payments.allocate_payment(*args, **kwargs)

        with patch.object(payment_ui, "allocate_payment", side_effect=competing_allocation_then_submit) as allocate:
            self.submit_allocation(app)
            self.click(app, "payment_overview_refresh")
            allocate.assert_called_once()
        intent = app.session_state["payment_allocation_intent"]
        self.assertEqual(intent["status"], "rejected")
        self.assertTrue(any("付款未分配餘額不足" in item.value for item in app.error))
        self.assertTrue(any("收款已保存" in item.value for item in app.success))
        self.assertTrue(any("建議對應金額：NT$ 25" in item.value for item in app.caption))
        self.assertEqual(app.session_state["payment_receipt_intent"], receipt)
        after = self.activation_snapshot()
        self.assertEqual(after[:2], before[:2])
        self.assertEqual(after[3], before[3])
        self.assertEqual(after[5], before[5])
        self.assertEqual((len(after[2]), len(after[4])), (len(before[2]) + 1, len(before[4]) + 1))
        with closing(database.get_connection(self.path, read_only=True)) as connection:
            self.assertIsNone(connection.execute("SELECT 1 FROM operation_events WHERE request_id = ?",
                                                 (intent["request_id"],)).fetchone())

    def test_receipt_shortcut_unavailable_without_confirmed_receipt_or_eligible_period(self):
        from src import payment_ui

        project = self.project("尚無可對應期別案", 1000)
        self.allocation_plan(project, conditions=("milestone", "milestone"))
        self.allocation_plan(project, active=False)
        cancelled = self.allocation_plan(project, active=False)
        self.change_fixture_plan_status(cancelled["plan_id"], "cancelled", "payment_plan_cancel")
        app = self.receipt_app(project)
        key = "payment_allocation_shortcut_open"
        with patch.object(payment_ui, "allocate_payment", side_effect=AssertionError) as allocate:
            self.submit_receipt(app, "1001")
            self.assertNotIn(key, [button.key for button in app.button])
            with patch.object(payment_ui, "record_payment", side_effect=TimeoutError):
                self.submit_receipt(app, "100", allow_write=False)
                self.assertNotIn(key, [button.key for button in app.button])
            self.retry_receipt(app)
            self.assertTrue(any("收款已保存，目前沒有可對應的付款期別。" == item.value for item in app.info))
            self.assertNotIn(key, [button.key for button in app.button])
            allocate.assert_not_called()
        receipts, _, allocations = self.receipt_rows()
        self.assertEqual(len(receipts), 1)
        self.assertEqual(allocations, [])

    def test_allocation_t01_to_t04_t08_t09_t15_to_t19_real_multi_period_and_audit(self):
        from src import payment_ui

        other = self.project("另一付款案件", 1000)
        self.record(other, 100)
        project = self.project("多期分配案", 1000)
        plan = self.allocation_plan(project, conditions=("none", "milestone"))
        first, second = plan["schedule_ids"]
        payment = self.record(project, 600)["payment_id"]
        self.write(payments.confirm_payment_condition, schedule_id=second,
                   condition_met_date="2026-01-01", basis_date="2026-01-04")
        before = self.activation_snapshot()
        app = self.receipt_app(project)
        self.assertEqual(app.selectbox(key="payment_allocation_payment").options,
                         [f"收款 ID：{payment}｜2026-01-01"])
        self.assertTrue(any("付款來源限目前收款歷史頁面" in item.value for item in app.caption))
        self.choose_allocation(app, payment)
        self.assertTrue(any("實收金額：NT$ 600｜已分配金額：NT$ 0｜付款目前未分配：NT$ 600" in item.value
                            for item in app.caption))
        self.assertTrue(app.button(key="payment_allocation_remove").disabled)
        self.enter_allocation(app, 0, first, "250")
        self.click(app, "payment_allocation_add")
        self.enter_allocation(app, 1, second, "150")
        self.click(app, "payment_allocation_remove")
        self.assertTrue(app.button(key="payment_allocation_remove").disabled)
        self.click(app, "payment_allocation_add")
        self.enter_allocation(app, 1, second, "150")
        self.run_app(app)
        self.assertTrue(any("本次分配合計：NT$ 400｜分配後預估付款餘額：NT$ 200" in item.value
                            for item in app.caption))
        self.assertTrue(any("期別剩餘：NT$ 600｜里程碑｜已確認" in item.value for item in app.caption))
        self.assertEqual(self.activation_snapshot(), before)
        with patch.object(payment_ui, "allocate_payment", wraps=payments.allocate_payment) as allocate:
            self.submit_allocation(app)
            self.run_app(app)
            allocate.assert_called_once()
            sent = allocate.call_args.kwargs
        self.assertEqual(sent["payment_id"], payment)
        self.assertEqual(sent["allocations"], [{"schedule_id": first, "amount": 250},
                                              {"schedule_id": second, "amount": 150}])
        self.assertTrue(all(type(item["amount"]) is int for item in sent["allocations"]))
        self.assertEqual(UUID(sent["request_id"]).version, 4)
        after = self.activation_snapshot()
        for index in (0, 1, 3, 5):
            self.assertEqual(after[index], before[index])
        self.assertEqual(len(after[2]), len(before[2]) + 1)
        self.assertEqual(len(after[4]), len(before[4]) + 2)
        with closing(database.get_connection(self.path, read_only=True)) as connection:
            rows = connection.execute(
                """SELECT payment_id, schedule_id, amount, request_id FROM payment_allocations
                   ORDER BY schedule_id"""
            ).fetchall()
            self.assertEqual(rows, [(payment, first, 250, sent["request_id"]),
                                    (payment, second, 150, sent["request_id"])])
            self.assertEqual(connection.execute(
                """SELECT request_id, target_type, target_id FROM operation_events
                   WHERE operation_type='payment_allocate'"""
            ).fetchall(), [(sent["request_id"], "payment", payment)])
        self.assertTrue(any("收款分配已保存" in item.value for item in app.success))
        self.assertTrue(any("期別 ID" in item.value and "NT$ 250" in item.value for item in app.caption))
        self.assertEqual(self.metrics(app)["累計已收"], "NT$ 600")
        self.assertEqual(self.metrics(app)["實收未分配"], "NT$ 200")
        self.assertEqual((self.table(app)[0]["已分配金額"], self.table(app)[0]["未分配金額"]),
                         ("NT$ 400", "NT$ 200"))
        self.assertEqual([row["期別剩餘"] for row in self.table(app, 1)], ["NT$ 150", "NT$ 450"])

    def test_allocation_source_respects_current_history_page(self):
        project = self.project("分頁付款來源案", 1000)
        self.allocation_plan(project)
        ids = [self.record(project, 10)["payment_id"] for _ in range(11)]
        app = self.receipt_app(project)
        selector = app.selectbox(key="payment_allocation_payment")
        self.assertEqual(len(selector.options), 10)
        self.assertNotIn(f"收款 ID：{ids[0]}｜2026-01-01", selector.options)
        self.click(app, "payment_overview_next")
        self.assertEqual(app.selectbox(key="payment_allocation_payment").options,
                         [f"收款 ID：{ids[0]}｜2026-01-01"])

    def test_allocation_t05_t06_t14_t29_eligibility_and_identity_gates(self):
        from src import payment_ui

        project = self.project("分配資格案", 1000)
        other = self.project("不同案件", 1000)
        plan = self.allocation_plan(project, conditions=("none", "milestone"))
        first, second = plan["schedule_ids"]
        draft = self.allocation_plan(project, active=False)
        cancelled = self.allocation_plan(project, active=False)
        self.change_fixture_plan_status(cancelled["plan_id"], "cancelled", "payment_plan_cancel")
        foreign = self.allocation_plan(other)
        payment = self.record(project, 100)["payment_id"]
        with patch.object(payment_ui, "allocate_payment", side_effect=AssertionError) as allocate:
            app = self.choose_allocation(self.receipt_app(project), payment)
            key = f"payment_allocation_{payment}_0_0_schedule"
            self.assertEqual(app.selectbox(key=key).options, [f"期別 ID：{first}｜版本 1｜已生效｜第 1 期"])
            self.change_fixture_plan_status(plan["plan_id"], "frozen", "payment_plan_freeze")
            self.click(app, "payment_overview_refresh")
            self.assertEqual(app.selectbox(key=key).options, [f"期別 ID：{first}｜版本 1｜已凍結｜第 1 期"])
            self.write(payments.confirm_payment_condition, schedule_id=second,
                       condition_met_date="2026-01-01", basis_date="2026-01-04")
            self.click(app, "payment_overview_refresh")
            self.assertEqual(app.selectbox(key=key).options,
                             [f"期別 ID：{first}｜版本 1｜已凍結｜第 1 期",
                              f"期別 ID：{second}｜版本 1｜已凍結｜第 2 期"])
            for excluded in (*draft["schedule_ids"], *cancelled["schedule_ids"], *foreign["schedule_ids"]):
                self.assertFalse(any(option.startswith(f"期別 ID：{excluded}｜")
                                     for option in app.selectbox(key=key).options))
            readonly = self.choose(self.app(operator="只有操作者"), project)
            self.assertTrue(any("收款分配已停用" in item.value for item in readonly.info))
            self.assertNotIn("payment_allocation_payment", [item.key for item in readonly.selectbox])
            projects.update_project_status(project, new_status="已取消", expected_status="待開始",
                                           database_path=self.path)
            self.click(app, "payment_overview_refresh")
            self.assertTrue(any("已取消，無法新增一般收款分配" in item.value for item in app.info))
            self.assertNotIn("payment_allocation_payment", [item.key for item in app.selectbox])
            allocate.assert_not_called()

    def test_allocation_t10_to_t13_precheck_blocks_invalid_amounts_and_both_caps(self):
        from src import payment_ui

        project = self.project("分配預檢案", 1000)
        first, second = self.allocation_plan(project)["schedule_ids"]
        payment = self.record(project, 500)["payment_id"]
        before = self.activation_snapshot()
        app = self.choose_allocation(self.receipt_app(project), payment)
        with patch.object(payment_ui, "allocate_payment", side_effect=AssertionError) as allocate:
            for bad in ("", "0", "-1", "1.5", "1e2", "１２", str(2**63)):
                with self.subTest(amount=bad):
                    self.enter_allocation(app, 0, first, bad)
                    self.submit_allocation(app, allow_write=False)
                    self.assertTrue(any("正整數" in item.value for item in app.error))
            self.enter_allocation(app, 0, first, "401")
            self.submit_allocation(app, allow_write=False)
            self.assertTrue(any("期別" in item.value and "剩餘額不足" in item.value for item in app.error))
            self.enter_allocation(app, 0, first, "300")
            self.click(app, "payment_allocation_add")
            self.enter_allocation(app, 1, first, "1")
            self.submit_allocation(app, allow_write=False)
            self.assertTrue(any("不得重複" in item.value for item in app.error))
            self.enter_allocation(app, 1, second, "201")
            self.submit_allocation(app, allow_write=False)
            self.assertTrue(any("付款未分配餘額不足" in item.value for item in app.error))
            allocate.assert_not_called()
        self.assertEqual(self.activation_snapshot(), before)

    def test_allocation_t07_t20_t22_to_t25_t27_commit_then_retry_when_balance_is_exhausted(self):
        from src import payment_ui

        project = self.project("分配回傳中斷案", 1000)
        other = self.project("其他案件", 1000)
        self.allocation_plan(other)
        other_payment = self.record(other, 100)["payment_id"]
        _, schedule = self.allocation_plan(project)["schedule_ids"]
        payment = self.record(project, 600)["payment_id"]
        app = self.choose_allocation(self.receipt_app(project), payment)
        calls = []

        def commit_then_interrupt(*args, **kwargs):
            calls.append(deepcopy(kwargs))
            result = payments.allocate_payment(*args, **kwargs)
            if len(calls) == 1:
                raise TimeoutError("response lost after actual allocation commit")
            return result

        with patch.object(payment_ui, "allocate_payment", side_effect=commit_then_interrupt):
            self.enter_allocation(app, 0, schedule, "600")
            self.submit_allocation(app)
            self.assertTrue(any("未能確認分配是否已保存" in item.value for item in app.warning))
            self.assertEqual(self.metrics(app)["實收未分配"], "NT$ 0")
            self.assertEqual(self.table(app, 1)[1]["期別剩餘"], "NT$ 0")
            committed = self.activation_snapshot()
            self.assertEqual(len(committed[4]), 1)
            with closing(database.get_connection(self.path, read_only=True)) as connection:
                self.assertEqual(connection.execute(
                    """SELECT payment_id, schedule_id, amount, request_id FROM payment_allocations"""
                ).fetchall(), [(payment, schedule, 600, calls[0]["request_id"])])
                self.assertEqual(connection.execute(
                    "SELECT target_id, request_id FROM operation_events WHERE operation_type='payment_allocate'"
                ).fetchall(), [(payment, calls[0]["request_id"])])
            self.choose(app, other)
            self.assertNotIn("payment_allocation_retry", [button.key for button in app.button])
            self.assertNotIn("payment_allocation_payment", [item.key for item in app.selectbox])
            self.choose(app, project)
            self.click(app, "payment_overview_refresh")
            self.assertEqual(len(calls), 1)
            self.submit_allocation(app, retry=True)
        self.assertEqual(calls[0], calls[1])
        self.assertEqual(self.activation_snapshot(), committed)
        self.assertTrue(any("收款分配已保存" in item.value for item in app.success))
        self.choose(app, other)
        self.assertEqual(app.selectbox(key="payment_allocation_payment").options,
                         [f"收款 ID：{other_payment}｜2026-01-01"])

    def test_allocation_t21_real_uuid_conflict_preserves_original_data(self):
        from src import payment_ui

        project = self.project("分配衝突案", 1000)
        first, second = self.allocation_plan(project)["schedule_ids"]
        payment = self.record(project, 600)["payment_id"]
        request = str(uuid4())
        self.write(payments.allocate_payment, payment_id=payment,
                   allocations=[{"schedule_id": first, "amount": 100}], request_id=request)
        app = self.choose_allocation(self.receipt_app(project), payment)
        before = self.activation_snapshot()
        with patch.object(payment_ui, "uuid4", return_value=UUID(request)) as generator:
            self.enter_allocation(app, 0, second, "100")
            self.submit_allocation(app)
            generator.assert_called_once()
        self.assertTrue(any("已對應不同內容" in item.value for item in app.warning))
        self.assertTrue(any(request in item.value for item in app.caption))
        self.assertNotIn("payment_allocation_retry", [button.key for button in app.button])
        self.assertEqual(self.activation_snapshot(), before)

    def test_allocation_t26_save_survives_refresh_failure_without_resending(self):
        from src import payment_ui

        project = self.project("分配後刷新失敗案", 1000)
        first, _second = self.allocation_plan(project)["schedule_ids"]
        payment = self.record(project, 300)["payment_id"]
        app = self.choose_allocation(self.receipt_app(project), payment)
        self.enter_allocation(app, 0, first, "100")
        stored = []

        def store(*args, **kwargs):
            result = payments.allocate_payment(*args, **kwargs)
            stored.append(result)
            return result

        def fail_after_save(**kwargs):
            if stored:
                raise sqlite3.OperationalError(r"C:\private\allocation.sqlite")
            return payments.list_payment_schedules(**kwargs)

        with patch.object(payment_ui, "allocate_payment", side_effect=store) as allocate, \
             patch.object(payment_ui, "list_payment_schedules", side_effect=fail_after_save):
            self.submit_allocation(app)
            self.assertTrue(any("收款分配已保存" in item.value for item in app.success))
            self.assertEqual(app.error[0].value, "收款分配已保存，但重新查詢失敗。請重新整理收款資料。")
            self.run_app(app)
            allocate.assert_called_once()
        self.click(app, "payment_overview_refresh")
        self.assertEqual(self.metrics(app)["實收未分配"], "NT$ 200")

    def test_allocation_real_event_failure_rolls_back_and_same_request_can_retry(self):
        from src import payment_ui

        project = self.project("分配交易失敗案", 1000)
        first, second = self.allocation_plan(project)["schedule_ids"]
        payment = self.record(project, 300)["payment_id"]
        app = self.choose_allocation(self.receipt_app(project), payment)
        self.enter_allocation(app, 0, first, "100")
        self.click(app, "payment_allocation_add")
        self.enter_allocation(app, 1, second, "100")
        before = self.activation_snapshot()
        calls = []

        def fail_event_once(*args, **kwargs):
            calls.append(deepcopy(kwargs))
            if len(calls) > 1:
                return payments.allocate_payment(*args, **kwargs)

            def guarded_failure(path, **options):
                connection = database.get_connection(path, **options)
                connection.set_authorizer(
                    lambda action, table, *_: sqlite3.SQLITE_DENY
                    if action == sqlite3.SQLITE_INSERT and table == "operation_events"
                    else sqlite3.SQLITE_OK
                )
                return connection

            with patch.object(payments, "get_connection", side_effect=guarded_failure):
                try:
                    return payments.allocate_payment(*args, **kwargs)
                except sqlite3.DatabaseError as error:
                    raise sqlite3.OperationalError(r"C:\private\db.sqlite: database is locked") from error

        with patch.object(payment_ui, "allocate_payment", side_effect=fail_event_once):
            self.submit_allocation(app)
            self.assertEqual(self.activation_snapshot(), before)
            self.assertTrue(any("暫時忙碌" in item.value for item in app.warning))
            self.assertFalse(any("private" in item.value for item in app.warning))
            self.submit_allocation(app, retry=True)
        self.assertEqual(calls[0], calls[1])
        self.assertEqual(len(self.activation_snapshot()[4]), 2)

    def test_allocation_t28_all_five_operation_intents_remain_independent(self):
        project = self.project("五種意圖案", 1000)
        app = self.receipt_app(project)
        self.submit_receipt(app, "200")
        payment = app.session_state["payment_receipt_intent"]["result"]["payment_id"]
        self.draft_text(app, 0, "amount", "1000")
        self.draft_option(app, 0, "type", "milestone")
        self.draft_option(app, 0, "condition", "milestone")
        self.draft_option(app, 0, "rule", "net_30")
        self.draft_text(app, 0, "description", "交付後請款")
        self.submit_draft(app)
        plan = deepcopy(app.session_state["payment_plan_draft_intent"]["result"])
        self.choose_activation(app, plan)
        self.submit_activation(app)
        schedule = plan["schedule_ids"][0]
        self.choose_condition(app, schedule)
        self.submit_condition(app, schedule)
        keys = ("payment_receipt_intent", "payment_plan_draft_intent",
                "payment_plan_activation_intent", "payment_condition_intent")
        prior = {key: deepcopy(app.session_state[key]) for key in keys}
        self.choose_allocation(app, payment)
        self.enter_allocation(app, 0, schedule, "150")
        self.submit_allocation(app)
        self.assertEqual({key: app.session_state[key] for key in keys}, prior)
        all_keys = (*keys, "payment_allocation_intent")
        self.assertEqual(len({app.session_state[key]["request_id"] for key in all_keys}), 5)
        self.assertEqual(tuple(map(len, self.activation_snapshot())), (1, 1, 5, 1, 1, 1))

    def test_allocation_t30_to_t32_paths_and_no_automatic_setup(self):
        from src import payment_ui

        with tempfile.TemporaryDirectory() as outside:
            outside = Path(outside).resolve()
            alias = self.root / "allocation-alias"
            if os.name == "nt":
                from _winapi import CreateJunction
                CreateJunction(str(outside), str(alias))
            else:
                alias.symlink_to(outside, target_is_directory=True)
            with patch.object(sqlite3, "connect") as connect, \
                 patch.object(payment_ui, "allocate_payment", side_effect=AssertionError) as allocate:
                for path in (database.DATABASE_PATH, Path("relative.sqlite"), outside / "outside.sqlite",
                             alias / "redirect.sqlite", self.root / ".." / "escape.sqlite", None):
                    with self.subTest(path=path):
                        app = self.app(database_path=str(path) if path is not None else None,
                                       operator="可信測試操作者", operation_source="可信測試入口")
                        self.assertNotIn("payment_allocation_payment", [item.key for item in app.selectbox])
                connect.assert_not_called()
                allocate.assert_not_called()
        project = self.project("合法分配案", 1000)
        first, _second = self.allocation_plan(project)["schedule_ids"]
        payment = self.record(project, 100)["payment_id"]
        app = self.choose_allocation(self.receipt_app(project), payment)
        self.enter_allocation(app, 0, first, "50")
        with patch.object(database, "initialize_database", side_effect=AssertionError) as initialize, \
             patch.object(migrations, "migrate_v1_to_v2", side_effect=AssertionError) as migrate:
            self.submit_allocation(app)
            initialize.assert_not_called()
            migrate.assert_not_called()
