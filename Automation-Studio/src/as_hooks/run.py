"""Hook entry point: python -I -B <root>/src/as_hooks/run.py {h1|h2|h4}

Isolated mode (-I) does not put the script directory on sys.path, so the
package directory is added explicitly from this file's own absolute location.

PreToolUse hooks (h1, h2):
    exit 0 with JSON (deny / ask) or empty stdout (neutral);
    exit 2 on any input error, unsupported event, untrusted root or internal
    error (fail closed: blocks the tool call).
PostToolUse hook (h4):
    exit 0 with JSON {"decision":"block","reason":...} for a finding, or
    empty stdout; exit 1 (non-blocking) on errors, because the tool has
    already run and nothing can be undone.
stderr carries only a fixed reason code, never input content.

H5 evidence: every decision is offered to an EvidenceSink as a whitelisted
record, after the decision has been rendered. main() uses NullEvidenceSink
while h5_evidence.FILE_OUTPUT_ENABLED is False (stage 1 of AS-G0-06-04B-05)
and the evidence/raw/hook_events.jsonl sink once it is enabled (stage 2);
tests inject their own sink. Sink failures never change a decision or the
exit code; a fixed notice (no record content) is appended to stderr. Input
errors and the other fail-closed paths return before any record is offered.

Wired into Claude Code through .claude/settings.json (h1, h2, h4).
"""

from __future__ import annotations

import os
import sys
from datetime import datetime, timezone

_SRC_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if _SRC_DIR not in sys.path:
    sys.path.insert(0, _SRC_DIR)

from as_hooks import common, h1_path_guard, h2_shell_guard, h4_syntax_check, h5_evidence  # noqa: E402
from as_hooks.common import Decision, DENY, HookInputError, Reason, RootError  # noqa: E402

PRE, POST = common.PRE_TOOL_USE, common.POST_TOOL_USE

# selector -> (label, decider[, event]); event defaults to PreToolUse
HOOKS = {
    "h1": ("H1", h1_path_guard.decide, PRE),
    "h2": ("H2", h2_shell_guard.decide, PRE),
    "h4": ("H4", h4_syntax_check.decide, POST),
}


def _evidence_work_package(root, load_authorization=None, now=None):
    """Evidence label only: the id of an authorization that parses, is inside
    its validity window and names this root; anything else -> UNASSIGNED.
    Never used for, and unable to change, a decision. A recorded id grants
    no permission of any kind."""
    try:
        loader = load_authorization
        if loader is None:
            loader = h1_path_guard.default_authorization_loader(root, h1_path_guard.RealFileSystem())
        auth = loader()
        if not isinstance(auth, h1_path_guard.Authorization):
            return h5_evidence.UNASSIGNED
        now = now if now is not None else datetime.now(timezone.utc)
        if auth.not_before is not None and now < auth.not_before:
            return h5_evidence.UNASSIGNED
        if now >= auth.expires or not auth.root.same_as(root):
            return h5_evidence.UNASSIGNED
        if not h1_path_guard.is_valid_work_package(auth.work_package):
            return h5_evidence.UNASSIGNED
        return auth.work_package
    except Exception:
        return h5_evidence.UNASSIGNED


class _LazyFileSink(common.EvidenceSink):
    """Production evidence sink (stage 2). It is consulted only after the
    decision has been rendered (see _dispatch); building or writing may
    fail, and any failure becomes the fixed notice without touching the
    decision."""

    def __init__(self, root_provider, load_authorization=None, file_sink_class=None, clock=None):
        self._root_provider = root_provider
        self._load_authorization = load_authorization
        self._file_sink_class = file_sink_class if file_sink_class is not None else h5_evidence.FileEvidenceSink
        self._clock = clock

    def record(self, record) -> None:
        root = self._root_provider()
        now = self._clock() if self._clock is not None else None
        work_package = _evidence_work_package(root, self._load_authorization, now)
        self._file_sink_class(root, work_package=work_package, enabled=True).record(record)


def _default_sink(root_provider):
    """main()'s sink when none is injected: nothing is recorded while
    FILE_OUTPUT_ENABLED is False; afterwards evidence/raw/hook_events.jsonl."""
    if not h5_evidence.FILE_OUTPUT_ENABLED:
        return h5_evidence.NullEvidenceSink()
    return _LazyFileSink(root_provider)


def _dispatch(label, decider, event_kind, stdin, env, sink, root_provider, fail, render):
    raw = stdin.read(common.MAX_STDIN_BYTES + 1)
    try:
        event = common.parse_event(raw)
    except HookInputError as exc:
        return fail(exc.code)
    if event["hook_event_name"] != event_kind:
        return fail(Reason.UNSUPPORTED_EVENT)
    try:
        root = root_provider()
    except RootError:
        return fail(Reason.ROOT_UNTRUSTED)
    context_problem = common.check_context(event, env, root)
    if context_problem:
        decision = Decision(DENY, context_problem)
    else:
        try:
            decision = decider(event, root)
        except HookInputError as exc:
            return fail(exc.code)
    if not isinstance(decision, Decision):
        return fail(Reason.INTERNAL_ERROR)
    code, out, err = render(decision, label)  # rendered before evidence: sink cannot alter it
    try:
        sink.record(dict(common.build_evidence_record(label, event["hook_event_name"], event["tool_name"], decision)))
    except Exception:  # evidence failure never changes the decision: fixed notice only
        err = err + common.evidence_failure_notice()
    return code, out, err


def _run(argv, stdin, env, sink, hooks, root_provider):
    if len(argv) != 1 or not isinstance(argv[0], str):
        return common.render_failure(Reason.UNKNOWN_HOOK)
    spec = hooks.get(argv[0].lower())
    if spec is None:
        return common.render_failure(Reason.UNKNOWN_HOOK)
    label, decider = spec[0], spec[1]
    event_kind = spec[2] if len(spec) > 2 else PRE
    if event_kind == POST:
        fail, render = common.render_post_failure, common.render_post
    else:
        fail, render = common.render_failure, common.render
    try:
        return _dispatch(label, decider, event_kind, stdin, env, sink, root_provider, fail, render)
    except Exception:
        return fail(Reason.INTERNAL_ERROR)


def main(argv=None, stdin=None, stdout=None, stderr=None, env=None,
         sink=None, hooks=None, root_provider=None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    stdin = sys.stdin.buffer if stdin is None else stdin
    stdout = sys.stdout if stdout is None else stdout
    stderr = sys.stderr if stderr is None else stderr
    env = os.environ if env is None else env
    hooks = HOOKS if hooks is None else hooks
    root_provider = common.trusted_root_info if root_provider is None else root_provider
    sink = _default_sink(root_provider) if sink is None else sink
    try:
        code, out, err = _run(argv, stdin, env, sink, hooks, root_provider)
    except Exception:
        code, out, err = common.render_failure(Reason.INTERNAL_ERROR)
    if out:
        stdout.write(out)
        stdout.flush()
    if err:
        stderr.write(err)
        stderr.flush()
    return code


if __name__ == "__main__":
    sys.exit(main())
