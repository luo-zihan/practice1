from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
import json
import os
from pathlib import Path
import sqlite3
import tempfile
from threading import Barrier
import unittest
from unittest.mock import patch
from uuid import uuid4

from src import database, migrations, payments, projects
import test_schedule_queries as schedule_fixtures


class PaymentAllocationTests(unittest.TestCase):
    def setUp(self):
        # Reuse the approved plan/event fixture and SQLite connection guard.
        self.fixture = schedule_fixtures.ScheduleQueryTests()
        self.addCleanup(self.fixture.doCleanups)
        self.fixture.setUp()
        self.path = self.fixture.path
        self.root = self.fixture.root
        self.options = self.fixture.options
        self.project = self.fixture.project
        self.request = str(uuid4())
        self.payment = self.fixture.record(600)

    def plan(self, *, status="active", project_id=None, condition="none", version=1, path=None):
        return self.fixture.setup_plan([
            (1, 400, condition, "net_7", None), (2, 600, "none", "net_7", None),
        ], status=status, project_id=project_id, version=version, path=path)

    def allocate(self, parts, **options):
        args = {
            "database_path": self.path, **self.options, "payment_id": self.payment,
            "allocations": [{"schedule_id": schedule, "amount": amount} for schedule, amount in parts],
            "request_id": self.request, "operator": "驗收操作者", "operation_source": "分配驗收",
        }
        return payments.allocate_payment(**(args | options))

    def read(self, sql, *params, path=None):
        with closing(database.get_connection(path or self.path, read_only=True)) as connection:
            return connection.execute(sql, params).fetchall()

    def assert_empty_request(self):
        for table in ("payment_allocations", "operation_events"):
            self.assertEqual(self.read(f"SELECT COUNT(*) FROM {table} WHERE request_id = ?",
                                       self.request), [(0,)])

    def test_t01_t15_t21_t22_single_allocation_and_event_match_queries(self):
        _, ids = self.plan()
        result = self.allocate([(ids[1], 100)])
        allocation_id = result["allocation_ids"][0]
        self.assertEqual(result["payment_id"], self.payment)
        self.assertEqual(self.read(
            """SELECT id, project_id, payment_id, schedule_id, amount
               FROM payment_allocations WHERE request_id = ?""", self.request,
        ), [(allocation_id, self.project, self.payment, ids[1], 100)])
        event = self.read(
            """SELECT operation_type, target_type, target_id, operation_source,
                      canonical_payload, after_json, result_json
               FROM operation_events WHERE request_id = ?""", self.request,
        )[0]
        self.assertEqual(event[:4], ("payment_allocate", "payment", self.payment, "分配驗收"))
        self.assertEqual(json.loads(event[4])["operator"], "驗收操作者")
        self.assertEqual(json.loads(event[5]), result)
        self.assertEqual(json.loads(event[6]), result)
        history = payments.list_payment_history(self.path, **self.options, project_id=self.project)["items"][0]
        self.assertEqual((history["allocated_amount"], history["unallocated_amount"]), (100, 500))
        schedule = self.fixture.schedules()[0]
        self.assertEqual((schedule["allocated_amount"], schedule["remaining_amount"]), (100, 300))
        self.assertEqual(self.read("PRAGMA foreign_key_check"), [])

    def test_t02_t13_two_schedules_and_reordered_retry(self):
        _, ids = self.plan()
        parts = [(ids[2], 200), (ids[1], 300)]
        result = self.allocate(parts)
        self.assertEqual(self.allocate(reversed(parts), operator=" 驗收操作者 ",
                                       operation_source=" 分配驗收 "), result)
        rows = self.read(
            "SELECT id, schedule_id, amount FROM payment_allocations WHERE request_id = ? ORDER BY id",
            self.request,
        )
        self.assertEqual([row[0] for row in rows], result["allocation_ids"])
        self.assertEqual([row[1:] for row in rows], [(ids[1], 300), (ids[2], 200)])
        self.assertEqual(self.read("SELECT COUNT(*) FROM operation_events WHERE request_id = ?",
                                   self.request), [(1,)])

    def test_t03_t04_t05_missing_and_cross_project_rows_rejected(self):
        _, ids = self.plan()
        foreign_project = self.fixture.create_project(1000)
        _, foreign = self.plan(project_id=foreign_project)
        with self.assertRaisesRegex(LookupError, "找不到收款"):
            self.allocate([(ids[1], 10)], payment_id=999)
        with self.assertRaisesRegex(LookupError, "找不到付款期別"):
            self.allocate([(999, 10)])
        with self.assertRaisesRegex(payments.ScheduleAllocationError, "同一案件"):
            self.allocate([(foreign[1], 10)])
        self.assert_empty_request()

    def test_t06_t07_invalid_amounts_and_duplicate_schedule_rejected(self):
        _, ids = self.plan()
        with patch.object(sqlite3, "connect") as connect:
            for amount in (0, -1, True, float("nan"), float("inf"), 1.0, "100", 2**63):
                with self.subTest(amount=amount), self.assertRaisesRegex(ValueError, "正整數"):
                    self.allocate([(ids[1], amount)])
            with self.assertRaisesRegex(ValueError, "重複"):
                self.allocate([(ids[1], 100), (ids[1], 100)])
            with self.assertRaisesRegex(ValueError, "至少"):
                self.allocate([])
            with self.assertRaisesRegex(ValueError, "UUID"):
                self.allocate([(ids[1], 10)], request_id="invalid")
            with self.assertRaisesRegex(ValueError, "操作者"):
                self.allocate([(ids[1], 10)], operator=" ")
            connect.assert_not_called()
        self.assert_empty_request()

    def test_t08_t09_remaining_limits_include_prior_allocations(self):
        _, ids = self.plan()
        self.allocate([(ids[1], 350)], request_id=str(uuid4()))
        with self.assertRaisesRegex(payments.AllocationBalanceError, "付款"):
            self.allocate([(ids[1], 25), (ids[2], 226)])
        with self.assertRaisesRegex(payments.AllocationBalanceError, "期別"):
            self.allocate([(ids[1], 51)])
        self.assert_empty_request()
        self.allocate([(ids[1], 50), (ids[2], 200)])
        self.assertEqual(self.read("SELECT SUM(amount) FROM payment_allocations"), [(600,)])

    def test_t10_draft_and_cancelled_plan_schedules_rejected(self):
        _, draft = self.plan(status="draft")
        _, cancelled = self.plan(status="cancelled", version=2)
        for schedule in (draft[1], cancelled[1]):
            with self.assertRaisesRegex(payments.ScheduleAllocationError, "已生效"):
                self.allocate([(schedule, 10)])
        self.assert_empty_request()

    def test_t11_frozen_plan_still_requires_condition_confirmation(self):
        plan, ids = self.plan(condition="milestone")
        freeze = str(uuid4())
        with closing(database.get_connection(self.path)) as connection, connection:
            connection.execute(
                "UPDATE payment_plans SET status = 'frozen', last_operation_id = ? WHERE id = ?",
                (freeze, plan),
            )
            self.fixture.event(connection, freeze, "payment_plan_freeze", "plan", plan)
        with self.assertRaisesRegex(payments.ScheduleAllocationError, "尚未確認"):
            self.allocate([(ids[1], 10)])
        self.assert_empty_request()
        confirmation = str(uuid4())
        with closing(database.get_connection(self.path)) as connection, connection:
            connection.execute(
                """INSERT INTO payment_condition_confirmations
                   (project_id, schedule_id, condition_met_date, basis_date, due_date,
                    confirmed_at, confirmed_by, request_id)
                   VALUES (?, ?, '2026-01-01', '2026-01-01', '2026-01-08',
                           taiwan_now(), '驗收操作者', ?)""",
                (self.project, ids[1], confirmation),
            )
            self.fixture.event(connection, confirmation, "payment_condition_confirm", "schedule", ids[1])
        self.assertEqual(len(self.allocate([(ids[1], 10), (ids[2], 20)])["allocation_ids"]), 2)

    def test_t12_cancelled_project_rejects_new_allocation(self):
        _, ids = self.plan()
        projects.update_project_status(self.project, new_status="已取消", expected_status="待開始",
                                       database_path=self.path)
        with self.assertRaises(payments.CancelledProjectPaymentError):
            self.allocate([(ids[1], 10)])
        self.assert_empty_request()

    def test_t14_uuid_conflicts_include_amount_operator_source_and_other_operation(self):
        _, ids = self.plan()
        self.allocate([(ids[1], 10)])
        for parts, options in (
            ([(ids[1], 11)], {}), ([(ids[2], 10)], {}),
            ([(ids[1], 10)], {"operator": "另一人"}),
            ([(ids[1], 10)], {"operation_source": "其他來源"}),
        ):
            with self.subTest(parts=parts, options=options), \
                 self.assertRaises(payments.RequestPayloadConflictError):
                self.allocate(parts, **options)
        payment_request = self.read("SELECT request_id FROM payments WHERE id = ?", self.payment)[0][0]
        with self.assertRaises(payments.RequestPayloadConflictError):
            self.allocate([(ids[1], 10)], request_id=payment_request)
        self.assertEqual(self.read("SELECT COUNT(*) FROM payment_allocations"), [(1,)])

    def test_t16_second_allocation_failure_rolls_back_first(self):
        _, ids = self.plan()
        statements = []

        def connect(path, **kwargs):
            connection = database.get_connection(path, **kwargs)
            connection.set_trace_callback(statements.append)
            return connection

        with patch.object(payments, "get_connection", side_effect=connect):
            with self.assertRaisesRegex(LookupError, "找不到付款期別"):
                self.allocate([(ids[1], 100), (999, 100)])
        self.assertTrue(any("INSERT INTO payment_allocations" in sql for sql in statements))
        self.assertIn("ROLLBACK", statements)
        self.assert_empty_request()

    def test_t17_event_insert_failure_rolls_back_allocation_rows(self):
        _, ids = self.plan()
        statements = []

        def connect(path, **kwargs):
            connection = database.get_connection(path, **kwargs)
            connection.set_trace_callback(statements.append)

            def authorize(action, first, second, schema, source):
                if action == sqlite3.SQLITE_INSERT and first == "operation_events":
                    return sqlite3.SQLITE_DENY
                return sqlite3.SQLITE_OK

            connection.set_authorizer(authorize)
            return connection

        with patch.object(payments, "get_connection", side_effect=connect):
            with self.assertRaises(sqlite3.DatabaseError):
                self.allocate([(ids[1], 100), (ids[2], 100)])
        self.assertTrue(any("INSERT INTO payment_allocations" in sql for sql in statements))
        self.assertIn("ROLLBACK", statements)
        self.assert_empty_request()
        self.assertEqual(len(self.allocate([(ids[1], 100), (ids[2], 100)])["allocation_ids"]), 2)

    def concurrently(self, requests, parts, **options):
        barrier = Barrier(2)

        def worker(request):
            barrier.wait(timeout=5)
            try:
                return self.allocate(parts, request_id=request, **options)
            except payments.AllocationBalanceError as error:
                return error

        with ThreadPoolExecutor(max_workers=2) as pool:
            return list(pool.map(worker, requests))

    def test_t18_concurrent_distinct_requests_cannot_exceed_payment_or_schedule(self):
        _, ids = self.fixture.setup_plan([(1, 250, "none", "net_7", None),
                                         (2, 750, "none", "net_7", None)])
        second_payment = self.fixture.record(400)
        # First the payment caps two 375 requests. Then the schedule has only
        # 375 left while a separate payment covers both 200 requests.
        for payment_id, amount, expected_message in (
            (self.payment, 375, "付款"), (second_payment, 200, "期別"),
        ):
            with self.subTest(limit=expected_message):
                result = self.concurrently([str(uuid4()), str(uuid4())], [(ids[2], amount)],
                                           payment_id=payment_id)
                self.assertEqual(sum(isinstance(item, dict) for item in result), 1)
                errors = [item for item in result if isinstance(item, payments.AllocationBalanceError)]
                self.assertEqual(len(errors), 1)
                self.assertIn(expected_message, str(errors[0]))
        self.assertEqual(self.read("SELECT SUM(amount) FROM payment_allocations"), [(575,)])

    def test_t19_concurrent_same_uuid_returns_one_allocation_batch(self):
        _, ids = self.plan()
        first, second = self.concurrently([self.request, self.request], [(ids[1], 150)])
        self.assertIsInstance(first, dict)
        self.assertEqual(first, second)
        self.assertEqual(self.read("SELECT COUNT(*) FROM payment_allocations"), [(1,)])
        self.assertEqual(self.read("SELECT COUNT(*) FROM operation_events WHERE request_id = ?",
                                   self.request), [(1,)])

    def test_t20_explicit_legacy_allocation_leaves_historical_payment_unchanged(self):
        legacy = self.root / "legacy.sqlite"
        database.initialize_database(legacy)
        project = self.fixture.create_project(1000, path=legacy)
        with closing(database.get_connection(legacy)) as connection, connection:
            connection.execute("INSERT INTO payments VALUES (10, ?, 350, '2026-01-01')", (project,))
        migrations.migrate_v1_to_v2(legacy, **self.options)
        _, ids = self.plan(project_id=project, path=legacy)
        original = self.read("SELECT * FROM payments", path=legacy)
        self.allocate([(ids[1], 100)], database_path=legacy, payment_id=10)
        self.assertEqual(self.read("SELECT * FROM payments", path=legacy), original)
        self.assertIsNone(original[0][-1])
        self.assertEqual(self.read(
            "SELECT operation_type, target_id FROM operation_events WHERE request_id = ?",
            self.request, path=legacy,
        ), [("payment_allocate", 10)])

    def test_t23_unsafe_or_missing_paths_rejected_before_connect(self):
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
                        self.allocate([(1, 1)], database_path=path)
                with self.assertRaises(FileNotFoundError):
                    self.allocate([(1, 1)], database_path=self.root / "missing.sqlite")
                with self.assertRaises(TypeError):
                    payments.allocate_payment()
                connect.assert_not_called()

    def test_t24_foreign_keys_verified_before_begin_immediate(self):
        _, ids = self.plan()
        trace = []

        def connect(path, **kwargs):
            connection = database.get_connection(path, **kwargs)
            self.assertFalse(connection.in_transaction)
            self.assertEqual(connection.execute("PRAGMA foreign_keys").fetchone(), (1,))
            connection.set_trace_callback(trace.append)
            return connection

        with patch.object(payments, "get_connection", side_effect=connect):
            self.allocate([(ids[1], 10)])
        self.assertEqual(trace[0], "BEGIN IMMEDIATE")

    def test_t25_requires_approved_v2_without_implicit_initialization_or_migration(self):
        empty = self.root / "empty.sqlite"
        empty.touch()
        with patch.object(database, "initialize_database", side_effect=AssertionError), \
             patch.object(migrations, "migrate_v1_to_v2", side_effect=AssertionError):
            with self.assertRaises(database.SchemaError):
                self.allocate([(1, 1)], database_path=empty)
        self.assertEqual(empty.read_bytes(), b"")
