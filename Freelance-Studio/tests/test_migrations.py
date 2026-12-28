from contextlib import closing
import hashlib
import os
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch
from urllib.parse import urlsplit
from urllib.request import url2pathname
from uuid import uuid4

from src import database, migrations, projects
from src.migrations import DatabaseVersion as Version


class MigrationTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.v1 = self.root / "legacy.sqlite"
        self.fresh = self.root / "fresh.sqlite"
        self.options = {"synthetic_root": self.root}
        self.original_connect = sqlite3.connect
        guard = patch.object(sqlite3, "connect", side_effect=self.guarded_connect)
        guard.start()
        self.addCleanup(guard.stop)

    def guarded_connect(self, filename, *args, **kwargs):
        if filename != ":memory:":
            path = url2pathname(urlsplit(filename).path) if kwargs.get("uri") else filename
            migrations._authorized_path(path, **self.options)
        return self.original_connect(filename, *args, **kwargs)

    def seed_v1(self):
        database.initialize_database(self.v1)
        with closing(database.get_connection(self.v1)) as connection, connection:
            connection.executemany(
                """INSERT INTO projects (id, client_name, title, quote_amount, status, deadline)
                   VALUES (?, '合成客戶', '驗收案件', 1000, ?, '2026-12-01')""",
                [(1, "製作中"), (2, "已取消")],
            )
            connection.executemany(
                "INSERT INTO payments VALUES (?, ?, ?, '2026-11-30')",
                [(10, 1, 200), (11, 1, 300), (20, 2, 50)],
            )

    def inspect(self, path):
        return migrations.inspect_version(path, **self.options)

    def migrate(self, path=None):
        return migrations.migrate_v1_to_v2(self.v1 if path is None else path, **self.options)

    def snapshot(self, path):
        with closing(database.get_connection(path, read_only=True)) as connection:
            return (
                database._schema(connection),
                connection.execute("PRAGMA user_version").fetchone(),
                list(connection.iterdump()),
            )

    def test_t01_upgrade_v1(self):
        self.seed_v1()
        self.assertIs(self.inspect(self.v1), Version.V1)
        self.assertTrue(self.migrate())
        self.assertIs(self.inspect(self.v1), Version.V2)

    def test_t02_fresh_v2_uses_direct_build(self):
        self.assertIs(self.inspect(self.fresh), Version.NEW)
        self.assertFalse(self.fresh.exists())
        with patch.object(migrations, "migrate_v1_to_v2", side_effect=AssertionError):
            self.assertEqual(migrations.create_v2(self.fresh, **self.options), self.fresh)
        self.assertIs(self.inspect(self.fresh), Version.V2)
        with self.assertRaises(FileExistsError):
            migrations.create_v2(self.fresh, **self.options)

    def test_t03_fresh_and_upgraded_schema_match(self):
        self.seed_v1()
        self.migrate()
        migrations.create_v2(self.fresh, **self.options)
        self.assertEqual(self.snapshot(self.fresh)[:2], self.snapshot(self.v1)[:2])

    def test_t04_t05_both_paths_write_correct_version_and_checksum(self):
        self.seed_v1()
        self.migrate()
        migrations.create_v2(self.fresh, **self.options)
        sql = migrations.SCHEMA_FILE.read_text(encoding="utf-8")
        checksum = hashlib.sha256(sql.encode("utf-8")).hexdigest()
        for path in (self.v1, self.fresh):
            with self.subTest(path=path.name), closing(database.get_connection(path)) as connection:
                self.assertEqual(connection.execute("PRAGMA user_version").fetchone(), (2,))
                self.assertEqual(connection.execute(
                    "SELECT version, checksum FROM schema_migrations"
                ).fetchall(), [(2, checksum)])

    def test_t06_repeat_upgrade_does_not_write(self):
        self.seed_v1()
        self.assertTrue(self.migrate())
        before = self.snapshot(self.v1)
        self.assertFalse(self.migrate())
        self.assertEqual(self.snapshot(self.v1), before)

    def assert_upgrade_rejected(self, path, expected):
        self.assertIs(self.inspect(path), expected)
        before = self.snapshot(path)
        with self.assertRaisesRegex(database.SchemaError, expected.value):
            self.migrate(path)
        self.assertEqual(self.snapshot(path), before)

    def test_t07_unknown_schema_and_version_are_rejected(self):
        self.seed_v1()
        with closing(database.get_connection(self.v1)) as connection, connection:
            connection.execute("CREATE TABLE unexpected (id INTEGER)")
        self.assert_upgrade_rejected(self.v1, Version.SCHEMA_DRIFT)
        with closing(database.get_connection(self.v1)) as connection, connection:
            connection.execute("PRAGMA user_version = 99")
        self.assert_upgrade_rejected(self.v1, Version.UNKNOWN)

    def test_t08_old_v2_is_rejected(self):
        migrations.create_v2(self.fresh, **self.options)
        with closing(database.get_connection(self.fresh)) as connection, connection:
            connection.execute("DROP TRIGGER operation_event_validate")
            connection.execute("UPDATE schema_migrations SET checksum = ?", ("0" * 64,))
        self.assert_upgrade_rejected(self.fresh, Version.UNSUPPORTED_V2)

    def test_t09_inconsistent_markers_and_v2_drift_are_rejected(self):
        migrations.create_v2(self.fresh, **self.options)
        with closing(database.get_connection(self.fresh)) as connection, connection:
            connection.execute("PRAGMA user_version = 0")
        self.assert_upgrade_rejected(self.fresh, Version.MARKER_MISMATCH)
        with closing(database.get_connection(self.fresh)) as connection, connection:
            connection.execute("PRAGMA user_version = 2")
            connection.execute("UPDATE schema_migrations SET checksum = ?", ("0" * 64,))
        self.assert_upgrade_rejected(self.fresh, Version.MARKER_MISMATCH)
        with closing(database.get_connection(self.fresh)) as connection, connection:
            connection.execute(
                "UPDATE schema_migrations SET checksum = ?", (migrations.V2_CHECKSUM,)
            )
            connection.execute("DROP TRIGGER operation_event_validate")
        self.assert_upgrade_rejected(self.fresh, Version.SCHEMA_DRIFT)

    def test_t10_ddl_and_version_marker_failure_roll_back(self):
        self.seed_v1()
        before = self.snapshot(self.v1)
        for deny in ("ddl", "integrity_check"):
            def connect_with_fault(path, **kwargs):
                connection = database.get_connection(path, **kwargs)
                if path == self.v1:
                    def authorize(action, name, second, schema, source):
                        if (deny == "ddl" and action == sqlite3.SQLITE_CREATE_TABLE
                                and name == "payment_schedules"):
                            return sqlite3.SQLITE_DENY
                        if action == sqlite3.SQLITE_PRAGMA and name == deny:
                            return sqlite3.SQLITE_DENY
                        return sqlite3.SQLITE_OK
                    connection.set_authorizer(authorize)
                return connection

            with self.subTest(deny=deny):
                with patch.object(migrations, "get_connection", side_effect=connect_with_fault):
                    with self.assertRaises(sqlite3.DatabaseError):
                        self.migrate()
                self.assertEqual(self.snapshot(self.v1), before)
        self.assertTrue(self.migrate())

    def test_t11_preserves_historical_payments_without_inventing_records(self):
        self.seed_v1()
        with closing(database.get_connection(self.v1)) as connection:
            before = connection.execute("SELECT * FROM payments ORDER BY id").fetchall()
        self.migrate()
        with closing(database.get_connection(self.v1)) as connection:
            self.assertEqual(connection.execute("SELECT * FROM payments ORDER BY id").fetchall(),
                             [(*row, None) for row in before])
            for table in ("operation_events", "payment_plans",
                          "payment_schedules", "payment_allocations"):
                self.assertEqual(connection.execute(f"SELECT COUNT(*) FROM {table}").fetchone(), (0,))

    def test_t12_original_triggers_keep_sql_and_protection(self):
        self.seed_v1()
        original = [row for row in self.snapshot(self.v1)[0] if row[0] == "trigger"]
        self.migrate()
        self.assertEqual(len(original), 3)
        for trigger in original:
            self.assertIn(trigger, self.snapshot(self.v1)[0])
        with closing(database.get_connection(self.v1)) as connection:
            connection.execute("BEGIN")
            # Isolate the preserved V1 update limit from V2's stricter immutability rule.
            connection.execute("DROP TRIGGER payments_no_update")
            with self.assertRaisesRegex(sqlite3.IntegrityError, "exceeds project quote"):
                connection.execute("UPDATE payments SET amount = 1000 WHERE id = 10")
            with self.assertRaisesRegex(sqlite3.IntegrityError, "exceeds project quote"):
                connection.execute(
                    "INSERT INTO payments VALUES (30, 1, 501, '2026-11-30', ?)", (str(uuid4()),)
                )
            with self.assertRaisesRegex(sqlite3.IntegrityError, "below received payments"):
                connection.execute("UPDATE projects SET quote_amount = 499 WHERE id = 1")
            connection.rollback()

    def test_t14_foreign_keys_are_on_before_the_write_transaction(self):
        self.seed_v1()
        checked = []

        def check_connection(path, **kwargs):
            connection = database.get_connection(path, **kwargs)
            if path == self.v1:
                checked.append(path)
                self.assertFalse(connection.in_transaction)
                self.assertEqual(connection.execute("PRAGMA foreign_keys").fetchone(), (1,))
            return connection

        with patch.object(migrations, "get_connection", side_effect=check_connection):
            self.assertTrue(self.migrate())
        self.assertEqual(checked, [self.v1])

    def test_t13_allocation_event_guards(self):
        self.seed_v1()
        self.migrate()
        timestamp = "2026-12-02 12:00:00"

        def event(connection, request, operation, kind, target):
            connection.execute(
                """INSERT INTO operation_events
                   (request_id, operation_type, created_at, operation_source, payload_version,
                    canonical_payload, target_type, target_id, result_json)
                   VALUES (?, ?, ?, 'test', 1, '{}', ?, ?, '{}')""",
                (request, operation, timestamp, kind, target),
            )

        def allocation(connection, payment, request, schedule=1):
            connection.execute(
                """INSERT INTO payment_allocations
                   (project_id, payment_id, schedule_id, amount, request_id, created_at)
                   VALUES (1, ?, ?, 10, ?, ?)""",
                (payment, schedule, request, timestamp),
            )

        with closing(database.get_connection(self.v1)) as connection, connection:
            creation, activation, request = (str(uuid4()) for _ in range(3))
            connection.execute(
                """INSERT INTO payment_plans
                   (id, project_id, version, status, created_at, created_by,
                    created_request_id, last_operation_id)
                   VALUES (1, 1, 1, 'draft', ?, 'test', ?, ?)""",
                (timestamp, creation, creation),
            )
            connection.executemany(
                """INSERT INTO payment_schedules
                   (id, project_id, plan_id, sequence_no, installment_type, amount,
                    condition_type, due_rule, created_at, last_operation_id)
                   VALUES (?, 1, 1, ?, 'final', 500, 'none', 'net_7', ?, ?)""",
                [(1, 1, timestamp, creation), (2, 2, timestamp, creation)],
            )
            event(connection, creation, "payment_plan_create", "plan", 1)
            connection.execute(
                """UPDATE payment_plans SET status = 'active', activated_at = ?,
                   activation_request_id = ?, last_operation_id = ? WHERE id = 1""",
                (timestamp, activation, activation),
            )
            event(connection, activation, "payment_plan_activate", "plan", 1)
            allocation(connection, 10, request)
            with self.assertRaisesRegex(sqlite3.IntegrityError, "Allocation event target"):
                event(connection, request, "payment_allocate", "payment", 11)
            with self.assertRaisesRegex(sqlite3.IntegrityError, "incompatible operation type"):
                event(connection, request, "payment_plan_create", "plan", 1)
            connection.execute("SAVEPOINT mixed")
            allocation(connection, 11, request, schedule=2)
            with self.assertRaisesRegex(sqlite3.IntegrityError, "Allocation event target"):
                event(connection, request, "payment_allocate", "payment", 10)
            connection.execute("ROLLBACK TO mixed")
            connection.execute("RELEASE mixed")
            allocation(connection, 10, request, schedule=2)
            event(connection, request, "payment_allocate", "payment", 10)
            with self.assertRaisesRegex(sqlite3.IntegrityError, "already exists"):
                allocation(connection, 11, request)
            with self.assertRaisesRegex(sqlite3.IntegrityError, "already exists"):
                connection.execute(
                    """INSERT OR REPLACE INTO operation_events
                       SELECT * FROM operation_events WHERE request_id = ?""", (request,)
                )
        with closing(database.get_connection(self.v1, read_only=True)) as connection:
            self.assertEqual(connection.execute(
                """SELECT payment_id, schedule_id FROM payment_allocations
                   WHERE request_id = ? ORDER BY schedule_id""", (request,)
            ).fetchall(), [(10, 1), (10, 2)])

    def test_t15_paths_are_rejected_before_connect_or_creation(self):
        with tempfile.TemporaryDirectory() as outside:
            outside = Path(outside).resolve()
            link = self.root / "redirect"
            if os.name == "nt":
                from _winapi import CreateJunction
                CreateJunction(str(outside), str(link))
            else:
                link.symlink_to(outside, target_is_directory=True)
            cases = (database.DATABASE_PATH, Path("relative.sqlite"),
                     self.root / ".." / "escape.sqlite", outside / "external.sqlite",
                     link / "redirected.sqlite")
            with patch.object(sqlite3, "connect") as connect:
                for entry in (migrations.create_v2, migrations.migrate_v1_to_v2,
                              migrations.inspect_version):
                    with self.assertRaises(TypeError):
                        entry(self.fresh)
                    for path in cases:
                        with self.subTest(entry=entry.__name__, path=path):
                            with self.assertRaises(ValueError):
                                entry(path, **self.options)
                connect.assert_not_called()
            self.assertFalse(self.fresh.exists())
            self.assertEqual(list(outside.iterdir()), [])

    def test_t16_legacy_init_does_not_migrate(self):
        self.seed_v1()
        before = self.snapshot(self.v1)
        database.initialize_database(self.v1)
        self.assertEqual(self.snapshot(self.v1), before)
        self.assertIs(self.inspect(self.v1), Version.V1)

    def test_t17_project_api_contract_on_v1_and_v2(self):
        self.seed_v1()
        for version in (Version.V1, Version.V2):
            with self.subTest(version=version):
                self.assertIs(self.inspect(self.v1), version)
                project = projects.create_project("客戶", "新案", "", 900, "2026-12-01", self.v1)
                original = projects.get_project(project, database_path=self.v1)
                self.assertEqual(projects.list_projects(database_path=self.v1)[0]["id"], project)
                self.assertEqual(projects.update_project(
                    project, client_name="客戶", title="更新", description="", quote_amount=901,
                    deadline="2026-12-01", expected_values=original, database_path=self.v1,
                ), {"project_id": project, "changed": True})
                self.assertEqual(projects.update_project_status(
                    project, new_status="製作中", expected_status="待開始", database_path=self.v1,
                ), {"project_id": project, "changed": True})
                if version is Version.V1:
                    self.migrate()
