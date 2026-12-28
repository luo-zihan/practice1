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


class ConditionConfirmationTests(unittest.TestCase):
    def setUp(self):
        self.fixture = schedule_fixtures.ScheduleQueryTests()
        self.addCleanup(self.fixture.doCleanups)
        self.fixture.setUp()
        self.path = self.fixture.path
        self.root = self.fixture.root
        self.options = self.fixture.options
        self.project = self.fixture.project
        self.request = str(uuid4())

    def plan(self, *, condition="milestone", rule="net_30", custom=None, **options):
        plan, ids = self.fixture.setup_plan([(1, 1000, condition, rule, custom)], **options)
        return plan, ids[1]

    def confirm(self, schedule, **overrides):
        args = {
            "database_path": self.path, **self.options, "schedule_id": schedule,
            "condition_met_date": "2026-01-01", "basis_date": "2026-01-04",
            "request_id": self.request, "operator": "驗收操作者", "operation_source": "條件驗收",
        }
        return payments.confirm_payment_condition(**(args | overrides))

    def read(self, sql, *params, path=None):
        with closing(database.get_connection(path or self.path, read_only=True)) as connection:
            return connection.execute(sql, params).fetchall()

    def assert_no_confirmation(self):
        self.assertEqual(self.read("SELECT COUNT(*) FROM payment_condition_confirmations"), [(0,)])
        self.assertEqual(self.read("SELECT COUNT(*) FROM operation_events WHERE request_id = ?",
                                   self.request), [(0,)])

    def test_t01_t12_t13_t18_t20_confirmation_event_and_read_model_match(self):
        _, schedule = self.plan()
        tables = ("projects", "payment_plans", "payment_schedules", "payments", "payment_allocations")
        before = {table: self.read(f"SELECT * FROM {table} ORDER BY id") for table in tables}
        self.assertIsNone(self.fixture.schedules()[0]["condition_met_date"])
        result = self.confirm(schedule, evidence_reference="驗收附件", note="待人工核實")
        self.assertEqual(result, {
            "confirmation_id": result["confirmation_id"], "project_id": self.project,
            "schedule_id": schedule, "status": "confirmed", "condition_met_date": "2026-01-01",
            "basis_date": "2026-01-04", "due_date": "2026-02-03",
            "confirmed_at": result["confirmed_at"], "confirmed_by": "驗收操作者",
            "evidence_reference": "驗收附件", "note": "待人工核實", "request_id": self.request,
        })
        self.assertEqual(self.read(
            """SELECT id, project_id, schedule_id, condition_met_date, basis_date,
                      due_date, confirmed_by, evidence_reference, note, request_id
               FROM payment_condition_confirmations"""
        ), [(result["confirmation_id"], self.project, schedule, "2026-01-01", "2026-01-04",
             "2026-02-03", "驗收操作者", "驗收附件", "待人工核實", self.request)])
        event = self.read(
            """SELECT operation_type, target_type, target_id, operation_source, created_at,
                      canonical_payload, after_json, result_json
               FROM operation_events WHERE request_id = ?""", self.request,
        )[0]
        self.assertEqual(event[:5], ("payment_condition_confirm", "schedule", schedule,
                                    "條件驗收", result["confirmed_at"]))
        self.assertEqual(json.loads(event[5])["confirmed_by"], "驗收操作者")
        self.assertEqual(json.loads(event[6]), result)
        self.assertEqual(json.loads(event[7]), result)
        self.assertEqual({table: self.read(f"SELECT * FROM {table} ORDER BY id")
                          for table in tables}, before)
        latest = self.fixture.schedules()[0]
        self.assertEqual((latest["condition_met_date"], latest["due_date"]), ("2026-01-01", "2026-02-03"))

    def test_t02_missing_schedule(self):
        with self.assertRaisesRegex(LookupError, "找不到付款期別"):
            self.confirm(999)
        self.assert_no_confirmation()

    def test_t03_composite_foreign_key_rejects_mismatched_owner_and_api_uses_schedule_owner(self):
        _, schedule = self.plan()
        other = self.fixture.create_project(1000)
        _, other_schedule = self.plan(project_id=other)
        with closing(database.get_connection(self.path)) as connection, connection:
            with self.assertRaisesRegex(sqlite3.IntegrityError, "FOREIGN KEY"):
                connection.execute(
                    """INSERT INTO payment_condition_confirmations
                       (project_id, schedule_id, condition_met_date, basis_date, due_date,
                        confirmed_at, confirmed_by, request_id)
                       VALUES (?, ?, '2026-01-01', '2026-01-01', '2026-01-08',
                               taiwan_now(), '驗收操作者', ?)""",
                    (other, schedule, str(uuid4())),
                )
        self.assertEqual(self.confirm(other_schedule)["project_id"], other)
        self.assertEqual(self.read("SELECT project_id, schedule_id FROM payment_condition_confirmations"),
                         [(other, other_schedule)])

    def test_t04_cancelled_project_rejects_confirmation(self):
        _, schedule = self.plan()
        projects.update_project_status(self.project, new_status="已取消", expected_status="待開始",
                                       database_path=self.path)
        with self.assertRaisesRegex(payments.PaymentConditionError, "未取消"):
            self.confirm(schedule)
        self.assert_no_confirmation()

    def test_t05_t07_draft_cancelled_and_non_conditional_terms_reject_confirmation(self):
        _, draft = self.plan(status="draft")
        _, cancelled = self.plan(status="cancelled", version=2)
        for schedule in (draft, cancelled):
            with self.subTest(schedule=schedule), self.assertRaisesRegex(payments.PaymentConditionError, "生效"):
                self.confirm(schedule)
        _, unconditional = self.plan(condition="none", version=3, rule="custom_date", custom="2026-02-01")
        with self.assertRaisesRegex(payments.PaymentConditionError, "不適用"):
            self.confirm(unconditional)
        self.assert_no_confirmation()

    def test_t06_frozen_plan_accepts_confirmation_without_thawing(self):
        plan, schedule = self.plan(condition="contract_signing", rule="on_condition")
        request = str(uuid4())
        with closing(database.get_connection(self.path)) as connection, connection:
            connection.execute(
                "UPDATE payment_plans SET status = 'frozen', last_operation_id = ? WHERE id = ?",
                (request, plan),
            )
            self.fixture.event(connection, request, "payment_plan_freeze", "plan", plan)
        self.assertEqual(self.confirm(schedule)["due_date"], "2026-01-04")
        self.assertEqual(self.read("SELECT status FROM payment_plans"), [("frozen",)])

    def test_t08_invalid_and_future_condition_dates_rejected(self):
        _, schedule = self.plan()
        for values in ({"condition_met_date": "2026-02-29"}, {"basis_date": "2026-1-1"},
                       {"evidence_reference": True}, {"note": 3}, {"operator": " "},
                       {"request_id": "invalid"}):
            with self.subTest(values=values), self.assertRaises(ValueError):
                self.confirm(schedule, **values)
        with patch.object(payments, "taiwan_now", return_value="2026-01-04 00:01:00"):
            with self.assertRaisesRegex(payments.PaymentConditionError, "臺灣當日"):
                self.confirm(schedule, condition_met_date="2026-01-05")
            self.assert_no_confirmation()
            self.assertEqual(self.confirm(schedule, condition_met_date="2026-01-04")["condition_met_date"],
                             "2026-01-04")

    def test_t09_t10_t11_duplicate_and_changed_request_rules(self):
        _, schedule = self.plan()
        result = self.confirm(schedule, evidence_reference="附件")
        with patch.object(payments, "taiwan_now", side_effect=AssertionError("重送不應取時")):
            self.assertEqual(self.confirm(schedule, operator=" 驗收操作者 ",
                                          operation_source=" 條件驗收 ", evidence_reference="附件"),
                             result)
        with self.assertRaises(payments.PaymentConditionAlreadyConfirmedError):
            self.confirm(schedule, request_id=str(uuid4()), evidence_reference="附件")
        for options in ({"basis_date": "2026-01-05"}, {"operator": "他人"},
                        {"operation_source": "其他來源"}, {"note": "不同"}):
            with self.subTest(options=options), self.assertRaises(payments.RequestPayloadConflictError):
                self.confirm(schedule, evidence_reference="附件", **options)
        self.assertEqual(self.read("SELECT COUNT(*) FROM payment_condition_confirmations"), [(1,)])

    def test_t14_t15_real_sqlite_rollbacks_at_confirmation_event_and_commit(self):
        _, schedule = self.plan()
        for stage in ("confirmation", "event", "commit"):
            statements = []

            def connect(path, **kwargs):
                connection = database.get_connection(path, **kwargs)
                connection.set_trace_callback(statements.append)

                def authorize(action, name, second, schema, source):
                    if action == sqlite3.SQLITE_INSERT and (
                        (stage == "confirmation" and name == "payment_condition_confirmations")
                        or (stage == "event" and name == "operation_events")
                    ):
                        return sqlite3.SQLITE_DENY
                    if stage == "commit" and action == sqlite3.SQLITE_TRANSACTION and name == "COMMIT":
                        return sqlite3.SQLITE_DENY
                    return sqlite3.SQLITE_OK

                connection.set_authorizer(authorize)
                return connection

            with self.subTest(stage=stage), patch.object(payments, "get_connection", side_effect=connect):
                with self.assertRaises(sqlite3.DatabaseError):
                    self.confirm(schedule)
            if stage != "confirmation":
                self.assertTrue(any("INSERT INTO payment_condition_confirmations" in sql for sql in statements))
            if stage == "commit":
                self.assertTrue(any("INSERT INTO operation_events" in sql for sql in statements))
            self.assertIn("ROLLBACK", statements)
            self.assert_no_confirmation()
        self.confirm(schedule)

    def concurrently(self, schedule, requests):
        barrier = Barrier(2)

        def worker(request):
            barrier.wait(timeout=5)
            try:
                return self.confirm(schedule, request_id=request)
            except payments.PaymentConditionAlreadyConfirmedError as error:
                return error

        with ThreadPoolExecutor(max_workers=2) as pool:
            return list(pool.map(worker, requests))

    def test_t16_same_uuid_concurrent_requests_get_one_result(self):
        _, schedule = self.plan()
        first, second = self.concurrently(schedule, [self.request, self.request])
        self.assertIsInstance(first, dict)
        self.assertEqual(first, second)
        self.assertEqual(self.read("SELECT COUNT(*) FROM payment_condition_confirmations"), [(1,)])
        self.assertEqual(self.read("SELECT COUNT(*) FROM operation_events WHERE request_id = ?",
                                   self.request), [(1,)])

    def test_t17_distinct_uuid_concurrent_requests_keep_unique_confirmation(self):
        _, schedule = self.plan()
        results = self.concurrently(schedule, [self.request, str(uuid4())])
        self.assertEqual(sum(isinstance(result, dict) for result in results), 1)
        self.assertEqual(sum(isinstance(result, payments.PaymentConditionAlreadyConfirmedError)
                             for result in results), 1)
        self.assertEqual(self.read("SELECT COUNT(*) FROM payment_condition_confirmations"), [(1,)])
        self.assertEqual(self.read("SELECT COUNT(*) FROM operation_events "
                                   "WHERE operation_type = 'payment_condition_confirm'"), [(1,)])

    def test_t19_only_approved_basis_and_stored_custom_date_rules(self):
        cases = [
            ("net_7", None, "2026-01-11"), ("net_15", None, "2026-01-19"),
            ("net_30", None, "2026-02-03"), ("net_45", None, "2026-02-18"),
            ("net_60", None, "2026-03-05"), ("on_condition", None, "2026-01-04"),
            ("custom_date", "2027-02-28", "2027-02-28"),
        ]
        for rule, custom, due in cases:
            with self.subTest(rule=rule):
                project = self.fixture.create_project(1000)
                _, schedule = self.plan(rule=rule, custom=custom, project_id=project)
                self.assertEqual(self.confirm(schedule, request_id=str(uuid4()))["due_date"], due)
        _, overflow = self.plan(rule="net_7")
        with self.assertRaisesRegex(payments.PaymentConditionError, "超出有效日期"):
            self.confirm(overflow, basis_date="9999-12-31")

    def test_t21_legacy_payment_data_remains_unchanged(self):
        legacy = self.root / "legacy.sqlite"
        database.initialize_database(legacy)
        project = self.fixture.create_project(1000, path=legacy)
        with closing(database.get_connection(legacy)) as connection, connection:
            connection.execute("INSERT INTO payments VALUES (10, ?, 300, '2026-01-01')", (project,))
        migrations.migrate_v1_to_v2(legacy, **self.options)
        _, schedule = self.plan(project_id=project, path=legacy)
        original = self.read("SELECT * FROM payments", path=legacy)
        self.confirm(schedule, database_path=legacy)
        self.assertEqual(self.read("SELECT * FROM payments", path=legacy), original)
        self.assertIsNone(original[0][-1])
        self.assertEqual(self.read("SELECT * FROM payment_allocations", path=legacy), [])

    def test_t22_rejects_formal_and_escaped_paths_before_sqlite(self):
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
                        self.confirm(1, database_path=path)
                with self.assertRaises(FileNotFoundError):
                    self.confirm(1, database_path=self.root / "missing.sqlite")
                with self.assertRaises(TypeError):
                    payments.confirm_payment_condition()
                connect.assert_not_called()

    def test_t23_foreign_keys_confirmed_before_begin_immediate(self):
        _, schedule = self.plan()
        trace = []

        def connect(path, **kwargs):
            connection = database.get_connection(path, **kwargs)
            self.assertFalse(connection.in_transaction)
            self.assertEqual(connection.execute("PRAGMA foreign_keys").fetchone(), (1,))
            connection.set_trace_callback(trace.append)
            return connection

        with patch.object(payments, "get_connection", side_effect=connect):
            self.confirm(schedule)
        self.assertEqual(trace[0], "BEGIN IMMEDIATE")
        self.assertEqual(self.read("PRAGMA foreign_key_check"), [])

    def test_t24_unapproved_database_is_not_initialized_or_migrated(self):
        empty = self.root / "empty.sqlite"
        empty.touch()
        with patch.object(database, "initialize_database", side_effect=AssertionError), \
             patch.object(migrations, "migrate_v1_to_v2", side_effect=AssertionError):
            with self.assertRaises(database.SchemaError):
                self.confirm(1, database_path=empty)
        self.assertEqual(empty.read_bytes(), b"")
