from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from decimal import Decimal
import json
import os
from pathlib import Path
import sqlite3
import tempfile
from threading import Barrier
import unittest
from unittest.mock import patch
from urllib.parse import urlsplit
from urllib.request import url2pathname
from uuid import uuid1, uuid4

from src import database, migrations, payments, projects


class RecordPaymentTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name).resolve()
        self.path = self.root / "payments.sqlite"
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
        self.project = projects.create_project("合成客戶", "測試案件", "", 1000,
                                               "2026-12-01", self.path)
        self.request = str(uuid4())

    def record(self, **overrides):
        args = {
            "database_path": self.path, **self.options, "project_id": self.project,
            "amount": 300, "payment_date": "2026-01-01", "request_id": self.request,
            "operator": "驗收操作者", "operation_source": "驗收來源",
        }
        return payments.record_payment(**(args | overrides))

    @staticmethod
    def read(path, sql, params=()):
        with closing(database.get_connection(path, read_only=True)) as connection:
            return connection.execute(sql, params).fetchall()

    def counts(self):
        return self.read(self.path, """
            SELECT (SELECT COUNT(*) FROM payments), (SELECT COUNT(*) FROM operation_events)
        """)[0]

    def test_t01_t09_t14_payment_and_event_committed_without_allocation(self):
        result = self.record()
        self.assertEqual(result, {
            "payment_id": 1, "project_id": self.project, "amount": 300,
            "payment_date": "2026-01-01", "allocation_ids": [],
        })
        self.assertEqual(self.read(self.path, "SELECT * FROM payments"), [
            (1, self.project, 300, "2026-01-01", self.request),
        ])
        event = self.read(self.path, """
            SELECT request_id, operation_type, operation_source, target_type, target_id,
                   payload_version, canonical_payload, after_json, result_json
            FROM operation_events
        """)[0]
        self.assertEqual(event[:6], (self.request, "payment_create", "驗收來源", "payment", 1, 1))
        self.assertEqual(json.loads(event[6])["operator"], "驗收操作者")
        self.assertEqual(json.loads(event[7]), result)
        self.assertEqual(json.loads(event[8]), result)
        for table in ("payment_plans", "payment_schedules", "payment_allocations"):
            self.assertEqual(self.read(self.path, f"SELECT COUNT(*) FROM {table}"), [(0,)])
        self.assertEqual(self.read(self.path, "PRAGMA foreign_key_check"), [])

    def test_t02_exact_sqlite_integer_limit(self):
        maximum = 2**63 - 1
        project = projects.create_project("客戶", "上限", "", maximum, "2026-12-01", self.path)
        self.assertEqual(self.record(project_id=project, amount=maximum)["amount"], maximum)
        self.assertEqual(self.read(self.path, "SELECT amount, typeof(amount) FROM payments"),
                         [(maximum, "integer")])
        with self.assertRaises(payments.PaymentLimitError):
            self.record(project_id=project, amount=1, request_id=str(uuid4()))

    def test_t03_rejects_non_integer_amounts_and_out_of_range_values(self):
        for amount in (0, -1, True, False, float("nan"), float("inf"), 3.0,
                       Decimal("1.25"), "100", "invalid", 2**63):
            with self.subTest(amount=amount), self.assertRaisesRegex(ValueError, "正整數"):
                self.record(amount=amount)
        self.assertEqual(self.counts(), (0, 0))

    def test_invalid_uuid_date_and_provenance_are_rejected(self):
        invalid = (
            {"project_id": True}, {"project_id": 2**63},
            {"request_id": str(uuid1())}, {"request_id": self.request.upper()},
            {"request_id": "invalid"}, {"request_id": None},
            {"payment_date": "2026-02-29"}, {"payment_date": "2026-1-1"},
            {"operator": "  "}, {"operation_source": None},
        )
        for args in invalid:
            with self.subTest(args=args), self.assertRaises(ValueError):
                self.record(**args)
        self.assertEqual(self.counts(), (0, 0))

    def test_t04_missing_project(self):
        with self.assertRaises(projects.ProjectNotFoundError):
            self.record(project_id=9999)
        self.assertEqual(self.counts(), (0, 0))

    def test_t05_rejects_excess_over_existing_payments(self):
        self.record(amount=600)
        second = str(uuid4())
        with self.assertRaises(payments.PaymentLimitError):
            self.record(amount=401, request_id=second)
        self.assertEqual(self.record(amount=400, request_id=second)["amount"], 400)
        self.assertEqual(self.counts(), (2, 2))

    def test_t06_future_date_uses_taiwan_calendar_day(self):
        with patch.object(payments, "taiwan_now", return_value="2026-07-01 00:01:00"):
            with self.assertRaisesRegex(ValueError, "臺灣當日"):
                self.record(payment_date="2026-07-02")
            self.record(payment_date="2026-07-01")
        self.assertEqual(self.counts(), (1, 1))

    def test_t07_same_semantics_returns_original_even_after_cancellation(self):
        recorded = self.record(amount=1000)
        projects.update_project_status(self.project, new_status="已取消",
                                       expected_status="待開始", database_path=self.path)
        self.assertEqual(self.record(amount=1000, operator=" 驗收操作者 ",
                                     operation_source=" 驗收來源 "), recorded)
        self.assertEqual(self.counts(), (1, 1))

    def test_t08_same_uuid_different_payload_and_operation_rejected(self):
        self.record()
        for changes in ({"amount": 301}, {"payment_date": "2026-01-02"},
                        {"operator": "另一人"}, {"operation_source": "另一來源"}):
            with self.subTest(changes=changes), self.assertRaises(payments.RequestPayloadConflictError):
                self.record(**changes)
        other_request = str(uuid4())
        with closing(database.get_connection(self.path)) as connection, connection:
            connection.execute(
                """INSERT INTO payment_plans
                   (id, project_id, version, status, created_at, created_by,
                    created_request_id, last_operation_id)
                   VALUES (1, ?, 1, 'draft', ?, ?, ?, ?)""",
                (self.project, database.taiwan_now(), "驗收操作者", other_request, other_request),
            )
            connection.execute(
                """INSERT INTO operation_events
                   (request_id, operation_type, created_at, operation_source,
                    payload_version, canonical_payload, target_type, target_id, result_json)
                   VALUES (?, 'payment_plan_create', ?, '驗收來源', 1, '{}', 'plan', 1, '{}')""",
                (other_request, database.taiwan_now()),
            )
        with self.assertRaises(payments.RequestPayloadConflictError):
            self.record(request_id=other_request)
        self.assertEqual(self.counts(), (1, 2))

    def test_t10_event_insert_and_commit_failures_roll_back_everything(self):
        for stage in ("event", "commit"):
            statements = []

            def connect(path, **kwargs):
                connection = database.get_connection(path, **kwargs)
                connection.set_trace_callback(statements.append)

                def deny(action, name, second, schema, source):
                    if stage == "event" and action == sqlite3.SQLITE_INSERT and name == "operation_events":
                        return sqlite3.SQLITE_DENY
                    if stage == "commit" and action == sqlite3.SQLITE_TRANSACTION and name == "COMMIT":
                        return sqlite3.SQLITE_DENY
                    return sqlite3.SQLITE_OK

                connection.set_authorizer(deny)
                return connection

            with self.subTest(stage=stage), patch.object(payments, "get_connection", side_effect=connect):
                with self.assertRaises(sqlite3.DatabaseError):
                    self.record()
                self.assertTrue(any("INSERT INTO payments" in sql for sql in statements))
                self.assertEqual(self.counts(), (0, 0))
        self.record()
        self.assertEqual(self.counts(), (1, 1))

    def concurrent_record(self, requests, *, amount):
        barrier = Barrier(len(requests))

        def worker(request):
            barrier.wait(timeout=5)
            try:
                return self.record(request_id=request, amount=amount)
            except payments.PaymentLimitError as error:
                return error

        with ThreadPoolExecutor(max_workers=len(requests)) as pool:
            return list(pool.map(worker, requests))

    def test_t11_concurrent_different_requests_cannot_overcollect(self):
        results = self.concurrent_record([self.request, str(uuid4())], amount=700)
        self.assertEqual(sum(isinstance(row, dict) for row in results), 1)
        self.assertEqual(sum(isinstance(row, payments.PaymentLimitError) for row in results), 1)
        self.assertEqual(self.counts(), (1, 1))
        self.assertEqual(self.read(self.path, "SELECT SUM(amount) FROM payments"), [(700,)])

    def test_t11_concurrent_same_request_creates_one_payment(self):
        first, second = self.concurrent_record([self.request, self.request], amount=700)
        self.assertIsInstance(first, dict)
        self.assertEqual(first, second)
        self.assertEqual(self.counts(), (1, 1))

    def test_t12_cancelled_project_requires_approval(self):
        projects.update_project_status(self.project, new_status="已取消",
                                       expected_status="待開始", database_path=self.path)
        with self.assertRaises(payments.CancelledProjectPaymentError):
            self.record()
        self.assertEqual(self.counts(), (0, 0))

    def test_t13_historical_v1_payments_unchanged_and_count_toward_limit(self):
        legacy = self.root / "legacy.sqlite"
        database.initialize_database(legacy)
        project = projects.create_project("客戶", "舊案", "", 1000, "2026-12-01", legacy)
        with closing(database.get_connection(legacy)) as connection, connection:
            connection.execute("INSERT INTO payments VALUES (10, ?, 850, '2026-01-01')", (project,))
        original = self.read(legacy, "SELECT * FROM payments")[0]
        migrations.migrate_v1_to_v2(legacy, **self.options)
        with self.assertRaises(payments.PaymentLimitError):
            self.record(database_path=legacy, project_id=project, amount=151)
        self.record(database_path=legacy, project_id=project, amount=150)
        self.assertEqual(self.read(legacy, "SELECT * FROM payments WHERE id = 10"), [(*original, None)])
        self.assertEqual(self.read(legacy, "SELECT target_id FROM operation_events"), [(11,)])

    def test_t15_unsafe_paths_rejected_before_connect(self):
        with tempfile.TemporaryDirectory() as outside:
            outside_path = Path(outside).resolve()
            alias = self.root / "alias"
            if os.name == "nt":
                from _winapi import CreateJunction
                CreateJunction(str(outside_path), str(alias))
            else:
                alias.symlink_to(outside_path, target_is_directory=True)
            invalid = (database.DATABASE_PATH, Path("relative.sqlite"), self.root / ".." / "escape.sqlite",
                       outside_path / "file.sqlite", alias / "file.sqlite")
            before = set(self.root.iterdir())
            with patch.object(sqlite3, "connect") as connect:
                for path in invalid:
                    with self.subTest(path=path), self.assertRaises(ValueError):
                        self.record(database_path=path)
                with self.assertRaises(TypeError):
                    payments.record_payment()
                with self.assertRaises(FileNotFoundError):
                    self.record(database_path=self.root / "missing.sqlite")
                connect.assert_not_called()
            self.assertEqual(set(self.root.iterdir()), before)
            self.assertEqual(list(outside_path.iterdir()), [])

    def test_t16_foreign_keys_enabled_before_immediate_transaction(self):
        statements = []

        def connect(path, **kwargs):
            connection = database.get_connection(path, **kwargs)
            self.assertFalse(connection.in_transaction)
            self.assertEqual(connection.execute("PRAGMA foreign_keys").fetchone(), (1,))
            connection.set_trace_callback(statements.append)
            return connection

        with patch.object(payments, "get_connection", side_effect=connect):
            self.record()
        self.assertEqual(statements[0], "BEGIN IMMEDIATE")

    def test_t17_v1_is_rejected_without_migration(self):
        legacy = self.root / "legacy.sqlite"
        database.initialize_database(legacy)
        with patch.object(migrations, "migrate_v1_to_v2", side_effect=AssertionError) as migrate:
            with self.assertRaises(database.SchemaError):
                self.record(database_path=legacy)
            migrate.assert_not_called()
        self.assertIs(migrations.inspect_version(legacy, **self.options), migrations.DatabaseVersion.V1)

    def test_t18_project_api_contract_after_payment(self):
        self.record()
        row = projects.get_project(self.project, database_path=self.path)
        self.assertEqual(projects.list_projects(database_path=self.path)[0]["id"], self.project)
        with self.assertRaises(projects.QuoteBelowPaymentsError):
            projects.update_project(self.project, client_name=row["client_name"], title="更新",
                                    description="", quote_amount=299, deadline=row["deadline"],
                                    expected_values=row, database_path=self.path)
        self.assertEqual(projects.update_project(
            self.project, client_name=row["client_name"], title="更新", description="",
            quote_amount=300, deadline=row["deadline"], expected_values=row, database_path=self.path,
        ), {"project_id": self.project, "changed": True})
        self.assertEqual(projects.get_project(self.project, database_path=self.path)["title"], "更新")
