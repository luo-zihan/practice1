"""H4: Python syntax and compile check after Edit / Write (PostToolUse).

The check runs after the write. It cannot prevent, intercept or roll back
the write; a failing check only feeds a fixed reason code (and a line number)
back to Claude.

Safety properties:
  * Only workspace files ending in .py / .pyw are checked; others are skipped.
  * Path boundary, syntax and reparse checks reuse H1's path analysis
    (analyze_path, check_reparse). H1's work package authorization is NOT
    applied: a post-write check needs no write authorization. Protected
    files inside the workspace are still checked (read only).
  * Source is read in binary with a size limit, decoded per PEP 263 / BOM
    via tokenize.detect_encoding, parsed with ast.parse and compiled in
    memory with compile(). The code is never executed and no .pyc or other
    artefact is written.
  * Output carries a fixed reason code and at most a line number: never the
    source, the compiler message or a traceback.

Limit: the file can change between the reparse check and the read (TOCTOU).
"""

from __future__ import annotations

import ast
import io
import tokenize

from . import common
from . import h1_path_guard as h1
from .common import DENY, NEUTRAL, Decision, Reason, RootInfo

SUPPORTED_TOOLS = frozenset({"Edit", "Write"})
PY_SUFFIXES = (".py", ".pyw")
MAX_SOURCE_BYTES = 1024 * 1024
COMPILE_FILENAME = "<as-h4-check>"


def is_python_path(raw) -> bool:
    return isinstance(raw, str) and raw.lower().endswith(PY_SUFFIXES)


def default_reader(path: str, limit: int) -> bytes:
    with open(path, "rb") as handle:
        return handle.read(limit + 1)


def _line_of(exc) -> int | None:
    line = getattr(exc, "lineno", None)
    return line if type(line) is int and line >= 1 else None


def check_source(data: bytes) -> Decision:
    """Check Python source bytes without executing them."""
    if not isinstance(data, (bytes, bytearray)):
        return Decision(DENY, Reason.PY_READ_ERROR)
    data = bytes(data)
    if len(data) > MAX_SOURCE_BYTES:
        return Decision(DENY, Reason.PY_TOO_LARGE)
    try:
        encoding, _lines = tokenize.detect_encoding(io.BytesIO(data).readline)
    except SyntaxError:
        return Decision(DENY, Reason.PY_ENCODING_ERROR)
    try:
        text = data.decode(encoding)
    except (UnicodeDecodeError, LookupError):
        return Decision(DENY, Reason.PY_ENCODING_ERROR)
    try:
        tree = ast.parse(text, filename=COMPILE_FILENAME, mode="exec")
    except SyntaxError as exc:
        return Decision(DENY, Reason.PY_SYNTAX_ERROR, _line_of(exc))
    except ValueError:
        return Decision(DENY, Reason.PY_SYNTAX_ERROR)
    except (MemoryError, RecursionError):
        return Decision(DENY, Reason.PY_ANALYSIS_LIMIT)
    try:
        compile(tree, COMPILE_FILENAME, "exec", dont_inherit=True)
    except SyntaxError as exc:
        return Decision(DENY, Reason.PY_COMPILE_ERROR, _line_of(exc))
    except (ValueError, TypeError):
        return Decision(DENY, Reason.PY_COMPILE_ERROR)
    except (MemoryError, RecursionError):
        return Decision(DENY, Reason.PY_ANALYSIS_LIMIT)
    return Decision(NEUTRAL, Reason.PY_CHECK_OK)


def decide(event: dict, root: RootInfo, *, fs=None, reader=None) -> Decision:
    """PostToolUse decision. DENY here means 'report a finding' (rendered as
    PostToolUse decision "block"); it does not undo the write."""
    if event["tool_name"] not in SUPPORTED_TOOLS:
        return Decision(NEUTRAL, Reason.UNSUPPORTED_TOOL)
    file_path = common.require_str_field(event["tool_input"], "file_path")
    if not is_python_path(file_path):
        return Decision(NEUTRAL, Reason.PY_NOT_PYTHON)
    fs = fs if fs is not None else h1.RealFileSystem()
    reader = reader if reader is not None else default_reader

    analysis = h1.analyze_path(file_path, event["cwd"], root)
    if analysis.code:
        return Decision(DENY, analysis.code)
    if analysis.shortname:
        return Decision(DENY, Reason.PATH_SHORTNAME_SUSPECT)
    problem = h1.check_reparse(root, analysis.rel_parts, fs)  # includes root ancestors
    if problem:
        return Decision(DENY, problem)
    try:
        data = reader(analysis.abs_path, MAX_SOURCE_BYTES)
    except FileNotFoundError:
        return Decision(DENY, Reason.PY_FILE_MISSING)
    except OSError:
        return Decision(DENY, Reason.PY_READ_ERROR)
    return check_source(data)
