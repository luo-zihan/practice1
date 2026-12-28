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


class PaymentPlanDraftTests(unittest.TestCase):
    def setUp(self):
        self.fixture = schedule_fixtures.ScheduleQueryTests()
        self.addCleanup(self.fixture.doCleanups)
        self.fixture.setUp()
        self.path = self.fixture.path
        self.root = self.fixture.root
        self.project = self.fixture.project
        self.options = self.fixture.options
        self.request = str(uuid4())

    def create(self, schedules=None, **overrides):
        args = {
            "database_path": self.path, **self.options, "project_id": self.project,
            "schedules": [{"sequence_no": 1, "amount": 1000}] if schedules is None else schedules,
            "request_id": self.request, "operator": "驗收操作者", "operation_source": "草稿驗收",
        }
        return payments.create_payment_plan_draft(**(args | overrides))

    def read(self, sql, *params):
        with closing(database.get_connection(self.path, read_only=True)) as connection:
            return connection.execute(sql, params).fetchall()

    def counts(self):
        return self.read(
            """SELECT (SELECT COUNT(*) FROM payment_plans),
                      (SELECT COUNT(*) FROM payment_schedules),
                      (SELECT COUNT(*) FROM operation_events)"""
        )[0]

    def test_t01_t02_t03_t13_creates_ordered_draft_and_matching_event(self):
        result = self.create([{"sequence_no": 7, "amount": 600}, {"sequence_no": 2, "amount": 400}])
        plan, ids = result["plan_id"], result["schedule_ids"]
        self.assertEqual(result, {"plan_id": plan, "schedule_ids": ids, "version": 1,
                                  "status": "draft", "quote_amount": 1000,
                                  "schedule_total": 1000, "matches_quote": True})
        self.assertEqual(self.read(
            """SELECT id, project_id, status, created_by, created_request_id,
                      last_operation_id, activated_at, activation_request_id FROM payment_plans"""
        ), [(plan, self.project, "draft", "驗收操作者", self.request, self.request, None, None)])
        self.assertEqual(self.read(
            """SELECT id, project_id, plan_id, sequence_no, amount, last_operation_id
               FROM payment_schedules ORDER BY id"""
        ), [(ids[0], self.project, plan, 2, 400, self.request),
            (ids[1], self.project, plan, 7, 600, self.request)])
        event = self.read(
            """SELECT operation_type, target_type, target_id, operation_source,
                      canonical_payload, after_json, result_json
               FROM operation_events WHERE request_id = ?""", self.request,
        )[0]
        self.assertEqual(event[:4], ("payment_plan_create", "plan", plan, "草稿驗收"))
        self.assertEqual(json.loads(event[4])["operator"], "驗收操作者")
        self.assertEqual(json.loads(event[5]), result)
        self.assertEqual(json.loads(event[6]), result)
        self.assertEqual([row["is_regular_receivable"] for row in self.fixture.schedules()], [False, False])

    def test_t04_t05_missing_and_cancelled_projects_rejected(self):
        with self.assertRaises(projects.ProjectNotFoundError):
            self.create(project_id=999)
        projects.update_project_status(self.project, new_status="已取消", expected_status="待開始",
                                       database_path=self.path)
        with self.assertRaises(payments.CancelledProjectPlanError):
            self.create()
        self.assertEqual(self.counts(), (0, 0, 0))

    def test_t06_t07_duplicate_sequence_and_invalid_fields_rejected_before_connect(self):
        with patch.object(sqlite3, "connect") as connect:
            with self.assertRaisesRegex(ValueError, "重複"):
                self.create([{"sequence_no": 1}, {"sequence_no": 1}])
            for amount in (0, -1, True, 1.0, float("nan"), float("inf"), "1", 2**63):
                with self.subTest(amount=amount), self.assertRaisesRegex(ValueError, "金額"):
                    self.create([{"sequence_no": 1, "amount": amount}])
            for item in ({"sequence_no": True}, {"sequence_no": 0},
                         {"sequence_no": 1, "project_id": 3}, {}):
                with self.subTest(item=item), self.assertRaises(ValueError):
                    self.create([item])
            with self.assertRaises(ValueError):
                self.create([])
            with self.assertRaises(ValueError):
                self.create(request_id="invalid")
            with self.assertRaises(ValueError):
                self.create(operator=" ")
            connect.assert_not_called()

    def test_t08_draft_quote_comparison_and_nullable_amounts(self):
        for index, amount in enumerate((None, 50, 1000, 1200, 2**63 - 1), 1):
            with self.subTest(amount=amount):
                result = self.create([{"sequence_no": 1, "amount": amount}], request_id=str(uuid4()))
                self.assertEqual((result["version"], result["schedule_total"], result["matches_quote"]),
                                 (index, amount, None if amount is None else amount == 1000))
        exact = self.create([{"sequence_no": 1, "amount": 2**63 - 1},
                             {"sequence_no": 2, "amount": 1}], request_id=str(uuid4()))
        self.assertEqual((exact["schedule_total"], exact["matches_quote"]), (2**63, False))
        self.assertEqual(self.read("SELECT DISTINCT status FROM payment_plans"), [("draft",)])
        self.assertEqual(self.read("SELECT quote_amount FROM projects"), [(1000,)])

    def test_t09_supports_conditions_and_custom_date_without_calculating_due_dates(self):
        self.create([
            {"sequence_no": 1, "amount": 400, "installment_type": "milestone",
             "condition_type": "milestone", "condition_description": "完成交付", "due_rule": "net_30"},
            {"sequence_no": 2, "amount": 600, "installment_type": "final",
             "condition_type": "none", "due_rule": "custom_date", "custom_due_date": "2028-02-29"},
        ])
        pending, custom = self.fixture.schedules()
        self.assertEqual((pending["condition_type"], pending["condition_description"],
                          pending["due_rule"], pending["due_date"]),
                         ("milestone", "完成交付", "net_30", None))
        self.assertEqual(custom["due_date"], "2028-02-29")
        for changes in (
            {"due_rule": "custom_date"}, {"due_rule": "custom_date", "custom_due_date": "2027-02-29"},
            {"due_rule": "net_90"}, {"condition_type": "invented"},
            {"condition_description": 10}, {"installment_type": "invented"},
        ):
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                self.create([{"sequence_no": 1} | changes])
        self.assertEqual(self.read("SELECT COUNT(*) FROM payment_condition_confirmations"), [(0,)])

    def test_t10_next_version_per_project_preserves_older_plans(self):
        active, _ = self.fixture.setup_plan([(1, 1000, "none", "net_7", None)], version=4)
        self.fixture.setup_plan([(1, 1000, "none", "net_7", None)], version=7, status="cancelled")
        original = self.read("SELECT * FROM payment_plans ORDER BY id")
        result = self.create()
        self.assertEqual(result["version"], 8)
        self.assertEqual(self.read("SELECT * FROM payment_plans WHERE id < ? ORDER BY id",
                                   result["plan_id"]), original)
        other = self.fixture.create_project(1000)
        self.assertEqual(self.create(project_id=other, request_id=str(uuid4()))["version"], 1)
        self.assertEqual(self.read("SELECT status FROM payment_plans WHERE id = ?", active), [("active",)])

    def test_t11_t12_retry_is_normalized_and_detects_changed_audit_inputs(self):
        schedules = [{"sequence_no": 2, "amount": 400}, {"sequence_no": 1}]
        initial = self.create(schedules)
        self.assertEqual(self.create([{"sequence_no": 1, "amount": None}, schedules[0]],
                                     operator=" 驗收操作者 ", operation_source=" 草稿驗收 "), initial)
        for changes in ({"operator": "其他人"}, {"operation_source": "其他來源"},
                        {"schedules": [{"sequence_no": 1, "amount": 1}]}):
            with self.subTest(changes=changes), self.assertRaises(payments.RequestPayloadConflictError):
                payments.create_payment_plan_draft(**({
                    "database_path": self.path, **self.options, "project_id": self.project,
                    "schedules": schedules, "request_id": self.request,
                    "operator": "驗收操作者", "operation_source": "草稿驗收",
                } | changes))
        self.assertEqual(self.counts(), (1, 2, 1))

    def test_t14_real_sqlite_failures_roll_back_plan_schedules_and_event(self):
        for table in ("payment_schedules", "operation_events"):
            trace = []

            def connect(path, **kwargs):
                connection = database.get_connection(path, **kwargs)
                connection.set_trace_callback(trace.append)

                def deny(action, name, second, schema, source):
                    if action == sqlite3.SQLITE_INSERT and name == table:
                        return sqlite3.SQLITE_DENY
                    return sqlite3.SQLITE_OK

                connection.set_authorizer(deny)
                return connection

            with self.subTest(table=table), patch.object(payments, "get_connection", side_effect=connect):
                with self.assertRaises(sqlite3.DatabaseError):
                    self.create([{"sequence_no": 1}, {"sequence_no": 2}])
                self.assertTrue(any("INSERT INTO payment_plans" in sql for sql in trace))
                if table == "operation_events":
                    self.assertGreaterEqual(sum("INSERT INTO payment_schedules" in sql for sql in trace), 2)
                self.assertIn("ROLLBACK", trace)
                self.assertEqual(self.counts(), (0, 0, 0))
        self.assertEqual(self.create()["version"], 1)

    def concurrently(self, requests):
        barrier = Barrier(2)

        def worker(request):
            barrier.wait(timeout=5)
            return self.create(request_id=request)

        with ThreadPoolExecutor(max_workers=2) as pool:
            return list(pool.map(worker, requests))

    def test_t15_same_uuid_concurrent_requests_create_only_one_draft(self):
        first, second = self.concurrently([self.request, self.request])
        self.assertEqual(first, second)
        self.assertEqual(self.counts(), (1, 1, 1))

    def test_t16_distinct_uuid_concurrent_requests_get_distinct_versions(self):
        results = self.concurrently([self.request, str(uuid4())])
        self.assertEqual(sorted(result["version"] for result in results), [1, 2])
        self.assertEqual(self.counts(), (2, 2, 2))

    def test_t17_t18_existing_receipts_and_queries_unaffected(self):
        payment = self.fixture.record(150)
        original = self.read("SELECT * FROM projects"), self.read("SELECT * FROM payments")
        self.create()
        self.assertEqual((self.read("SELECT * FROM projects"), self.read("SELECT * FROM payments")), original)
        for table in ("payment_allocations", "payment_condition_confirmations"):
            self.assertEqual(self.read(f"SELECT COUNT(*) FROM {table}"), [(0,)])
        history = payments.list_payment_history(self.path, **self.options, project_id=self.project)
        self.assertEqual(history["items"][0]["payment_id"], payment)
        self.assertEqual(history["items"][0]["unallocated_amount"], 150)
        self.assertEqual(self.fixture.schedules()[0]["remaining_amount"], 1000)

    def test_t19_rejects_unsafe_paths_before_sqlite_connection(self):
        with tempfile.TemporaryDirectory() as outside:
            outside = Path(outside).resolve()
            junction = self.root / "alias"
            if os.name == "nt":
                from _winapi import CreateJunction
                CreateJunction(str(outside), str(junction))
            else:
                junction.symlink_to(outside, target_is_directory=True)
            with patch.object(sqlite3, "connect") as connect:
                for path in (database.DATABASE_PATH, Path("relative.sqlite"),
                             outside / "other.sqlite", junction / "other.sqlite",
                             self.root / ".." / "escape.sqlite"):
                    with self.subTest(path=path), self.assertRaises(ValueError):
                        self.create(database_path=path)
                with self.assertRaises(FileNotFoundError):
                    self.create(database_path=self.root / "missing.sqlite")
                connect.assert_not_called()

    def test_t20_real_foreign_keys_and_activation_trigger_are_enabled(self):
        trace = []

        def connect(path, **kwargs):
            connection = database.get_connection(path, **kwargs)
            self.assertFalse(connection.in_transaction)
            self.assertEqual(connection.execute("PRAGMA foreign_keys").fetchone(), (1,))
            connection.set_trace_callback(trace.append)
            return connection

        with patch.object(payments, "get_connection", side_effect=connect):
            result = self.create([{"sequence_no": 1, "amount": 900, "installment_type": "final",
                                   "condition_type": "none", "due_rule": "net_7"}])
        self.assertEqual(trace[0], "BEGIN IMMEDIATE")
        other = self.fixture.create_project(1000)
        with closing(database.get_connection(self.path)) as connection, connection:
            with self.assertRaisesRegex(sqlite3.IntegrityError, "FOREIGN KEY"):
                connection.execute(
                    """INSERT INTO payment_schedules
                       (project_id, plan_id, sequence_no, created_at, last_operation_id)
                       VALUES (?, ?, 2, taiwan_now(), ?)""",
                    (other, result["plan_id"], self.request),
                )
            activation = str(uuid4())
            with self.assertRaisesRegex(sqlite3.IntegrityError, "does not equal project quote"):
                connection.execute(
                    """UPDATE payment_plans SET status = 'active', activated_at = taiwan_now(),
                           activation_request_id = ?, last_operation_id = ? WHERE id = ?""",
                    (activation, activation, result["plan_id"]),
                )
        self.assertEqual(self.read("PRAGMA foreign_key_check"), [])
        self.assertEqual(self.read("SELECT status FROM payment_plans"), [("draft",)])

    def test_t21_unapproved_schema_does_not_trigger_initialization_or_migration(self):
        empty = self.root / "empty.sqlite"
        empty.touch()
        with patch.object(database, "initialize_database", side_effect=AssertionError), \
             patch.object(migrations, "migrate_v1_to_v2", side_effect=AssertionError):
            with self.assertRaises(database.SchemaError):
                self.create(database_path=empty)
        self.assertEqual(empty.read_bytes(), b"")
