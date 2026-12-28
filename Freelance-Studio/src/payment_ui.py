"""獨立的案件收款概覽及登錄表單，僅供可信的合成 V2 入口呼叫。"""

from datetime import date
from itertools import groupby
import sqlite3
from uuid import uuid4

import streamlit as st

from src.database import SchemaError, nonblank, taiwan_now, valid_date
from src.migrations import DatabaseVersion, _authorized_path, inspect_version
from src.payments import (
    AllocationBalanceError,
    CancelledProjectPaymentError,
    CancelledProjectPlanError,
    PaymentConditionAlreadyConfirmedError,
    PaymentConditionError,
    PaymentLimitError,
    PlanActivationError,
    RequestPayloadConflictError,
    ScheduleAllocationError,
    activate_payment_plan,
    allocate_payment,
    confirm_payment_condition,
    create_payment_plan_draft,
    get_project_payment_summary,
    list_payment_history,
    list_payment_schedules,
    record_payment,
)
from src.projects import ProjectNotFoundError, list_projects


_PROJECT = "payment_overview_project"
_CURSORS = "payment_overview_history_cursors"
_INTENT = "payment_receipt_intent"
_FORM_REVISION = "payment_receipt_form_revision"
_PLAN_INTENT = "payment_plan_draft_intent"
_PLAN_EDITOR = "payment_plan_draft_editor"
_ACTIVATION_INTENT = "payment_plan_activation_intent"
_ACTIVATION_PLAN = "payment_activation_plan"
_ACTIVATION_SCOPE = "payment_activation_scope"
_CONDITION_INTENT = "payment_condition_intent"
_CONDITION_SCHEDULE = "payment_condition_schedule"
_CONDITION_SCOPE = "payment_condition_scope"
_ALLOCATION_INTENT = "payment_allocation_intent"
_ALLOCATION_PAYMENT = "payment_allocation_payment"
_ALLOCATION_SCOPE = "payment_allocation_scope"
_ALLOCATION_EDITOR = "payment_allocation_editor"
_ALLOCATION_SHORTCUT = "payment_allocation_receipt_shortcut"
_PAGE_SIZE = 10
_PLAN_STATUS = {"draft": "草稿", "active": "已生效", "frozen": "已凍結", "cancelled": "已取消"}
_CONDITIONS = {"contract_signing": "合約簽署", "milestone": "里程碑", "other": "其他條件"}
_INSTALLMENT_OPTIONS = {
    None: "未設定", "deposit": "訂金", "prepayment": "預付款", "milestone": "里程碑款", "final": "尾款",
}
_CONDITION_OPTIONS = {None: "未設定", "none": "無條件", **_CONDITIONS}
_DUE_OPTIONS = {
    None: "未設定", "on_condition": "依付款條件", "net_7": "Net 7", "net_15": "Net 15",
    "net_30": "Net 30", "net_45": "Net 45", "net_60": "Net 60", "custom_date": "自訂到期日",
}


def _money(amount):
    return "未設定" if amount is None else f"NT$ {amount:,}"


def _set_cursors(cursors=(None,)):
    st.session_state[_CURSORS] = cursors


def _history_table(history, cursors):
    st.subheader("收款歷史")
    if history["items"]:
        st.table([
            {
                "實收日期": row["payment_date"],
                "實收金額": _money(row["amount"]),
                "收款 ID": str(row["payment_id"]),
                "已對應到付款期別": _money(row["allocated_amount"]),
                "尚未對應到期別": _money(row["unallocated_amount"]),
                "請求識別": row["request_id"] or "歷史收款",
            }
            for row in history["items"]
        ])
    elif len(cursors) == 1:
        st.info("目前沒有收款紀錄。")
        return
    else:
        st.info("此頁沒有收款紀錄，可返回前一頁或重新整理。")

    previous, following = st.columns(2)
    next_cursor = history["next_before_payment_id"]
    previous.button("上一頁", key="payment_overview_previous", disabled=len(cursors) == 1,
                    on_click=_set_cursors, args=(cursors[:-1],))
    following.button("下一頁", key="payment_overview_next", disabled=next_cursor is None,
                     on_click=_set_cursors, args=((*cursors, next_cursor),))
    st.caption(f"第 {len(cursors)} 頁" + ("，已到最後一頁。" if next_cursor is None else ""))


def _condition_label(row):
    if row["condition_type"] is None:
        return "未設定"
    if row["condition_type"] == "none":
        return "無須確認"
    kind = _CONDITIONS[row["condition_type"]]
    met = row["condition_met_date"]
    return f"{kind}｜已確認（{met}）" if met else f"{kind}｜待確認"


def _schedule_tables(schedules):
    st.subheader("付款期別")
    if not schedules:
        st.info("目前沒有可顯示的付款期別。此案件可能尚未建立付款計畫。")
        return
    for (version, status), rows in groupby(
        schedules, key=lambda row: (row["plan_version"], row["plan_status"]),
    ):
        st.write(f"計畫版本 {version}｜{_PLAN_STATUS[status]}")
        st.table([
            {
                "期別順序": str(row["sequence_no"]),
                "原定金額": _money(row["amount"]),
                "已分配金額": _money(row["allocated_amount"]),
                "期別剩餘": _money(row["remaining_amount"]),
                "一般應收": "列入" if row["is_regular_receivable"] else "不列入",
                "條件確認": _condition_label(row),
                "條件說明": row["condition_description"] or "未提供",
                "到期日": row["due_date"] or "尚未確定",
            }
            for row in rows
        ])


def _parse_receipt_amount(text):
    digits = text.strip()
    if not digits.isascii() or not digits.isdecimal():
        raise ValueError("請輸入新臺幣正整數，不含小數、逗號或科學記號。")
    digits = digits.lstrip("0")
    if not digits or len(digits) > 19:
        raise ValueError("收款金額須為 1 至 9223372036854775807 的整數。")
    amount = int(digits)
    if amount > 2**63 - 1:
        raise ValueError("收款金額須為 1 至 9223372036854775807 的整數。")
    return amount


def _send_receipt(path, synthetic_root, intent):
    intent.update(status="sending", message=None)
    try:
        with st.spinner("正在提交這筆收款…"):
            result = record_payment(
                path, synthetic_root=synthetic_root, request_id=intent["request_id"], **intent["payload"],
            )
    except RequestPayloadConflictError:
        intent.update(status="conflict", message="此請求識別已對應不同內容，請停止重送並核對原紀錄。")
    except ProjectNotFoundError:
        intent.update(status="rejected", message="案件不存在或已失效，請重新選擇。")
    except CancelledProjectPaymentError:
        intent.update(status="rejected", message="案件已取消，無法登錄一般收款。")
    except PaymentLimitError:
        intent.update(status="rejected", message="金額超過案件目前可收金額。")
    except ValueError as error:
        if str(error) in ("收款日期不得晚於臺灣當日", "收款日期必須是有效的 YYYY-MM-DD"):
            intent.update(status="rejected", message="收款日期無效或晚於臺灣當日，請核對輸入。")
        else:
            intent.update(status="unknown")
    except (sqlite3.Error, OSError, RuntimeError) as error:
        if isinstance(error, sqlite3.OperationalError) and (
            "busy" in str(error).lower() or "locked" in str(error).lower()
        ):
            message = "資料庫暫時忙碌。"
        else:
            message = None
        intent.update(status="unknown", message=message)
    else:
        intent.update(status="saved", result=result)
        _set_cursors()
    st.rerun()


def _start_another_receipt():
    st.session_state.pop(_INTENT, None)
    st.session_state[_FORM_REVISION] = st.session_state.get(_FORM_REVISION, 0) + 1


def _selected_receipt_intent(path):
    intent = st.session_state.get(_INTENT)
    if _intent_matches_target(intent, path, st.session_state.get(_PROJECT)):
        return intent
    return None


def _show_saved_receipt(result):
    st.success(f"收款已保存，收款 ID：{result['payment_id']}｜"
               f"{_money(result['amount'])}｜{result['payment_date']}")


def _show_receipt_attention(intent):
    if intent["status"] == "conflict":
        st.warning("此請求識別已對應不同內容，請停止重送並核對原紀錄。")
    else:
        detail = "資料庫暫時忙碌。" if intent["message"] == "資料庫暫時忙碌。" else ""
        st.warning(f"目前無法確認這筆收款是否已保存。{detail}"
                   "請勿另建相同收款。請先查看收款紀錄，或在原案件使用原請求重試。")
    st.caption(f"請求識別：{intent['request_id']}｜案件 ID：{intent['payload']['project_id']}")


def _overview_query_error(message, receipt_intent, draft_saved, activation_saved, condition_saved=False,
                          allocation_saved=False):
    receipt_saved = receipt_intent is not None and receipt_intent["status"] == "saved"
    if receipt_intent is not None:
        st.subheader("記錄收款")
        if receipt_saved:
            _show_saved_receipt(receipt_intent["result"])
        elif receipt_intent["status"] == "rejected":
            st.error(f"這筆收款未保存。{receipt_intent['message']}")
        else:
            _show_receipt_attention(receipt_intent)
    if draft_saved:
        st.subheader("付款安排")
        _show_saved_plan_draft(draft_saved)
    if allocation_saved:
        st.error("收款分配已保存，但重新查詢失敗。請重新整理收款資料。")
    elif condition_saved:
        st.error("付款條件確認已保存，但重新查詢失敗。請重新整理收款資料。")
    elif activation_saved:
        st.error("付款計畫已啟用，但重新查詢失敗。請重新整理收款資料。")
    elif receipt_saved and draft_saved:
        st.error("收款及付款計畫草稿已保存，但重新查詢失敗。請重新整理收款資料。")
    elif receipt_saved:
        st.error("收款已保存，但重新查詢失敗。請重新整理收款資料。")
    elif draft_saved:
        st.error("付款計畫草稿已保存，但重新查詢失敗。請重新整理收款資料。")
    else:
        st.error(message)


def _receipt_form(path, synthetic_root, project_id, label, summary, operator, operation_source):
    st.subheader("記錄收款")
    intent = st.session_state.get(_INTENT)
    same_target = _intent_matches_target(intent, path, project_id)
    if same_target and intent["status"] == "saved":
        _show_saved_receipt(intent["result"])
    trusted_identity = nonblank(operator) and nonblank(operation_source)
    if not trusted_identity:
        st.info("未提供可信的操作者與操作來源設定，收款提交已停用。")
    if intent is not None and intent["status"] in ("sending", "unknown", "conflict"):
        _show_receipt_attention(intent)
        if not same_target:
            st.info("請回到原收款案件與資料來源核對，確認前無法開始另一筆收款。")
        elif trusted_identity and intent["status"] != "conflict":
            payload = intent["payload"]
            st.write(f"待核對收款：{_money(payload['amount'])}｜{payload['payment_date']}")
            if (operator.strip(), operation_source.strip()) != (payload["operator"], payload["operation_source"]):
                st.info("請由原操作者與操作來源重試。")
            elif st.button("使用原請求重試", key="payment_receipt_retry"):
                _send_receipt(path, synthetic_root, intent)
        return
    if not trusted_identity:
        return
    operator, operation_source = operator.strip(), operation_source.strip()

    st.write(label)
    draft = intent["payload"] if same_target and intent["status"] == "rejected" else None
    if draft is not None:
        st.error(f"這筆收款未保存。{intent['message']}")
    if summary["status"] == "已取消":
        st.info("案件已取消，無法登錄一般收款。")
        return
    if same_target and intent["status"] == "saved":
        st.button("登錄另一筆收款", key="payment_receipt_new", on_click=_start_another_receipt)
        return
    if intent is None:
        st.caption("若上一筆收款結果不明且已重新開啟頁面，請先查看收款紀錄並人工核對，再決定是否提交。")
    st.caption(f"目前可收金額：{_money(summary['outstanding_amount'])}")
    default_date = date.fromisoformat(draft["payment_date"] if draft else taiwan_now()[:10])
    revision = st.session_state.get(_FORM_REVISION, 0)
    form_key = f"payment_receipt_{project_id}_{revision}"
    with st.form(form_key):
        amount_text = st.text_input("實際收款金額（新臺幣整數）", key=f"{form_key}_amount",
                                    value=str(draft["amount"]) if draft else "")
        payment_date = st.date_input("實際收款日期", key=f"{form_key}_date", format="YYYY-MM-DD",
                                     value=default_date)
        submitted = st.form_submit_button("送出收款", type="primary")
    if not submitted:
        return
    try:
        amount = _parse_receipt_amount(amount_text)
    except ValueError as error:
        st.error(str(error))
        return
    if payment_date is None:
        st.error("請選擇實際收款日期。")
        return
    payload = {
        "project_id": project_id, "amount": amount, "payment_date": payment_date.isoformat(),
        "operator": operator, "operation_source": operation_source,
    }
    if draft != payload:
        intent = {
            "operation_type": "payment_create", "source": str(path), "payload": payload,
            "request_id": str(uuid4()), "status": "sending", "result": None,
        }
        st.session_state[_INTENT] = intent
    _send_receipt(path, synthetic_root, intent)


def _intent_matches_target(intent, path, project_id):
    return (intent is not None and intent["source"] == str(path)
            and intent["payload"]["project_id"] == project_id)


def _saved_plan_draft(path):
    intent = st.session_state.get(_PLAN_INTENT)
    if _intent_matches_target(intent, path, st.session_state.get(_PROJECT)) and intent["status"] == "saved":
        return intent["result"]
    return None


def _show_saved_plan_draft(result):
    st.success(f"付款計畫草稿已保存，計畫 ID：{result['plan_id']}｜版本 {result['version']}｜草稿")
    st.caption("期別 ID：" + "、".join(str(item) for item in result["schedule_ids"]))
    total = result["schedule_total"]
    if total is None:
        st.info("已保存的草稿金額尚未填齊，無法比對完整總額。")
    elif result["matches_quote"]:
        st.caption(f"已保存期別合計：{_money(total)}，與建立時報價相符。")
    else:
        st.warning(f"已保存期別合計：{_money(total)}，尚不符合啟用金額要求。")


def _send_plan_draft(path, synthetic_root, intent):
    intent.update(status="sending", message=None)
    try:
        result = create_payment_plan_draft(
            path, synthetic_root=synthetic_root, request_id=intent["request_id"], **intent["payload"],
        )
    except RequestPayloadConflictError:
        intent.update(status="conflict", message="草稿請求識別已對應不同內容。請核對原請求與期別紀錄。")
    except ProjectNotFoundError:
        intent.update(status="rejected", message="案件不存在或已失效，請重新選擇。")
    except CancelledProjectPlanError:
        intent.update(status="rejected", message="案件已取消，無法建立付款計畫草稿。")
    except ValueError as error:
        validation_messages = {
            "草稿至少需要一筆期別": "草稿至少需要一筆期別。",
            "同一計畫的期別編號不得重複": "期別序號不得重複。",
            "期別金額須為正整數新臺幣或暫缺": "期別金額須為正整數新臺幣或留空。",
            "不支援的付款條件": "請選擇已支援的付款條件。",
            "自訂到期日須為有效的 YYYY-MM-DD": "請輸入有效的自訂到期日。",
        }
        message = validation_messages.get(str(error))
        intent.update(status="rejected" if message else "unknown",
                      message=message or "未能確認草稿是否已保存，請使用原請求重試或核對期別。")
    except (sqlite3.Error, OSError, RuntimeError) as error:
        busy = isinstance(error, sqlite3.OperationalError) and (
            "busy" in str(error).lower() or "locked" in str(error).lower()
        )
        intent.update(status="unknown", message=(
            "資料庫暫時忙碌，尚未確認草稿結果。請使用原請求手動重試。" if busy
            else "未能確認草稿是否已保存。請使用原請求手動重試或先核對期別。"
        ))
    else:
        intent.update(status="saved", result=result)
    st.rerun()


def _resize_plan_editor(delta):
    editor = st.session_state[_PLAN_EDITOR]
    editor["count"] = max(1, editor["count"] + delta)


def _start_another_plan_draft():
    st.session_state.pop(_PLAN_INTENT, None)
    editor = st.session_state.get(_PLAN_EDITOR)
    if editor is not None:
        editor.update(count=1, revision=editor["revision"] + 1)


def _select_plan_option(label, options, value, key):
    return st.selectbox(label, list(options), index=list(options).index(value),
                        format_func=options.__getitem__, key=key)


def _draft_schedule_fields(prefix, number, defaults):
    st.write(f"期別輸入列 {number}")
    sequence = st.text_input("期別序號", value=str(defaults.get("sequence_no", number)),
                             key=f"{prefix}_sequence")
    default_amount = defaults.get("amount")
    amount = st.text_input("期別金額（可留空）", value="" if default_amount is None else str(default_amount),
                           key=f"{prefix}_amount")
    kind = _select_plan_option("期別類型", _INSTALLMENT_OPTIONS, defaults.get("installment_type"),
                               f"{prefix}_type")
    condition = _select_plan_option("付款條件", _CONDITION_OPTIONS, defaults.get("condition_type"),
                                    f"{prefix}_condition")
    description = st.text_input("付款條件說明", value=defaults.get("condition_description") or "",
                                key=f"{prefix}_description")
    rule = _select_plan_option("到期規則", _DUE_OPTIONS, defaults.get("due_rule"), f"{prefix}_rule")
    custom_due = None
    if rule == "custom_date":
        custom_due = st.text_input("自訂到期日（YYYY-MM-DD）", value=defaults.get("custom_due_date") or "",
                                   key=f"{prefix}_due").strip()
    return {
        "sequence_no": sequence, "amount": amount, "installment_type": kind, "condition_type": condition,
        "condition_description": description.strip() or None, "due_rule": rule, "custom_due_date": custom_due,
    }


def _parse_draft_schedules(rows):
    if not rows:
        raise ValueError("草稿至少需要一筆期別。")
    items, seen = [], set()
    for row in rows:
        try:
            sequence = _parse_receipt_amount(row["sequence_no"])
        except ValueError:
            raise ValueError("期別序號須為有效的正整數。") from None
        if sequence in seen:
            raise ValueError("期別序號不得重複。")
        seen.add(sequence)
        try:
            amount = _parse_receipt_amount(row["amount"]) if row["amount"].strip() else None
        except ValueError:
            raise ValueError("期別金額須為有效的新臺幣正整數，或留空。") from None
        if row["due_rule"] == "custom_date" and not valid_date(row["custom_due_date"]):
            raise ValueError("自訂到期日須為有效的 YYYY-MM-DD。")
        items.append({**row, "sequence_no": sequence, "amount": amount})
    return sorted(items, key=lambda item: item["sequence_no"])


def _show_draft_amount_preview(rows, quote):
    try:
        filled = [_parse_receipt_amount(row["amount"]) for row in rows if row["amount"].strip()]
    except ValueError:
        st.caption("已填期別合計：請先修正無效金額。")
        return
    subtotal = sum(filled)
    complete = len(filled) == len(rows)
    st.caption(f"已填期別合計：{_money(subtotal)}｜金額{'完整' if complete else '未填齊'}｜"
               f"與報價差額（報價－已填）：{_money(quote - subtotal)}")
    if complete and subtotal != quote:
        st.warning("尚不符合啟用金額要求，仍可儲存草稿。")


def _plan_draft_form(path, synthetic_root, project_id, label, summary, operator, operation_source):
    if not nonblank(operator) or not nonblank(operation_source):
        st.info("未提供可信的操作者與操作來源設定，草稿提交已停用。")
        return
    operator, operation_source = operator.strip(), operation_source.strip()
    intent = st.session_state.get(_PLAN_INTENT)
    same_target = _intent_matches_target(intent, path, project_id)
    if intent is not None and intent["status"] in ("sending", "unknown", "conflict"):
        st.warning(intent["message"] or "草稿結果尚未確認，請使用原請求重試。")
        st.caption(f"草稿請求識別：{intent['request_id']}｜案件 ID：{intent['payload']['project_id']}")
        if not same_target:
            st.info("請回到原草稿案件與資料來源核對，確認前無法開始另一份草稿。")
        elif intent["status"] != "conflict":
            payload = intent["payload"]
            if (operator, operation_source) != (payload["operator"], payload["operation_source"]):
                st.info("請由原操作者與操作來源重試草稿。")
            elif st.button("使用原草稿請求重試", key="payment_plan_retry"):
                _send_plan_draft(path, synthetic_root, intent)
        return
    if summary["status"] == "已取消":
        st.info("案件已取消，無法建立付款計畫草稿。")
        return
    st.write(label)
    st.caption(f"案件當前報價：{_money(summary['quote_amount'])}")
    if same_target and intent["status"] == "saved":
        st.button("建立另一份草稿", key="payment_plan_new", on_click=_start_another_plan_draft)
        return

    rejected = intent["payload"] if same_target and intent["status"] == "rejected" else None
    defaults = rejected["schedules"] if rejected else []
    if rejected:
        st.error(intent["message"])
    editor = st.session_state.get(_PLAN_EDITOR)
    scope = (str(path), project_id)
    if editor is None or editor["scope"] != scope:
        revision = 0 if editor is None else editor["revision"] + 1
        editor = {"scope": scope, "count": max(1, len(defaults)), "revision": revision}
        st.session_state[_PLAN_EDITOR] = editor
    rows = [
        _draft_schedule_fields(
            f"payment_plan_{project_id}_{editor['revision']}_{index}", index + 1,
            defaults[index] if index < len(defaults) else {},
        )
        for index in range(editor["count"])
    ]
    st.button("新增期別輸入列", key="payment_plan_add", on_click=_resize_plan_editor, args=(1,))
    st.button("移除最後一期", key="payment_plan_remove", disabled=len(rows) <= 1,
              on_click=_resize_plan_editor, args=(-1,))
    _show_draft_amount_preview(rows, summary["quote_amount"])
    if not st.button("儲存付款安排草稿", key="payment_plan_submit"):
        return
    try:
        schedules = _parse_draft_schedules(rows)
    except ValueError as error:
        st.error(str(error))
        return
    payload = {
        "project_id": project_id, "schedules": schedules,
        "operator": operator, "operation_source": operation_source,
    }
    if rejected != payload:
        intent = {
            "operation_type": "payment_plan_create", "source": str(path), "payload": payload,
            "request_id": str(uuid4()), "status": "sending", "result": None,
        }
        st.session_state[_PLAN_INTENT] = intent
    _send_plan_draft(path, synthetic_root, intent)


def _show_saved_activation(path):
    intent = st.session_state.get(_ACTIVATION_INTENT)
    if not _intent_matches_target(intent, path, st.session_state.get(_PROJECT)) or intent["status"] != "saved":
        return False
    result = intent["result"]
    st.success(f"付款計畫已啟用，計畫 ID：{result['plan_id']}｜案件 ID：{result['project_id']}｜"
               f"版本 {result['version']}｜{_PLAN_STATUS[result['status']]}｜啟用時間：{result['activated_at']}")
    return True


def _send_plan_activation(path, synthetic_root, intent):
    intent.update(status="sending", message=None)
    payload = intent["payload"]
    try:
        result = activate_payment_plan(
            path, synthetic_root=synthetic_root, request_id=intent["request_id"],
            payment_plan_id=payload["payment_plan_id"], operator=payload["operator"],
            operation_source=payload["operation_source"],
        )
    except RequestPayloadConflictError:
        intent.update(status="conflict", message="啟用請求識別已對應不同內容。請核對原請求與計畫狀態。")
    except CancelledProjectPlanError:
        intent.update(status="rejected", message="案件已取消，無法啟用付款計畫。")
    except LookupError:
        intent.update(status="rejected", message="付款計畫或案件已不存在，請重新選擇。")
    except PlanActivationError as error:
        messages = {
            "同案件已存在生效或凍結的付款計畫": "同案已有生效或凍結計畫，無法啟用這份草稿。",
            "只有草稿可以啟用": "付款計畫已不是草稿，請重新核對計畫狀態。",
            "期別總額須等於案件當前報價": "期別總額與當前報價不符，無法啟用。",
            "所有期別須填寫正整數金額": "期別金額未填齊或無效，無法啟用。",
        }
        intent.update(status="rejected",
                      message=messages.get(str(error), "付款計畫未符合啟用條件，請核對期別資料。"))
    except (ValueError, sqlite3.Error, OSError, RuntimeError) as error:
        busy = isinstance(error, sqlite3.OperationalError) and (
            "busy" in str(error).lower() or "locked" in str(error).lower()
        )
        intent.update(status="unknown", message=(
            "資料庫暫時忙碌，尚未確認啟用結果。請使用原請求手動重試。" if busy
            else "未能確認付款計畫是否已啟用。請使用原請求手動重試或核對計畫狀態。"
        ))
    else:
        intent.update(status="saved", result=result)
    st.rerun()


def _submit_plan_activation(path, synthetic_root, project_id, plan_id, operator, operation_source):
    payload = {
        "project_id": project_id, "payment_plan_id": plan_id,
        "operator": operator, "operation_source": operation_source,
    }
    intent = st.session_state.get(_ACTIVATION_INTENT)
    if not (_intent_matches_target(intent, path, project_id) and intent["status"] == "rejected"
            and intent["payload"] == payload):
        intent = {
            "operation_type": "payment_plan_activate", "source": str(path), "payload": payload,
            "request_id": str(uuid4()), "status": "sending", "result": None,
        }
        st.session_state[_ACTIVATION_INTENT] = intent
    _send_plan_activation(path, synthetic_root, intent)


def _plan_activation_form(path, synthetic_root, project_id, label, summary, schedules, operator, operation_source,
                          followup, saved_draft):
    st.subheader("啟用付款計畫")
    if not nonblank(operator) or not nonblank(operation_source):
        st.info("未提供可信的操作者與操作來源設定，計畫啟用已停用。")
        return
    operator, operation_source = operator.strip(), operation_source.strip()
    intent = st.session_state.get(_ACTIVATION_INTENT)
    same_target = _intent_matches_target(intent, path, project_id)
    if intent is not None and intent["status"] in ("sending", "unknown", "conflict"):
        payload = intent["payload"]
        with followup:
            st.warning(intent["message"] or "啟用結果尚未確認，請使用原請求重試。")
            st.caption(f"啟用請求識別：{intent['request_id']}｜案件 ID：{payload['project_id']}｜"
                       f"計畫 ID：{payload['payment_plan_id']}")
            if not same_target:
                st.info("請回到原啟用案件與資料來源核對。確認前無法開始另一筆啟用。")
            elif intent["status"] != "conflict":
                if (operator, operation_source) != (payload["operator"], payload["operation_source"]):
                    st.info("請由原操作者與操作來源重試啟用。")
                elif st.button("使用原啟用請求重試", key="payment_activation_retry"):
                    _send_plan_activation(path, synthetic_root, intent)
        return

    draft_intent = st.session_state.get(_PLAN_INTENT)
    if draft_intent is not None and draft_intent["status"] in ("sending", "unknown", "conflict"):
        followup.info("請先核對原草稿請求，再啟用付款安排。")
        return

    st.write(label)
    if same_target and intent["status"] == "rejected":
        followup.error(intent["message"])
    if summary["status"] == "已取消":
        st.info("案件已取消，無法啟用付款計畫。")
        return

    drafts = {}
    for row in schedules:
        if row["project_id"] == project_id and row["plan_status"] == "draft":
            drafts.setdefault(row["payment_plan_id"], []).append(row)
    scope = (str(path), project_id)
    if st.session_state.get(_ACTIVATION_SCOPE) != scope:
        st.session_state[_ACTIVATION_SCOPE] = scope
        st.session_state.pop(_ACTIVATION_PLAN, None)
    if st.session_state.get(_ACTIVATION_PLAN) not in drafts:
        st.session_state.pop(_ACTIVATION_PLAN, None)
    if not drafts:
        st.info("目前沒有可選擇啟用的付款計畫草稿。")
        if saved_draft is None:
            followup.info("目前沒有待啟用草稿。可在此儲存付款安排草稿。")
        return

    effective = any(row["plan_status"] in ("active", "frozen") for row in schedules)
    if effective:
        st.warning("同案已有生效或凍結計畫，無法啟用另一份草稿。")
    quote = summary["quote_amount"]
    if saved_draft is not None:
        saved_id = saved_draft["plan_id"]
        saved_rows = drafts.get(saved_id, [])
        if saved_rows:
            complete = all(
                row["amount"] is not None and row["installment_type"] is not None
                and row["condition_type"] is not None and row["due_rule"] is not None
                and (row["condition_type"] not in ("milestone", "other") or nonblank(row["condition_description"]))
                and (row["due_rule"] != "custom_date" or valid_date(row["due_date"]))
                for row in saved_rows
            )
            if effective:
                followup.info("已有生效或凍結的付款安排，這份草稿暫不可啟用。")
            elif not complete or sum(row["amount"] for row in saved_rows) != quote:
                followup.info("期別須填寫完整，且合計等於當前報價，才能啟用此草稿。")
            elif followup.button("啟用這份付款安排", key="payment_activation_followup"):
                _submit_plan_activation(path, synthetic_root, project_id, saved_id, operator, operation_source)

    st.caption(f"案件目前報價：{_money(quote)}")
    plan_id = st.selectbox(
        "選擇待啟用草稿", list(drafts), index=None, key=_ACTIVATION_PLAN,
        format_func=lambda plan: f"計畫 ID：{plan}｜版本 {drafts[plan][0]['plan_version']}｜草稿",
    )
    if plan_id is None:
        return
    rows = drafts[plan_id]
    st.table([
        {"期別序號": str(row["sequence_no"]), "期別金額": _money(row["amount"]),
         "付款條件": _condition_label(row), "條件說明": row["condition_description"] or "未提供",
         "到期規則": _DUE_OPTIONS[row["due_rule"]], "到期日": row["due_date"] or "尚未確定"}
        for row in rows
    ])
    amounts = [row["amount"] for row in rows]
    complete = None not in amounts
    total = sum(amount for amount in amounts if amount is not None)
    st.caption(f"已填期別總額：{_money(total)}｜金額{'完整' if complete else '未填齊'}｜"
               f"與報價差額（報價－已填）：{_money(quote - total)}")
    if not complete:
        st.warning("期別金額未填齊，目前不可啟用。")
    elif total != quote:
        st.warning("期別總額不等於報價，目前不可啟用。")
    else:
        st.caption("符合等額要求。送出時會重新檢查案件及計畫狀態。")
    if not st.button("啟用付款計畫", key="payment_activation_submit",
                     disabled=effective or not complete or total != quote):
        return

    _submit_plan_activation(path, synthetic_root, project_id, plan_id, operator, operation_source)


def _show_saved_condition(path):
    intent = st.session_state.get(_CONDITION_INTENT)
    if not _intent_matches_target(intent, path, st.session_state.get(_PROJECT)) or intent["status"] != "saved":
        return False
    result = intent["result"]
    st.success(f"付款條件確認已保存，確認紀錄 ID：{result['confirmation_id']}｜期別 ID：{result['schedule_id']}")
    st.caption(f"條件達成日：{result['condition_met_date']}｜計算基準日：{result['basis_date']}｜"
               f"已保存到期日：{result['due_date']}｜請求識別：{result['request_id']}")
    st.text(f"證據參照：{result['evidence_reference'] or '未提供'}")
    st.text(f"備註：{result['note'] or '未提供'}")
    return True


def _send_condition_confirmation(path, synthetic_root, intent):
    intent.update(status="sending", message=None)
    # The stored project identifies the UI context; the API derives ownership from schedule_id.
    payload = {key: value for key, value in intent["payload"].items() if key != "project_id"}
    try:
        result = confirm_payment_condition(
            path, synthetic_root=synthetic_root, request_id=intent["request_id"], **payload,
        )
    except RequestPayloadConflictError:
        intent.update(status="conflict", message="確認請求識別已對應不同內容。請核對原請求及期別紀錄。")
    except PaymentConditionAlreadyConfirmedError:
        intent.update(status="rejected", message="該期別已有確認紀錄，請查看現有結果。")
    except LookupError:
        intent.update(status="rejected", message="付款期別或案件已不存在，請重新選擇。")
    except PaymentConditionError as error:
        messages = {
            "僅未取消案件的生效或凍結計畫可確認": "案件已取消或計畫狀態不允許確認。",
            "該期別不適用付款條件確認": "該期別不適用付款條件確認。",
            "條件達成日不得晚於臺灣當日": "條件達成日不得晚於臺灣當日。",
            "依基準日計算的到期日超出有效日期範圍": "計算基準日造成到期日超出有效範圍。",
            "期別沒有受支援的到期日規則": "期別沒有可用的到期規則。",
        }
        intent.update(status="rejected", message=messages.get(str(error), "付款期別未符合確認條件。"))
    except (ValueError, sqlite3.Error, OSError, RuntimeError) as error:
        busy = isinstance(error, sqlite3.OperationalError) and (
            "busy" in str(error).lower() or "locked" in str(error).lower()
        )
        intent.update(status="unknown", message=(
            "資料庫暫時忙碌，尚未確認結果。請使用原請求手動重試。" if busy
            else "未能確認付款條件紀錄是否已保存。請使用原請求手動重試或核對期別。"
        ))
    else:
        intent.update(status="saved", result=result)
    st.rerun()


def _condition_form(path, synthetic_root, project_id, label, summary, schedules, operator, operation_source):
    st.subheader("付款條件確認")
    if not nonblank(operator) or not nonblank(operation_source):
        st.info("未提供可信的操作者與操作來源設定，付款條件確認已停用。")
        return
    operator, operation_source = operator.strip(), operation_source.strip()
    intent = st.session_state.get(_CONDITION_INTENT)
    same_target = _intent_matches_target(intent, path, project_id)
    if intent is not None and intent["status"] in ("sending", "unknown", "conflict"):
        payload = intent["payload"]
        st.warning(intent["message"] or "付款條件確認結果尚未確認，請使用原請求重試。")
        st.caption(f"確認請求識別：{intent['request_id']}｜案件 ID：{payload['project_id']}｜"
                   f"期別 ID：{payload['schedule_id']}")
        if not same_target:
            st.info("請回原案件及資料來源核對，確認前無法送出另一筆付款條件確認。")
        elif intent["status"] != "conflict":
            if (operator, operation_source) != (payload["operator"], payload["operation_source"]):
                st.info("請由原操作者與操作來源重試付款條件確認。")
            elif st.button("使用原確認請求重試", key="payment_condition_retry"):
                _send_condition_confirmation(path, synthetic_root, intent)
        return
    if same_target and intent["status"] == "rejected":
        st.error(intent["message"])
    if summary["status"] == "已取消":
        st.info("案件已取消，無法確認付款條件。")
        return

    pending = {
        row["schedule_id"]: row for row in schedules
        if row["project_id"] == project_id and row["plan_status"] in ("active", "frozen")
        and row["condition_type"] in _CONDITIONS and row["condition_met_date"] is None
    }
    scope = (str(path), project_id)
    if st.session_state.get(_CONDITION_SCOPE) != scope:
        st.session_state[_CONDITION_SCOPE] = scope
        st.session_state.pop(_CONDITION_SCHEDULE, None)
    if st.session_state.get(_CONDITION_SCHEDULE) not in pending:
        st.session_state.pop(_CONDITION_SCHEDULE, None)
    if not pending:
        st.info("目前沒有待確認的付款期別。已確認的紀錄可在付款期別清單查看。")
        return
    st.write(label)
    names = {
        key: f"期別 ID：{key}｜版本 {row['plan_version']}｜{_PLAN_STATUS[row['plan_status']]}｜"
             f"第 {row['sequence_no']} 期"
        for key, row in pending.items()
    }
    schedule_id = st.selectbox("選擇待確認期別", list(pending), index=None, key=_CONDITION_SCHEDULE,
                               format_func=names.__getitem__)
    if schedule_id is None:
        return
    row = pending[schedule_id]
    st.caption(f"期別原定金額：{_money(row['amount'])}｜付款條件：{_condition_label(row)}")
    st.caption(f"到期規則：{_DUE_OPTIONS[row['due_rule']]}｜已儲存到期日：{row['due_date'] or '尚未確定'}")
    st.caption("證據參照由操作者提供，供後續核對。")
    prefix = f"payment_condition_{project_id}_{schedule_id}"
    rejected = (intent["payload"] if same_target and intent["status"] == "rejected"
                and intent["payload"]["schedule_id"] == schedule_id else None)
    defaults = rejected or {}
    with st.form(prefix):
        met = st.text_input("條件達成日（YYYY-MM-DD）", value=defaults.get("condition_met_date", ""),
                            key=f"{prefix}_met")
        basis = st.text_input("計算基準日（YYYY-MM-DD）", value=defaults.get("basis_date", ""),
                              key=f"{prefix}_basis")
        evidence = st.text_input("證據參照（選填）", value=defaults.get("evidence_reference") or "",
                                 key=f"{prefix}_evidence")
        note = st.text_area("備註（選填）", value=defaults.get("note") or "", key=f"{prefix}_note")
        submitted = st.form_submit_button("確認付款條件")
    if not submitted:
        return
    met, basis = met.strip(), basis.strip()
    if not valid_date(met):
        st.error("請輸入有效的條件達成日（YYYY-MM-DD）。")
        return
    if not valid_date(basis):
        st.error("請獨立輸入有效的計算基準日（YYYY-MM-DD）。")
        return
    payload = {
        "project_id": project_id, "schedule_id": schedule_id,
        "condition_met_date": met, "basis_date": basis, "evidence_reference": evidence.strip() or None,
        "note": note.strip() or None, "operator": operator, "operation_source": operation_source,
    }
    if rejected != payload:
        intent = {
            "operation_type": "payment_condition_confirm", "source": str(path), "payload": payload,
            "request_id": str(uuid4()), "status": "sending", "result": None,
        }
        st.session_state[_CONDITION_INTENT] = intent
    _send_condition_confirmation(path, synthetic_root, intent)


def _show_saved_allocation(path):
    intent = st.session_state.get(_ALLOCATION_INTENT)
    if not _intent_matches_target(intent, path, st.session_state.get(_PROJECT)) or intent["status"] != "saved":
        return False
    result = intent["result"]
    st.success(f"收款分配已保存，收款 ID：{result['payment_id']}｜分配 ID："
               + "、".join(str(item) for item in result["allocation_ids"]))
    st.caption("本次分配：" + "｜".join(
        f"期別 ID {item['schedule_id']}：{_money(item['amount'])}" for item in intent["payload"]["allocations"]
    ))
    return True


def _send_allocation(path, synthetic_root, intent):
    intent.update(status="sending", message=None)
    payload = {key: value for key, value in intent["payload"].items() if key != "project_id"}
    try:
        result = allocate_payment(path, synthetic_root=synthetic_root, request_id=intent["request_id"], **payload)
    except RequestPayloadConflictError:
        intent.update(status="conflict", message="分配請求識別已對應不同內容。請核對原請求與分配紀錄。")
    except CancelledProjectPaymentError:
        intent.update(status="rejected", message="案件已取消，無法新增一般收款分配。")
    except LookupError:
        intent.update(status="rejected", message="收款或期別已不存在，請重新選擇。")
    except AllocationBalanceError as error:
        message = ("期別剩餘額不足，請重新核對。" if "期別" in str(error)
                   else "付款未分配餘額不足，請重新核對。")
        intent.update(status="rejected", message=message)
    except ScheduleAllocationError as error:
        messages = {
            "期別與付款必須屬於同一案件": "期別與付款分屬不同案件，請重新選擇。",
            "期別須屬於已生效的完整計畫": "期別的計畫狀態不允許分配。",
            "付款條件尚未確認": "付款條件尚未確認，無法分配。",
        }
        intent.update(status="rejected", message=messages.get(str(error), "期別未符合分配條件。"))
    except (ValueError, sqlite3.Error, OSError, RuntimeError) as error:
        busy = isinstance(error, sqlite3.OperationalError) and (
            "busy" in str(error).lower() or "locked" in str(error).lower()
        )
        intent.update(status="unknown", message=(
            "資料庫暫時忙碌，尚未確認分配結果。請使用原請求手動重試。" if busy
            else "未能確認分配是否已保存。請使用原請求手動重試或核對收款歷史。"
        ))
    else:
        intent.update(status="saved", result=result)
    st.rerun()


def _resize_allocation_editor(delta):
    editor = st.session_state[_ALLOCATION_EDITOR]
    editor["count"] = max(1, editor["count"] + delta)


def _start_another_allocation():
    st.session_state.pop(_ALLOCATION_INTENT, None)
    editor = st.session_state.get(_ALLOCATION_EDITOR)
    if editor is not None:
        editor.update(count=1, revision=editor["revision"] + 1)


def _parse_allocation_rows(rows, available, schedules):
    items, seen = [], set()
    for schedule_id, text in rows:
        if schedule_id not in schedules:
            raise ValueError("請為每筆分配選擇合法期別。")
        if schedule_id in seen:
            raise ValueError("同一次分配不得重複選擇期別。")
        seen.add(schedule_id)
        try:
            amount = _parse_receipt_amount(text)
        except ValueError:
            raise ValueError("每筆分配金額須為 SQLite 範圍內的正整數新臺幣。") from None
        if amount > schedules[schedule_id]["remaining_amount"]:
            raise ValueError(f"期別 ID {schedule_id} 的剩餘額不足。")
        items.append({"schedule_id": schedule_id, "amount": amount})
    if sum(item["amount"] for item in items) > available:
        raise ValueError("付款未分配餘額不足，本次分配合計超過可用金額。")
    return sorted(items, key=lambda item: item["schedule_id"])


def _eligible_allocation_schedules(project_id, summary, schedules):
    if summary["status"] == "已取消":
        return {}
    return {
        row["schedule_id"]: row for row in schedules
        if row["project_id"] == project_id and row["schedule_id"] > 0
        and row["plan_status"] in ("active", "frozen") and (row["remaining_amount"] or 0) > 0
        and (row["condition_type"] == "none"
             or (row["condition_type"] in _CONDITIONS and row["condition_met_date"] is not None))
    }


def _receipt_allocation_shortcut(query, receipt_intent, eligible, operator, operation_source):
    """以已保存的付款 ID 查當前餘額。捷徑狀態只控制畫面。"""
    target = None
    if receipt_intent is not None and receipt_intent["status"] == "saved":
        payment_id = receipt_intent["result"]["payment_id"]
        target = (str(query["database_path"]), query["project_id"], payment_id)
    if target is None or st.session_state.get(_ALLOCATION_SHORTCUT) != target:
        st.session_state.pop(_ALLOCATION_SHORTCUT, None)
    opened = target is not None and st.session_state.get(_ALLOCATION_SHORTCUT) == target
    if target is None or not nonblank(operator) or not nonblank(operation_source):
        return False, None

    if opened:
        st.button("返回一般分配", key="payment_allocation_shortcut_close",
                  on_click=st.session_state.pop, args=(_ALLOCATION_SHORTCUT, None))
    allocation = st.session_state.get(_ALLOCATION_INTENT)
    if allocation is not None and allocation["status"] in ("sending", "unknown", "conflict"):
        return opened, None
    if not eligible:
        st.info("收款已保存，目前沒有可對應的付款期別。")
        return opened, None

    # 歷史 API 使用嚴格小於的游標與 ID 降序。最大 SQLite ID 則是第一筆。
    cursor = payment_id + 1 if payment_id < 2**63 - 1 else None
    try:
        rows = list_payment_history(**query, limit=1, before_payment_id=cursor)["items"]
    except (ProjectNotFoundError, ValueError, sqlite3.Error, OSError, RuntimeError):
        st.warning("收款已保存，但無法更新這筆付款的分配資料。請重新整理收款資料。")
        return opened, None
    payment = rows[0] if rows else None
    if (payment is None or payment["payment_id"] != payment_id or payment["project_id"] != query["project_id"]
            or payment["request_id"] != receipt_intent["request_id"]):
        st.warning("收款已保存，但目前無法核對這筆付款。請重新整理收款資料。")
        return opened, None
    if payment["unallocated_amount"] <= 0:
        st.caption("這筆收款已無可分配餘額。")
        return opened, None
    if not opened:
        st.button("對應到付款期別", key="payment_allocation_shortcut_open",
                  on_click=st.session_state.__setitem__, args=(_ALLOCATION_SHORTCUT, target))
    return opened, payment


def _allocation_rows(editor, payment_id, schedules, defaults, *, shortcut_available=None):
    names = {
        key: f"期別 ID：{key}｜版本 {row['plan_version']}｜{_PLAN_STATUS[row['plan_status']]}｜"
             f"第 {row['sequence_no']} 期"
        for key, row in schedules.items()
    }
    rows = []
    for index in range(editor["count"]):
        prefix = f"payment_allocation_{payment_id}_{editor['revision']}_{index}"
        initial = defaults[index] if index < len(defaults) else {}
        initial_id = initial.get("schedule_id")
        schedule_id = st.selectbox(
            f"第 {index + 1} 筆分配期別", list(names),
            index=list(names).index(initial_id) if initial_id in names else None,
            key=f"{prefix}_schedule", format_func=names.__getitem__,
        )
        if schedule_id is not None:
            row = schedules[schedule_id]
            st.caption(f"原定：{_money(row['amount'])}｜已分配：{_money(row['allocated_amount'])}｜"
                       f"期別剩餘：{_money(row['remaining_amount'])}｜{_condition_label(row)}")
            if shortcut_available is not None:
                st.caption(f"建議對應金額：{_money(min(shortcut_available, row['remaining_amount']))}")
        amount = st.text_input(f"第 {index + 1} 筆分配金額", value=str(initial.get("amount", "")),
                               key=f"{prefix}_amount")
        rows.append((schedule_id, amount))
    return rows


def _show_allocation_balance(payment):
    st.caption(f"實收金額：{_money(payment['amount'])}｜已分配金額：{_money(payment['allocated_amount'])}｜"
               f"付款目前未分配：{_money(payment['unallocated_amount'])}")


def _allocation_form(path, synthetic_root, project_id, label, summary, history, eligible, operator, operation_source,
                     *, shortcut=False, shortcut_payment=None):
    st.subheader("收款分配")
    if not nonblank(operator) or not nonblank(operation_source):
        st.info("未提供可信的操作者與操作來源設定，收款分配已停用。")
        return
    operator, operation_source = operator.strip(), operation_source.strip()
    intent = st.session_state.get(_ALLOCATION_INTENT)
    same_target = _intent_matches_target(intent, path, project_id)
    if intent is not None and intent["status"] in ("sending", "unknown", "conflict"):
        payload = intent["payload"]
        st.warning(intent["message"] or "分配結果尚未確認，請使用原請求重試。")
        st.caption(f"分配請求識別：{intent['request_id']}｜案件 ID：{payload['project_id']}｜"
                   f"收款 ID：{payload['payment_id']}")
        if not same_target:
            st.info("請回原案件及資料來源核對，確認前無法送出另一筆分配。")
        elif intent["status"] != "conflict":
            if (operator, operation_source) != (payload["operator"], payload["operation_source"]):
                st.info("請由原操作者與操作來源重試分配。")
            elif st.button("使用原分配請求重試", key="payment_allocation_retry"):
                _send_allocation(path, synthetic_root, intent)
        return
    if same_target and intent["status"] == "rejected":
        st.error(intent["message"])
    if summary["status"] == "已取消":
        st.info("案件已取消，無法新增一般收款分配。")
        return
    if same_target and intent["status"] == "saved":
        if shortcut_payment is not None:
            _show_allocation_balance(shortcut_payment)
        st.button("開始另一筆分配", key="payment_allocation_new", on_click=_start_another_allocation)
        return
    st.write(label)
    if not shortcut:
        st.caption("付款來源限目前收款歷史頁面；如需其他付款，請先翻頁。")
    payments = {row["payment_id"]: row for row in history["items"]
                if row["project_id"] == project_id and row["payment_id"] > 0 and row["unallocated_amount"] > 0}
    scope = (str(path), project_id)
    if st.session_state.get(_ALLOCATION_SCOPE) != scope:
        st.session_state[_ALLOCATION_SCOPE] = scope
        st.session_state.pop(_ALLOCATION_PAYMENT, None)
    if st.session_state.get(_ALLOCATION_PAYMENT) not in payments:
        st.session_state.pop(_ALLOCATION_PAYMENT, None)
    if shortcut:
        if shortcut_payment is None:
            return
        payment = shortcut_payment
        st.caption(f"收款 ID：{payment['payment_id']}｜收款已保存，確認後才會另行分配。")
    else:
        if not payments:
            st.info("本頁沒有仍可分配的實收付款。")
            return
        if not eligible:
            st.info("目前沒有可分配期別。請核對計畫狀態、條件確認與期別剩餘額。")
            return
        selected = st.selectbox(
            "選擇待分配付款", list(payments), index=None, key=_ALLOCATION_PAYMENT,
            format_func=lambda key: f"收款 ID：{key}｜{payments[key]['payment_date']}",
        )
        if selected is None:
            return
        payment = payments[selected]
    payment_id = payment["payment_id"]
    available = payment["unallocated_amount"]
    _show_allocation_balance(payment)
    shortcut_multi = False
    mode_key = f"payment_allocation_shortcut_mode_{payment_id}"
    if shortcut and (len(eligible) > 1 or st.session_state.get(mode_key) == "多期分配"):
        shortcut_multi = st.radio("分配方式", ("單期分配", "多期分配"), horizontal=True,
                                  key=mode_key) == "多期分配"
        if shortcut_multi and len(eligible) < 2:
            st.info("目前可分配期別不足兩期。請改選單期分配，或重新整理資料。")
            return
    rejected = (intent["payload"] if same_target and intent["status"] == "rejected"
                and intent["payload"]["payment_id"] == payment_id else None)
    defaults = rejected["allocations"] if rejected else []
    shortcut_single = shortcut and not shortcut_multi
    if shortcut_single and len(defaults) > 1:
        defaults = []
    if shortcut_single and not defaults and len(eligible) == 1:
        schedule_id, row = next(iter(eligible.items()))
        defaults = [{"schedule_id": schedule_id, "amount": min(available, row["remaining_amount"])}]
    editor_scope = (str(path), project_id, payment_id, shortcut, shortcut_multi)
    editor = st.session_state.get(_ALLOCATION_EDITOR)
    if editor is None or editor["scope"] != editor_scope:
        revision = editor["revision"] + 1 if editor else 0
        editor = {"scope": editor_scope, "count": max(1, len(defaults)), "revision": revision}
        st.session_state[_ALLOCATION_EDITOR] = editor
    rows = _allocation_rows(editor, payment_id, eligible, defaults,
                            shortcut_available=available if shortcut_single else None)
    if not shortcut_single:
        st.button("新增分配列", key="payment_allocation_add", on_click=_resize_allocation_editor, args=(1,),
                  disabled=len(rows) >= len(eligible))
        st.button("移除最後一列分配", key="payment_allocation_remove", on_click=_resize_allocation_editor, args=(-1,),
                  disabled=len(rows) <= 1)
    try:
        total = sum(_parse_receipt_amount(text) for _, text in rows if text.strip())
        st.caption(f"本次分配合計：{_money(total)}｜分配後預估付款餘額：{_money(available - total)}")
    except ValueError:
        st.caption("本次分配合計：請先修正無效金額。")
    if not st.button("確認分配收款", key="payment_allocation_submit"):
        return
    if shortcut_multi and len(rows) < 2:
        st.error("多期分配至少需要兩筆分配列。")
        return
    try:
        items = _parse_allocation_rows(rows, available, eligible)
    except ValueError as error:
        st.error(str(error))
        return
    payload = {
        "project_id": project_id, "payment_id": payment_id, "allocations": items,
        "operator": operator, "operation_source": operation_source,
    }
    if rejected != payload:
        intent = {
            "operation_type": "payment_allocate", "source": str(path), "payload": payload,
            "request_id": str(uuid4()), "status": "sending", "result": None,
        }
        st.session_state[_ALLOCATION_INTENT] = intent
    _send_allocation(path, synthetic_root, intent)


def render_payment_overview(database_path=None, *, synthetic_root=None, operator=None, operation_source=None):
    """用明確授權的合成 V2 路徑呈現案件財務資料。"""
    st.header("案件收款概覽")
    if database_path is None or synthetic_root is None:
        st.warning("尚未提供可信的合成資料庫設定。")
        return
    receipt_intent = None
    draft_saved = activation_saved = condition_saved = allocation_saved = False
    try:
        path = _authorized_path(database_path, synthetic_root=synthetic_root)
        receipt_intent = _selected_receipt_intent(path)
        draft_saved = _saved_plan_draft(path)
        activation_saved = _show_saved_activation(path)
        condition_saved = _show_saved_condition(path)
        allocation_saved = _show_saved_allocation(path)
        st.button("重新整理收款資料", key="payment_overview_refresh", on_click=_set_cursors)
        if not path.is_file():
            raise FileNotFoundError(path)
        if inspect_version(path, synthetic_root=synthetic_root) is not DatabaseVersion.V2:
            _overview_query_error("收款概覽需要已核准的合成 V2 資料庫。", receipt_intent, draft_saved,
                                  activation_saved, condition_saved, allocation_saved)
            return
        projects = list_projects(database_path=path)
    except (TypeError, ValueError):
        st.error("合成資料庫路徑未授權或格式不符。")
        return
    except FileNotFoundError:
        _overview_query_error("找不到合成資料庫。", receipt_intent, draft_saved, activation_saved,
                              condition_saved, allocation_saved)
        return
    except (sqlite3.Error, OSError, RuntimeError):
        _overview_query_error("無法載入案件清單，請檢查合成資料庫後重試。", receipt_intent, draft_saved,
                              activation_saved, condition_saved, allocation_saved)
        return

    # Trusted function arguments define the source. Session state controls only navigation.
    if st.session_state.get("payment_overview_source") != str(path):
        st.session_state["payment_overview_source"] = str(path)
        st.session_state.pop(_PROJECT, None)
        _set_cursors()
    labels = {row["id"]: f"#{row['id']}｜{row['client_name']}｜{row['title']}" for row in projects}
    selected = st.session_state.get(_PROJECT)
    if selected is not None and selected not in labels:
        if receipt_intent is not None and receipt_intent["status"] == "rejected":
            st.error(f"這筆收款未保存。{receipt_intent['message']}")
        st.session_state.pop(_PROJECT, None)
        _set_cursors()
        st.warning("選取的案件已不存在，請重新選擇。")
    if not labels:
        st.info("目前沒有可選擇的案件。")
        return
    project_id = st.selectbox("選擇案件", list(labels), index=None, format_func=labels.__getitem__,
                              key=_PROJECT, on_change=_set_cursors)
    if project_id is None:
        st.session_state.pop(_ALLOCATION_SHORTCUT, None)
        return

    cursors = st.session_state.get(_CURSORS, (None,))
    query = {"database_path": path, "synthetic_root": synthetic_root, "project_id": project_id}
    try:
        summary = get_project_payment_summary(**query)
        history = list_payment_history(**query, limit=_PAGE_SIZE, before_payment_id=cursors[-1])
        schedules = list_payment_schedules(**query)
    except ProjectNotFoundError:
        if receipt_intent or draft_saved or activation_saved or condition_saved or allocation_saved:
            _overview_query_error("選取的案件已不存在，請重新選擇。", receipt_intent, draft_saved,
                                  activation_saved, condition_saved, allocation_saved)
        else:
            st.warning("選取的案件已不存在，請重新選擇。")
        return
    except FileNotFoundError:
        _overview_query_error("找不到合成資料庫。", receipt_intent, draft_saved, activation_saved,
                              condition_saved, allocation_saved)
        return
    except SchemaError:
        _overview_query_error("合成資料庫的版本或資料不符合收款查詢要求。", receipt_intent, draft_saved,
                              activation_saved, condition_saved, allocation_saved)
        return
    except (ValueError, sqlite3.Error, OSError, RuntimeError):
        _overview_query_error("無法查詢所選案件的收款資料，請重新整理後再試。", receipt_intent, draft_saved,
                              activation_saved, condition_saved, allocation_saved)
        return

    st.subheader("收款摘要")
    if summary["status"] == "已取消":
        st.caption("案件已取消，保留歷史實收，且不列入一般待收。")
    labels_and_keys = (
        ("案件報價", "quote_amount"),
        ("已收到", "received_amount"),
        ("尚未收到", "outstanding_amount"),
        ("實收未分配", "unallocated_amount"),
    )
    for column, (label, key) in zip(st.columns(4), labels_and_keys):
        column.metric(label, _money(summary[key]))
    _receipt_form(path, synthetic_root, project_id, labels[project_id], summary, operator, operation_source)
    eligible = _eligible_allocation_schedules(project_id, summary, schedules)
    shortcut, shortcut_payment = _receipt_allocation_shortcut(
        query, _selected_receipt_intent(path), eligible, operator, operation_source,
    )
    allocation_area = st.container() if shortcut else None
    st.subheader("付款安排")
    if draft_saved:
        _show_saved_plan_draft(draft_saved)
    followup = st.container()
    _plan_draft_form(path, synthetic_root, project_id, labels[project_id], summary, operator, operation_source)
    _history_table(history, cursors)
    _schedule_tables(schedules)
    _plan_activation_form(path, synthetic_root, project_id, labels[project_id], summary, schedules,
                          operator, operation_source, followup, draft_saved)
    _condition_form(path, synthetic_root, project_id, labels[project_id], summary, schedules,
                    operator, operation_source)
    with allocation_area if shortcut else st.container():
        _allocation_form(path, synthetic_root, project_id, labels[project_id], summary, history, eligible,
                         operator, operation_source, shortcut=shortcut, shortcut_payment=shortcut_payment)
