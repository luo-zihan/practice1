"""SQLite 備份與還原演練，僅接受受控暫存目錄內的合成資料庫。"""

from contextlib import closing
from dataclasses import dataclass
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import stat
import tempfile

from src.database import _schema, get_connection
from src.migrations import _authorized_path


@dataclass(frozen=True)
class BackupResult:
    path: Path
    sha256: str


class BackupError(RuntimeError):
    def __init__(self, phase, partial_path, evidence_path):
        super().__init__(f"SQLite 演練失敗（{phase}），未取得通過驗證的結果")
        self.phase = phase
        self.partial_path = partial_path
        self.evidence_path = evidence_path


def _sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as file:
        for block in iter(lambda: file.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def _snapshot(connection):
    return (
        _schema(connection),
        connection.execute("PRAGMA user_version").fetchone(),
        tuple(connection.iterdump()),
    )


def _verify(path, expected, *, synthetic_root):
    _authorized_path(path, synthetic_root=synthetic_root)
    with closing(get_connection(path, read_only=True)) as connection:
        connection.execute("BEGIN")
        if connection.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
            raise ValueError("SQLite 完整性檢查失敗")
        if connection.execute("PRAGMA foreign_key_check").fetchone() is not None:
            raise ValueError("SQLite 外鍵檢查失敗")
        if _snapshot(connection) != expected:
            raise ValueError("Schema、版本或資料快照不一致")


def _check_sidecars(path, *, allow_existing):
    for suffix in ("-journal", "-wal", "-shm"):
        sidecar = path.with_name(path.name + suffix)
        try:
            info = sidecar.lstat()
        except FileNotFoundError:
            continue
        if not allow_existing:
            raise FileExistsError(sidecar)
        if (not stat.S_ISREG(info.st_mode) or info.st_nlink != 1
                or getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT):
            raise ValueError(f"SQLite 附屬檔案不是一般單一連結檔案：{sidecar.name}")


def _publish(partial, destination):
    if os.name == "nt":
        # On Windows, rename fails if the destination already exists.
        partial.rename(destination)
    else:
        # POSIX rename can overwrite. A hard link publishes exclusively.
        os.link(partial, destination)
        partial.unlink()


def _copy(source, destination, *, synthetic_root, expected_sha256, progress):
    source = _authorized_path(source, synthetic_root=synthetic_root)
    destination = _authorized_path(destination, synthetic_root=synthetic_root)
    if source == destination:
        raise ValueError("來源與目的地必須不同")
    if not source.is_file():
        raise FileNotFoundError(source)
    if destination.exists():
        raise FileExistsError(destination)
    if source.name.lower().endswith(".partial.sqlite"):
        raise ValueError("不得使用未發布的 partial 檔案")
    if destination.name.lower().endswith(".partial.sqlite"):
        raise ValueError("目的地不得使用保留的 partial 檔名")
    _check_sidecars(source, allow_existing=expected_sha256 is None)
    _check_sidecars(destination, allow_existing=False)
    if expected_sha256 is not None and _sha256(source) != expected_sha256:
        raise ValueError("還原來源的 SHA-256 與已驗證的備份不符")

    descriptor, name = tempfile.mkstemp(
        prefix=".sqlite-copy-", suffix=".partial.sqlite", dir=destination.parent,
    )
    os.close(descriptor)
    partial = Path(name)
    phase = "backup_api"
    try:
        _authorized_path(source, synthetic_root=synthetic_root)
        _check_sidecars(source, allow_existing=expected_sha256 is None)
        _authorized_path(partial, synthetic_root=synthetic_root)
        _check_sidecars(partial, allow_existing=False)
        with closing(get_connection(source, read_only=True)) as origin:
            # Pin the snapshot so verification compares the data actually copied.
            origin.execute("BEGIN")
            expected = _snapshot(origin)
            if not expected[0]:
                raise ValueError("來源沒有可備份的 SQLite Schema")
            with closing(get_connection(partial, require_existing=True)) as target:
                origin.backup(target, pages=1, progress=progress)
        phase = "verify"
        _verify(partial, expected, synthetic_root=synthetic_root)
        _check_sidecars(partial, allow_existing=False)
        if expected_sha256 is not None:
            _authorized_path(source, synthetic_root=synthetic_root)
            if _sha256(source) != expected_sha256:
                raise ValueError("還原期間來源備份發生變動")
        digest = _sha256(partial)
        phase = "publish"
        _authorized_path(destination, synthetic_root=synthetic_root)
        _check_sidecars(destination, allow_existing=False)
        _publish(partial, destination)
        return BackupResult(destination, digest)
    except (Exception, KeyboardInterrupt) as error:
        evidence_path = partial.with_suffix(".failure.json")
        evidence = {
            "status": "failed",
            "phase": phase,
            "operation": "restore" if expected_sha256 is not None else "backup",
            "source": source.name,
            "destination": destination.name,
            "partial": partial.name,
            "error_type": type(error).__name__,
            "error": str(error),
        }
        failure = BackupError(phase, partial, evidence_path)
        try:
            evidence["partial_sha256"] = _sha256(partial)
            with evidence_path.open("x", encoding="utf-8") as file:
                json.dump(evidence, file, ensure_ascii=False, indent=2)
        except OSError as evidence_error:
            failure.evidence_path = None
            failure.args = (f"{failure}；無法完整保存失敗證據：{evidence_error}",)
        raise failure from error


def backup_sqlite_database(source_path, destination_path, *, synthetic_root, progress=None):
    """備份受控合成庫，僅在驗證通過後回傳路徑與 SHA-256。"""
    return _copy(source_path, destination_path, synthetic_root=synthetic_root,
                 expected_sha256=None, progress=progress)


def restore_sqlite_backup(backup_path, restore_path, *, synthetic_root, expected_sha256):
    """以已驗證備份的 SHA-256 核對來源，只還原至新的合成檔案。"""
    if not isinstance(expected_sha256, str) or not re.fullmatch(r"[0-9a-f]{64}", expected_sha256):
        raise ValueError("還原必須提供驗證成功的備份 SHA-256")
    return _copy(backup_path, restore_path, synthetic_root=synthetic_root,
                 expected_sha256=expected_sha256, progress=None)
