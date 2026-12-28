"""從專案根目錄以 python -m tools.payment_ui_sandbox 開啟人工驗收環境。"""

from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory, gettempdir


_ROOT_PREFIX = "freelance-payment-sandbox-"
_DATABASE_NAME = "synthetic-payments.sqlite3"
_LABEL = "合成測試資料"
_OPERATOR = "合成測試操作者（非正式身分）"
_SOURCE = "payment_ui_sandbox"


def _sandbox_path(root):
    from src.migrations import _authorized_path

    root = Path(root)
    if root.parent != Path(gettempdir()).resolve() or not root.name.startswith(_ROOT_PREFIX):
        raise ValueError("需要本次人工驗收的專屬暫存目錄")
    return _authorized_path(root / _DATABASE_NAME, synthetic_root=root)


def _prepare(root):
    from src.migrations import create_v2
    from src.projects import create_project

    path = _sandbox_path(root)
    create_v2(path, synthetic_root=root)
    create_project(_LABEL, "人工收款驗收案件", _LABEL, 1000, "2027-01-15",
                   database_path=_sandbox_path(root))

    # 此腳本只活在本次暫存目錄。以 Python 字面值交接，避免從 UI 或環境變數讀取路徑。
    entry = root / "payment_overview.py"
    entry.write_text(
        "from tools.payment_ui_sandbox import _render\n"
        f"_render({ascii(str(root))})\n",
        encoding="utf-8",
    )
    return entry


def _render(root):
    path = _sandbox_path(root)

    import streamlit as st
    from src.payment_ui import render_payment_overview

    st.title(_LABEL)
    st.caption("人工收款驗收專用。所有操作只適用於本次合成案件。")
    render_payment_overview(path, synthetic_root=path.parent, operator=_OPERATOR,
                            operation_source=_SOURCE)


def main():
    if sys.argv[1:]:
        print("此啟動器不接受參數。", file=sys.stderr)
        return 2

    repository = Path(__file__).resolve().parents[1]
    try:
        with TemporaryDirectory(prefix=_ROOT_PREFIX, dir=Path(gettempdir()).resolve()) as folder:
            root = Path(folder)
            entry = _prepare(root)
            print(f"合成測試資料暫存目錄：{root}", flush=True)
            print("服務就緒後，請手動開啟 http://127.0.0.1:8501", flush=True)
            with subprocess.Popen(
                [sys.executable, "-B", "-m", "streamlit", "run",
                 "--server.address=127.0.0.1", "--server.port=8501",
                 "--server.headless=true", "--server.fileWatcherType=none",
                 "--browser.gatherUsageStats=false", str(entry)],
                cwd=repository,
            ) as child:
                try:
                    return child.wait()
                except KeyboardInterrupt:
                    # 先讓收到 Ctrl+C 的 Streamlit 關閉，再清理 SQLite。
                    try:
                        child.wait(timeout=5)
                    except subprocess.TimeoutExpired:
                        child.terminate()
                        child.wait()
                    return 130
    except KeyboardInterrupt:
        return 130


if __name__ == "__main__":
    raise SystemExit(main())
