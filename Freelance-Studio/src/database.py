"""建立資料庫與資料保護規則；匯入本模組不會建立資料庫。"""

from datetime import datetime, timedelta, timezone
from pathlib import Path
import sqlite3


DATABASE_PATH = Path(__file__).resolve().parents[1] / "data" / "freelance.db"
TAIWAN_TIMEZONE = timezone(timedelta(hours=8))


def valid_date(value):
    """同時檢查真實日期與固定格式，回傳 SQLite 可用的 0 或 1。"""
    if not isinstance(value, str):
        return 0
    try:
        parsed = datetime.strptime(value, "%Y-%m-%d")
        return int(parsed.strftime("%Y-%m-%d") == value)
    except ValueError:
        return 0


def valid_timestamp(value):
    if not isinstance(value, str):
        return 0
    try:
        parsed = datetime.strptime(value, "%Y-%m-%d %H:%M:%S")
        return int(parsed.strftime("%Y-%m-%d %H:%M:%S") == value)
    except ValueError:
        return 0


def nonblank(value):
    return int(isinstance(value, str) and bool(value.strip()))


def taiwan_now():
    return datetime.now(TAIWAN_TIMEZONE).strftime("%Y-%m-%d %H:%M:%S")


# 每一項都是單一 SQL 敘述，避免 executescript() 隱含提交交易。
SCHEMA_STATEMENTS = (
    """CREATE TABLE projects (
        id INTEGER PRIMARY KEY,
        client_name TEXT NOT NULL CHECK (nonblank(client_name) = 1),
        title TEXT NOT NULL CHECK (nonblank(title) = 1),
        description TEXT NOT NULL DEFAULT '',
        quote_amount INTEGER NOT NULL
            CHECK (typeof(quote_amount) = 'integer' AND quote_amount >= 0),
        status TEXT NOT NULL DEFAULT '待開始'
            CHECK (status IN ('待開始', '製作中', '待交付', '已完成', '已取消')),
        deadline TEXT NOT NULL CHECK (valid_date(deadline) = 1),
        created_at TEXT NOT NULL DEFAULT (taiwan_now())
            CHECK (valid_timestamp(created_at) = 1)
    )""",
    """CREATE TABLE payments (
        id INTEGER PRIMARY KEY,
        project_id INTEGER NOT NULL CHECK (typeof(project_id) = 'integer'),
        amount INTEGER NOT NULL
            CHECK (typeof(amount) = 'integer' AND amount > 0),
        payment_date TEXT NOT NULL CHECK (valid_date(payment_date) = 1),
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE RESTRICT
    )""",
    """CREATE TABLE work_logs (
        id INTEGER PRIMARY KEY,
        project_id INTEGER NOT NULL CHECK (typeof(project_id) = 'integer'),
        minutes INTEGER NOT NULL
            CHECK (typeof(minutes) = 'integer' AND minutes > 0),
        work_date TEXT NOT NULL CHECK (valid_date(work_date) = 1),
        FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE RESTRICT
    )""",
    """CREATE TRIGGER payments_insert_limit
    BEFORE INSERT ON payments
    WHEN NEW.amount > (
        SELECT quote_amount - COALESCE(
            (SELECT SUM(amount) FROM payments WHERE project_id = NEW.project_id), 0
        ) FROM projects WHERE id = NEW.project_id
    )
    BEGIN
        SELECT RAISE(ABORT, 'Payment exceeds project quote');
    END""",
    """CREATE TRIGGER payments_update_limit
    BEFORE UPDATE ON payments
    WHEN NEW.amount > (
        SELECT quote_amount - COALESCE(
            (SELECT SUM(amount) FROM payments
             WHERE project_id = NEW.project_id AND id != OLD.id), 0
        ) FROM projects WHERE id = NEW.project_id
    )
    BEGIN
        SELECT RAISE(ABORT, 'Payment exceeds project quote');
    END""",
    """CREATE TRIGGER projects_quote_limit
    BEFORE UPDATE OF quote_amount ON projects
    WHEN NEW.quote_amount < (
        SELECT COALESCE(SUM(amount), 0) FROM payments WHERE project_id = OLD.id
    )
    BEGIN
        SELECT RAISE(ABORT, 'Quote is below received payments');
    END""",
)


class SchemaError(RuntimeError):
    """既有結構不相容；需人工檢查，不自動遷移或刪除。"""


def get_connection(database_path=DATABASE_PATH, *, read_only=False, require_existing=False):
    """呼叫者負責 close()。唯讀或 require_existing 模式只開啟既有檔案。"""
    if read_only or require_existing:
        if str(database_path) == ":memory:":
            if read_only:
                raise ValueError("唯讀模式需要既有的資料庫檔案")
            raise ValueError("require_existing 需要既有的資料庫檔案")
        database_uri = Path(database_path).resolve().as_uri()
        mode = "ro" if read_only else "rw"
        connection = sqlite3.connect(f"{database_uri}?mode={mode}", uri=True)
    else:
        if str(database_path) != ":memory:":
            database_path = Path(database_path).resolve()
            database_path.parent.mkdir(parents=True, exist_ok=True)
        connection = sqlite3.connect(str(database_path))
    try:
        connection.create_function("valid_date", 1, valid_date, deterministic=True)
        connection.create_function(
            "valid_timestamp", 1, valid_timestamp, deterministic=True
        )
        connection.create_function("nonblank", 1, nonblank, deterministic=True)
        connection.create_function("taiwan_now", 0, taiwan_now)
        connection.execute("PRAGMA foreign_keys = ON")
        if connection.execute("PRAGMA foreign_keys").fetchone()[0] != 1:
            raise RuntimeError("無法啟用 SQLite 外鍵檢查")
        return connection
    except Exception:
        connection.close()
        raise


def _schema(connection):
    rows = connection.execute(
        "SELECT type, name, sql FROM sqlite_master "
        "WHERE name NOT LIKE ? ORDER BY type, name",
        ("sqlite_%",),
    ).fetchall()
    return [(kind, name, sql.strip() if sql else None)
            for kind, name, sql in rows]


def initialize_database(database_path=DATABASE_PATH):
    """全有或全無地建立結構；重複呼叫只檢查，不改動既有資料。"""
    reference = get_connection(":memory:")
    try:
        for statement in SCHEMA_STATEMENTS:
            reference.execute(statement)
        expected = _schema(reference)
    finally:
        reference.close()

    connection = get_connection(database_path)
    try:
        connection.execute("BEGIN IMMEDIATE")
        existing = _schema(connection)
        if existing:
            if existing != expected:
                raise SchemaError("既有資料庫結構不相容，未修改資料；請先人工檢查。")
        else:
            for statement in SCHEMA_STATEMENTS:
                connection.execute(statement)
        if connection.execute("PRAGMA foreign_key_check").fetchone() is not None:
            raise SchemaError("既有資料違反外鍵限制，未修改資料。")
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()


if __name__ == "__main__":
    initialize_database()
    print(f"資料庫初始化完成：{DATABASE_PATH}")
