from contextlib import closing
import os
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch
from urllib.parse import urlsplit
from urllib.request import url2pathname
from uuid import uuid4

from src import database, migrations, payments, projects


class PaymentQueryTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name).resolve()
        self.path = self.root / "queries.sqlite"
        self.options = {"synthetic_root": self.root, "project_id": 1}
        real_connect = sqlite3.connect

        def guard(filename, *args, **kwargs):
            if filename != ":memory:":
                path = url2pathname(urlsplit(filename).path) if kwargs.get("uri") else filename
                migrations._authorized_path(path, synthetic_root=self.root)
            return real_connect(filename, *args, **kwargs)

        patcher = patch.object(sqlite3, "connect", side_effect=guard)
        patcher.start()
        self.addCleanup(patcher.stop)
        migrations.create_v2(self.path, synthetic_root=self.root)
        self.create_project(1000)

    def create_project(self, quote):
        return projects.create_project("合成客戶", "查詢案件", "", quote, "2026-12-01", self.path)

    def record(self, amount, *, project_id=1, payment_date="2026-01-01"):
        return payments.record_payment(
            self.path, synthetic_root=self.root, project_id=project_id, amount=amount,
            payment_date=payment_date, request_id=str(uuid4()),
            operator="驗收操作者", operation_source="查詢驗收",
        )["payment_id"]

    def history(self, **options):
        return payments.list_payment_history(self.path, **(self.options | options))

    def summary(self, **options):
        return payments.get_project_payment_summary(self.path, **(self.options | options))

    @staticmethod
    def event(connection, request_id, operation_type, target_type, target_id):
        connection.execute(
            """INSERT INTO operation_events
               (request_id, operation_type, created_at, operation_source, payload_version,
                canonical_payload, target_type, target_id, result_json)
               VALUES (?, ?, taiwan_now(), '合成查詢資料', 1, '{}', ?, ?, '{}')""",
            (request_id, operation_type, target_type, target_id),
        )

    def setup_plan(self, *, project_id=1, amounts=(500, 500)):
        creation, activation = str(uuid4()), str(uuid4())
        with closing(database.get_connection(self.path)) as connection, connection:
            plan = connection.execute(
                """INSERT INTO payment_plans
                   (project_id, version, status, created_at, created_by,
                    created_request_id, last_operation_id)
                   VALUES (?, 1, 'draft', taiwan_now(), '驗收操作者', ?, ?)""",
                (project_id, creation, creation),
            ).lastrowid
            schedules = [
                connection.execute(
                    """INSERT INTO payment_schedules
                       (project_id, plan_id, sequence_no, installment_type, amount,
                        condition_type, due_rule, created_at, last_operation_id)
                       VALUES (?, ?, ?, 'final', ?, 'none', 'net_7', taiwan_now(), ?)""",
                    (project_id, plan, sequence, amount, creation),
                ).lastrowid
                for sequence, amount in enumerate(amounts, 1)
            ]
            self.event(connection, creation, "payment_plan_create", "plan", plan)
            connection.execute(
                """UPDATE payment_plans SET status = 'active', activated_at = taiwan_now(),
                   activation_request_id = ?, last_operation_id = ? WHERE id = ?""",
                (activation, activation, plan),
            )
            self.event(connection, activation, "payment_plan_activate", "plan", plan)
        return schedules

    def seed_allocations(self, payment, parts, *, project_id=1):
        request = str(uuid4())
        with closing(database.get_connection(self.path)) as connection, connection:
            connection.executemany(
                """INSERT INTO payment_allocations
                   (project_id, payment_id, schedule_id, amount, request_id, created_at)
                   VALUES (?, ?, ?, ?, ?, taiwan_now())""",
                [(project_id, payment, schedule, amount, request) for schedule, amount in parts],
            )
            self.event(connection, request, "payment_allocate", "payment", payment)

    def test_t01_t05_history_has_required_fields_and_unallocated_amount(self):
        payment_id = self.record(250)
        other_project = self.create_project(900)
        self.record(100, project_id=other_project)
        with closing(database.get_connection(self.path, read_only=True)) as connection:
            request = connection.execute(
                "SELECT request_id FROM payments WHERE id = ?", (payment_id,),
            ).fetchone()[0]
        self.assertEqual(self.history(), {"items": [{
            "payment_id": payment_id, "project_id": 1, "amount": 250,
            "payment_date": "2026-01-01", "request_id": request,
            "allocated_amount": 0, "unallocated_amount": 250,
        }], "next_before_payment_id": None})
        self.assertEqual(self.summary(), {
            "project_id": 1, "status": "待開始", "quote_amount": 1000,
            "received_amount": 250, "outstanding_amount": 750,
            "allocated_amount": 0, "unallocated_amount": 250,
        })

    def test_t02_t03_keyset_pagination_handles_same_dates_and_new_inserts(self):
        first = self.record(10)
        second = self.record(10, payment_date="2026-01-02")
        third = self.record(10, payment_date="2026-01-02")
        page = self.history(limit=2)
        self.assertEqual([item["payment_id"] for item in page["items"]], [third, second])
        self.assertEqual(page["next_before_payment_id"], second)
        # A new backdated payment must not shift the existing second page.
        self.record(10, payment_date="2025-12-31")
        following = self.history(limit=2, before_payment_id=page["next_before_payment_id"])
        self.assertEqual([item["payment_id"] for item in following["items"]], [first])
        self.assertIsNone(following["next_before_payment_id"])
        self.assertEqual(self.history(before_payment_id=first), {
            "items": [], "next_before_payment_id": None,
        })
        self.assertEqual(self.history(limit=100)["next_before_payment_id"], None)
        for options in ({"limit": 0}, {"limit": True}, {"limit": 101},
                        {"before_payment_id": True}, {"before_payment_id": 2**63}):
            with self.subTest(options=options), self.assertRaises(ValueError):
                self.history(**options)

    def test_t04_empty_project_returns_empty_history_and_zero_collections(self):
        self.assertEqual(self.history(), {"items": [], "next_before_payment_id": None})
        self.assertEqual(self.summary(), {
            "project_id": 1, "status": "待開始", "quote_amount": 1000,
            "received_amount": 0, "outstanding_amount": 1000,
            "allocated_amount": 0, "unallocated_amount": 0,
        })

    def test_t06_t07_t08_partial_then_full_allocation_reflected_without_double_count(self):
        payment = self.record(500)
        self.record(200)
        first, second = self.setup_plan()
        self.seed_allocations(payment, [(first, 100), (second, 200)])
        summary = self.summary()
        self.assertEqual([summary[name] for name in (
            "received_amount", "outstanding_amount", "allocated_amount", "unallocated_amount",
        )], [700, 300, 300, 400])
        partial = self.history(before_payment_id=payment + 1, limit=1)["items"][0]
        self.assertEqual((partial["allocated_amount"], partial["unallocated_amount"]), (300, 200))
        self.seed_allocations(payment, [(first, 200)])
        full = self.history(before_payment_id=payment + 1, limit=1)["items"][0]
        self.assertEqual((full["allocated_amount"], full["unallocated_amount"]), (500, 0))
        self.assertEqual(self.summary()["unallocated_amount"], 200)

    def test_t09_legacy_null_request_survives_in_history_without_running_migration(self):
        # Seed the stored V1 row shape, then restore the exact V2 trigger before querying.
        with closing(database.get_connection(self.path)) as connection, connection:
            trigger = connection.execute(
                "SELECT sql FROM sqlite_master WHERE name = 'payments_require_request_id'",
            ).fetchone()[0]
            connection.execute("DROP TRIGGER payments_require_request_id")
            connection.execute("INSERT INTO payments VALUES (10, 1, 150, '2025-12-31', NULL)")
            connection.execute(trigger)
        self.assertEqual(self.history()["items"], [{
            "payment_id": 10, "project_id": 1, "amount": 150, "payment_date": "2025-12-31",
            "request_id": None, "allocated_amount": 0, "unallocated_amount": 150,
        }])
        self.assertEqual(self.summary()["received_amount"], 150)

    def test_t10_cancelled_project_keeps_cash_and_allocations_but_no_outstanding(self):
        payment = self.record(300)
        first, _second = self.setup_plan()
        self.seed_allocations(payment, [(first, 100)])
        projects.update_project_status(1, new_status="已取消", expected_status="待開始",
                                       database_path=self.path)
        self.assertEqual(self.summary(), {
            "project_id": 1, "status": "已取消", "quote_amount": 1000,
            "received_amount": 300, "outstanding_amount": 0,
            "allocated_amount": 100, "unallocated_amount": 200,
        })
        self.assertEqual(self.history()["items"][0]["allocated_amount"], 100)

    def test_t11_missing_project_raises_existing_business_error(self):
        for query in (self.history, self.summary):
            with self.assertRaises(projects.ProjectNotFoundError):
                query(project_id=999)

    def test_t12_exact_maximum_and_values_above_float_precision(self):
        maximum = 2**63 - 1
        project = self.create_project(maximum)
        large = maximum - 3
        payment = self.record(large, project_id=project)
        self.record(3, project_id=project)
        first, second = self.setup_plan(project_id=project, amounts=(large, 3))
        self.seed_allocations(payment, [(first, large - 1), (second, 1)], project_id=project)
        result = self.summary(project_id=project)
        self.assertEqual((result["received_amount"], result["allocated_amount"], result["unallocated_amount"]),
                         (maximum, large, 3))
        self.assertEqual(result["outstanding_amount"], 0)
        self.assertIs(type(result["received_amount"]), int)

    def test_t12_queries_fail_closed_for_invalid_allocation_totals(self):
        payment = self.record(5)
        first, second = self.setup_plan()
        # Represent damaged data in the synthetic fixture while keeping the approved schema.
        with closing(database.get_connection(self.path)) as connection, connection:
            trigger = connection.execute(
                "SELECT sql FROM sqlite_master WHERE name = 'payment_allocation_insert_guard'",
            ).fetchone()[0]
            request = str(uuid4())
            connection.execute("DROP TRIGGER payment_allocation_insert_guard")
            connection.executemany(
                """INSERT INTO payment_allocations
                   (project_id, payment_id, schedule_id, amount, request_id, created_at)
                   VALUES (1, ?, ?, ?, ?, taiwan_now())""",
                [(payment, first, 2**63 - 1, request), (payment, second, 1, request)],
            )
            self.event(connection, request, "payment_allocate", "payment", payment)
            connection.execute(trigger)
        for query in (self.history, self.summary):
            with self.assertRaisesRegex(database.SchemaError, "已分配金額超過實收"):
                query()

    def test_t13_rejects_non_integer_sql_parameters(self):
        with patch.object(sqlite3, "connect") as connect:
            for query in (self.history, self.summary):
                with self.assertRaises(ValueError):
                    query(project_id="1 OR 1=1")
            with self.assertRaises(ValueError):
                self.history(before_payment_id="1 OR 1=1")
            with self.assertRaises(ValueError):
                self.history(limit="1; DROP TABLE payments")
            connect.assert_not_called()

    def test_t14_queries_use_read_only_and_do_not_modify_database(self):
        self.record(100)
        before = self.path.read_bytes()
        calls = []
        statements = []

        def connect(path, **options):
            calls.append((path, options))
            connection = database.get_connection(path, **options)
            connection.set_trace_callback(statements.append)
            return connection

        with patch.object(payments, "get_connection", side_effect=connect):
            self.history()
            self.summary()
        self.assertEqual(calls, [(self.path, {"read_only": True})] * 2)
        self.assertEqual(statements.count("PRAGMA query_only = ON"), 2)
        self.assertEqual(self.path.read_bytes(), before)

    def test_t15_no_initialization_migration_or_database_creation(self):
        missing = self.root / "missing.sqlite"
        empty = self.root / "empty.sqlite"
        empty.touch()
        before = empty.read_bytes()
        with patch.object(database, "initialize_database", side_effect=AssertionError), \
             patch.object(migrations, "migrate_v1_to_v2", side_effect=AssertionError):
            for query in (payments.list_payment_history, payments.get_project_payment_summary):
                with self.assertRaises(FileNotFoundError):
                    query(missing, **self.options)
                with self.assertRaises(database.SchemaError):
                    query(empty, **self.options)
        self.assertFalse(missing.exists())
        self.assertEqual(empty.read_bytes(), before)

    def test_t16_paths_rejected_before_connection(self):
        with tempfile.TemporaryDirectory() as outside:
            outside = Path(outside).resolve()
            link = self.root / "alias"
            if os.name == "nt":
                from _winapi import CreateJunction
                CreateJunction(str(outside), str(link))
            else:
                link.symlink_to(outside, target_is_directory=True)
            invalid = (database.DATABASE_PATH, Path("relative.sqlite"), outside / "other.sqlite",
                       link / "other.sqlite", self.root / ".." / "escape.sqlite")
            with patch.object(sqlite3, "connect") as connect:
                for query in (payments.list_payment_history, payments.get_project_payment_summary):
                    for path in invalid:
                        with self.subTest(path=path), self.assertRaises(ValueError):
                            query(path, **self.options)
                connect.assert_not_called()

    def test_t17_record_payment_still_creates_a_queryable_event(self):
        payment_id = self.record(75)
        item = self.history()["items"][0]
        self.assertEqual((item["payment_id"], item["amount"]), (payment_id, 75))
        with closing(database.get_connection(self.path, read_only=True)) as connection:
            self.assertEqual(connection.execute(
                "SELECT operation_type, target_id FROM operation_events WHERE request_id = ?",
                (item["request_id"],),
            ).fetchone(), ("payment_create", payment_id))
