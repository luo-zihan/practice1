"""Explicit V2 build and upgrade entry points for authorized synthetic databases."""

from contextlib import closing
from enum import Enum
import hashlib
import json
from pathlib import Path
import sqlite3
import stat
from tempfile import gettempdir

from src.database import (
    DATABASE_PATH, SCHEMA_STATEMENTS, SchemaError, _schema, get_connection,
    taiwan_now, valid_timestamp,
)

V2_VERSION = 2
V1_FINGERPRINT = "ca0001dc2f5c584cab8b4594719bff1694f7b8f4253d615c8aa40f9d3aee513c"
V2_CHECKSUM = "c14e13a5decc23e75fc8137ecd7413c2528d60e10870c62eaeeafd068802049c"
SCHEMA_FILE = Path(__file__).with_name("sql") / "v2_schema.sql"
PAYMENT_REQUEST_COLUMN = (
    "request_id TEXT\n"
    "REFERENCES operation_events(request_id)\n"
    "DEFERRABLE INITIALLY DEFERRED"
)


class DatabaseVersion(Enum):
    NEW = "new"
    V1 = "v1"
    V2 = "v2"
    UNSUPPORTED_V2 = "unsupported_v2"
    UNKNOWN = "unknown"
    SCHEMA_DRIFT = "schema_drift"
    MARKER_MISMATCH = "marker_mismatch"


def _authorized_path(database_path, *, synthetic_root):
    path = Path(database_path)
    root = Path(synthetic_root)
    if not path.is_absolute() or not root.is_absolute() or ".." in (*path.parts, *root.parts):
        raise ValueError("必須指定絕對路徑，且不得含有上層目錄跳脫")
    temp = Path(gettempdir()).resolve()
    repository = DATABASE_PATH.parent.parent
    if (root == temp or not root.is_relative_to(temp)
            or not path.is_relative_to(root) or path == root
            or path.is_relative_to(repository)
            or path.suffix.lower() not in (".db", ".sqlite", ".sqlite3")):
        raise ValueError("必須指定專屬暫存目錄內的合成 SQLite 路徑")
    for item in (path, *path.parents):
        if item == temp:
            break
        try:
            info = item.lstat()
        except FileNotFoundError:
            continue
        if (stat.S_ISLNK(info.st_mode)
                or getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT):
            raise ValueError("合成 SQLite 路徑不得含有連結或重解析點")
        if item == path and (not stat.S_ISREG(info.st_mode) or info.st_nlink != 1):
            raise ValueError("合成 SQLite 必須是單一連結的一般檔案")
    if not root.is_dir() or not path.parent.is_dir() or path.resolve() != path:
        raise ValueError("合成 SQLite 的父目錄必須存在且位於授權目錄內")
    return path


def _fingerprint(version, schema):
    payload = {"algorithm": 1, "user_version": version, "objects": schema}
    encoded = json.dumps(payload, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


def _v2_statements():
    sql = SCHEMA_FILE.read_text(encoding="utf-8")
    if hashlib.sha256(sql.encode("utf-8")).hexdigest() != V2_CHECKSUM:
        raise SchemaError("V2 SQL checksum 與核准版本不符")
    statement = ""
    for line in sql.splitlines(keepends=True):
        statement += line
        if sqlite3.complete_statement(statement):
            yield statement.strip()
            statement = ""
    if statement.strip():
        raise SchemaError("V2 SQL 含有未完成的敘述")


def _apply_v2_schema(connection, *, fresh):
    if fresh:
        # Match SQLite's stored CREATE TABLE after ALTER adds the same column.
        for statement in SCHEMA_STATEMENTS:
            if statement.startswith("CREATE TABLE payments ("):
                statement = statement.replace(
                    ",\n        FOREIGN KEY (project_id)",
                    f", {PAYMENT_REQUEST_COLUMN},\n        FOREIGN KEY (project_id)",
                )
            connection.execute(statement)
    for statement in _v2_statements():
        if not (fresh and statement.startswith("ALTER TABLE payments")):
            connection.execute(statement)


def _approved_v2_schema():
    with closing(get_connection(":memory:")) as reference:
        _apply_v2_schema(reference, fresh=True)
        return _schema(reference)


def _identify(connection, approved_v2_schema):
    version = connection.execute("PRAGMA user_version").fetchone()[0]
    schema = _schema(connection)
    objects = {(kind, name): sql for kind, name, sql in schema}
    marker = ("table", "schema_migrations")
    if version == 0:
        if any(name == marker[1] for _, name in objects):
            return DatabaseVersion.MARKER_MISMATCH
        if not schema:
            return DatabaseVersion.NEW
        if _fingerprint(version, schema) == V1_FINGERPRINT:
            return DatabaseVersion.V1
        return DatabaseVersion.SCHEMA_DRIFT
    if version != V2_VERSION:
        return DatabaseVersion.UNKNOWN

    expected_marker = next(sql for kind, name, sql in approved_v2_schema if (kind, name) == marker)
    if objects.get(marker) != expected_marker:
        return DatabaseVersion.MARKER_MISMATCH
    rows = connection.execute(
        "SELECT version, checksum, applied_at FROM schema_migrations"
    ).fetchall()
    if len(rows) != 1 or rows[0][0] != version or not valid_timestamp(rows[0][2]):
        return DatabaseVersion.MARKER_MISMATCH
    if rows[0][1] != V2_CHECKSUM:
        if schema == approved_v2_schema:
            return DatabaseVersion.MARKER_MISMATCH
        return DatabaseVersion.UNSUPPORTED_V2
    if _fingerprint(version, schema) != _fingerprint(version, approved_v2_schema):
        return DatabaseVersion.SCHEMA_DRIFT
    return DatabaseVersion.V2


def inspect_version(database_path, *, synthetic_root):
    """Inspect a synthetic database without creating or changing a file."""
    path = _authorized_path(database_path, synthetic_root=synthetic_root)
    if not path.exists():
        return DatabaseVersion.NEW
    approved_v2_schema = _approved_v2_schema()
    with closing(get_connection(path, read_only=True)) as connection:
        connection.execute("BEGIN")
        return _identify(connection, approved_v2_schema)


def _write_v2(connection, *, fresh, approved_v2_schema):
    _apply_v2_schema(connection, fresh=fresh)
    connection.execute(
        "INSERT INTO schema_migrations (version, checksum, applied_at) VALUES (?, ?, ?)",
        (V2_VERSION, V2_CHECKSUM, taiwan_now()),
    )
    connection.execute(f"PRAGMA user_version = {V2_VERSION}")
    if _identify(connection, approved_v2_schema) is not DatabaseVersion.V2:
        raise SchemaError("V2 建置後的 Schema 或版本紀錄不符")
    if connection.execute("PRAGMA foreign_key_check").fetchone() is not None:
        raise SchemaError("V2 資料違反外鍵限制")
    if connection.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
        raise SchemaError("V2 資料庫完整性檢查失敗")


def create_v2(database_path, *, synthetic_root):
    """Build V2 directly in a new authorized synthetic file."""
    path = _authorized_path(database_path, synthetic_root=synthetic_root)
    approved_v2_schema = _approved_v2_schema()
    path.touch(exist_ok=False)
    with closing(get_connection(path, require_existing=True)) as connection, connection:
        connection.execute("BEGIN IMMEDIATE")
        _write_v2(connection, fresh=True, approved_v2_schema=approved_v2_schema)
    return path


def migrate_v1_to_v2(database_path, *, synthetic_root):
    """Upgrade an approved synthetic V1, returning False if already at V2."""
    path = _authorized_path(database_path, synthetic_root=synthetic_root)
    if not path.is_file():
        raise FileNotFoundError(path)
    approved_v2_schema = _approved_v2_schema()
    with closing(get_connection(path, require_existing=True)) as connection, connection:
        connection.execute("BEGIN IMMEDIATE")
        version = _identify(connection, approved_v2_schema)
        if version is DatabaseVersion.V2:
            return False
        if version is not DatabaseVersion.V1:
            raise SchemaError(f"無法升級未核准的資料庫版本：{version.value}")
        _write_v2(connection, fresh=False, approved_v2_schema=approved_v2_schema)
    return True
