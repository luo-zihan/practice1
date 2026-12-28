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


class PlanActivationTests(unittest.TestCase):
    def setUp(self):
        self.fixture = schedule_fixtures.ScheduleQueryTests()
        self.addCleanup(self.fixture.doCleanups)
        self.fixture.setUp()
        self.path = self.fixture.path
        self.root = self.fixture.root
        self.options = self.fixture.options
        self.project = self.fixture.project
        self.request = str(uuid4())

    def draft(self, terms=None, **options):
        if terms is None:
            terms = [(1, 1000, "none", "net_7", None)]
        return self.fixture.setup_plan(terms, status="draft", **options)

    def activate(self, plan, **overrides):
        args = {
            "database_path": self.path, **self.options, "payment_plan_id": plan,
            "request_id": self.request, "operator": "驗收操作者", "operation_source": "啟用驗收",
        }
        return payments.activate_payment_plan(**(args | overrides))

    def read(self, sql, *params, path=None):
        with closing(database.get_connection(path or self.path, read_only=True)) as connection:
            return connection.execute(sql, params).fetchall()

    def assert_no_activation(self, plan):
        self.assertEqual(self.read("SELECT status, activated_at, activation_request_id "
                                   "FROM payment_plans WHERE id = ?", plan), [("draft", None, None)])
        self.assertEqual(self.read("SELECT COUNT(*) FROM operation_events WHERE request_id = ?",
                                   self.request), [(0,)])

    def test_t01_t11_t12_t15_t22_plan_and_event_commit_without_rewriting_business_rows(self):
        plan, ids = self.draft([
            (2, 600, "none", "custom_date", "2026-12-08"),
            (1, 400, "milestone", "net_30", None),
        ])
        self.fixture.record(200)
        tables = ("projects", "payments", "payment_schedules", "payment_allocations",
                  "payment_condition_confirmations")
        original = {table: self.read(f"SELECT * FROM {table} ORDER BY id") for table in tables}
        result = self.activate(plan)
        self.assertEqual(result, {
            "plan_id": plan, "project_id": self.project, "version": 1,
            "status": "active", "activated_at": result["activated_at"],
        })
        row = self.read("SELECT status, activated_at, activation_request_id, last_operation_id "
                        "FROM payment_plans WHERE id = ?", plan)
        self.assertEqual(row, [("active", result["activated_at"], self.request, self.request)])
        event = self.read(
            """SELECT operation_type, target_type, target_id, operation_source, created_at,
                      canonical_payload, before_json, after_json, result_json
               FROM operation_events WHERE request_id = ?""", self.request,
        )[0]
        self.assertEqual(event[:5], ("payment_plan_activate", "plan", plan, "啟用驗收",
                                    result["activated_at"]))
        self.assertEqual(json.loads(event[5])["operator"], "驗收操作者")
        self.assertEqual(json.loads(event[6]), {"status": "draft"})
        self.assertEqual(json.loads(event[7]), result)
        self.assertEqual(json.loads(event[8]), result)
        self.assertEqual({table: self.read(f"SELECT * FROM {table} ORDER BY id") for table in tables},
                         original)
        first, second = self.fixture.schedules()
        self.assertEqual((first["schedule_id"], first["plan_status"], first["is_regular_receivable"]),
                         (ids[1], "active", True))
        self.assertIsNone(first["condition_met_date"])
        self.assertIsNone(first["due_date"])
        self.assertEqual(second["due_date"], "2026-12-08")

    def test_t02_t03_missing_plan_and_cancelled_project(self):
        plan, _ = self.draft()
        with self.assertRaisesRegex(LookupError, "找不到付款計畫"):
            self.activate(999)
        projects.update_project_status(self.project, new_status="已取消", expected_status="待開始",
                                       database_path=self.path)
        with self.assertRaises(payments.CancelledProjectPlanError):
            self.activate(plan)
        self.assert_no_activation(plan)

    def test_t04_non_draft_rejected_with_new_uuid(self):
        active, _ = self.fixture.setup_plan([(1, 1000, "none", "net_7", None)])
        cancelled, _ = self.fixture.setup_plan([(1, 1000, "none", "net_7", None)],
                                               version=2, status="cancelled")
        for plan in (active, cancelled):
            with self.subTest(plan=plan), self.assertRaisesRegex(payments.PlanActivationError, "只有草稿"):
                self.activate(plan)
        self.assertEqual(self.read("SELECT status FROM payment_plans ORDER BY version"),
                         [("active",), ("cancelled",)])

    def test_t05_t06_rejects_empty_and_unpriced_schedules(self):
        empty, _ = self.draft([])
        unpriced, _ = self.draft([(1, None, "none", "net_7", None)], version=2)
        with self.assertRaisesRegex(payments.PlanActivationError, "至少需要一筆"):
            self.activate(empty)
        with self.assertRaisesRegex(payments.PlanActivationError, "正整數金額"):
            self.activate(unpriced)
        self.assert_no_activation(empty)
        self.assert_no_activation(unpriced)

    def test_t07_uses_current_quote_and_exact_totals_including_overflow_boundary(self):
        plan, _ = self.draft()
        row = projects.get_project(self.project, database_path=self.path)
        projects.update_project(self.project, client_name=row["client_name"], title=row["title"],
                                description=row["description"], deadline=row["deadline"],
                                quote_amount=900, expected_values=row, database_path=self.path)
        overflow, _ = self.draft([(1, 2**63 - 1, "none", "net_7", None),
                                  (2, 1, "none", "net_7", None)], version=2)
        for target in (plan, overflow):
            with self.subTest(target=target), self.assertRaisesRegex(payments.PlanActivationError, "當前報價"):
                self.activate(target)
            self.assert_no_activation(target)

    def test_t08_ownership_and_sequence_constraints_hold_in_sqlite(self):
        plan, _ = self.draft()
        other = self.fixture.create_project(1000)
        original_request = self.read("SELECT created_request_id FROM payment_plans WHERE id = ?", plan)[0][0]
        with closing(database.get_connection(self.path)) as connection, connection:
            insert = """INSERT INTO payment_schedules
                        (project_id, plan_id, sequence_no, created_at, last_operation_id)
                        VALUES (?, ?, ?, taiwan_now(), ?)"""
            with self.assertRaisesRegex(sqlite3.IntegrityError, "FOREIGN KEY"):
                connection.execute(insert, (other, plan, 2, original_request))
            with self.assertRaisesRegex(sqlite3.IntegrityError, "UNIQUE"):
                connection.execute(insert, (self.project, plan, 1, original_request))
        self.activate(plan)
        self.assertEqual(self.read("SELECT project_id, sequence_no FROM payment_schedules"),
                         [(self.project, 1)])

    def test_t09_t10_effective_plan_blocks_new_activation_without_replacement(self):
        effective, _ = self.fixture.setup_plan([(1, 1000, "none", "net_7", None)])
        candidate, _ = self.draft(version=2)
        for status in ("active", "frozen"):
            if status == "frozen":
                freeze = str(uuid4())
                with closing(database.get_connection(self.path)) as connection, connection:
                    connection.execute(
                        "UPDATE payment_plans SET status = 'frozen', last_operation_id = ? WHERE id = ?",
                        (freeze, effective),
                    )
                    self.fixture.event(connection, freeze, "payment_plan_freeze", "plan", effective)
            with self.subTest(status=status):
                before = self.read("SELECT * FROM payment_plans ORDER BY id")
                with self.assertRaisesRegex(payments.PlanActivationError, "已存在"):
                    self.activate(candidate)
                self.assertEqual(self.read("SELECT * FROM payment_plans ORDER BY id"), before)
                self.assert_no_activation(candidate)

    def test_incomplete_condition_and_due_rule_follow_activation_contract(self):
        unspecified, _ = self.draft([(1, 1000, "none", None, None)])
        missing_description, _ = self.draft([(1, 1000, "other", "on_condition", None)], version=2)
        for plan, message in ((unspecified, "到期規則"), (missing_description, "說明")):
            with self.subTest(message=message), self.assertRaisesRegex(payments.PlanActivationError, message):
                self.activate(plan)
            self.assert_no_activation(plan)

    def test_t13_t14_t20_replay_keeps_timestamp_and_rejects_changed_provenance(self):
        plan, _ = self.draft()
        another, _ = self.draft(version=2)
        with patch.object(payments, "taiwan_now", return_value="2026-12-02 12:00:00"):
            result = self.activate(plan)
        with patch.object(payments, "taiwan_now", side_effect=AssertionError("replay must not get a new time")):
            self.assertEqual(self.activate(plan, operator=" 驗收操作者 ",
                                           operation_source=" 啟用驗收 "), result)
        for target, updates in ((another, {}), (plan, {"operator": "不同人"}),
                                (plan, {"operation_source": "不同來源"})):
            with self.subTest(target=target, updates=updates), \
                 self.assertRaises(payments.RequestPayloadConflictError):
                self.activate(target, **updates)
        self.assertEqual(self.read("SELECT activated_at FROM payment_plans WHERE id = ?", plan),
                         [("2026-12-02 12:00:00",)])
        self.assertEqual(self.read("SELECT COUNT(*) FROM operation_events WHERE request_id = ?",
                                   self.request), [(1,)])

    def test_t16_t17_real_sqlite_faults_roll_back_updates_and_events(self):
        plan, _ = self.draft()
        before = self.read("SELECT * FROM payment_plans WHERE id = ?", plan)
        for stage in ("update", "event", "commit"):
            trace = []

            def connect(path, **kwargs):
                connection = database.get_connection(path, **kwargs)
                connection.set_trace_callback(trace.append)

                def deny(action, name, second, schema, source):
                    if stage == "update" and action == sqlite3.SQLITE_UPDATE and name == "payment_plans":
                        return sqlite3.SQLITE_DENY
                    if stage == "event" and action == sqlite3.SQLITE_INSERT and name == "operation_events":
                        return sqlite3.SQLITE_DENY
                    if stage == "commit" and action == sqlite3.SQLITE_TRANSACTION and name == "COMMIT":
                        return sqlite3.SQLITE_DENY
                    return sqlite3.SQLITE_OK

                connection.set_authorizer(deny)
                return connection

            with self.subTest(stage=stage), patch.object(payments, "get_connection", side_effect=connect):
                with self.assertRaises(sqlite3.DatabaseError):
                    self.activate(plan)
            if stage != "update":
                self.assertTrue(any("UPDATE payment_plans" in sql for sql in trace))
            if stage == "commit":
                self.assertTrue(any("INSERT INTO operation_events" in sql for sql in trace))
            self.assertIn("ROLLBACK", trace)
            self.assertEqual(self.read("SELECT * FROM payment_plans WHERE id = ?", plan), before)
            self.assert_no_activation(plan)
        self.assertEqual(self.activate(plan)["status"], "active")

    def concurrently(self, requests):
        barrier = Barrier(2)

        def worker(pair):
            plan, request = pair
            barrier.wait(timeout=5)
            try:
                return self.activate(plan, request_id=request)
            except payments.PlanActivationError as error:
                return error

        with ThreadPoolExecutor(max_workers=2) as pool:
            return list(pool.map(worker, requests))

    def test_t18_same_uuid_concurrent_replay_creates_one_event(self):
        plan, _ = self.draft()
        first, second = self.concurrently([(plan, self.request), (plan, self.request)])
        self.assertIsInstance(first, dict)
        self.assertEqual(first, second)
        self.assertEqual(self.read("SELECT COUNT(*) FROM operation_events WHERE request_id = ?",
                                   self.request), [(1,)])

    def test_t19_concurrent_distinct_plans_leave_one_effective_plan(self):
        first, _ = self.draft()
        second, _ = self.draft(version=2)
        results = self.concurrently([(first, self.request), (second, str(uuid4()))])
        self.assertEqual(sum(isinstance(result, dict) for result in results), 1)
        self.assertEqual(sum(isinstance(result, payments.PlanActivationError) for result in results), 1)
        self.assertEqual(self.read("SELECT status FROM payment_plans ORDER BY status"),
                         [("active",), ("draft",)])
        self.assertEqual(self.read("SELECT COUNT(*) FROM operation_events "
                                   "WHERE operation_type = 'payment_plan_activate'"), [(1,)])

    def test_t21_legacy_payment_is_unchanged_and_does_not_reduce_schedule_total(self):
        legacy = self.root / "legacy.sqlite"
        database.initialize_database(legacy)
        project = self.fixture.create_project(1000, path=legacy)
        with closing(database.get_connection(legacy)) as connection, connection:
            connection.execute("INSERT INTO payments VALUES (10, ?, 300, '2026-01-01')", (project,))
        migrations.migrate_v1_to_v2(legacy, **self.options)
        plan, _ = self.draft(project_id=project, path=legacy)
        original = self.read("SELECT * FROM payments", path=legacy)
        self.assertEqual(self.activate(plan, database_path=legacy)["status"], "active")
        self.assertEqual(self.read("SELECT * FROM payments", path=legacy), original)
        self.assertIsNone(original[0][-1])
        self.assertEqual(self.read("SELECT * FROM payment_allocations", path=legacy), [])

    def test_t23_unapproved_and_missing_paths_rejected_before_sqlite_connect(self):
        with tempfile.TemporaryDirectory() as outside:
            outside = Path(outside).resolve()
            alias = self.root / "alias"
            if os.name == "nt":
                from _winapi import CreateJunction
                CreateJunction(str(outside), str(alias))
            else:
                alias.symlink_to(outside, target_is_directory=True)
            with patch.object(sqlite3, "connect") as connect:
                for path in (database.DATABASE_PATH, Path("relative.sqlite"), outside / "other.sqlite",
                             alias / "other.sqlite", self.root / ".." / "escape.sqlite"):
                    with self.subTest(path=path), self.assertRaises(ValueError):
                        self.activate(1, database_path=path)
                with self.assertRaises(FileNotFoundError):
                    self.activate(1, database_path=self.root / "missing.sqlite")
                with self.assertRaises(TypeError):
                    payments.activate_payment_plan()
                connect.assert_not_called()

    def test_t24_foreign_keys_verified_and_checks_follow_begin_immediate(self):
        plan, _ = self.draft()
        trace = []

        def connect(path, **kwargs):
            connection = database.get_connection(path, **kwargs)
            self.assertFalse(connection.in_transaction)
            self.assertEqual(connection.execute("PRAGMA foreign_keys").fetchone(), (1,))
            connection.set_trace_callback(trace.append)
            return connection

        with patch.object(payments, "get_connection", side_effect=connect):
            self.activate(plan)
        self.assertEqual(trace[0], "BEGIN IMMEDIATE")
        self.assertEqual(self.read("PRAGMA foreign_key_check"), [])

    def test_t25_unapproved_schema_does_not_initialize_or_migrate(self):
        empty = self.root / "empty.sqlite"
        empty.touch()
        with patch.object(database, "initialize_database", side_effect=AssertionError), \
             patch.object(migrations, "migrate_v1_to_v2", side_effect=AssertionError):
            with self.assertRaises(database.SchemaError):
                self.activate(1, database_path=empty)
        self.assertEqual(empty.read_bytes(), b"")
