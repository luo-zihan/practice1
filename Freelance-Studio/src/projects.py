"""案件新增、查詢與修改邏輯。"""

from collections.abc import Mapping
from pathlib import Path
import sqlite3

from src.database import DATABASE_PATH, get_connection, nonblank, valid_date


PROJECT_STATUSES = ("待開始", "製作中", "待交付", "已完成", "已取消")
_EDITABLE_FIELDS = ("client_name", "title", "description", "quote_amount", "deadline")


class ProjectNotFoundError(LookupError):
    """指定的案件 ID 不存在。"""


class ProjectConflictError(Exception):
    """案件目前內容與載入時不同。"""


class ProjectStatusConflictError(ProjectConflictError):
    """案件狀態已被其他操作修改。"""


class QuoteBelowPaymentsError(ValueError):
    """新報價低於累積已收款。"""


def _validate_project_id(project_id):
    if type(project_id) is not int or not 1 <= project_id <= 2 ** 63 - 1:
        raise ValueError("案件 ID 必須是 1 至 2**63 - 1 的 Python int")


def _validate_project_fields(client_name, title, description, quote_amount, deadline):
    if not nonblank(client_name):
        raise ValueError("客戶代稱必須是非空白字串")
    if not nonblank(title):
        raise ValueError("案件名稱必須是非空白字串")
    if not isinstance(description, str):
        raise ValueError("工作內容必須是字串，可以留空")
    if type(quote_amount) is not int or not 0 <= quote_amount <= 2 ** 63 - 1:
        raise ValueError("報價必須是 0 至 2**63 - 1 的 Python int，不接受 bool、float 或 str")
    if not valid_date(deadline):
        raise ValueError("截止日期必須是有效的 YYYY-MM-DD 字串")


def _existing_database_path(database_path):
    database_path = Path(database_path).resolve()
    if not database_path.is_file():
        raise FileNotFoundError(f"資料庫不存在或不是檔案，請先完成初始化：{database_path}")
    return database_path


def create_project(
    client_name, title, description, quote_amount, deadline,
    database_path=DATABASE_PATH,
):
    """新增並提交一筆案件，成功後回傳 ID。

    輸入不合法時提出 ValueError；資料庫不存在時提出 FileNotFoundError。
    連線、寫入及提交錯誤向呼叫端傳遞，不自動重試或重新建表。
    """
    _validate_project_fields(client_name, title, description, quote_amount, deadline)
    database_path = _existing_database_path(database_path)

    connection = get_connection(database_path)
    try:
        cursor = connection.execute(
            """INSERT INTO projects (
                client_name, title, description, quote_amount, deadline
            ) VALUES (?, ?, ?, ?, ?)""",
            (client_name.strip(), title.strip(), description, quote_amount, deadline),
        )
        project_id = cursor.lastrowid
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()
    return project_id


def list_projects(*, status=None, keyword=None, database_path=DATABASE_PATH):
    """唯讀查詢案件清單，依 ID 由大到小回傳字典清單。"""
    conditions = []
    parameters = []
    if status is not None:
        if not isinstance(status, str) or status not in PROJECT_STATUSES:
            raise ValueError("案件狀態必須是五種合法狀態之一")
        conditions.append("status = ?")
        parameters.append(status)

    if keyword is not None:
        if not isinstance(keyword, str):
            raise ValueError("搜尋關鍵字必須是字串")
        keyword = keyword.strip()
        if keyword:
            conditions.append("(instr(client_name, ?) > 0 OR instr(title, ?) > 0)")
            parameters.extend((keyword, keyword))

    sql = "SELECT id, client_name, title, quote_amount, status, deadline FROM projects"
    if conditions:
        sql += " WHERE " + " AND ".join(conditions)
    sql += " ORDER BY id DESC"

    database_path = _existing_database_path(database_path)
    connection = get_connection(database_path, read_only=True)
    try:
        cursor = connection.execute(sql, parameters)
        columns = [column[0] for column in cursor.description]
        return [dict(zip(columns, row)) for row in cursor.fetchall()]
    finally:
        connection.close()


def get_project(project_id, *, database_path=DATABASE_PATH):
    """唯讀查詢單筆完整案件，找不到時提出 ProjectNotFoundError。"""
    _validate_project_id(project_id)
    database_path = _existing_database_path(database_path)
    connection = get_connection(database_path, read_only=True)
    try:
        cursor = connection.execute(
            """SELECT id, client_name, title, description, quote_amount,
                      status, deadline, created_at
               FROM projects WHERE id = ?""",
            (project_id,),
        )
        row = cursor.fetchone()
        if row is None:
            raise ProjectNotFoundError(f"找不到案件 ID {project_id}")
        return dict(zip((column[0] for column in cursor.description), row))
    finally:
        connection.close()


def update_project(
    project_id, *, client_name, title, description, quote_amount, deadline,
    expected_values, database_path=DATABASE_PATH,
):
    """比對載入時的五欄原值，提交後回傳 project_id 與 changed。

    expected_values 可直接傳入 get_project() 取得的字典；只比對可編輯欄位。
    """
    _validate_project_id(project_id)
    _validate_project_fields(client_name, title, description, quote_amount, deadline)
    if not isinstance(expected_values, Mapping) or any(
        field not in expected_values for field in _EDITABLE_FIELDS
    ):
        raise ValueError("expected_values 必須包含五個可編輯欄位的原值")
    original = tuple(expected_values[field] for field in _EDITABLE_FIELDS)
    _validate_project_fields(*original)
    updated = (client_name.strip(), title.strip(), description, quote_amount, deadline)

    database_path = _existing_database_path(database_path)
    connection = get_connection(database_path, require_existing=True)
    try:
        connection.execute("BEGIN IMMEDIATE")
        current = connection.execute(
            """SELECT client_name, title, description, quote_amount, deadline
               FROM projects WHERE id = ?""",
            (project_id,),
        ).fetchone()
        if current is None:
            raise ProjectNotFoundError(f"找不到案件 ID {project_id}")
        if current != original:
            raise ProjectConflictError("案件已經被修改，請重新載入後再試")

        changed = updated != current
        if changed:
            try:
                cursor = connection.execute(
                    """UPDATE projects SET client_name = ?, title = ?, description = ?,
                                           quote_amount = ?, deadline = ?
                       WHERE id = ?""",
                    (*updated, project_id),
                )
            except sqlite3.IntegrityError as error:
                # Python 3.10 沒有 sqlite_errorcode，仍可比對觸發器的完整訊息。
                if (str(error) == "Quote is below received payments"
                        and getattr(error, "sqlite_errorname", "SQLITE_CONSTRAINT_TRIGGER")
                        == "SQLITE_CONSTRAINT_TRIGGER"):
                    raise QuoteBelowPaymentsError("報價不得低於累積已收款") from error
                raise
            if cursor.rowcount != 1:
                raise sqlite3.DatabaseError("更新案件時，影響筆數應為一筆")
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()
    return {"project_id": project_id, "changed": changed}


def update_project_status(
    project_id, *,
    new_status,
    expected_status,
    database_path=DATABASE_PATH,
):
    """只更新案件狀態，並比對交易內的狀態快照。"""
    _validate_project_id(project_id)
    if not isinstance(new_status, str) or new_status not in PROJECT_STATUSES:
        raise ValueError("new_status 必須是五種合法案件狀態之一")
    if not isinstance(expected_status, str) or expected_status not in PROJECT_STATUSES:
        raise ValueError("expected_status 必須是五種合法案件狀態之一")

    database_path = _existing_database_path(database_path)
    connection = get_connection(database_path, require_existing=True)
    try:
        connection.execute("BEGIN IMMEDIATE")
        row = connection.execute(
            "SELECT status FROM projects WHERE id = ?",
            (project_id,),
        ).fetchone()
        if row is None:
            raise ProjectNotFoundError(f"找不到案件 ID {project_id}")
        current_status = row[0]
        if current_status != expected_status:
            raise ProjectStatusConflictError("案件狀態已被修改，請重新載入後再試")

        changed = new_status != current_status
        if changed:
            cursor = connection.execute(
                "UPDATE projects SET status = ? WHERE id = ?",
                (new_status, project_id),
            )
            if cursor.rowcount != 1:
                raise sqlite3.DatabaseError("更新案件狀態時，影響筆數應為一筆")
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()
    return {"project_id": project_id, "changed": changed}
