from datetime import date
import sqlite3

import streamlit as st

from src.projects import (
    PROJECT_STATUSES,
    ProjectConflictError,
    ProjectNotFoundError,
    ProjectStatusConflictError,
    QuoteBelowPaymentsError,
    create_project,
    get_project,
    list_projects,
    update_project,
    update_project_status,
)


ALL_PROJECTS = "全部案件"
EDIT_FIELDS = {
    "client_name": "客戶代稱",
    "title": "案件名稱",
    "description": "工作內容",
    "quote_amount": "案件報價",
    "deadline": "截止日期",
}


def start_another_project():
    st.session_state.pop("created_project_id", None)
    for key in ("client_name", "project_title", "description", "quote_amount", "deadline"):
        st.session_state.pop(key, None)


def clear_project_filters():
    st.session_state.project_search_keyword = ""
    st.session_state.project_filter_status = ALL_PROJECTS


def reset_project_editor():
    original = st.session_state.pop("edit_project_original", None)
    if original is not None:
        for field in EDIT_FIELDS:
            st.session_state.pop(f"edit_{original['id']}_{field}", None)
    st.session_state.pop("edit_project_conflict", None)
    st.session_state.pop("edit_project_result", None)


def reset_status_editor():
    original = st.session_state.pop("status_project_original", None)
    if original is not None:
        st.session_state.pop(f"status_{original['id']}_draft", None)
    for key in list(st.session_state.keys()):
        if key.startswith("status_") and key.endswith("_draft"):
            st.session_state.pop(key, None)
    st.session_state.pop("status_project_conflict", None)
    st.session_state.pop("status_project_result", None)


def show_status_editor(projects):
    st.subheader("案件狀態管理")
    labels = {
        project["id"]: f"#{project['id']}｜{project['client_name']}｜{project['title']}"
        for project in projects
    }
    selected_id = st.session_state.get("status_project_id")
    if selected_id is not None and selected_id not in labels:
        st.warning("案件不存在，請重新選擇。")
        reset_status_editor()
        st.session_state.pop("status_project_id", None)
    if not labels:
        st.write("目前沒有可管理狀態的案件。")
        return

    project_id = st.selectbox(
        "選擇要管理狀態的案件",
        list(labels),
        index=None,
        format_func=labels.__getitem__,
        key="status_project_id",
        placeholder="請選擇案件",
        on_change=reset_status_editor,
    )
    if project_id is None:
        return

    original = st.session_state.get("status_project_original")
    if original is None:
        try:
            original = get_project(project_id)
        except ProjectNotFoundError:
            st.warning("案件不存在，請重新選擇。")
            return
        except FileNotFoundError:
            st.error("找不到資料庫，請確認資料庫檔案是否存在。")
            return
        except (ValueError, sqlite3.Error, OSError, RuntimeError):
            st.error("無法載入案件狀態，請確認資料庫可用及案件 ID 有效。")
            return
        st.session_state.status_project_original = original

    st.caption(f"案件 ID：{original['id']}。目前狀態：{original['status']}")
    conflict = st.session_state.get("status_project_conflict", False)
    draft_key = f"status_{original['id']}_draft"
    if draft_key not in st.session_state:
        st.session_state[draft_key] = original["status"]
    with st.form(f"status_project_{original['id']}"):
        new_status = st.selectbox(
            "新的案件狀態",
            PROJECT_STATUSES,
            index=PROJECT_STATUSES.index(st.session_state[draft_key]),
            key=draft_key,
        )
        submitted = st.form_submit_button("儲存狀態", disabled=conflict)

    if submitted and not conflict:
        st.session_state.pop("status_project_result", None)
        try:
            if original["id"] != st.session_state.status_project_id:
                raise ProjectStatusConflictError("選取案件與表單案件不一致")
            result = update_project_status(
                project_id,
                new_status=new_status,
                expected_status=original["status"],
            )
        except ProjectStatusConflictError:
            st.session_state.status_project_conflict = True
            st.rerun()
        except ProjectNotFoundError:
            st.error("案件不存在，請重新選擇。")
        except ValueError:
            st.error("案件狀態無效，請選擇五種合法狀態之一。")
        except FileNotFoundError:
            st.error("找不到資料庫，請確認資料庫檔案是否存在。")
        except (sqlite3.Error, OSError, RuntimeError):
            st.error("無法儲存案件狀態，請確認資料庫可用且具有寫入權限，再手動重試。")
        else:
            if result["changed"]:
                before_status = original["status"]
                st.session_state.status_project_result = (
                    result["project_id"], before_status, new_status,
                )
                st.session_state.status_project_original = {
                    **original,
                    "status": new_status,
                }
                st.rerun()
            st.info("狀態沒有變更")

    if st.session_state.get("status_project_conflict"):
        st.warning("案件狀態已被其他操作更新。請先核對草稿，重新載入會捨棄目前選擇。")
        st.button(
            "重新載入目前狀態",
            key="reload_status_project",
            on_click=reset_status_editor,
        )

    saved = st.session_state.get("status_project_result")
    if saved is not None:
        saved_id, before_status, after_status = saved
        st.success(f"案件狀態更新成功！案件 ID：{saved_id}")
        st.write(f"原狀態：{before_status}｜新狀態：{after_status}")


def show_project_editor(projects):
    st.subheader("修改案件")
    labels = {
        project["id"]: f"#{project['id']}｜{project['client_name']}｜{project['title']}"
        for project in projects
    }
    selected_id = st.session_state.get("edit_project_id")
    if selected_id is not None and selected_id not in labels:
        st.warning("案件不存在，請重新選擇。")
        reset_project_editor()
        st.session_state.pop("edit_project_id", None)
    if not labels:
        st.write("目前沒有可修改的案件。")
        return

    project_id = st.selectbox(
        "選擇要修改的案件", list(labels), index=None, format_func=labels.__getitem__,
        key="edit_project_id", placeholder="請選擇案件", on_change=reset_project_editor,
    )
    if project_id is None:
        return

    original = st.session_state.get("edit_project_original")
    if original is None:
        try:
            original = get_project(project_id)
        except ProjectNotFoundError:
            st.warning("案件不存在，請重新選擇。")
            return
        except FileNotFoundError:
            st.error("找不到資料庫，請確認資料庫檔案是否存在。")
            return
        except (ValueError, sqlite3.Error, OSError, RuntimeError):
            st.error("無法載入案件，請確認資料庫可用及案件 ID 有效。")
            return
        st.session_state.edit_project_original = original

    st.caption(f"案件 ID：{original['id']}。切換案件會捨棄未儲存的草稿。")
    conflict = st.session_state.get("edit_project_conflict", False)
    with st.form(f"edit_project_{original['id']}"):
        values = {}
        for field, label in EDIT_FIELDS.items():
            widget = st.text_area if field == "description" else st.text_input
            if field == "deadline":
                label += "（YYYY-MM-DD）"
            elif field == "quote_amount":
                label += "（新臺幣整數）"
            values[field] = widget(label, value=str(original[field]), key=f"edit_{original['id']}_{field}")
        submitted = st.form_submit_button("儲存修改", disabled=conflict)

    if submitted and not conflict:
        st.session_state.pop("edit_project_result", None)
        try:
            if original["id"] != st.session_state.edit_project_id:
                raise ProjectConflictError
            quote = values["quote_amount"].strip()
            if not quote.isascii() or not quote.isdigit():
                raise ValueError("報價格式錯誤")
            values["quote_amount"] = int(quote)
            result = update_project(project_id, **values, expected_values=original)
        except ProjectConflictError:
            st.session_state.edit_project_conflict = True
        except ProjectNotFoundError:
            st.error("案件不存在，請重新選擇。")
        except QuoteBelowPaymentsError:
            st.error("新報價不得低於累積已收款。")
        except ValueError:
            st.error("請填寫客戶代稱及案件名稱，報價須為 0 至 9223372036854775807 的整數，截止日期須為有效的 YYYY-MM-DD 日期。")
        except FileNotFoundError:
            st.error("找不到資料庫，請確認資料庫檔案是否存在。")
        except (sqlite3.Error, OSError, RuntimeError):
            st.error("無法儲存修改，請確認資料庫可用且具有寫入權限，再手動重試。")
        else:
            if result["changed"]:
                values["client_name"] = values["client_name"].strip()
                values["title"] = values["title"].strip()
                st.session_state.edit_project_result = (result["project_id"], original, values)
                st.session_state.edit_project_original = {**original, **values}
                st.rerun()
            st.info("沒有變更")

    if st.session_state.get("edit_project_conflict"):
        st.warning("案件資料已被其他操作修改。請先核對草稿，重新載入會捨棄目前輸入。")
        st.button("重新載入目前資料", key="reload_edit_project", on_click=reset_project_editor)

    saved = st.session_state.get("edit_project_result")
    if saved is not None:
        saved_id, before, after = saved
        st.success(f"案件修改成功！案件 ID：{saved_id}")
        st.table([
            {"欄位": label, "修改前": str(before[field]), "修改後": str(after[field])}
            for field, label in EDIT_FIELDS.items()
        ])


st.set_page_config(page_title="Freelance Studio")
st.title("Freelance Studio")
st.write("個人接案管理與收入分析系統")
st.info("目前正在開發中")

if st.session_state.get("created_project_id") is not None:
    st.success(f"案件新增成功！案件 ID：{st.session_state.created_project_id}")
    st.button("新增另一件", on_click=start_another_project)
else:
    st.subheader("新增案件")
    st.caption("初始狀態：待開始。標示必填的欄位請完整填寫。")
    with st.form("create_project_form", clear_on_submit=False):
        client_name = st.text_input("客戶代稱（必填）", key="client_name")
        title = st.text_input("案件名稱（必填）", key="project_title")
        description = st.text_area("工作內容（可留空）", key="description")
        quote_text = st.text_input(
            "案件報價（新臺幣整數）", value="0", key="quote_amount",
            help="請輸入 0 或正整數，不含逗號、小數點或貨幣符號。",
        )
        deadline = st.date_input(
            "截止日期（必填）", value=None, min_value=date.min,
            max_value=date.max, format="YYYY-MM-DD", key="deadline",
        )
        submitted = st.form_submit_button("新增案件")

    if submitted:
        try:
            quote_text = quote_text.strip()
            if not quote_text or not quote_text.isascii() or not quote_text.isdigit():
                raise ValueError("報價格式錯誤")
            if deadline is None:
                raise ValueError("未選擇截止日期")
            project_id = create_project(
                client_name=client_name, title=title, description=description,
                quote_amount=int(quote_text), deadline=deadline.isoformat(),
            )
        except ValueError:
            st.error("輸入資料有誤：客戶代稱與案件名稱不可空白，報價須為非負整數且不超過 9223372036854775807，並請選擇有效截止日期。")
        except FileNotFoundError:
            st.error("找不到資料庫，請先依 README 完成資料庫初始化，再手動送出。")
        except sqlite3.Error:
            st.error("資料庫操作失敗，請確認資料庫可用且未被其他程式占用，再手動送出。")
        except OSError:
            st.error("無法存取資料檔案，請檢查檔案與資料夾的存取權限，再手動送出。")
        else:
            st.session_state.created_project_id = project_id
            st.rerun()

st.subheader("案件清單")
search_keyword = st.text_input("關鍵字搜尋", key="project_search_keyword",
                               placeholder="客戶代稱或案件名稱").strip()
selected_status = st.selectbox("案件狀態", (ALL_PROJECTS, *PROJECT_STATUSES),
                               key="project_filter_status")
st.button("清除搜尋條件", key="clear_project_filters", on_click=clear_project_filters)

status_filter = None if selected_status == ALL_PROJECTS else selected_status
try:
    project_rows = list_projects(status=status_filter, keyword=search_keyword)
    all_rows = list_projects() if status_filter is not None or search_keyword else project_rows
except FileNotFoundError:
    st.error("案件清單：找不到資料庫，請先依 README 完成資料庫初始化。")
    st.subheader("修改案件")
    st.subheader("案件狀態管理")
except (sqlite3.Error, OSError, RuntimeError):
    st.error("案件清單讀取失敗，請確認資料庫可用且具有讀取權限。")
    st.subheader("修改案件")
    st.subheader("案件狀態管理")
else:
    if not project_rows:
        st.write("沒有符合搜尋條件的案件" if all_rows else "目前尚無案件")
    else:
        st.dataframe([
            {
                "案件 ID": str(project["id"]),
                "客戶代稱": project["client_name"],
                "案件名稱": project["title"],
                "案件報價": f"NT$ {project['quote_amount']:,}",
                "案件狀態": project["status"],
                "截止日期": project["deadline"],
            }
            for project in project_rows
        ], hide_index=True)
    show_project_editor(all_rows)
    show_status_editor(all_rows)
