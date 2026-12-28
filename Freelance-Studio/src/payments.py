"""收款、付款計畫及查詢，僅接受已授權的合成 V2 資料庫。"""

from collections.abc import Mapping
from contextlib import closing, contextmanager
from datetime import date, timedelta
from itertools import groupby
import json
from uuid import UUID

from src.database import SchemaError, _schema, get_connection, nonblank, taiwan_now, valid_date
from src.migrations import (
    V2_VERSION, DatabaseVersion, _approved_v2_schema, _authorized_path, _fingerprint, _identify,
)
from src.projects import ProjectNotFoundError

_MAX_INTEGER = 2**63 - 1
_OPERATION = "payment_create"
_PAYLOAD_VERSION = 1
_QUERY_V2_FINGERPRINT = "36b1a3c399b771e8554e6af4d1f85884224d537ffd99a5581ad51c859b9a8f84"
_HISTORY_MAX_LIMIT = 100


class PaymentLimitError(ValueError):
    """收款金額超過案件剩餘的可收款上限。"""


class CancelledProjectPaymentError(ValueError):
    """取消案件須經專用結算流程核准。"""


class RequestPayloadConflictError(ValueError):
    """同一 UUID 已用於其他操作或其他輸入。"""


def _json(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def record_payment(
    database_path, *, synthetic_root, project_id, amount, payment_date,
    request_id, operator, operation_source,
):
    """登錄整數新臺幣收款，回傳可用相同 UUID 重取的結果字典。

    日期使用 YYYY-MM-DD。操作者與操作來源須由呼叫端明確提供，
    並且屬於此次請求的語意資料。SQLite 與路徑錯誤保留原有型別。
    """
    path = _authorized_path(database_path, synthetic_root=synthetic_root)
    if not path.is_file():
        raise FileNotFoundError(path)
    if type(project_id) is not int or not 1 <= project_id <= _MAX_INTEGER:
        raise ValueError("project_id 必須為 SQLite 正整數")
    if type(amount) is not int or not 1 <= amount <= _MAX_INTEGER:
        raise ValueError("收款金額必須為有效的正整數新臺幣")
    if not valid_date(payment_date):
        raise ValueError("收款日期必須是有效的 YYYY-MM-DD")
    parsed = UUID(request_id) if isinstance(request_id, str) else None
    if parsed is None or parsed.version != 4 or str(parsed) != request_id:
        raise ValueError("request_id 必須為標準小寫 UUID v4")
    if not nonblank(operator) or not nonblank(operation_source):
        raise ValueError("必須指定非空白的操作者與操作來源")

    operation_source = operation_source.strip()
    payload = _json({
        "payload_version": _PAYLOAD_VERSION,
        "operation_type": _OPERATION,
        "project_id": project_id,
        "amount": amount,
        "payment_date": payment_date,
        "allocations": [],
        "reason": None,
        "operator": operator.strip(),
    })
    approved_schema = _approved_v2_schema()
    with closing(get_connection(path, require_existing=True)) as connection, connection:
        connection.execute("BEGIN IMMEDIATE")
        if _identify(connection, approved_schema) is not DatabaseVersion.V2:
            raise SchemaError("收款登錄需要已核准的 V2 Schema")
        existing = connection.execute(
            """SELECT operation_type, payload_version, canonical_payload,
                      operation_source, result_json
               FROM operation_events WHERE request_id = ?""",
            (request_id,),
        ).fetchone()
        if existing is not None:
            if existing[:4] != (_OPERATION, _PAYLOAD_VERSION, payload, operation_source):
                raise RequestPayloadConflictError("UUID 已用於不同的收款內容或操作")
            return json.loads(existing[4])

        if payment_date > taiwan_now()[:10]:
            raise ValueError("收款日期不得晚於臺灣當日")
        project = connection.execute(
            "SELECT status, quote_amount FROM projects WHERE id = ?", (project_id,),
        ).fetchone()
        if project is None:
            raise ProjectNotFoundError(f"找不到案件 ID {project_id}")
        status, quote = project
        if status == "已取消":
            raise CancelledProjectPaymentError("取消案件須經核准結算才能收款")
        paid = connection.execute(
            "SELECT COALESCE(SUM(amount), 0) FROM payments WHERE project_id = ?",
            (project_id,),
        ).fetchone()[0]
        if amount > quote - paid:
            raise PaymentLimitError("收款超過案件剩餘的可收款金額")

        payment_id = connection.execute(
            """INSERT INTO payments (project_id, amount, payment_date, request_id)
               VALUES (?, ?, ?, ?)""",
            (project_id, amount, payment_date, request_id),
        ).lastrowid
        result = {
            "payment_id": payment_id,
            "project_id": project_id,
            "amount": amount,
            "payment_date": payment_date,
            "allocation_ids": [],
        }
        serialized = _json(result)
        connection.execute(
            """INSERT INTO operation_events
               (request_id, operation_type, created_at, operation_source, payload_version,
                canonical_payload, target_type, target_id, after_json, result_json)
               VALUES (?, ?, ?, ?, ?, ?, 'payment', ?, ?, ?)""",
            (request_id, _OPERATION, taiwan_now(), operation_source, _PAYLOAD_VERSION,
             payload, payment_id, serialized, serialized),
        )
        return result


@contextmanager
def _read_project_payments(database_path, *, synthetic_root, project_id):
    path = _authorized_path(database_path, synthetic_root=synthetic_root)
    if not path.is_file():
        raise FileNotFoundError(path)
    if type(project_id) is not int or not 1 <= project_id <= _MAX_INTEGER:
        raise ValueError("project_id 必須為 SQLite 正整數")

    with closing(get_connection(path, read_only=True)) as connection:
        connection.execute("PRAGMA query_only = ON")
        connection.execute("BEGIN")
        schema = _schema(connection)
        # Match the approved V2 without building a reference database at query time.
        if (_fingerprint(V2_VERSION, schema) != _QUERY_V2_FINGERPRINT
                or _identify(connection, schema) is not DatabaseVersion.V2):
            raise SchemaError("收款查詢需要已核准的 V2 Schema")
        project = connection.execute(
            "SELECT quote_amount, status FROM projects WHERE id = ?", (project_id,),
        ).fetchone()
        if project is None:
            raise ProjectNotFoundError(f"找不到案件 ID {project_id}")
        yield connection, project


def _payment_balances(connection, project_id, *, limit, before_payment_id=None):
    rows = connection.execute(
        """WITH selected_payments AS (
               SELECT id, project_id, amount, payment_date, request_id
               FROM payments
               WHERE project_id = ? AND (? IS NULL OR id < ?)
               ORDER BY id DESC
               LIMIT ?
           )
           SELECT p.id, p.project_id, p.amount, p.payment_date, p.request_id, a.amount
           FROM selected_payments AS p
           LEFT JOIN payment_allocations AS a
             ON a.project_id = p.project_id AND a.payment_id = p.id
           ORDER BY p.id DESC""",
        (project_id, before_payment_id, before_payment_id, limit),
    )
    for key, allocations in groupby(rows, key=lambda row: row[:5]):
        payment_id, owner_id, amount, payment_date, request_id = key
        allocated = sum(row[5] for row in allocations if row[5] is not None)
        if allocated > amount:
            raise SchemaError(f"付款 ID {payment_id} 的已分配金額超過實收")
        yield {
            "payment_id": payment_id, "project_id": owner_id, "amount": amount,
            "payment_date": payment_date, "request_id": request_id,
            "allocated_amount": allocated, "unallocated_amount": amount - allocated,
        }


def list_payment_history(
    database_path, *, synthetic_root, project_id, limit=50, before_payment_id=None,
):
    """以付款 ID 由大到小查詢，使用回傳的 next_before_payment_id 繼續分頁。"""
    if type(limit) is not int or not 1 <= limit <= _HISTORY_MAX_LIMIT:
        raise ValueError(f"limit 必須是 1 至 {_HISTORY_MAX_LIMIT} 的整數")
    if before_payment_id is not None and (
        type(before_payment_id) is not int
        or not -_MAX_INTEGER - 1 <= before_payment_id <= _MAX_INTEGER
    ):
        raise ValueError("before_payment_id 必須是 SQLite 整數或 None")

    with _read_project_payments(
        database_path, synthetic_root=synthetic_root, project_id=project_id,
    ) as (connection, _):
        items = list(_payment_balances(
            connection, project_id, limit=limit + 1, before_payment_id=before_payment_id,
        ))
    return {
        "items": items[:limit],
        "next_before_payment_id": items[limit - 1]["payment_id"] if len(items) > limit else None,
    }


def get_project_payment_summary(database_path, *, synthetic_root, project_id):
    """回傳案件報價、實收、一般未收及分配摘要，金額均為整數新臺幣。"""
    with _read_project_payments(
        database_path, synthetic_root=synthetic_root, project_id=project_id,
    ) as (connection, (quote, status)):
        received = allocated = 0
        for payment in _payment_balances(connection, project_id, limit=-1):
            received += payment["amount"]
            allocated += payment["allocated_amount"]
    return {
        "project_id": project_id, "status": status, "quote_amount": quote,
        "received_amount": received,
        "outstanding_amount": 0 if status == "已取消" else max(quote - received, 0),
        "allocated_amount": allocated, "unallocated_amount": received - allocated,
    }


def list_payment_schedules(database_path, *, synthetic_root, project_id):
    """依計畫版本與期別順序回傳各期餘額及已儲存的付款條件。

    草稿與取消計畫保留供查詢。一般應收的標記取決於案件及計畫狀態，
    未確認的付款條件仍須另行查閱，不代表款項已到期。
    """
    schedules = []
    with _read_project_payments(
        database_path, synthetic_root=synthetic_root, project_id=project_id,
    ) as (connection, (_, project_status)):
        rows = connection.execute(
            """SELECT p.id, p.version, p.status, s.id, s.project_id, s.sequence_no,
                      s.installment_type, s.amount, s.condition_type, s.condition_description,
                      s.due_rule, s.custom_due_date, c.condition_met_date, c.due_date, a.amount
               FROM payment_schedules AS s
               JOIN payment_plans AS p
                 ON p.project_id = s.project_id AND p.id = s.plan_id
               LEFT JOIN payment_condition_confirmations AS c
                 ON c.project_id = s.project_id AND c.schedule_id = s.id
               LEFT JOIN payment_allocations AS a
                 ON a.project_id = s.project_id AND a.schedule_id = s.id
               WHERE s.project_id = ?
               ORDER BY p.version, s.sequence_no, s.id""",
            (project_id,),
        )
        for key, allocations in groupby(rows, key=lambda row: row[:-1]):
            (plan_id, version, status, schedule_id, owner_id, sequence,
             installment, amount, condition, description, due_rule,
             custom_due, condition_met, confirmed_due) = key
            allocated = sum(row[-1] for row in allocations if row[-1] is not None)
            if allocated > (amount if amount is not None else 0):
                raise SchemaError(f"期別 ID {schedule_id} 的已分配金額超過原定金額")
            schedules.append({
                "payment_plan_id": plan_id, "plan_version": version, "plan_status": status,
                "schedule_id": schedule_id, "project_id": owner_id,
                "sequence_no": sequence, "installment_type": installment,
                "amount": amount, "allocated_amount": allocated,
                "remaining_amount": None if amount is None else amount - allocated,
                "is_regular_receivable": project_status != "已取消" and status in ("active", "frozen"),
                "condition_type": condition, "condition_description": description,
                "condition_met_date": condition_met, "due_rule": due_rule,
                "due_date": confirmed_due or custom_due,
            })
    return schedules


class AllocationBalanceError(ValueError):
    """分配超過付款或期別的剩餘額。"""


class ScheduleAllocationError(ValueError):
    """期別與付款關聯或期別條件不允許分配。"""


def _normalized_allocations(allocations):
    items = []
    seen = set()
    for item in allocations:
        if not isinstance(item, Mapping) or item.keys() != {"schedule_id", "amount"}:
            raise ValueError("每筆分配須包含 schedule_id 與 amount")
        schedule_id, amount = item["schedule_id"], item["amount"]
        if type(schedule_id) is not int or not 1 <= schedule_id <= _MAX_INTEGER:
            raise ValueError("schedule_id 必須為 SQLite 正整數")
        if type(amount) is not int or not 1 <= amount <= _MAX_INTEGER:
            raise ValueError("分配金額必須為有效的正整數新臺幣")
        if schedule_id in seen:
            raise ValueError("同次分配不得重複指定期別")
        seen.add(schedule_id)
        items.append({"schedule_id": schedule_id, "amount": amount})
    if not items:
        raise ValueError("至少需要一筆分配")
    return sorted(items, key=lambda item: item["schedule_id"])


def _allocate_to_schedule(connection, *, payment_id, project_id, schedule_id, amount, request_id):
    schedule = connection.execute(
        """SELECT s.project_id, s.amount, p.status, s.condition_type,
                  EXISTS (SELECT 1 FROM payment_condition_confirmations AS c
                          WHERE c.project_id = s.project_id AND c.schedule_id = s.id)
           FROM payment_schedules AS s
           JOIN payment_plans AS p ON p.project_id = s.project_id AND p.id = s.plan_id
           WHERE s.id = ?""",
        (schedule_id,),
    ).fetchone()
    if schedule is None:
        raise LookupError(f"找不到付款期別 ID {schedule_id}")
    owner, scheduled_amount, plan_status, condition_type, confirmed = schedule
    if owner != project_id:
        raise ScheduleAllocationError("期別與付款必須屬於同一案件")
    if plan_status not in ("active", "frozen") or scheduled_amount is None or condition_type is None:
        raise ScheduleAllocationError("期別須屬於已生效的完整計畫")
    if condition_type != "none" and not confirmed:
        raise ScheduleAllocationError("付款條件尚未確認")
    allocated = sum(row[0] for row in connection.execute(
        "SELECT amount FROM payment_allocations WHERE project_id = ? AND schedule_id = ?",
        (project_id, schedule_id),
    ))
    if amount > scheduled_amount - allocated:
        raise AllocationBalanceError("分配超過期別的剩餘額")
    return connection.execute(
        """INSERT INTO payment_allocations
           (project_id, payment_id, schedule_id, amount, request_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?)""",
        (project_id, payment_id, schedule_id, amount, request_id, taiwan_now()),
    ).lastrowid


def allocate_payment(
    database_path, *, synthetic_root, payment_id, allocations, request_id, operator, operation_source,
):
    """在同一交易分配一筆付款至多個期別，回傳分配 ID 與付款 ID。

    分配列按期別 ID 正規化，順序與識別文字前後空白不影響同一請求的重送。
    取消案件另需結算授權，這個入口只接受一般分配。
    """
    path = _authorized_path(database_path, synthetic_root=synthetic_root)
    if not path.is_file():
        raise FileNotFoundError(path)
    if type(payment_id) is not int or not 1 <= payment_id <= _MAX_INTEGER:
        raise ValueError("payment_id 必須為 SQLite 正整數")
    parsed = UUID(request_id) if isinstance(request_id, str) else None
    if parsed is None or parsed.version != 4 or str(parsed) != request_id:
        raise ValueError("request_id 必須為標準小寫 UUID v4")
    if not nonblank(operator) or not nonblank(operation_source):
        raise ValueError("必須指定非空白的操作者與操作來源")
    items = _normalized_allocations(allocations)
    operation = "payment_allocate"
    operation_source = operation_source.strip()
    payload = _json({
        "operation_type": operation, "payload_version": _PAYLOAD_VERSION,
        "payment_id": payment_id, "allocations": items, "operator": operator.strip(),
    })

    approved_schema = _approved_v2_schema()
    with closing(get_connection(path, require_existing=True)) as connection, connection:
        connection.execute("BEGIN IMMEDIATE")
        if _identify(connection, approved_schema) is not DatabaseVersion.V2:
            raise SchemaError("收款分配需要已核准的 V2 Schema")
        existing = connection.execute(
            """SELECT operation_type, payload_version, canonical_payload,
                      operation_source, result_json
               FROM operation_events WHERE request_id = ?""",
            (request_id,),
        ).fetchone()
        if existing is not None:
            if existing[:4] != (operation, _PAYLOAD_VERSION, payload, operation_source):
                raise RequestPayloadConflictError("UUID 已用於不同的分配內容或操作")
            return json.loads(existing[4])

        payment = connection.execute(
            """SELECT pay.project_id, pay.amount, p.status
               FROM payments AS pay JOIN projects AS p ON p.id = pay.project_id
               WHERE pay.id = ?""",
            (payment_id,),
        ).fetchone()
        if payment is None:
            raise LookupError(f"找不到收款 ID {payment_id}")
        project_id, payment_amount, status = payment
        if status == "已取消":
            raise CancelledProjectPaymentError("取消案件須經核准結算才能分配")
        allocated = sum(row[0] for row in connection.execute(
            "SELECT amount FROM payment_allocations WHERE project_id = ? AND payment_id = ?",
            (project_id, payment_id),
        ))
        if sum(item["amount"] for item in items) > payment_amount - allocated:
            raise AllocationBalanceError("分配超過付款的剩餘額")

        result = {
            "payment_id": payment_id,
            "allocation_ids": [
                _allocate_to_schedule(connection, payment_id=payment_id, project_id=project_id,
                                      request_id=request_id, **item)
                for item in items
            ],
        }
        serialized = _json(result)
        connection.execute(
            """INSERT INTO operation_events
               (request_id, operation_type, created_at, operation_source, payload_version,
                canonical_payload, target_type, target_id, after_json, result_json)
               VALUES (?, ?, ?, ?, ?, ?, 'payment', ?, ?, ?)""",
            (request_id, operation, taiwan_now(), operation_source, _PAYLOAD_VERSION,
             payload, payment_id, serialized, serialized),
        )
        return result


class CancelledProjectPlanError(ValueError):
    """取消案件不得建立新付款計畫。"""


_DRAFT_FIELDS = (
    "sequence_no", "installment_type", "amount", "condition_type",
    "condition_description", "due_rule", "custom_due_date",
)


def _normalized_draft_schedules(schedules):
    items = []
    seen = set()
    for raw in schedules:
        if not isinstance(raw, Mapping) or set(raw).difference(_DRAFT_FIELDS):
            raise ValueError("期別僅接受核准的草稿欄位")
        item = {field: raw.get(field) for field in _DRAFT_FIELDS}
        sequence = item["sequence_no"]
        if type(sequence) is not int or not 1 <= sequence <= _MAX_INTEGER:
            raise ValueError("sequence_no 必須為 SQLite 正整數")
        if sequence in seen:
            raise ValueError("同一計畫的期別編號不得重複")
        seen.add(sequence)
        amount = item["amount"]
        if amount is not None and (type(amount) is not int or not 1 <= amount <= _MAX_INTEGER):
            raise ValueError("期別金額須為正整數新臺幣或暫缺")
        if item["installment_type"] not in (None, "deposit", "prepayment", "milestone", "final"):
            raise ValueError("不支援的期別類型")
        if item["condition_type"] not in (None, "none", "contract_signing", "milestone", "other"):
            raise ValueError("不支援的付款條件")
        description = item["condition_description"]
        if description is not None and not isinstance(description, str):
            raise ValueError("付款條件說明須為字串或暫缺")
        rule, date = item["due_rule"], item["custom_due_date"]
        if rule not in (None, "on_condition", "net_7", "net_15", "net_30",
                        "net_45", "net_60", "custom_date"):
            raise ValueError("不支援的到期規則")
        if (date is not None or rule == "custom_date") and not valid_date(date):
            raise ValueError("自訂到期日須為有效的 YYYY-MM-DD")
        items.append(item)
    if not items:
        raise ValueError("草稿至少需要一筆期別")
    return sorted(items, key=lambda item: item["sequence_no"])


def create_payment_plan_draft(
    database_path, *, synthetic_root, project_id, schedules, request_id, operator, operation_source,
):
    """建立付款計畫草稿，回傳版本、期別 ID 與建立時的報價核對結果。

    完整金額以整數計算；金額暫缺時，總額及等額結果均為 None。
    草稿保留金額差異，等額及完整性由既有啟用約束把關。
    """
    path = _authorized_path(database_path, synthetic_root=synthetic_root)
    if not path.is_file():
        raise FileNotFoundError(path)
    if type(project_id) is not int or not 1 <= project_id <= _MAX_INTEGER:
        raise ValueError("project_id 必須為 SQLite 正整數")
    parsed = UUID(request_id) if isinstance(request_id, str) else None
    if parsed is None or parsed.version != 4 or str(parsed) != request_id:
        raise ValueError("request_id 必須為標準小寫 UUID v4")
    if not nonblank(operator) or not nonblank(operation_source):
        raise ValueError("必須指定非空白的操作者與操作來源")
    items = _normalized_draft_schedules(schedules)
    operator, operation_source = operator.strip(), operation_source.strip()
    operation = "payment_plan_create"
    payload = _json({
        "operation_type": operation, "payload_version": _PAYLOAD_VERSION,
        "project_id": project_id, "schedules": items, "operator": operator,
    })
    amounts = [item["amount"] for item in items]
    total = None if None in amounts else sum(amounts)

    approved_schema = _approved_v2_schema()
    with closing(get_connection(path, require_existing=True)) as connection, connection:
        connection.execute("BEGIN IMMEDIATE")
        if _identify(connection, approved_schema) is not DatabaseVersion.V2:
            raise SchemaError("付款計畫草稿需要已核准的 V2 Schema")
        existing = connection.execute(
            """SELECT operation_type, payload_version, canonical_payload,
                      operation_source, result_json
               FROM operation_events WHERE request_id = ?""",
            (request_id,),
        ).fetchone()
        if existing is not None:
            if existing[:4] != (operation, _PAYLOAD_VERSION, payload, operation_source):
                raise RequestPayloadConflictError("UUID 已用於不同的草稿內容或操作")
            return json.loads(existing[4])

        project = connection.execute(
            "SELECT status, quote_amount FROM projects WHERE id = ?", (project_id,),
        ).fetchone()
        if project is None:
            raise ProjectNotFoundError(f"找不到案件 ID {project_id}")
        status, quote = project
        if status == "已取消":
            raise CancelledProjectPlanError("取消案件不得建立付款計畫")
        version = connection.execute(
            "SELECT COALESCE(MAX(version), 0) FROM payment_plans WHERE project_id = ?",
            (project_id,),
        ).fetchone()[0] + 1
        if version > _MAX_INTEGER:
            raise SchemaError("付款計畫版本已達 SQLite 整數上限")

        timestamp = taiwan_now()
        plan_id = connection.execute(
            """INSERT INTO payment_plans
               (project_id, version, status, created_at, created_by,
                created_request_id, last_operation_id)
               VALUES (?, ?, 'draft', ?, ?, ?, ?)""",
            (project_id, version, timestamp, operator, request_id, request_id),
        ).lastrowid
        schedule_ids = []
        for item in items:
            schedule = connection.execute(
                """INSERT INTO payment_schedules
                   (project_id, plan_id, sequence_no, installment_type, amount,
                    condition_type, condition_description, due_rule, custom_due_date,
                    created_at, last_operation_id)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (project_id, plan_id, *(item[field] for field in _DRAFT_FIELDS),
                 timestamp, request_id),
            )
            schedule_ids.append(schedule.lastrowid)
        result = {
            "plan_id": plan_id, "schedule_ids": schedule_ids, "version": version,
            "status": "draft", "quote_amount": quote, "schedule_total": total,
            "matches_quote": None if total is None else total == quote,
        }
        serialized = _json(result)
        connection.execute(
            """INSERT INTO operation_events
               (request_id, operation_type, created_at, operation_source, payload_version,
                canonical_payload, target_type, target_id, after_json, result_json)
               VALUES (?, ?, ?, ?, ?, ?, 'plan', ?, ?, ?)""",
            (request_id, operation, timestamp, operation_source, _PAYLOAD_VERSION,
             payload, plan_id, serialized, serialized),
        )
        return result


class PlanActivationError(ValueError):
    """計畫狀態、期別完整性或有效計畫衝突阻擋啟用。"""


def _validate_activation_schedules(connection, *, plan_id, project_id, quote):
    schedules = connection.execute(
        """SELECT project_id, sequence_no, amount, installment_type, condition_type,
                  condition_description, due_rule, custom_due_date
           FROM payment_schedules WHERE plan_id = ? ORDER BY sequence_no""",
        (plan_id,),
    ).fetchall()
    if not schedules:
        raise PlanActivationError("付款計畫至少需要一筆期別")
    total = previous_sequence = 0
    for owner, sequence, amount, kind, condition, description, rule, date in schedules:
        if owner != project_id or type(sequence) is not int or sequence <= previous_sequence:
            raise SchemaError("付款期別的案件或序號不符合計畫")
        previous_sequence = sequence
        if type(amount) is not int or not 1 <= amount <= _MAX_INTEGER:
            raise PlanActivationError("所有期別須填寫正整數金額")
        if kind is None or condition is None or rule is None:
            raise PlanActivationError("期別類型、付款條件與到期規則須完整")
        if condition in ("milestone", "other") and not nonblank(description):
            raise PlanActivationError("里程碑或其他付款條件須填寫說明")
        if (date is not None or rule == "custom_date") and not valid_date(date):
            raise PlanActivationError("自訂到期日須為有效的 YYYY-MM-DD")
        total += amount
    if total != quote:
        raise PlanActivationError("期別總額須等於案件當前報價")


def activate_payment_plan(
    database_path, *, synthetic_root, payment_plan_id, request_id, operator, operation_source,
):
    """啟用符合既有約束的草稿，回傳原始啟用結果供同 UUID 重送。"""
    path = _authorized_path(database_path, synthetic_root=synthetic_root)
    if not path.is_file():
        raise FileNotFoundError(path)
    if type(payment_plan_id) is not int or not 1 <= payment_plan_id <= _MAX_INTEGER:
        raise ValueError("payment_plan_id 必須為 SQLite 正整數")
    parsed = UUID(request_id) if isinstance(request_id, str) else None
    if parsed is None or parsed.version != 4 or str(parsed) != request_id:
        raise ValueError("request_id 必須為標準小寫 UUID v4")
    if not nonblank(operator) or not nonblank(operation_source):
        raise ValueError("必須指定非空白的操作者與操作來源")
    operation = "payment_plan_activate"
    operation_source = operation_source.strip()
    payload = _json({
        "operation_type": operation, "payload_version": _PAYLOAD_VERSION,
        "plan_id": payment_plan_id, "operator": operator.strip(),
    })

    approved_schema = _approved_v2_schema()
    with closing(get_connection(path, require_existing=True)) as connection, connection:
        connection.execute("BEGIN IMMEDIATE")
        if _identify(connection, approved_schema) is not DatabaseVersion.V2:
            raise SchemaError("付款計畫啟用需要已核准的 V2 Schema")
        existing = connection.execute(
            """SELECT operation_type, payload_version, canonical_payload,
                      operation_source, result_json
               FROM operation_events WHERE request_id = ?""",
            (request_id,),
        ).fetchone()
        if existing is not None:
            if existing[:4] != (operation, _PAYLOAD_VERSION, payload, operation_source):
                raise RequestPayloadConflictError("UUID 已用於不同的啟用內容或操作")
            return json.loads(existing[4])

        plan = connection.execute(
            """SELECT p.project_id, p.status, p.version, j.status, j.quote_amount
               FROM payment_plans AS p LEFT JOIN projects AS j ON j.id = p.project_id
               WHERE p.id = ?""",
            (payment_plan_id,),
        ).fetchone()
        if plan is None:
            raise LookupError(f"找不到付款計畫 ID {payment_plan_id}")
        project_id, status, version, project_status, quote = plan
        if project_status is None:
            raise ProjectNotFoundError(f"找不到案件 ID {project_id}")
        if project_status == "已取消":
            raise CancelledProjectPlanError("取消案件不得啟用付款計畫")
        if status != "draft":
            raise PlanActivationError("只有草稿可以啟用")
        if connection.execute(
            "SELECT 1 FROM payment_plans WHERE project_id = ? AND status IN ('active', 'frozen')",
            (project_id,),
        ).fetchone() is not None:
            raise PlanActivationError("同案件已存在生效或凍結的付款計畫")
        _validate_activation_schedules(
            connection, plan_id=payment_plan_id, project_id=project_id, quote=quote,
        )
        received = sum(row[0] for row in connection.execute(
            "SELECT amount FROM payments WHERE project_id = ?", (project_id,),
        ))
        if received > quote:
            raise PlanActivationError("案件累計實收已超過當前報價")

        timestamp = taiwan_now()
        updated = connection.execute(
            """UPDATE payment_plans
               SET status = 'active', activated_at = ?, activation_request_id = ?,
                   last_operation_id = ?
               WHERE id = ? AND status = 'draft'""",
            (timestamp, request_id, request_id, payment_plan_id),
        )
        if updated.rowcount != 1:
            raise PlanActivationError("草稿狀態未更新")
        result = {
            "plan_id": payment_plan_id, "project_id": project_id, "version": version,
            "status": "active", "activated_at": timestamp,
        }
        serialized = _json(result)
        connection.execute(
            """INSERT INTO operation_events
               (request_id, operation_type, created_at, operation_source, payload_version,
                canonical_payload, target_type, target_id, before_json, after_json, result_json)
               VALUES (?, ?, ?, ?, ?, ?, 'plan', ?, ?, ?, ?)""",
            (request_id, operation, timestamp, operation_source, _PAYLOAD_VERSION, payload,
             payment_plan_id, _json({"status": status}), serialized, serialized),
        )
        return result


class PaymentConditionError(ValueError):
    """該期別的狀態或付款條件不允許確認。"""


class PaymentConditionAlreadyConfirmedError(PaymentConditionError):
    """該期別已有確認紀錄，新的請求不得取代它。"""


_NET_DAYS = {"net_7": 7, "net_15": 15, "net_30": 30, "net_45": 45, "net_60": 60}


def _condition_due_date(due_rule, basis_date, custom_due_date):
    if due_rule == "on_condition":
        return basis_date
    if due_rule == "custom_date" and valid_date(custom_due_date):
        return custom_due_date
    if due_rule in _NET_DAYS:
        try:
            return (date.fromisoformat(basis_date) + timedelta(days=_NET_DAYS[due_rule])).isoformat()
        except OverflowError as error:
            raise PaymentConditionError("依基準日計算的到期日超出有效日期範圍") from error
    raise PaymentConditionError("期別沒有受支援的到期日規則")


def confirm_payment_condition(
    database_path, *, synthetic_root, schedule_id, condition_met_date, basis_date,
    request_id, operator, operation_source, evidence_reference=None, note=None,
):
    """依期別既有規則記錄付款條件確認，回傳確認及事件的識別資料。

    condition_met_date 為條件實際達成日，basis_date 為呼叫端提供的到期基準日。
    operator 只供稽核記錄，這個入口不驗證客戶簽署或操作者的業務權限。
    """
    path = _authorized_path(database_path, synthetic_root=synthetic_root)
    if not path.is_file():
        raise FileNotFoundError(path)
    if type(schedule_id) is not int or not 1 <= schedule_id <= _MAX_INTEGER:
        raise ValueError("schedule_id 必須為 SQLite 正整數")
    if not valid_date(condition_met_date) or not valid_date(basis_date):
        raise ValueError("條件達成日及到期基準日須為有效的 YYYY-MM-DD")
    parsed = UUID(request_id) if isinstance(request_id, str) else None
    if parsed is None or parsed.version != 4 or str(parsed) != request_id:
        raise ValueError("request_id 必須為標準小寫 UUID v4")
    if not nonblank(operator) or not nonblank(operation_source):
        raise ValueError("必須指定非空白的操作者與操作來源")
    if any(value is not None and not isinstance(value, str) for value in (evidence_reference, note)):
        raise ValueError("證據參照與備註須為字串或省略")
    operator, operation_source = operator.strip(), operation_source.strip()
    operation = "payment_condition_confirm"
    confirmation = {
        "schedule_id": schedule_id, "condition_met_date": condition_met_date,
        "basis_date": basis_date, "confirmed_by": operator,
        "evidence_reference": evidence_reference, "note": note,
    }
    payload = _json({
        "operation_type": operation, "payload_version": _PAYLOAD_VERSION, **confirmation,
    })

    approved_schema = _approved_v2_schema()
    with closing(get_connection(path, require_existing=True)) as connection, connection:
        connection.execute("BEGIN IMMEDIATE")
        if _identify(connection, approved_schema) is not DatabaseVersion.V2:
            raise SchemaError("付款條件確認需要已核准的 V2 Schema")
        existing = connection.execute(
            """SELECT operation_type, payload_version, canonical_payload,
                      operation_source, result_json
               FROM operation_events WHERE request_id = ?""",
            (request_id,),
        ).fetchone()
        if existing is not None:
            if existing[:4] != (operation, _PAYLOAD_VERSION, payload, operation_source):
                raise RequestPayloadConflictError("UUID 已用於不同的確認內容或操作")
            return json.loads(existing[4])

        schedule = connection.execute(
            """SELECT s.project_id, p.project_id, p.status, j.status,
                      s.condition_type, s.due_rule, s.custom_due_date
               FROM payment_schedules AS s
               LEFT JOIN payment_plans AS p ON p.project_id = s.project_id AND p.id = s.plan_id
               LEFT JOIN projects AS j ON j.id = s.project_id
               WHERE s.id = ?""",
            (schedule_id,),
        ).fetchone()
        if schedule is None:
            raise LookupError(f"找不到付款期別 ID {schedule_id}")
        project_id, plan_project_id, plan_status, project_status, condition, rule, custom_due = schedule
        if project_status is None:
            raise ProjectNotFoundError(f"找不到案件 ID {project_id}")
        if plan_project_id != project_id:
            raise SchemaError("付款期別與付款計畫的案件歸屬不符")
        if project_status == "已取消" or plan_status not in ("active", "frozen"):
            raise PaymentConditionError("僅未取消案件的生效或凍結計畫可確認")
        if condition not in ("contract_signing", "milestone", "other"):
            raise PaymentConditionError("該期別不適用付款條件確認")
        timestamp = taiwan_now()
        if condition_met_date > timestamp[:10]:
            raise PaymentConditionError("條件達成日不得晚於臺灣當日")
        if connection.execute(
            "SELECT 1 FROM payment_condition_confirmations WHERE project_id = ? AND schedule_id = ?",
            (project_id, schedule_id),
        ).fetchone() is not None:
            raise PaymentConditionAlreadyConfirmedError("該期別已有付款條件確認")
        due_date = _condition_due_date(rule, basis_date, custom_due)

        confirmation_id = connection.execute(
            """INSERT INTO payment_condition_confirmations
               (project_id, schedule_id, condition_met_date, basis_date, due_date,
                confirmed_at, confirmed_by, evidence_reference, note, request_id)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (project_id, schedule_id, condition_met_date, basis_date, due_date, timestamp,
             operator, evidence_reference, note, request_id),
        ).lastrowid
        result = {
            "confirmation_id": confirmation_id, "project_id": project_id, "status": "confirmed",
            "due_date": due_date, "confirmed_at": timestamp, "request_id": request_id, **confirmation,
        }
        serialized = _json(result)
        connection.execute(
            """INSERT INTO operation_events
               (request_id, operation_type, created_at, operation_source, payload_version,
                canonical_payload, target_type, target_id, after_json, result_json)
               VALUES (?, ?, ?, ?, ?, ?, 'schedule', ?, ?, ?)""",
            (request_id, operation, timestamp, operation_source, _PAYLOAD_VERSION,
             payload, schedule_id, serialized, serialized),
        )
        return result
