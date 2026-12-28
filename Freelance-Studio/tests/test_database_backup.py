from contextlib import closing
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch
from urllib.parse import urlsplit
from urllib.request import url2pathname

from src import database, database_backup, migrations


class DatabaseBackupTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name).resolve()
        self.options = {"synthetic_root": self.root}
        self.source = self.root / "source.sqlite"
        self.backup = self.root / "backup.sqlite"
        self.restored = self.root / "restored.sqlite"
        connect = sqlite3.connect

        def guard(filename, *args, **kwargs):
            if filename != ":memory:":
                path = url2pathname(urlsplit(filename).path) if kwargs.get("uri") else filename
                migrations._authorized_path(path, **self.options)
            return connect(filename, *args, **kwargs)

        patcher = patch.object(sqlite3, "connect", side_effect=guard)
        patcher.start()
        self.addCleanup(patcher.stop)

    def seed(self, *, v2=False):
        database.initialize_database(self.source)
        with closing(database.get_connection(self.source)) as connection, connection:
            connection.execute(
                """INSERT INTO projects (client_name, title, quote_amount, status, deadline)
                   VALUES ('合成客戶', '取消案件', 1000, '已取消', '2026-12-10')"""
            )
            connection.execute(
                "INSERT INTO payments VALUES (10, 1, 250, '2026-11-30')"
            )
            connection.execute(
                "INSERT INTO work_logs VALUES (20, 1, 45, '2026-11-30')"
            )
            # Ensure there are enough pages for a mid-copy interruption.
            connection.execute("UPDATE projects SET description = ? WHERE id = 1", ("歷史" * 4096,))
        if v2:
            migrations.migrate_v1_to_v2(self.source, **self.options)

    def perform_backup(self, **kwargs):
        return database_backup.backup_sqlite_database(
            self.source, self.backup, **self.options, **kwargs,
        )

    def restore(self, checksum):
        return database_backup.restore_sqlite_backup(
            self.backup, self.restored, expected_sha256=checksum, **self.options,
        )

    @staticmethod
    def digest(path):
        return hashlib.sha256(path.read_bytes()).hexdigest()

    @staticmethod
    def contents(path):
        with closing(database.get_connection(path, read_only=True)) as connection:
            version = connection.execute("PRAGMA user_version").fetchone()[0]
            ledger = connection.execute("SELECT * FROM schema_migrations").fetchall() if version else []
            return version, ledger, tuple(connection.iterdump())

    def assert_round_trip(self, *, v2):
        self.seed(v2=v2)
        original = self.contents(self.source)
        original_hash = self.digest(self.source)
        result = self.perform_backup()
        restored = self.restore(result.sha256)
        self.assertEqual((result.path, restored.path), (self.backup, self.restored))
        for path, checksum in ((self.backup, result.sha256), (self.restored, restored.sha256)):
            self.assertEqual(self.digest(path), checksum)
            self.assertEqual(self.contents(path), original)
            with closing(database.get_connection(path, read_only=True)) as connection:
                self.assertEqual(connection.execute("PRAGMA integrity_check").fetchall(), [("ok",)])
                self.assertEqual(connection.execute("PRAGMA foreign_key_check").fetchall(), [])
                historical = connection.execute("SELECT * FROM payments").fetchall()
                expected = (10, 1, 250, "2026-11-30")
                self.assertEqual(historical, [(*expected, None) if v2 else expected])
        self.assertEqual(original[0], 2 if v2 else 0)
        if v2:
            self.assertEqual(original[1][0][:2], (2, migrations.V2_CHECKSUM))
            with closing(database.get_connection(self.restored)) as connection:
                with self.assertRaisesRegex(sqlite3.IntegrityError, "immutable"):
                    connection.execute("UPDATE payments SET amount = 1 WHERE id = 10")
        self.assertEqual(self.digest(self.source), original_hash)

    def test_t01_t03_v1_backup_and_restore(self):
        self.assert_round_trip(v2=False)

    def test_t02_t04_v2_backup_and_restore(self):
        self.assert_round_trip(v2=True)

    def test_t10_t11_existing_files_are_not_overwritten(self):
        self.seed()
        backup = self.perform_backup()
        self.restore(backup.sha256)
        restored_hash = self.digest(self.restored)
        with patch.object(sqlite3, "connect") as connect:
            with self.assertRaises(FileExistsError):
                self.perform_backup()
            with self.assertRaises(FileExistsError):
                self.restore(backup.sha256)
            connect.assert_not_called()
        self.assertEqual(self.digest(self.backup), backup.sha256)
        self.assertEqual(self.digest(self.restored), restored_hash)

    def test_t12_t14_bad_paths_are_rejected_before_sqlite_or_creation(self):
        self.seed()
        backup = self.perform_backup()
        with tempfile.TemporaryDirectory() as outside:
            outside_path = Path(outside).resolve()
            alias = self.root / "alias"
            if os.name == "nt":
                from _winapi import CreateJunction
                CreateJunction(str(outside_path), str(alias))
            else:
                alias.symlink_to(outside_path, target_is_directory=True)
            invalid = (
                database.DATABASE_PATH, Path("relative.sqlite"),
                self.root / ".." / "escape.sqlite", outside_path / "file.sqlite",
                alias / "file.sqlite", self.root / "missing-parent" / "file.sqlite",
            )
            before = set(self.root.iterdir())
            with patch.object(sqlite3, "connect") as connect:
                for path in invalid:
                    with self.subTest(path=path):
                        with self.assertRaises(ValueError):
                            database_backup.backup_sqlite_database(path, self.restored, **self.options)
                        with self.assertRaises(ValueError):
                            database_backup.backup_sqlite_database(self.source, path, **self.options)
                        with self.assertRaises(ValueError):
                            database_backup.restore_sqlite_backup(
                                self.backup, path, expected_sha256=backup.sha256, **self.options,
                            )
                with self.assertRaises(FileNotFoundError):
                    database_backup.backup_sqlite_database(
                        self.root / "missing.sqlite", self.restored, **self.options,
                    )
                with self.assertRaises(ValueError):
                    database_backup.backup_sqlite_database(self.source, self.source, **self.options)
                connect.assert_not_called()
            self.assertEqual(set(self.root.iterdir()), before)
            self.assertEqual(list(outside_path.iterdir()), [])

    def assert_failure_evidence(self, error, phase):
        self.assertEqual(error.phase, phase)
        self.assertTrue(error.partial_path.is_file())
        evidence = json.loads(error.evidence_path.read_text(encoding="utf-8"))
        self.assertEqual(evidence["status"], "failed")
        self.assertEqual(evidence["phase"], phase)
        self.assertEqual(evidence["partial"], error.partial_path.name)
        self.assertEqual(evidence["partial_sha256"], self.digest(error.partial_path))
        return evidence

    def test_t15_t16_interrupted_backup_is_not_published_or_restorable(self):
        self.seed(v2=True)
        before = self.digest(self.source)
        observed = []

        def interrupt(status, remaining, total):
            if status == sqlite3.SQLITE_OK and 0 < remaining < total:
                observed.append((remaining, total))
                raise RuntimeError("injected interruption after a copied page")

        with self.assertRaises(database_backup.BackupError) as failed:
            self.perform_backup(progress=interrupt)
        self.assertEqual(len(observed), 1)
        self.assertEqual(self.digest(self.source), before)
        self.assertFalse(self.backup.exists())
        error = failed.exception
        evidence = self.assert_failure_evidence(error, "backup_api")
        self.assertEqual(evidence["error_type"], "RuntimeError")
        with patch.object(sqlite3, "connect") as connect:
            with self.assertRaisesRegex(ValueError, "partial"):
                database_backup.restore_sqlite_backup(
                    error.partial_path, self.restored,
                    expected_sha256=evidence["partial_sha256"], **self.options,
                )
            connect.assert_not_called()
        self.assertFalse(self.restored.exists())

    def test_restore_validation_failure_keeps_backup_and_evidence(self):
        self.seed(v2=True)
        backup = self.perform_backup()
        snapshot = database_backup._snapshot

        def different_snapshot(connection):
            actual = snapshot(connection)
            path = connection.execute("PRAGMA database_list").fetchone()[2]
            if path.endswith(".partial.sqlite"):
                return (*actual[:2], ("不同的資料快照",))
            return actual

        with patch.object(database_backup, "_snapshot", side_effect=different_snapshot):
            with self.assertRaises(database_backup.BackupError) as failed:
                self.restore(backup.sha256)
        evidence = self.assert_failure_evidence(failed.exception, "verify")
        self.assertEqual(evidence["operation"], "restore")
        self.assertIn("快照不一致", evidence["error"])
        self.assertFalse(self.restored.exists())
        self.assertEqual(self.digest(self.backup), backup.sha256)

    def test_verified_hash_required_and_mismatch_rejected_before_connect(self):
        self.seed()
        result = self.perform_backup()
        wrong_checksum = "0" * 64
        self.assertNotEqual(result.sha256, wrong_checksum)
        with patch.object(sqlite3, "connect") as connect:
            with self.assertRaisesRegex(ValueError, "SHA-256"):
                self.restore(wrong_checksum)
            connect.assert_not_called()
        self.assertFalse(self.restored.exists())

    def test_backup_with_foreign_key_violation_is_not_published(self):
        self.seed()
        with closing(database.get_connection(self.source)) as connection, connection:
            connection.execute("PRAGMA foreign_keys = OFF")
            connection.execute("INSERT INTO work_logs VALUES (30, 999, 10, '2026-11-30')")
        before = self.digest(self.source)
        with self.assertRaises(database_backup.BackupError) as failed:
            self.perform_backup()
        evidence = self.assert_failure_evidence(failed.exception, "verify")
        self.assertIn("外鍵檢查失敗", evidence["error"])
        self.assertFalse(self.backup.exists())
        self.assertEqual(self.digest(self.source), before)

    def test_publish_never_overwrites_a_destination_created_during_backup(self):
        self.seed()
        original = b"existing destination"

        def compete(status, remaining, total):
            if status == sqlite3.SQLITE_DONE:
                with self.backup.open("xb") as file:
                    file.write(original)

        with self.assertRaises(database_backup.BackupError) as failed:
            self.perform_backup(progress=compete)
        self.assert_failure_evidence(failed.exception, "publish")
        self.assertEqual(self.backup.read_bytes(), original)

    def test_t17_no_initializer_or_migration_is_invoked(self):
        self.seed()
        with patch.object(migrations, "migrate_v1_to_v2", side_effect=AssertionError) as upgrade, \
             patch.object(database, "initialize_database", side_effect=AssertionError) as initialize:
            result = self.perform_backup()
            self.restore(result.sha256)
            upgrade.assert_not_called()
            initialize.assert_not_called()
        self.assertEqual(self.contents(self.restored)[0], 0)
