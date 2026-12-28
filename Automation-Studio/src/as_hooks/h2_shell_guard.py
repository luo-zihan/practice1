"""H2: auxiliary interception of high-risk Bash / PowerShell commands.

This is a best-effort text analyser, NOT a complete shell parser, NOT a path
authorization mechanism and NOT an OS sandbox. Indirect execution can evade
it; such patterns are routed to "ask" where they are recognisable, and the
existing permission rules remain the primary control.

Verdicts: deny, ask or neutral. Neutral never approves: Claude Code's normal
permission flow still applies. "allow" is never produced.

Approach: a small shell-aware tokenizer (quotes, escapes, command chaining,
sub-expressions, redirections) splits the command into segments; rules look
at the command name (aliases normalised) and its arguments. Text inside
quotes is treated as data unless it is passed to a nested shell, which is
analysed recursively.
"""

from __future__ import annotations

import ntpath
import re
from dataclasses import dataclass, field

from . import common
from . import h1_path_guard as h1
from .common import ASK, DENY, NEUTRAL, Decision, Reason, RootInfo

SUPPORTED_TOOLS = {"Bash": "bash", "PowerShell": "powershell"}
MAX_COMMAND_CHARS = 16000
MAX_DEPTH = 4

DENY_ORDER = (
    Reason.SHELL_RECURSIVE_DELETE, Reason.SHELL_RISKY_DELETE, Reason.SHELL_GIT_DANGEROUS,
    Reason.SHELL_PACKAGE_INSTALL, Reason.SHELL_DOWNLOAD, Reason.SHELL_ENV_POLICY,
    Reason.SHELL_REGISTRY_WRITE, Reason.SHELL_PROTECTED_WRITE, Reason.SHELL_EXTERNAL_WRITE,
    Reason.SHELL_SHORTNAME_TARGET,
)
ASK_ORDER = (
    Reason.SHELL_ENCODED_COMMAND, Reason.SHELL_INVOKE_EXPRESSION, Reason.SHELL_NESTED_SHELL,
    Reason.SHELL_START_PROCESS, Reason.SHELL_INDIRECT_EXEC, Reason.SHELL_OBFUSCATION,
    Reason.SHELL_UNRESOLVED_PATH, Reason.SHELL_UNPARSEABLE,
)

SEPARATORS = set(";|&\n\r(){}")
SMART_QUOTES = set("‘’‚‛“”„")
SUBST = "$()"  # marker for command-substitution output inside a token

PS_ALIASES = {
    "rm": "remove-item", "del": "remove-item", "erase": "remove-item", "rd": "remove-item",
    "rmdir": "remove-item", "ri": "remove-item",
    "iwr": "invoke-webrequest", "curl": "invoke-webrequest", "wget": "invoke-webrequest",
    "irm": "invoke-restmethod", "iex": "invoke-expression",
    "saps": "start-process", "start": "start-process",
    "sc": "set-content", "ac": "add-content", "sp": "set-itemproperty", "ni": "new-item",
    "si": "set-item", "cpi": "copy-item", "copy": "copy-item", "cp": "copy-item",
    "mi": "move-item", "move": "move-item", "mv": "move-item", "rni": "rename-item",
    "ren": "rename-item", "ii": "invoke-item", "icm": "invoke-command", "sal": "set-alias",
    "nal": "new-alias", "clc": "clear-content", "cli": "clear-item", "rp": "remove-itemproperty",
    "tee": "tee-object", "md": "mkdir", "r": "invoke-history", "ihy": "invoke-history",
}
WRAPPERS = frozenset({"sudo", "env", "command", "builtin", "exec", "nohup", "time", "xargs", "nice"})
PS_KEYWORDS = frozenset({
    "foreach", "for", "if", "elseif", "else", "while", "do", "until", "switch", "try", "catch",
    "finally", "return", "param", "begin", "process", "end", "function", "filter", "trap", "throw",
})

WRITE_COMMANDS = frozenset({
    "set-content", "add-content", "out-file", "tee-object", "new-item", "move-item", "rename-item",
    "remove-item", "clear-content", "set-item", "export-csv", "export-clixml", "expand-archive",
    "compress-archive", "mkdir", "rm", "rmdir", "rd", "del", "erase", "mv", "move", "ren", "rename",
    "tee", "touch", "dd", "ln", "install", "truncate", "unlink", "shred",
})
COPY_COMMANDS = frozenset({"copy-item", "cp", "copy", "xcopy", "robocopy"})
CMD_STYLE = frozenset({"del", "erase", "rd", "rmdir", "copy", "xcopy", "robocopy", "move", "ren", "rename", "mkdir"})
VALUE_OPTIONS = frozenset({
    "-value", "-encoding", "-inputobject", "-itemtype", "-filter", "-include", "-exclude",
    "-delimiter", "-width", "-erroraction", "-warningaction", "-type",
})
DEST_OPTIONS = ("-destination", "-destinationpath", "-t", "--target-directory")
DELETE_COMMANDS = frozenset({"remove-item", "rm", "del", "erase", "rd", "rmdir", "unlink", "shred"})
NULL_TARGETS = frozenset({"$null", "nul", "nul:", "/dev/null"})
REGISTRY_VERBS = frozenset({
    "set-itemproperty", "new-itemproperty", "remove-itemproperty", "rename-itemproperty",
    "copy-itemproperty", "move-itemproperty", "clear-itemproperty", "new-item", "set-item",
    "remove-item", "clear-item", "move-item", "copy-item", "rename-item",
})
REG_WRITE_SUBS = frozenset({"add", "delete", "import", "copy", "restore", "load", "unload"})
DOWNLOAD_COMMANDS = frozenset({
    "curl", "wget", "invoke-webrequest", "invoke-restmethod", "start-bitstransfer", "bitsadmin",
    "aria2c", "scp", "sftp", "ftp", "tftp",
})
PS_INSTALL_CMDLETS = frozenset({
    "install-module", "install-package", "install-script", "install-psresource", "save-module",
    "save-package", "add-appxpackage", "install-packageprovider",
})
NESTED_SHELLS = frozenset({"powershell", "pwsh", "powershell_ise", "cmd", "bash", "sh", "zsh", "dash", "wsl", "busybox"})
PROCESS_LAUNCHERS = frozenset({
    "start-process", "invoke-item", "rundll32", "mshta", "wscript", "cscript", "regsvr32",
    "schtasks", "at", "runas", "psexec", "start-job", "invoke-command",
})
INTERPRETER_EVAL = {
    "node": ("-e", "--eval", "-p", "--print"), "perl": ("-e", "-E"), "ruby": ("-e",),
    "php": ("-r",), "deno": ("eval",),
}
PS_VALUE_OPTIONS = frozenset({
    "-executionpolicy", "-ex", "-ep", "-windowstyle", "-w", "-configurationname", "-outputformat",
    "-inputformat", "-version", "-workingdirectory", "-wd", "-psconsolefile",
})

_DOWNLOAD_SUBSTR = ("net.webclient", "downloadstring", "downloadfile", "downloaddata",
                    "system.net.http", "msxml2.xmlhttp", "winhttp.winhttprequest", "webrequest]::create")
_ENV_SUBSTR = ("environment]::setenvironmentvariable",)
_REG_API = "microsoft.win32.registry"
_REG_API_WRITES = ("setvalue", "createsubkey", "deletesubkey", "deletevalue")
_PY_RE = re.compile(r"^(python|py)(\d+(\.\d+)?)?w?$")
_PIP_RE = re.compile(r"^pip(x|\d+(\.\d+)?)?$")
_PS_RECURSE_RE = re.compile(r"^-r(e(c(u(r(s(e)?)?)?)?)?)?(:.*)?$")
_UNIX_RECURSE_RE = re.compile(r"^-[a-zA-Z]*[rR][a-zA-Z]*$")
_HIVE_RE = re.compile(r"^(-\w+:)?(hklm|hkcu|hkcr|hku|hkcc):|^(-\w+:)?registry::|^hkey_")
_ENV_PATH_RE = re.compile(r"^(-\w+:)?env:[\\/]?path$")


class _ParseError(Exception):
    pass


@dataclass
class Segment:
    tokens: list
    redirects: list
    called: bool = False  # preceded by the PowerShell call operator '&'


@dataclass
class _ParseResult:
    segments: list = field(default_factory=list)
    nested: list = field(default_factory=list)  # (mode, text)
    flags: set = field(default_factory=set)
    bare: str = ""  # lower-case text outside quotes


class _Parser:
    def __init__(self, text: str, mode: str):
        self.t, self.n, self.i, self.mode = text, len(text), 0, mode
        self.res = _ParseResult()
        self.tokens, self.redirects, self.cur = [], [], []
        self.started = self.pending_redirect = self.next_called = False
        self.bare = []

    # token / segment management
    def add(self, text):
        self.cur.append(text)
        self.started = True

    def end_token(self):
        if self.started:
            tok = "".join(self.cur)
            if self.pending_redirect:
                self.redirects.append(tok)
                self.pending_redirect = False
            else:
                self.tokens.append(tok)
        self.cur, self.started = [], False

    def end_segment(self, called_next=False):
        self.end_token()
        if self.tokens or self.redirects:
            self.res.segments.append(Segment(self.tokens, self.redirects, self.next_called))
        self.tokens, self.redirects = [], []
        self.pending_redirect = False
        self.next_called = called_next

    # helpers
    def balanced(self, open_index):
        depth, j, quote = 0, open_index, None
        while j < self.n:
            ch = self.t[j]
            if quote:
                if ch == quote:
                    quote = None
            elif ch in "'\"":
                quote = ch
            elif ch == "(":
                depth += 1
            elif ch == ")":
                depth -= 1
                if depth == 0:
                    return self.t[open_index + 1:j], j + 1
            j += 1
        raise _ParseError()

    def backtick_block(self, start):
        end = self.t.find("`", start + 1)
        if end < 0:
            raise _ParseError()
        return self.t[start + 1:end], end + 1

    def substitution(self, inner, mode):
        self.res.nested.append((mode, inner))

    # quoted strings
    def single(self):
        i, buf = self.i + 1, []
        while True:
            if i >= self.n:
                raise _ParseError()
            ch = self.t[i]
            if ch == "'":
                if self.mode == "powershell" and i + 1 < self.n and self.t[i + 1] == "'":
                    buf.append("'")
                    i += 2
                    continue
                break
            buf.append(ch)
            i += 1
        self.i = i + 1
        self.add("".join(buf))

    def double(self):
        i, buf, mode = self.i + 1, [], self.mode
        while True:
            if i >= self.n:
                raise _ParseError()
            ch = self.t[i]
            nxt = self.t[i + 1] if i + 1 < self.n else ""
            if ch == '"':
                if mode == "powershell" and nxt == '"':
                    buf.append('"')
                    i += 2
                    continue
                break
            if mode == "bash" and ch == "\\" and nxt in '"\\$`':
                buf.append(nxt)
                i += 2
                continue
            if mode == "powershell" and ch == "`" and nxt:
                buf.append(nxt)
                i += 2
                continue
            if mode == "bash" and ch == "`":
                inner, i = self.backtick_block(i)
                self.substitution(inner, "bash")
                buf.append(SUBST)
                continue
            if mode in ("bash", "powershell") and ch == "$" and nxt == "(":
                inner, i = self.balanced(i + 1)
                self.substitution(inner, mode)
                buf.append(SUBST)
                continue
            buf.append(ch)
            i += 1
        self.i = i + 1
        self.add("".join(buf))

    def redirect(self):
        tok = "".join(self.cur)
        if self.started and (tok.isdigit() or tok == "*"):
            self.cur, self.started = [], False
        else:
            self.end_token()
        self.i += 1
        if self.i < self.n and self.t[self.i] == ">":
            self.i += 1
        if self.i < self.n and self.t[self.i] == "&":
            self.i += 1
            while self.i < self.n and (self.t[self.i].isdigit() or self.t[self.i] == "-"):
                self.i += 1
            return
        self.pending_redirect = True

    def run(self):
        t, mode = self.t, self.mode
        while self.i < self.n:
            c = t[self.i]
            nxt = t[self.i + 1] if self.i + 1 < self.n else ""
            if c in " \t":
                self.end_token()
                self.bare.append(" ")
                self.i += 1
            elif c in SEPARATORS:
                called = mode == "powershell" and c == "&" and nxt != "&" and (self.i == 0 or t[self.i - 1] != "&")
                self.end_segment(called_next=called)
                self.bare.append(" ")
                self.i += 1
            elif c == ">":
                self.redirect()
            elif c == "<":
                self.end_token()
                self.i += 1
            elif c == "'" and mode != "cmd":
                self.single()
            elif c == '"':
                self.double()
            elif c == "$" and nxt == "(" and mode in ("bash", "powershell"):
                inner, self.i = self.balanced(self.i + 1)
                self.substitution(inner, mode)
                self.add(SUBST)
            elif c == "`" and mode == "bash":
                inner, self.i = self.backtick_block(self.i)
                self.substitution(inner, "bash")
                self.add(SUBST)
            elif c == "`" and mode == "powershell":
                if nxt in ("\r", "\n"):
                    self.i += 2
                elif nxt:
                    if nxt.isalnum():
                        self.res.flags.add(Reason.SHELL_OBFUSCATION)
                    self.add(nxt)
                    self.bare.append(nxt)
                    self.i += 2
                else:
                    self.i += 1
            elif c == "\\" and mode == "bash":
                if nxt:
                    self.add(nxt)
                    self.bare.append(nxt)
                self.i += 2
            elif c == "^" and mode == "cmd":
                if nxt.isalnum():
                    self.res.flags.add(Reason.SHELL_OBFUSCATION)
                if nxt:
                    self.add(nxt)
                    self.bare.append(nxt)
                self.i += 2
            else:
                self.add(c)
                self.bare.append(c)
                self.i += 1
        self.end_segment()
        self.res.bare = "".join(self.bare).lower()
        return self.res


# ---------------------------------------------------------------- helpers

def _canonical(token: str, mode: str) -> str:
    name = re.split(r"[\\/]", token.strip().lower())[-1]
    for suffix in (".exe", ".cmd", ".bat", ".com", ".ps1"):
        if name.endswith(suffix):
            name = name[: -len(suffix)]
            break
    if mode == "powershell":
        name = PS_ALIASES.get(name, name)
    return name


def _is_dynamic(token: str) -> bool:
    return token.startswith("$") or SUBST in token or token.startswith("%")


def _first_positional(args):
    for a in args:
        if not a.startswith("-"):
            return a.lower()
    return None


def _mentions_protected(parts_lower) -> bool:
    # ':' splits drive prefixes (C:name) and alternate data streams (name:stream)
    for part in parts_lower:
        for piece in part.split(":"):
            stripped = piece.rstrip(". ")
            if stripped in common.PROTECTED_BASENAMES or stripped in common.PROTECTED_COMPONENTS:
                return True
    return False


def classify_target(token: str, mode: str, root: RootInfo, cwd: RootInfo | None = None):
    """Classify a write target. Returns a reason code or None (inside root,
    not protected).

    When the path can be resolved reliably (absolute drive path, or relative
    path with a known cwd inside the root) protection follows H1's exact
    protected set, so e.g. specs/settings.json is not treated as protected.
    When it cannot be resolved (variables, '~', '..', ADS, no cwd), any
    mention of a protected name stays a conservative deny.
    """
    t = token.strip()
    if not t or t.lower() in NULL_TARGETS:
        return None
    norm = t.replace("/", "\\")
    raw_parts = [p for p in norm.split("\\") if p]
    mentions = _mentions_protected([p.lower() for p in raw_parts])
    unresolved = Reason.SHELL_PROTECTED_WRITE if mentions else Reason.SHELL_UNRESOLVED_PATH
    if any(ch in t for ch in "$%`") or t.startswith("~"):
        return unresolved
    if any(re.search(r"~\d", p) for p in raw_parts):
        return Reason.SHELL_SHORTNAME_TARGET
    if mode == "bash" and t.startswith("/"):
        m = re.match(r"^/([a-zA-Z])(/.*)?$", t)
        if not m:
            return Reason.SHELL_EXTERNAL_WRITE
        norm = m.group(1) + ":\\" + (m.group(2) or "").lstrip("/").replace("/", "\\")
    if norm.startswith("\\"):
        return Reason.SHELL_EXTERNAL_WRITE  # UNC, device or root-relative
    drive, rest = ntpath.splitdrive(norm)
    if drive:
        if not re.fullmatch(r"[A-Za-z]:", drive) or not rest.startswith("\\"):
            return unresolved
        comps = [c for c in rest.split("\\") if c not in ("", ".")]
    else:
        rel = [c for c in norm.split("\\") if c not in ("", ".")]
        if cwd is None:
            if mentions:
                return Reason.SHELL_PROTECTED_WRITE
            if ".." in rel or ":" in norm:
                return Reason.SHELL_UNRESOLVED_PATH
            return None
        drive, comps = cwd.drive, list(cwd.parts) + rel
    if any(":" in c for c in comps) or ".." in comps:
        return unresolved
    lowered = [c.lower().rstrip(". ") for c in comps]
    if not root.contains(drive, lowered):
        return Reason.SHELL_EXTERNAL_WRITE
    rel_lower = tuple(lowered[len(root.parts):])
    if rel_lower and h1.is_protected(rel_lower):
        return Reason.SHELL_PROTECTED_WRITE
    return None


def _path_candidates(name: str, args, mode: str):
    """Positional arguments that may be write targets (best effort)."""
    out, i = [], 0
    dest = None
    while i < len(args):
        a = args[i]
        low = a.lower()
        if mode != "bash" and name in CMD_STYLE and re.match(r"^/[a-z?]+(:\S*)?$", low):
            i += 1
            continue
        if low.startswith("--target-directory="):
            dest = a.split("=", 1)[1]
            i += 1
            continue
        if low.startswith("-") and len(low) > 1:
            if ":" in low and low.split(":", 1)[0] in ("-path", "-literalpath", "-destination", "-filepath"):
                value = a.split(":", 1)[1]
                if low.startswith("-destination"):
                    dest = value
                else:
                    out.append(value)
            elif any(opt.startswith(low) and len(low) >= 3 for opt in DEST_OPTIONS[:2]) or low in DEST_OPTIONS[2:]:
                if i + 1 < len(args):
                    dest = args[i + 1]
                i += 2
                continue
            elif low in VALUE_OPTIONS:
                i += 2
                continue
            i += 1
            continue
        if name == "dd":
            if low.startswith("of="):
                out.append(a[3:])
            i += 1
            continue
        out.append(a)
        i += 1
    if name in COPY_COMMANDS:
        if dest is not None:
            return [dest]
        if name == "robocopy":
            return out[1:2]
        return out[1:]
    if dest is not None:
        out.append(dest)
    return out


def _git_subcommand(args):
    i = 0
    flags = set()
    while i < len(args):
        a = args[i]
        if a in ("-c", "-C", "--git-dir", "--work-tree", "--namespace"):
            if a == "-c" and i + 1 < len(args) and args[i + 1].lower().startswith("alias."):
                flags.add(Reason.SHELL_OBFUSCATION)
            i += 2
            continue
        if a.startswith("-"):
            i += 1
            continue
        return a.lower(), [x.lower() for x in args[i + 1:]], flags
    return None, [], flags


# ---------------------------------------------------------------- segment rules

def _analyze_segment(seg: Segment, mode: str, root: RootInfo, nested: list, cwd=None) -> set:
    found = set()
    for target in seg.redirects:
        code = classify_target(target, mode, root, cwd)
        if code:
            found.add(code)
    tokens = list(seg.tokens)
    called = seg.called
    while tokens:
        t0 = tokens[0]
        l0 = t0.lower()
        if l0 == "." and len(tokens) > 1:
            tokens.pop(0)
            called = True
            continue
        if len(tokens) >= 2 and t0.startswith("$") and tokens[1] in ("=", "+=", "-="):
            if l0 == "$env:path":
                found.add(Reason.SHELL_ENV_POLICY)
            tokens = tokens[2:]
            continue
        if re.match(r"^(\$env:path|path)\s*\+?=", l0):
            found.add(Reason.SHELL_ENV_POLICY)
            tokens.pop(0)
            continue
        if re.match(r"^\$[\w:]+\s*[+-]?=", t0):
            tokens.pop(0)
            continue
        if mode == "bash" and re.match(r"^[A-Za-z_][A-Za-z0-9_]*=", t0):
            tokens.pop(0)
            continue
        if l0 in WRAPPERS:
            tokens.pop(0)
            continue
        if mode == "powershell" and l0 in PS_KEYWORDS:
            tokens.pop(0)
            continue
        break
    if not tokens:
        return found

    raw_name, args = tokens[0], tokens[1:]
    if _is_dynamic(raw_name):
        if mode == "bash" or called:
            found.add(Reason.SHELL_INDIRECT_EXEC)
        return found  # PowerShell expression statement, not an invocation
    name = _canonical(raw_name, mode)
    al = [a.lower() for a in args]

    # -- recursive / high-risk delete
    if name == "rm" and any(_UNIX_RECURSE_RE.match(a) or a == "--recursive" for a in args):
        found.add(Reason.SHELL_RECURSIVE_DELETE)
    if name == "remove-item" and any(_PS_RECURSE_RE.match(a) or a in ("-rf", "-fr") for a in al):
        found.add(Reason.SHELL_RECURSIVE_DELETE)
    if name in ("rd", "rmdir", "del", "erase", "remove-item") and "/s" in al:
        found.add(Reason.SHELL_RECURSIVE_DELETE)
    if name == "find" and ("-delete" in al or ("-exec" in al and any(a in ("rm", "del") for a in al))):
        found.add(Reason.SHELL_RECURSIVE_DELETE)
    if name in DELETE_COMMANDS and any(("*" in a or "?" in a) and not a.startswith("-") for a in args):
        found.add(Reason.SHELL_RISKY_DELETE)
    if name in ("format", "diskpart", "clear-disk", "remove-partition", "format-volume"):
        found.add(Reason.SHELL_RISKY_DELETE)
    if name == "cipher" and any(a.startswith("/w") for a in al):
        found.add(Reason.SHELL_RISKY_DELETE)
    if name in ("vssadmin", "wmic") and "delete" in al:
        found.add(Reason.SHELL_RISKY_DELETE)

    # -- git
    if name == "git":
        sub, rest, gflags = _git_subcommand(args)
        found |= gflags
        if sub == "push" or sub == "clean":
            found.add(Reason.SHELL_GIT_DANGEROUS)
        elif sub == "reset" and "--hard" in rest:
            found.add(Reason.SHELL_GIT_DANGEROUS)
        elif sub == "config" and ("--global" in rest or "--system" in rest):
            found.add(Reason.SHELL_GIT_DANGEROUS)
        elif sub in ("checkout", "restore", "rm", "mv") and any(
                classify_target(r, mode, root, cwd) in (Reason.SHELL_PROTECTED_WRITE, Reason.SHELL_SHORTNAME_TARGET)
                for r in rest if not r.startswith("-")):
            found.add(Reason.SHELL_PROTECTED_WRITE)

    # -- package installation
    sub = _first_positional(args)
    if _PIP_RE.match(name) and "install" in al:
        found.add(Reason.SHELL_PACKAGE_INSTALL)
    if _PY_RE.match(name):
        if "-m" in al:
            idx = al.index("-m")
            module = al[idx + 1] if idx + 1 < len(al) else ""
            if module == "ensurepip" or (_PIP_RE.match(module or "") and "install" in al[idx + 2:]):
                found.add(Reason.SHELL_PACKAGE_INSTALL)
        for a in al:
            if a == "-c":
                found.add(Reason.SHELL_INDIRECT_EXEC)
                break
            if not a.startswith("-"):
                break
    if name in ("npx", "pnpx", "bunx"):
        found.add(Reason.SHELL_PACKAGE_INSTALL)
    if name in ("npm", "pnpm", "yarn", "bun") and (sub in ("install", "i", "add", "ci", "in") or (name == "yarn" and sub is None)):
        found.add(Reason.SHELL_PACKAGE_INSTALL)
    if name in ("winget", "choco", "scoop", "conda", "mamba", "micromamba", "gem", "cargo", "apt",
                "apt-get", "yum", "dnf", "brew", "poetry", "pdm", "pipenv", "vcpkg") and sub in ("install", "add", "i"):
        found.add(Reason.SHELL_PACKAGE_INSTALL)
    if name == "uv" and (sub in ("add", "sync") or (sub in ("pip", "tool") and "install" in al)):
        found.add(Reason.SHELL_PACKAGE_INSTALL)
    if name == "go" and sub in ("install", "get"):
        found.add(Reason.SHELL_PACKAGE_INSTALL)
    if name == "dotnet" and ((sub == "add" and "package" in al) or (sub == "tool" and "install" in al)):
        found.add(Reason.SHELL_PACKAGE_INSTALL)
    if name in PS_INSTALL_CMDLETS:
        found.add(Reason.SHELL_PACKAGE_INSTALL)
    if name == "msiexec" and any(a in ("/i", "/package", "-i") for a in al):
        found.add(Reason.SHELL_PACKAGE_INSTALL)

    # -- downloads
    if name in DOWNLOAD_COMMANDS:
        found.add(Reason.SHELL_DOWNLOAD)
    if name == "certutil":
        if any(a in ("-urlcache", "/urlcache", "-verifyctl", "/verifyctl") for a in al):
            found.add(Reason.SHELL_DOWNLOAD)
        if any(a in ("-decode", "/decode", "-decodehex", "/decodehex") for a in al):
            found.add(Reason.SHELL_OBFUSCATION)

    # -- execution policy / PATH / persistent environment
    if name in ("set-executionpolicy", "setx"):
        found.add(Reason.SHELL_ENV_POLICY)
    if name == "export" and any(a.upper().startswith("PATH=") or a.upper() == "PATH" for a in args):
        found.add(Reason.SHELL_ENV_POLICY)
    if name == "set" and mode != "powershell" and any(a.upper().startswith("PATH=") for a in args):
        found.add(Reason.SHELL_ENV_POLICY)
    if name in ("set-item", "new-item", "remove-item", "clear-item") and any(_ENV_PATH_RE.match(a) for a in al):
        found.add(Reason.SHELL_ENV_POLICY)

    # -- registry
    if name == "reg" and sub in REG_WRITE_SUBS:
        found.add(Reason.SHELL_REGISTRY_WRITE)
    if name in ("regedit", "regedt32", "regini"):
        found.add(Reason.SHELL_REGISTRY_WRITE)
    if name in REGISTRY_VERBS and any(_HIVE_RE.match(a) for a in al):
        found.add(Reason.SHELL_REGISTRY_WRITE)

    # -- writes to protected / external paths
    is_write = name in WRITE_COMMANDS or name in COPY_COMMANDS or (
        name == "sed" and any(a.startswith("-i") or a == "--in-place" for a in al))
    if is_write and Reason.SHELL_REGISTRY_WRITE not in found:
        candidates = _path_candidates(name, args, mode)
        if name == "sed":
            candidates = candidates[1:]
        for cand in candidates:
            if _HIVE_RE.match(cand.lower()) or _ENV_PATH_RE.match(cand.lower()):
                continue
            code = classify_target(cand, mode, root, cwd)
            if code:
                found.add(code)

    # -- ask: encoded / nested shells / evaluation / process launch / obfuscation
    if name in ("powershell", "pwsh", "powershell_ise"):
        found.add(Reason.SHELL_NESTED_SHELL)
        _powershell_inner(args, found, nested)
    elif name == "cmd":
        found.add(Reason.SHELL_NESTED_SHELL)
        for idx, a in enumerate(al):
            if a[:2] in ("/c", "/k", "/r"):
                inner = " ".join(([args[idx][2:]] if len(args[idx]) > 2 else []) + args[idx + 1:])
                nested.append(("cmd", inner))
                break
    elif name in ("bash", "sh", "zsh", "dash", "busybox"):
        found.add(Reason.SHELL_NESTED_SHELL)
        for idx, a in enumerate(al):
            if a.startswith("-") and not a.startswith("--") and "c" in a[1:]:
                if idx + 1 < len(args):
                    nested.append(("bash", args[idx + 1]))
                break
    elif name == "wsl":
        found.add(Reason.SHELL_NESTED_SHELL)
        rest = [a for a in args if not a.startswith("-")]
        if rest:
            nested.append(("bash", " ".join(rest)))
    if name in ("invoke-expression", "eval"):
        found.add(Reason.SHELL_INVOKE_EXPRESSION)
        if args:  # analyse the evaluated text too: quoting does not hide it
            nested.append((mode, " ".join(args)))
    if name in PROCESS_LAUNCHERS or (name == "start" and mode == "cmd"):
        found.add(Reason.SHELL_START_PROCESS)
        if name == "start-process":
            for idx, a in enumerate(args):
                if not a.startswith("-") and _canonical(a, mode) in NESTED_SHELLS:
                    nested.append((mode, " ".join(args[idx:])))
                    break
    if name == "invoke-history":
        found.add(Reason.SHELL_INDIRECT_EXEC)
    if name in ("set-alias", "new-alias", "alias"):
        found.add(Reason.SHELL_OBFUSCATION)
    if name == "base64" and any(a in ("-d", "--decode", "-D") for a in args):
        found.add(Reason.SHELL_OBFUSCATION)
    if name in ("source",) and any(_is_dynamic(a) for a in args):
        found.add(Reason.SHELL_INDIRECT_EXEC)
    for interp, opts in INTERPRETER_EVAL.items():
        if name == interp and any(a in opts for a in args):
            found.add(Reason.SHELL_INDIRECT_EXEC)
    return found


def _powershell_inner(args, found, nested):
    al = [a.lower() for a in args]
    i = 0
    positional = []
    while i < len(al):
        opt = "-" + al[i][1:] if al[i].startswith("/") else al[i]
        if opt.startswith("-") and len(opt) >= 2:
            if opt == "-ec" or opt == "-e" or (len(opt) >= 3 and "-encodedcommand".startswith(opt)):
                found.add(Reason.SHELL_ENCODED_COMMAND)
                return
            if "-command".startswith(opt):
                nested.append(("powershell", " ".join(args[i + 1:])))
                return
            if "-file".startswith(opt):
                return  # script file: nested shell ask already recorded
            if opt in PS_VALUE_OPTIONS:
                i += 2
                continue
            i += 1
            continue
        positional = args[i:]
        break
    if positional:
        nested.append(("powershell", " ".join(positional)))


def _scan_text(raw_lower: str, bare: str, mode: str, found: set):
    if any(s in bare for s in _DOWNLOAD_SUBSTR):
        found.add(Reason.SHELL_DOWNLOAD)
    if any(s in bare for s in _ENV_SUBSTR):
        found.add(Reason.SHELL_ENV_POLICY)
    if _REG_API in bare and any(w in bare for w in _REG_API_WRITES):
        found.add(Reason.SHELL_REGISTRY_WRITE)
    if "scriptblock]::create" in bare:
        found.add(Reason.SHELL_INVOKE_EXPRESSION)
    if "frombase64string" in bare or "[char]" in bare or re.search(r"(^|\s)-join(\s|$)", bare):
        found.add(Reason.SHELL_OBFUSCATION)
    if "diagnostics.process]::start" in bare:
        found.add(Reason.SHELL_START_PROCESS)
    if "$env:comspec" in bare or "%comspec%" in bare:
        found.add(Reason.SHELL_NESTED_SHELL)
    if ".invoke(" in bare:
        found.add(Reason.SHELL_INDIRECT_EXEC)
    if re.search(r"['\"]\s*\+\s*['\"]", raw_lower):
        found.add(Reason.SHELL_OBFUSCATION)
    if mode == "powershell" and re.search(r"(^|[^&])&\s*\(", raw_lower):
        found.add(Reason.SHELL_INDIRECT_EXEC)
    if mode == "powershell" and re.search(r"(^|[\s;|{(])\.\s+[\$(]", raw_lower):
        found.add(Reason.SHELL_INDIRECT_EXEC)


def analyze(command: str, mode: str, root: RootInfo, depth: int = 0, found=None, cwd=None) -> set:
    found = set() if found is None else found
    if depth > MAX_DEPTH or len(command) > MAX_COMMAND_CHARS:
        found.add(Reason.SHELL_UNPARSEABLE)
        return found
    if any(ord(ch) < 32 and ch not in "\t\r\n" for ch in command):
        found.add(Reason.SHELL_UNPARSEABLE)
    if any(ch in SMART_QUOTES for ch in command):
        found.add(Reason.SHELL_OBFUSCATION)
    raw_lower = command.lower()
    try:
        result = _Parser(command, mode).run()
    except _ParseError:
        found.add(Reason.SHELL_UNPARSEABLE)
        _scan_text(raw_lower, raw_lower, mode, found)
        return found
    found |= result.flags
    _scan_text(raw_lower, result.bare, mode, found)
    nested = list(result.nested)
    for seg in result.segments:
        found |= _analyze_segment(seg, mode, root, nested, cwd)
    for inner_mode, inner in nested:
        analyze(inner, inner_mode, root, depth + 1, found, cwd)
    return found


def _cwd_info(cwd, root: RootInfo):
    """A cwd usable for resolving relative paths: absolute and inside root."""
    if isinstance(cwd, RootInfo):
        info = cwd
    else:
        try:
            info = RootInfo.from_path(cwd)
        except ValueError:
            return None
    return info if root.contains(info.drive, info.parts) else None


def evaluate(command: str, mode: str, root: RootInfo, cwd=None) -> Decision:
    found = analyze(command, mode, root, cwd=_cwd_info(cwd, root) if cwd is not None else None)
    for code in DENY_ORDER:
        if code in found:
            return Decision(DENY, code)
    for code in ASK_ORDER:
        if code in found:
            return Decision(ASK, code)
    return Decision(NEUTRAL, Reason.SHELL_NO_FINDING)


def decide(event: dict, root: RootInfo) -> Decision:
    mode = SUPPORTED_TOOLS.get(event["tool_name"])
    if mode is None:
        return Decision(DENY, Reason.UNSUPPORTED_TOOL)
    command = common.require_str_field(event["tool_input"], "command")
    return evaluate(command, mode, root, cwd=event.get("cwd"))
