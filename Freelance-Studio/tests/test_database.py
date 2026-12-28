"""只使用暫存資料庫，不寫入 data/freelance.db。"""

from datetime import datetime
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

from src import database as db


class DatabaseTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.path = Path(self.temp.name) / "test.db"
        db.initialize_database(self.path)
        self.connection = db.get_connection(self.path)
        self.addCleanup(self.connection.close)

    def project(self, **changes):
        values = dict(client_name="測試客戶", title="測試案件",
                      quote_amount=1000, deadline="2026-11-17")
        values.update(changes)
        # 欄位名稱來自測試程式；所有資料值皆使用參數化查詢。
        columns = ", ".join(values)
        placeholders = ", ".join("?" for _ in values)
        return self.connection.execute(
            f"INSERT INTO projects ({columns}) VALUES ({placeholders})",
            tuple(values.values()),
        ).lastrowid

    def payment(self, project_id, amount=100, payment_date="2026-11-17"):
        return self.connection.execute(
            "INSERT INTO payments (project_id, amount, payment_date) VALUES (?, ?, ?)",
            (project_id, amount, payment_date),
        ).lastrowid

    def work(self, project_id, minutes=60, work_date="2026-11-17"):
        return self.connection.execute(
            "INSERT INTO work_logs (project_id, minutes, work_date) VALUES (?, ?, ?)",
            (project_id, minutes, work_date),
        ).lastrowid

    def test_tables_and_triggers(self):
        objects = self.connection.execute(
            "SELECT type, name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'"
        ).fetchall()
        self.assertEqual({name for kind, name in objects if kind == "table"},
                         {"projects", "payments", "work_logs"})
        self.assertEqual({name for kind, name in objects if kind == "trigger"},
                         {"payments_insert_limit", "payments_update_limit",
                          "projects_quote_limit"})

    def test_reinitialize_preserves_all_data(self):
        project_id = self.project()
        self.payment(project_id)
        self.work(project_id)
        self.connection.commit()
        before = [self.connection.execute(f"SELECT * FROM {table}").fetchall()
                  for table in ("projects", "payments", "work_logs")]
        db.initialize_database(self.path)
        after = [self.connection.execute(f"SELECT * FROM {table}").fetchall()
                 for table in ("projects", "payments", "work_logs")]
        self.assertEqual(before, after)

    def test_primary_keys(self):
        project_id = self.project(id=10)
        self.assertNotEqual(project_id, self.project())
        with self.assertRaises(sqlite3.IntegrityError):
            self.project(id=10)
        for table, insert in (("payments", self.payment), ("work_logs", self.work)):
            record_id = insert(project_id)
            with self.subTest(table=table), self.assertRaises(sqlite3.IntegrityError):
                self.connection.execute(
                    f"INSERT INTO {table} SELECT * FROM {table} WHERE id = ?",
                    (record_id,),
                )

    def test_foreign_keys_every_connection(self):
        for _ in range(2):
            connection = db.get_connection(self.path)
            try:
                self.assertEqual(connection.execute("PRAGMA foreign_keys").fetchone(), (1,))
                for table in ("payments", "work_logs"):
                    foreign_key = connection.execute(f"PRAGMA foreign_key_list({table})").fetchone()
                    self.assertEqual(foreign_key[2:5], ("projects", "project_id", "id"))
                    self.assertEqual(foreign_key[6], "RESTRICT")
            finally:
                connection.close()

    def test_nonexistent_project(self):
        for insert in (self.payment, self.work):
            with self.subTest(insert=insert.__name__), self.assertRaises(sqlite3.IntegrityError):
                insert(999)

    def test_read_only_connection_handles_special_path_and_keeps_settings(self):
        path = self.path.with_name("案件 資料 #100%.db")
        db.initialize_database(path)
        connection = db.get_connection(path, read_only=True)
        self.addCleanup(connection.close)
        self.assertEqual(connection.execute("SELECT COUNT(*) FROM projects").fetchone(), (0,))
        self.assertEqual(connection.execute("PRAGMA foreign_keys").fetchone(), (1,))
        self.assertEqual(connection.execute(
            "SELECT valid_date(?), valid_timestamp(?), nonblank(?), valid_timestamp(taiwan_now())",
            ("2024-02-29", "2024-02-29 12:00:00", "　"),
        ).fetchone(), (1, 1, 0, 1))

    def test_read_only_connection_rejects_writes(self):
        project_id = self.project()
        self.connection.commit()
        connection = db.get_connection(self.path, read_only=True)
        self.addCleanup(connection.close)
        for statement, parameters in (
            ("INSERT INTO projects (client_name, title, quote_amount, deadline) VALUES (?, ?, ?, ?)",
             ("客戶", "新案", 100, "2026-11-17")),
            ("UPDATE projects SET title = ? WHERE id = ?", ("新名稱", project_id)),
            ("DELETE FROM projects WHERE id = ?", (project_id,)),
        ):
            with self.subTest(statement=statement), self.assertRaisesRegex(sqlite3.OperationalError, "readonly"):
                connection.execute(statement, parameters)
        self.assertEqual(connection.execute("SELECT title FROM projects").fetchall(), [("測試案件",)])

    def test_read_only_missing_database_does_not_create_files(self):
        paths = (self.path.with_name("missing.db"), self.path.parent / "missing" / "missing.db")
        for path in paths:
            with self.subTest(path=path), self.assertRaises(sqlite3.OperationalError):
                db.get_connection(path, read_only=True)
            self.assertFalse(path.exists())
        self.assertFalse(paths[1].parent.exists())

    def test_require_existing_opens_special_path_for_writing(self):
        path = self.path.with_name("案件 #100%.db")
        db.initialize_database(path)
        connection = db.get_connection(path, require_existing=True)
        self.addCleanup(connection.close)
        with connection:
            connection.execute(
                "INSERT INTO projects (client_name, title, quote_amount, deadline) VALUES (?, ?, ?, ?)",
                ("客戶", "新案", 100, "2024-02-29"),
            )
        self.assertEqual(connection.execute("SELECT title FROM projects").fetchone(), ("新案",))
        self.assertEqual(connection.execute("PRAGMA foreign_keys").fetchone(), (1,))

    def test_require_existing_does_not_create_file_or_directory(self):
        for path in (self.path.with_name("missing.db"), self.path.parent / "missing" / "test.db"):
            with self.subTest(path=path), self.assertRaises(sqlite3.OperationalError):
                db.get_connection(path, require_existing=True)
            self.assertFalse(path.exists())
        self.assertFalse((self.path.parent / "missing").exists())

    def test_status_values(self):
        for status in ("待開始", "製作中", "待交付", "已完成", "已取消"):
            self.project(status=status)
        for status in ("", "進行中", None):
            with self.subTest(status=status), self.assertRaises(sqlite3.IntegrityError):
                self.project(status=status)

    def test_invalid_quote(self):
        self.project(quote_amount=0)
        for amount in (-1, 0.5, "abc", None):
            with self.subTest(amount=amount), self.assertRaises(sqlite3.IntegrityError):
                self.project(quote_amount=amount)

    def test_invalid_payment(self):
        project_id = self.project()
        for amount in (0, -1, 0.5, "abc", None):
            with self.subTest(amount=amount), self.assertRaises(sqlite3.IntegrityError):
                self.payment(project_id, amount)

    def test_invalid_minutes(self):
        project_id = self.project()
        self.work(project_id, 1)
        for minutes in (0, -1, 0.5, "abc", None):
            with self.subTest(minutes=minutes), self.assertRaises(sqlite3.IntegrityError):
                self.work(project_id, minutes)

    def test_required_text_and_defaults(self):
        for column in ("client_name", "title"):
            for value in ("", " ", "\u3000", "\t\n", " \u3000\t", None):
                with self.subTest(column=column, value=value), self.assertRaises(sqlite3.IntegrityError):
                    self.project(**{column: value})
        project_id = self.project()
        description, status, created_at = self.connection.execute(
            "SELECT description, status, created_at FROM projects WHERE id = ?",
            (project_id,),
        ).fetchone()
        self.assertEqual((description, status), ("", "待開始"))
        self.assertEqual(db.valid_timestamp(created_at), 1)
        self.assertLess(abs((datetime.strptime(created_at, "%Y-%m-%d %H:%M:%S")
                             - datetime.now(db.TAIWAN_TIMEZONE).replace(tzinfo=None)).total_seconds()), 5)

    def test_dates_on_all_tables(self):
        project_id = self.project(deadline="2024-02-29")
        self.payment(project_id, payment_date="2024-02-29")
        self.work(project_id, work_date="2024-02-29")
        for value in ("2026-02-29", "2026-02-30", "2026-13-01", "2026-1-01", "", None):
            for name, insert in (
                ("deadline", lambda: self.project(deadline=value)),
                ("payment_date", lambda: self.payment(project_id, payment_date=value)),
                ("work_date", lambda: self.work(project_id, work_date=value)),
            ):
                with self.subTest(column=name, value=value), self.assertRaises(sqlite3.IntegrityError):
                    insert()

    def test_timestamp_validation(self):
        self.project(created_at="2024-02-29 23:59:59")
        for value in ("2026-02-30 12:00:00", "2026-11-17 24:00:00",
                      "2026-11-17", "2026-1-01 01:00:00", None):
            with self.subTest(value=value), self.assertRaises(sqlite3.IntegrityError):
                self.project(created_at=value)

    def test_insert_payment_limit(self):
        project_id = self.project()
        self.payment(project_id, 400)
        self.payment(project_id, 600)
        with self.assertRaisesRegex(sqlite3.IntegrityError, "exceeds"):
            self.payment(project_id, 1)
        self.assertEqual(self.connection.execute("SELECT SUM(amount) FROM payments").fetchone(), (1000,))

    def test_large_integer_payment_limit(self):
        maximum = 2 ** 63 - 1
        project_id = self.project(quote_amount=maximum)
        self.payment(project_id, maximum - 1)
        with self.assertRaises(sqlite3.IntegrityError):
            self.payment(project_id, maximum)
        self.payment(project_id, 1)
        with self.assertRaises(sqlite3.IntegrityError):
            self.payment(project_id, 1)

    def test_sqlite_integer_conversion(self):
        project_id = self.project(quote_amount="100")
        self.payment(project_id, 10.0)
        self.work(project_id, "60")
        for table, column in (("projects", "quote_amount"),
                              ("payments", "amount"), ("work_logs", "minutes")):
            self.assertEqual(self.connection.execute(
                f"SELECT typeof({column}) FROM {table}"
            ).fetchone(), ("integer",))

    def test_update_payment_limit_and_target(self):
        source = self.project()
        target = self.project(quote_amount=200)
        payment_id = self.payment(source, 300)
        self.payment(source, 500)
        self.payment(target, 100)
        for amount, project_id in ((501, source), (101, target)):
            with self.subTest(amount=amount), self.assertRaisesRegex(sqlite3.IntegrityError, "exceeds"):
                self.connection.execute(
                    "UPDATE payments SET amount = ?, project_id = ? WHERE id = ?",
                    (amount, project_id, payment_id),
                )
        self.connection.execute("UPDATE payments SET amount = ? WHERE id = ?", (500, payment_id))
        self.connection.execute(
            "UPDATE payments SET amount = ?, project_id = ? WHERE id = ?",
            (100, target, payment_id),
        )

    def test_quote_cannot_drop_below_payments(self):
        project_id = self.project()
        self.payment(project_id, 400)
        with self.assertRaisesRegex(sqlite3.IntegrityError, "below"):
            self.connection.execute("UPDATE projects SET quote_amount = ? WHERE id = ?", (399, project_id))
        self.connection.execute("UPDATE projects SET quote_amount = ? WHERE id = ?", (400, project_id))

    def test_cancel_preserves_history(self):
        project_id = self.project()
        self.payment(project_id)
        self.work(project_id)
        self.connection.execute("UPDATE projects SET status = ? WHERE id = ?", ("已取消", project_id))
        self.assertEqual(self.connection.execute("SELECT SUM(amount) FROM payments").fetchone(), (100,))
        self.assertEqual(self.connection.execute("SELECT SUM(minutes) FROM work_logs").fetchone(), (60,))

    def test_delete_restricted_for_each_child_table(self):
        for insert in (self.payment, self.work):
            project_id = self.project()
            insert(project_id)
            with self.subTest(child=insert.__name__), self.assertRaises(sqlite3.IntegrityError):
                self.connection.execute("DELETE FROM projects WHERE id = ?", (project_id,))
            self.assertIsNotNone(self.connection.execute("SELECT id FROM projects WHERE id = ?", (project_id,)).fetchone())

    def test_incompatible_schema_preserves_data(self):
        self.project()
        self.connection.execute("DROP TRIGGER payments_insert_limit")
        self.connection.commit()
        before = self.connection.execute("SELECT * FROM projects").fetchall()
        with self.assertRaises(db.SchemaError):
            db.initialize_database(self.path)
        self.assertEqual(before, self.connection.execute("SELECT * FROM projects").fetchall())
        self.assertIsNone(self.connection.execute(
            "SELECT name FROM sqlite_master WHERE name = ?", ("payments_insert_limit",)
        ).fetchone())

    def test_partial_schema_is_not_rebuilt(self):
        path = Path(self.temp.name) / "partial.db"
        connection = sqlite3.connect(path)
        try:
            connection.execute("CREATE TABLE projects (id INTEGER PRIMARY KEY, title TEXT)")
            connection.execute("INSERT INTO projects VALUES (?, ?)", (1, "保留"))
            connection.commit()
            with self.assertRaises(db.SchemaError):
                db.initialize_database(path)
            self.assertEqual(connection.execute("SELECT * FROM projects").fetchall(), [(1, "保留")])
        finally:
            connection.close()

    def test_creation_failure_rolls_back_all_new_objects(self):
        # 僅對暫存測試資料庫注入第三條 DDL 失敗，驗證真正的交易回復。
        path = Path(self.temp.name) / "failure.db"
        original = db.get_connection

        def failing_connection(database_path=db.DATABASE_PATH):
            connection = original(database_path)
            if Path(str(database_path)) == path:
                def authorize(action, name, second, schema, source):
                    if action == sqlite3.SQLITE_CREATE_TABLE and name == "work_logs":
                        return sqlite3.SQLITE_DENY
                    return sqlite3.SQLITE_OK
                connection.set_authorizer(authorize)
            return connection

        with patch.object(db, "get_connection", side_effect=failing_connection):
            with self.assertRaises(sqlite3.DatabaseError):
                db.initialize_database(path)
        connection = original(path)
        try:
            self.assertEqual(connection.execute("SELECT name FROM sqlite_master").fetchall(), [])
        finally:
            connection.close()

    def test_import_has_no_database_side_effect(self):
        root = str(Path(db.__file__).resolve().parents[1])
        code = (
            "import sys; from unittest.mock import patch; "
            f"sys.path.insert(0, {root!r}); "
            "guard = patch('sqlite3.connect', side_effect=AssertionError('unexpected connection')); "
            "guard.start(); import src.database; guard.stop()"
        )
        result = subprocess.run([sys.executable, "-B", "-c", code],
                                cwd=self.temp.name, capture_output=True, text=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(db.DATABASE_PATH, Path(root) / "data" / "freelance.db")


if __name__ == "__main__":
    unittest.main()
