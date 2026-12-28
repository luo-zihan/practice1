from contextlib import closing
import os
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import Mock, patch
from urllib.parse import urlsplit
from urllib.request import url2pathname
from uuid import uuid4

from src import database, migrations, payments, projects


class ScheduleQueryTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name).resolve()
        self.path = self.root / "schedules.sqlite"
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
        self.project = self.create_project(1000)

    def create_project(self, quote, *, path=None):
        return projects.create_project("合成客戶", "驗收案件", "", quote,
                                       "2026-12-01", path or self.path)

    def record(self, amount, *, project_id=None):
        return payments.record_payment(
            self.path, **self.options, project_id=project_id or self.project,
            amount=amount, payment_date="2026-01-01", request_id=str(uuid4()),
            operator="驗收操作者", operation_source="期別驗收",
        )["payment_id"]

    def schedules(self, *, project_id=None, path=None):
        return payments.list_payment_schedules(
            path or self.path, **self.options,
            project_id=self.project if project_id is None else project_id,
        )

    @staticmethod
    def event(connection, request, operation, target_type, target):
        connection.execute(
            """INSERT INTO operation_events
               (request_id, operation_type, created_at, operation_source, payload_version,
                canonical_payload, target_type, target_id, result_json)
               VALUES (?, ?, taiwan_now(), '期別驗收', 1, '{}', ?, ?, '{}')""",
            (request, operation, target_type, target),
        )

    def setup_plan(self, terms, *, project_id=None, version=1, status="active", path=None):
        project = project_id or self.project
        creation = str(uuid4())
        with closing(database.get_connection(path or self.path)) as connection, connection:
            plan = connection.execute(
                """INSERT INTO payment_plans
                   (project_id, version, status, created_at, created_by,
                    created_request_id, last_operation_id)
                   VALUES (?, ?, 'draft', taiwan_now(), '驗收操作者', ?, ?)""",
                (project, version, creation, creation),
            ).lastrowid
            schedules = {}
            for sequence, amount, condition, due_rule, date in terms:
                schedules[sequence] = connection.execute(
                    """INSERT INTO payment_schedules
                       (project_id, plan_id, sequence_no, installment_type, amount,
                        condition_type, condition_description, due_rule, custom_due_date,
                        created_at, last_operation_id)
                       VALUES (?, ?, ?, 'final', ?, ?, ?, ?, ?, taiwan_now(), ?)""",
                    (project, plan, sequence, amount, condition,
                     "交付驗收" if condition == "milestone" else None, due_rule, date, creation),
                ).lastrowid
            self.event(connection, creation, "payment_plan_create", "plan", plan)
            if status == "active":
                activation = str(uuid4())
                connection.execute(
                    """UPDATE payment_plans
                       SET status = 'active', activated_at = taiwan_now(),
                           activation_request_id = ?, last_operation_id = ? WHERE id = ?""",
                    (activation, activation, plan),
                )
                self.event(connection, activation, "payment_plan_activate", "plan", plan)
            elif status == "cancelled":
                cancellation = str(uuid4())
                connection.execute(
                    "UPDATE payment_plans SET status = 'cancelled', last_operation_id = ? WHERE id = ?",
                    (cancellation, plan),
                )
                self.event(connection, cancellation, "payment_plan_cancel", "plan", plan)
        return plan, schedules

    def allocate(self, payment, parts):
        request = str(uuid4())
        with closing(database.get_connection(self.path)) as connection, connection:
            connection.executemany(
                """INSERT INTO payment_allocations
                   (project_id, payment_id, schedule_id, amount, request_id, created_at)
                   VALUES (?, ?, ?, ?, ?, taiwan_now())""",
                [(self.project, payment, schedule, amount, request) for schedule, amount in parts],
            )
            self.event(connection, request, "payment_allocate", "payment", payment)

    def test_t01_t02_t03_t05_ordered_project_schedules_and_due_fields(self):
        plan, ids = self.setup_plan([
            (2, 600, "none", "custom_date", "2026-12-09"), (1, 400, "none", "net_7", None),
        ])
        other = self.create_project(1000)
        other_plan, _ = self.setup_plan([(1, 1000, "none", "net_7", None)], project_id=other)
        first, second = self.schedules()
        self.assertEqual(first, {
            "payment_plan_id": plan, "plan_version": 1, "plan_status": "active",
            "schedule_id": ids[1], "project_id": self.project, "sequence_no": 1,
            "installment_type": "final", "amount": 400, "allocated_amount": 0,
            "remaining_amount": 400, "is_regular_receivable": True,
            "condition_type": "none", "condition_description": None,
            "condition_met_date": None, "due_rule": "net_7", "due_date": None,
        })
        self.assertEqual((second["schedule_id"], second["due_date"]), (ids[2], "2026-12-09"))
        self.assertEqual([row["payment_plan_id"] for row in self.schedules(project_id=other)],
                         [other_plan])

    def test_t04_no_plan_returns_empty(self):
        self.record(100)
        self.assertEqual(self.schedules(), [])

    def test_t06_t07_t08_t09_allocations_are_counted_only_for_their_schedule(self):
        _, ids = self.setup_plan([(1, 500, "none", "net_7", None), (2, 500, "none", "net_7", None)])
        payment = self.record(500)
        self.allocate(payment, [(ids[1], 200), (ids[2], 100)])
        self.assertEqual([(row["allocated_amount"], row["remaining_amount"])
                          for row in self.schedules()], [(200, 300), (100, 400)])
        other_payment = self.record(300)
        self.allocate(other_payment, [(ids[1], 300)])
        self.assertEqual([(row["allocated_amount"], row["remaining_amount"])
                          for row in self.schedules()], [(500, 0), (100, 400)])
        summary = payments.get_project_payment_summary(self.path, **self.options, project_id=self.project)
        self.assertEqual((summary["outstanding_amount"], summary["unallocated_amount"],
                          summary["allocated_amount"]), (200, 200, 600))

    def test_t10_t11_plan_versions_frozen_and_cancelled_project(self):
        draft, _ = self.setup_plan([(1, None, None, None, None)], version=3, status="draft")
        cancelled, _ = self.setup_plan([(1, 1000, "none", "net_7", None)],
                                       version=2, status="cancelled")
        active, ids = self.setup_plan([(1, 1000, "none", "net_7", None)])
        self.allocate(self.record(100), [(ids[1], 75)])
        rows = self.schedules()
        self.assertEqual(
            [(row["payment_plan_id"], row["plan_status"], row["is_regular_receivable"])
             for row in rows],
            [(active, "active", True), (cancelled, "cancelled", False), (draft, "draft", False)],
        )
        self.assertIsNone(rows[2]["remaining_amount"])
        freeze = str(uuid4())
        with closing(database.get_connection(self.path)) as connection, connection:
            connection.execute(
                "UPDATE payment_plans SET status = 'frozen', last_operation_id = ? WHERE id = ?",
                (freeze, active),
            )
            self.event(connection, freeze, "payment_plan_freeze", "plan", active)
        self.assertEqual(self.schedules()[0]["plan_status"], "frozen")
        self.assertTrue(self.schedules()[0]["is_regular_receivable"])
        projects.update_project_status(self.project, new_status="已取消", expected_status="待開始",
                                       database_path=self.path)
        rows = self.schedules()
        self.assertFalse(any(row["is_regular_receivable"] for row in rows))
        self.assertEqual((rows[0]["plan_status"], rows[0]["allocated_amount"],
                          rows[0]["remaining_amount"]), ("frozen", 75, 925))

    def test_pending_condition_only_uses_stored_confirmation_and_due_date(self):
        _, ids = self.setup_plan([(1, 1000, "milestone", "net_30", None)])
        pending = self.schedules()[0]
        self.assertEqual((pending["condition_type"], pending["condition_description"]),
                         ("milestone", "交付驗收"))
        self.assertIsNone(pending["condition_met_date"])
        self.assertIsNone(pending["due_date"])
        request = str(uuid4())
        with closing(database.get_connection(self.path)) as connection, connection:
            connection.execute(
                """INSERT INTO payment_condition_confirmations
                   (project_id, schedule_id, condition_met_date, basis_date, due_date,
                    confirmed_at, confirmed_by, request_id)
                   VALUES (?, ?, '2026-01-02', '2026-01-04', '2026-02-03',
                           taiwan_now(), '驗收操作者', ?)""",
                (self.project, ids[1], request),
            )
            self.event(connection, request, "payment_condition_confirm", "schedule", ids[1])
        confirmed = self.schedules()[0]
        self.assertEqual((confirmed["condition_met_date"], confirmed["due_date"]),
                         ("2026-01-02", "2026-02-03"))

    def test_t12_legacy_payment_does_not_create_or_fill_schedules(self):
        # Only prepare the legacy fixture through the already approved synthetic migration.
        legacy = self.root / "legacy.sqlite"
        database.initialize_database(legacy)
        project = self.create_project(1000, path=legacy)
        with closing(database.get_connection(legacy)) as connection, connection:
            connection.execute("INSERT INTO payments VALUES (10, ?, 400, '2026-01-01')", (project,))
        migrations.migrate_v1_to_v2(legacy, **self.options)
        self.assertEqual(self.schedules(project_id=project, path=legacy), [])
        self.setup_plan([(1, 1000, "none", "net_7", None)], project_id=project, path=legacy)
        item = self.schedules(project_id=project, path=legacy)[0]
        self.assertEqual((item["allocated_amount"], item["remaining_amount"]), (0, 1000))
        history = payments.list_payment_history(legacy, **self.options, project_id=project)
        self.assertIsNone(history["items"][0]["request_id"])
        self.assertEqual(history["items"][0]["unallocated_amount"], 400)

    def test_t13_real_trigger_refuses_overallocation(self):
        _, ids = self.setup_plan([(1, 5, "none", "net_7", None), (2, 995, "none", "net_7", None)])
        payment = self.record(10)
        with self.assertRaisesRegex(sqlite3.IntegrityError, "exceeds schedule amount"):
            self.allocate(payment, [(ids[1], 6)])
        self.assertEqual(self.schedules()[0]["allocated_amount"], 0)

    def test_t13_t14_query_reports_impossible_allocation_from_isolated_read_double(self):
        maximum = 2**63 - 1
        key = (1, 1, "active", 1, self.project, 1, "final", maximum,
               "none", None, "net_7", None, None, None)
        connection = Mock(spec=sqlite3.Connection)
        connection.execute.return_value = [(*key, maximum), (*key, 1)]
        with patch.object(payments, "_read_project_payments") as snapshot:
            snapshot.return_value.__enter__.return_value = (connection, (maximum, "待開始"))
            with self.assertRaisesRegex(database.SchemaError, "期別 ID 1.*超過"):
                self.schedules()

    def test_t14_exact_integer_maximum_with_multiple_payments(self):
        maximum = 2**63 - 1
        self.project = self.create_project(maximum)
        _, ids = self.setup_plan([(1, maximum, "none", "net_7", None)])
        self.allocate(self.record(maximum - 1), [(ids[1], maximum - 1)])
        row = self.schedules()[0]
        self.assertEqual((row["allocated_amount"], row["remaining_amount"]), (maximum - 1, 1))
        self.allocate(self.record(1), [(ids[1], 1)])
        row = self.schedules()[0]
        self.assertEqual((row["allocated_amount"], row["remaining_amount"]), (maximum, 0))
        self.assertIs(type(row["allocated_amount"]), int)

    def test_t15_missing_project_and_invalid_input(self):
        with self.assertRaises(projects.ProjectNotFoundError):
            self.schedules(project_id=999)
        with patch.object(sqlite3, "connect") as connect:
            with self.assertRaises(ValueError):
                self.schedules(project_id="1 OR 1=1")
            connect.assert_not_called()

    def test_t16_t18_read_only_and_no_implicit_initialization(self):
        self.setup_plan([(1, 1000, "none", "net_7", None)])
        before = self.path.read_bytes()
        missing = self.root / "missing.sqlite"
        empty = self.root / "empty.sqlite"
        empty.touch()
        traces = []

        def connect(path, **kwargs):
            self.assertEqual(kwargs, {"read_only": True})
            connection = database.get_connection(path, **kwargs)
            connection.set_trace_callback(traces.append)
            return connection

        with patch.object(payments, "get_connection", side_effect=connect), \
             patch.object(database, "initialize_database", side_effect=AssertionError), \
             patch.object(migrations, "migrate_v1_to_v2", side_effect=AssertionError):
            self.assertEqual(len(self.schedules()), 1)
            with self.assertRaises(FileNotFoundError):
                self.schedules(path=missing)
            with self.assertRaises(database.SchemaError):
                self.schedules(path=empty)
        self.assertEqual(traces.count("PRAGMA query_only = ON"), 2)
        self.assertEqual(self.path.read_bytes(), before)
        self.assertFalse(missing.exists())
        self.assertEqual(empty.read_bytes(), b"")

    def test_t17_formal_and_escaped_paths_rejected_before_connect(self):
        with tempfile.TemporaryDirectory() as outside:
            outside = Path(outside).resolve()
            alias = self.root / "alias"
            if os.name == "nt":
                from _winapi import CreateJunction
                CreateJunction(str(outside), str(alias))
            else:
                alias.symlink_to(outside, target_is_directory=True)
            with patch.object(sqlite3, "connect") as connect:
                for path in (database.DATABASE_PATH, Path("relative.sqlite"),
                             outside / "other.sqlite", alias / "other.sqlite",
                             self.root / ".." / "escape.sqlite"):
                    with self.subTest(path=path), self.assertRaises(ValueError):
                        self.schedules(path=path)
                connect.assert_not_called()

    def test_t19_receipts_and_payment_history_still_work(self):
        payment_id = self.record(55)
        self.assertEqual(self.schedules(), [])
        history = payments.list_payment_history(self.path, **self.options, project_id=self.project)
        self.assertEqual((history["items"][0]["payment_id"], history["items"][0]["unallocated_amount"]),
                         (payment_id, 55))
