"""使用正式 API 與合成 SQLite 驗收收款作業及財務稽核。"""

from contextlib import closing
import json
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch
from urllib.parse import urlsplit
from urllib.request import url2pathname
from uuid import uuid4

from src import database, migrations, payments, projects


class PaymentWorkflowE2ETests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name).resolve()
        self.path = self.root / "workflow.sqlite"
        self.options = {"synthetic_root": self.root}
        real_connect = sqlite3.connect

        def guard(filename, *args, **kwargs):
            if filename != ":memory:":
                path = url2pathname(urlsplit(filename).path) if kwargs.get("uri") else filename
                migrations._authorized_path(path, **self.options)
            return real_connect(filename, *args, **kwargs)

        patcher = patch.object(sqlite3, "connect", side_effect=guard)
        patcher.start()
        self.addCleanup(patcher.stop)
        migrations.create_v2(self.path, **self.options)
        self.project = self.create_project(self.path)

    @staticmethod
    def create_project(path):
        return projects.create_project("合成客戶", "端到端驗收", "", 1000, "2026-12-10", path)

    def invoke(self, api, **inputs):
        defaults = {
            "database_path": self.path, **self.options, "request_id": str(uuid4()),
            "operator": "驗收操作者", "operation_source": "端到端驗收",
        }
        return api(**(defaults | inputs))

    @staticmethod
    def terms():
        return [
            {"sequence_no": 1, "amount": 400, "installment_type": "deposit",
             "condition_type": "none", "due_rule": "custom_date", "custom_due_date": "2027-01-15"},
            {"sequence_no": 2, "amount": 600, "installment_type": "milestone",
             "condition_type": "milestone", "condition_description": "交付驗收", "due_rule": "net_30"},
        ]

    def draft(self, **inputs):
        return self.invoke(payments.create_payment_plan_draft, **(
            {"project_id": self.project, "schedules": self.terms()} | inputs
        ))

    def activate(self, plan_id, **inputs):
        return self.invoke(payments.activate_payment_plan, payment_plan_id=plan_id, **inputs)

    def record(self, amount, **inputs):
        return self.invoke(payments.record_payment, **(
            {"project_id": self.project, "amount": amount, "payment_date": "2026-11-30"} | inputs
        ))

    def confirm(self, schedule_id, **inputs):
        return self.invoke(payments.confirm_payment_condition, **(
            {"schedule_id": schedule_id, "condition_met_date": "2026-11-30",
             "basis_date": "2026-12-02", "evidence_reference": "合成驗收附件"} | inputs
        ))

    def allocate(self, payment_id, parts, **inputs):
        return self.invoke(payments.allocate_payment, payment_id=payment_id, allocations=[
            {"schedule_id": schedule, "amount": amount} for schedule, amount in parts
        ], **inputs)

    def read(self, sql, *params, path=None):
        with closing(database.get_connection(path or self.path, read_only=True)) as connection:
            return connection.execute(sql, params).fetchall()

    def snapshot(self, *, path=None):
        return tuple(self.read(f"SELECT * FROM {table} ORDER BY 1", path=path) for table in (
            "projects", "payment_plans", "payment_schedules", "payments",
            "payment_condition_confirmations", "payment_allocations", "operation_events",
            "payment_settlement_approvals",
        ))

    def history(self):
        return payments.list_payment_history(self.path, **self.options, project_id=self.project)["items"]

    def summary(self):
        return payments.get_project_payment_summary(self.path, **self.options, project_id=self.project)

    def schedules(self):
        return payments.list_payment_schedules(self.path, **self.options, project_id=self.project)

    def test_t01_to_t10_full_workflow_reconciles_sqlite_and_events(self):
        requests = {step: str(uuid4()) for step in (
            "draft", "activate", "payment_1", "confirm", "allocate_1", "payment_2", "allocate_2",
        )}
        draft = self.draft(request_id=requests["draft"])
        plan, (first, second) = draft["plan_id"], draft["schedule_ids"]
        self.assertEqual((draft["status"], draft["schedule_total"], draft["matches_quote"]),
                         ("draft", 1000, True))
        self.assertTrue(all(not row["is_regular_receivable"] for row in self.schedules()))
        activated = self.activate(plan, request_id=requests["activate"])
        self.assertEqual(activated["status"], "active")
        receipt = self.record(600, request_id=requests["payment_1"])
        payment = receipt["payment_id"]
        parts = [(first, 250), (second, 150)]
        self.assertIsNone(self.schedules()[1]["condition_met_date"])
        before = self.snapshot()
        with self.assertRaisesRegex(payments.ScheduleAllocationError, "尚未確認"):
            self.allocate(payment, parts, request_id=requests["allocate_1"])
        self.assertEqual(self.snapshot(), before)

        confirmed = self.confirm(second, request_id=requests["confirm"])
        self.assertEqual((confirmed["condition_met_date"], confirmed["basis_date"], confirmed["due_date"]),
                         ("2026-11-30", "2026-12-02", "2027-01-01"))
        allocated = self.allocate(payment, parts, request_id=requests["allocate_1"])
        receipt_2 = self.record(150, request_id=requests["payment_2"])
        payment_2 = receipt_2["payment_id"]
        allocated_2 = self.allocate(payment_2, [(second, 100)], request_id=requests["allocate_2"])

        # Aggregate receipts and allocations independently to detect join fan-out.
        cash = dict(self.read("SELECT id, amount FROM payments WHERE project_id = ?", self.project))
        by_payment = dict(self.read(
            """SELECT payment_id, SUM(amount) FROM payment_allocations
               WHERE project_id = ? GROUP BY payment_id""", self.project,
        ))
        by_schedule = dict(self.read(
            """SELECT schedule_id, SUM(amount) FROM payment_allocations
               WHERE project_id = ? GROUP BY schedule_id""", self.project,
        ))
        scheduled = dict(self.read(
            "SELECT id, amount FROM payment_schedules WHERE plan_id = ? AND project_id = ?",
            plan, self.project,
        ))
        self.assertEqual(cash, {payment: 600, payment_2: 150})
        self.assertEqual(by_payment, {payment: 400, payment_2: 100})
        self.assertEqual(by_schedule, {first: 250, second: 250})
        self.assertEqual(scheduled, {first: 400, second: 600})
        self.assertEqual(sum(by_payment.values()), sum(by_schedule.values()))

        history = self.history()
        self.assertEqual([row["payment_id"] for row in history], [payment_2, payment])
        self.assertEqual([row["request_id"] for row in history], [requests["payment_2"], requests["payment_1"]])
        for row in history:
            key = row["payment_id"]
            self.assertEqual((row["amount"], row["allocated_amount"], row["unallocated_amount"]),
                             (cash[key], by_payment[key], cash[key] - by_payment[key]))
        quote = self.read("SELECT quote_amount FROM projects WHERE id = ?", self.project)[0][0]
        summary = self.summary()
        received, allocated_total = sum(cash.values()), sum(by_payment.values())
        self.assertEqual((summary["quote_amount"], summary["received_amount"], summary["outstanding_amount"],
                          summary["allocated_amount"], summary["unallocated_amount"]),
                         (quote, received, quote - received, allocated_total, received - allocated_total))
        terms = self.schedules()
        self.assertEqual([row["schedule_id"] for row in terms], [first, second])
        for row in terms:
            key = row["schedule_id"]
            self.assertEqual((row["amount"], row["allocated_amount"], row["remaining_amount"]),
                             (scheduled[key], by_schedule[key], scheduled[key] - by_schedule[key]))
        self.assertEqual((terms[1]["condition_met_date"], terms[1]["due_date"]), ("2026-11-30", "2027-01-01"))
        self.assertEqual(self.read(
            """SELECT project_id, schedule_id, condition_met_date, basis_date, due_date, request_id
               FROM payment_condition_confirmations WHERE id = ?""", confirmed["confirmation_id"],
        ), [(self.project, second, "2026-11-30", "2026-12-02", "2027-01-01", requests["confirm"])])

        audit = {
            "draft": ("payment_plan_create", "plan", plan, draft),
            "activate": ("payment_plan_activate", "plan", plan, activated),
            "payment_1": ("payment_create", "payment", payment, receipt),
            "confirm": ("payment_condition_confirm", "schedule", second, confirmed),
            "allocate_1": ("payment_allocate", "payment", payment, allocated),
            "payment_2": ("payment_create", "payment", payment_2, receipt_2),
            "allocate_2": ("payment_allocate", "payment", payment_2, allocated_2),
        }
        actual_events = {row[0]: row[1:] for row in self.read(
            """SELECT request_id, operation_type, target_type, target_id, operation_source,
                      canonical_payload, result_json, after_json FROM operation_events"""
        )}
        self.assertEqual(set(actual_events), set(requests.values()))
        for step, (operation, target, target_id, result) in audit.items():
            event = actual_events[requests[step]]
            self.assertEqual(event[:4], (operation, target, target_id, "端到端驗收"))
            self.assertEqual(json.loads(event[4])["operation_type"], operation)
            self.assertEqual(json.loads(event[5]), result)
            self.assertEqual(json.loads(event[6]), result)
        self.assertEqual(self.read(
            "SELECT created_request_id, activation_request_id FROM payment_plans WHERE id = ?", plan,
        ), [(requests["draft"], requests["activate"])])
        self.assertEqual(self.read(
            "SELECT DISTINCT last_operation_id FROM payment_schedules WHERE plan_id = ?", plan,
        ), [(requests["draft"],)])
        for step, expected_payment in (("allocate_1", payment), ("allocate_2", payment_2)):
            self.assertEqual(self.read(
                "SELECT DISTINCT payment_id FROM payment_allocations WHERE request_id = ?", requests[step],
            ), [(expected_payment,)])
            self.assertEqual([row[0] for row in self.read(
                "SELECT id FROM payment_allocations WHERE request_id = ? ORDER BY id", requests[step],
            )], audit[step][3]["allocation_ids"])
        self.assertEqual(self.read("PRAGMA foreign_key_check"), [])

    def test_t11_t12_replay_and_conflicts_leave_all_business_rows_unchanged(self):
        keys = [str(uuid4()) for _ in range(5)]
        draft = self.draft(request_id=keys[0])
        plan, (first, second) = draft["plan_id"], draft["schedule_ids"]
        active = self.activate(plan, request_id=keys[1])
        receipt = self.record(500, request_id=keys[2])
        payment = receipt["payment_id"]
        confirmation = self.confirm(second, request_id=keys[3])
        allocation = self.allocate(payment, [(first, 100), (second, 200)], request_id=keys[4])
        before = self.snapshot()
        self.assertEqual(self.draft(schedules=reversed(self.terms()), request_id=keys[0]), draft)
        self.assertEqual(self.activate(plan, request_id=keys[1]), active)
        self.assertEqual(self.record(500, request_id=keys[2]), receipt)
        self.assertEqual(self.confirm(second, request_id=keys[3]), confirmation)
        self.assertEqual(self.allocate(payment, [(second, 200), (first, 100)], request_id=keys[4]), allocation)
        changes = [
            lambda: self.draft(schedules=[{"sequence_no": 1}], request_id=keys[0]),
            lambda: self.activate(plan, request_id=keys[1], operator="另一操作者"),
            lambda: self.record(501, request_id=keys[2]),
            lambda: self.confirm(second, request_id=keys[3], basis_date="2026-12-03"),
            lambda: self.allocate(payment, [(first, 101), (second, 200)], request_id=keys[4]),
        ]
        for index, attempt in enumerate(changes):
            with self.subTest(operation=index), self.assertRaises(payments.RequestPayloadConflictError):
                attempt()
        self.assertEqual(self.snapshot(), before)

    def test_t13_cancelled_case_preserves_history_and_rejects_unauthorized_writes(self):
        draft = self.draft()
        first, second = draft["schedule_ids"]
        self.activate(draft["plan_id"])
        prior = self.record(500)
        self.allocate(prior["payment_id"], [(first, 125)])
        projects.update_project_status(self.project, new_status="已取消", expected_status="待開始",
                                       database_path=self.path)
        before = self.snapshot()
        for attempt, error in (
            (lambda: self.record(1), payments.CancelledProjectPaymentError),
            (self.draft, payments.CancelledProjectPlanError),
            (lambda: self.allocate(prior["payment_id"], [(first, 1)]), payments.CancelledProjectPaymentError),
            (lambda: self.confirm(second), payments.PaymentConditionError),
        ):
            with self.assertRaises(error):
                attempt()
        self.assertEqual(self.snapshot(), before)
        self.assertEqual(self.history()[0]["amount"], 500)
        summary = self.summary()
        self.assertEqual((summary["received_amount"], summary["outstanding_amount"],
                          summary["allocated_amount"], summary["unallocated_amount"]), (500, 0, 125, 375))
        self.assertFalse(any(row["is_regular_receivable"] for row in self.schedules()))

    def test_t14_t15_legacy_and_pre_plan_receipts_remain_real_and_allocatable(self):
        legacy = self.root / "legacy.sqlite"
        database.initialize_database(legacy)
        project = self.create_project(legacy)
        with closing(database.get_connection(legacy)) as connection, connection:
            connection.execute("INSERT INTO payments VALUES (10, ?, 300, '2026-11-30')", (project,))
        original = self.read("SELECT * FROM payments", path=legacy)
        migrations.migrate_v1_to_v2(legacy, **self.options)
        self.assertEqual(self.read("SELECT * FROM payments", path=legacy), [(*original[0], None)])
        for table in ("operation_events", "payment_plans", "payment_allocations"):
            self.assertEqual(self.read(f"SELECT COUNT(*) FROM {table}", path=legacy), [(0,)])
        recorded = self.record(200, database_path=legacy, project_id=project)
        receipt_id = recorded["payment_id"]
        plan = self.draft(database_path=legacy, project_id=project)
        first, _second = plan["schedule_ids"]
        self.activate(plan["plan_id"], database_path=legacy)
        self.assertEqual(self.read("SELECT COUNT(*) FROM payment_allocations", path=legacy), [(0,)])
        self.allocate(receipt_id, [(first, 150)], database_path=legacy)
        self.assertEqual(self.read("SELECT payment_id, amount FROM payment_allocations", path=legacy),
                         [(receipt_id, 150)])
        self.assertEqual(self.read("SELECT * FROM payments WHERE id=10", path=legacy), [(*original[0], None)])
        history = payments.list_payment_history(legacy, **self.options, project_id=project)["items"]
        self.assertEqual([(row["payment_id"], row["allocated_amount"], row["unallocated_amount"])
                          for row in history], [(receipt_id, 150, 50), (10, 0, 300)])

    def test_t16_taiwan_day_and_stored_due_dates_do_not_imply_overdue(self):
        fixed_time = "2026-11-30 00:01:00"
        with patch.object(database, "taiwan_now", return_value=fixed_time), \
             patch.object(payments, "taiwan_now", return_value=fixed_time):
            draft = self.draft()
            first, second = draft["schedule_ids"]
            self.activate(draft["plan_id"])
            before = self.snapshot()
            with self.assertRaisesRegex(ValueError, "臺灣當日"):
                self.record(50, payment_date="2026-12-01")
            with self.assertRaisesRegex(payments.PaymentConditionError, "臺灣當日"):
                self.confirm(second, condition_met_date="2026-12-01")
            self.assertEqual(self.snapshot(), before)
            self.record(50, payment_date="2026-11-30")
            confirmation = self.confirm(second, condition_met_date="2026-11-30", basis_date="2026-12-02")
            self.assertEqual(confirmation["due_date"], "2027-01-01")
            terms = self.schedules()
        self.assertEqual([(row["schedule_id"], row["due_date"], row["remaining_amount"]) for row in terms],
                         [(first, "2027-01-15", 400), (second, "2027-01-01", 600)])
        self.assertTrue(all("overdue" not in row and "is_overdue" not in row for row in terms))

    def assert_rollback(self, attempt, expected_statement):
        before = self.snapshot()
        for failure in ("event", "commit"):
            trace = []

            def connect(path, **kwargs):
                connection = database.get_connection(path, **kwargs)
                connection.set_trace_callback(trace.append)

                def authorize(action, name, second, schema, source):
                    if failure == "event" and action == sqlite3.SQLITE_INSERT and name == "operation_events":
                        return sqlite3.SQLITE_DENY
                    if failure == "commit" and action == sqlite3.SQLITE_TRANSACTION and name == "COMMIT":
                        return sqlite3.SQLITE_DENY
                    return sqlite3.SQLITE_OK

                connection.set_authorizer(authorize)
                return connection

            with self.subTest(statement=expected_statement, failure=failure), \
                 patch.object(payments, "get_connection", side_effect=connect):
                with self.assertRaises(sqlite3.DatabaseError):
                    attempt()
                self.assertTrue(any(expected_statement in sql for sql in trace))
                self.assertIn("ROLLBACK", trace)
                self.assertEqual(self.snapshot(), before)
        return attempt()

    def test_t17_every_write_api_rolls_back_on_event_or_commit_failure(self):
        requests = [str(uuid4()) for _ in range(5)]
        draft = self.assert_rollback(lambda: self.draft(request_id=requests[0]), "INSERT INTO payment_plans")
        first, second = draft["schedule_ids"]
        self.assert_rollback(lambda: self.activate(draft["plan_id"], request_id=requests[1]),
                             "UPDATE payment_plans")
        receipt = self.assert_rollback(lambda: self.record(300, request_id=requests[2]), "INSERT INTO payments")
        self.assert_rollback(lambda: self.confirm(second, request_id=requests[3]),
                             "INSERT INTO payment_condition_confirmations")
        self.assert_rollback(lambda: self.allocate(receipt["payment_id"], [(first, 50), (second, 100)],
                                                   request_id=requests[4]), "INSERT INTO payment_allocations")
        self.assertEqual(self.read("SELECT COUNT(*) FROM operation_events"), [(5,)])

    def test_t18_all_workflow_apis_reject_formal_path_before_connect(self):
        path = database.DATABASE_PATH
        writes = (
            lambda: self.draft(database_path=path),
            lambda: self.activate(1, database_path=path),
            lambda: self.record(1, database_path=path),
            lambda: self.confirm(1, database_path=path),
            lambda: self.allocate(1, [(1, 1)], database_path=path),
        )
        with patch.object(sqlite3, "connect") as connect:
            for attempt in writes:
                with self.assertRaises(ValueError):
                    attempt()
            for api in (payments.list_payment_history, payments.get_project_payment_summary,
                        payments.list_payment_schedules):
                with self.assertRaises(ValueError):
                    api(path, **self.options, project_id=self.project)
            connect.assert_not_called()

    def test_t19_workflow_runs_without_automatic_initialization_or_migration(self):
        missing = self.root / "missing.sqlite"
        with patch.object(database, "initialize_database", side_effect=AssertionError("初始化不應被呼叫")), \
             patch.object(migrations, "migrate_v1_to_v2", side_effect=AssertionError("Migration 不應被呼叫")):
            with self.assertRaises(FileNotFoundError):
                self.draft(database_path=missing)
            draft = self.draft()
            self.activate(draft["plan_id"])
            _first, second = draft["schedule_ids"]
            receipt = self.record(300)
            self.confirm(second)
            self.allocate(receipt["payment_id"], [(second, 200)])
            self.assertEqual(self.summary()["unallocated_amount"], 100)
        self.assertFalse(missing.exists())
