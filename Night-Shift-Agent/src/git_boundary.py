"""Git repository boundary and target binding (NSA-DAY3-WP02-B, WP02-R01).

G3B-DEF-01  environment()/run(): every repository-touching Git child gets a
            discovery ceiling at the authorized directory's parent and no
            cross-filesystem discovery. inspector.child_environment() builds the
            child environment from an allow-list and rejects target variables
            such as GIT_DIR or GIT_WORK_TREE, so nothing is inherited.
G3B-DEF-02  verify_repository(): the work tree root, git directory and common
            directory that Git actually resolves must be the authorized directory
            itself, compared by normalized real path and by file identity.
G3B-DEF-03  preflight(): refuse a location when it or any ancestor carries a
            repository marker, or it overlaps a protected location.
NSA-IQA-01  preflight() returns at the first refusal condition. No Git process is
            started after a marker, a protected overlap or an unsafe path is
            found, and every repository probe is bounded to the authorized root.
NSA-IQA-02  inspect_admin() checks the path, the administrative directory and the
            local configuration from the filesystem before the first Git process
            that could load that repository's configuration.

Environment variables are only one layer. The checks are repeated before each
mutating call. A time-of-check/time-of-use window remains between the checks
and Git's own reads; a process running as the same account can still race it.
"""
import os
from pathlib import Path
import re
import stat

import inspector
import wp01

FIXED = ("-c", "core.hooksPath=NUL", "-c", "core.attributesFile=NUL", "-c", "core.fsmonitor=false",
         "-c", "protocol.allow=never")
ADMIN_FORBIDDEN = frozenset(("commondir", "gitdir", "config.worktree", "shallow", "info/grafts",
                             "info/attributes", "info/sparse-checkout", "objects/info/alternates",
                             "objects/info/http-alternates"))
CONFIG_HEADER = "[core]"
CONFIG_LINE = re.compile(r"[ \t]*(repositoryformatversion|filemode|bare|logallrefupdates|symlinks|ignorecase)"
                         r"[ \t]*=[ \t]*(true|false|0)[ \t]*")
HEAD_VALUE = re.compile(r"(?:ref: refs/heads/[A-Za-z0-9._/-]{1,200}|[0-9a-f]{40})\n?")
CONFIG_LIMIT = 4096


class BoundaryError(ValueError):
    """A repository boundary could not be confirmed. Callers must fail closed."""

    def __init__(self, reason):
        super().__init__(reason)
        self.reason = reason


def _real(path):
    return os.path.normcase(os.path.realpath(path))


def _identity(path):
    info = os.stat(path)
    return info.st_dev, info.st_ino


def environment(directory):
    directory = wp01.checked(Path(directory))
    if directory.parent == directory:
        raise BoundaryError("drive_root_not_allowed")
    return {"GIT_CEILING_DIRECTORIES": str(directory.parent), "GIT_DISCOVERY_ACROSS_FILESYSTEM": "0",
            "GIT_NO_REPLACE_OBJECTS": "1", "GIT_ATTR_NOSYSTEM": "1"}


def run(exe, directory, *args, timeout=8):
    directory = wp01.checked(Path(directory))
    return inspector.run_in_windows_job(exe, (*FIXED, "-C", str(directory), *args), timeout,
                                        cwd=directory, extra_env=environment(directory))


def command(exe, directory, *args):
    state, code, data = run(exe, directory, *args)
    if state != "ok" or code != 0:
        raise ValueError("bounded Git operation failed")
    return data


def _read_small(path, limit):
    with open(path, "rb") as stream:
        data = stream.read(limit + 1)
    if len(data) > limit:
        raise BoundaryError("repository_configuration_rejected")
    return data.decode("ascii")


def inspect_admin(directory):
    """Filesystem-only repository policy. Starts no process (NSA-IQA-02)."""
    try:
        directory = wp01.checked(Path(directory))
        admin = wp01.checked(directory / ".git")
    except (OSError, ValueError) as exc:
        raise BoundaryError("repository_path_unsafe") from exc
    if not directory.is_dir():
        raise BoundaryError("repository_not_directory")
    if not stat.S_ISDIR(os.lstat(admin).st_mode):
        raise BoundaryError("repository_redirect_rejected")
    try:
        for current, folders, names in os.walk(admin, followlinks=False):
            for entry in (*folders, *names):
                path = Path(current) / entry
                if inspector.reparse(path):
                    raise BoundaryError("repository_reparse_rejected")
                relative = path.relative_to(admin).as_posix()
                if relative in ADMIN_FORBIDDEN or (
                        relative.startswith(("hooks/", "objects/info/", "modules/"))
                        and not path.is_dir() and not relative.endswith(".sample")):
                    raise BoundaryError("repository_configuration_rejected")
        lines = [line for line in _read_small(admin / "config", CONFIG_LIMIT).splitlines() if line.strip()]
        head = _read_small(admin / "HEAD", 256)
    except BoundaryError:
        raise
    except (OSError, ValueError) as exc:
        raise BoundaryError("repository_configuration_rejected") from exc
    if not lines or lines[0].strip() != CONFIG_HEADER:
        raise BoundaryError("repository_configuration_rejected")
    values = {}
    for line in lines[1:]:
        match = CONFIG_LINE.fullmatch(line)
        if not match or match[1] in values:
            raise BoundaryError("repository_configuration_rejected")
        values[match[1]] = match[2]
    if values.get("bare") != "false" or values.get("repositoryformatversion") != "0":
        raise BoundaryError("repository_configuration_rejected")
    if not HEAD_VALUE.fullmatch(head):
        raise BoundaryError("repository_configuration_rejected")
    return directory, admin


def verify_repository(exe, directory):
    """Policy-check from the filesystem, then confirm Git binds to exactly this root."""
    directory, admin = inspect_admin(directory)
    try:
        state, code, data = run(exe, directory, "rev-parse", "--path-format=absolute", "--show-toplevel",
                                "--git-dir", "--git-common-dir", "--is-bare-repository")
        lines = data.decode("utf-8", "strict").splitlines() if state == "ok" and code == 0 else []
        if len(lines) != 4 or lines[3] != "false":
            raise BoundaryError("repository_identity_unverified")
        for reported, expected in zip(lines[:3], (directory, admin, admin)):
            reported = Path(reported)
            if (not reported.is_absolute() or _real(reported) != _real(expected)
                    or _identity(reported) != _identity(expected)):
                raise BoundaryError("repository_identity_mismatch")
        return _identity(directory)
    except BoundaryError:
        raise
    except (OSError, ValueError) as exc:
        raise BoundaryError("repository_identity_unverified") from exc


def verified_command(exe, directory, *args):
    """Verify repository policy and identity, then run one bounded Git command."""
    verify_repository(exe, directory)
    return command(exe, directory, *args)


def outer_repositories(path):
    """Repository markers at the location or any ancestor. Unreadable counts as found."""
    return inspector.repository_markers(path)


def discovery_probe(exe, directory):
    """Bounded probe of the authorized directory itself.

    The ceiling is the directory's parent, so Git never searches ancestors and
    never reads another repository's configuration. Returns None only when Git
    reports that the directory is not a repository.
    """
    directory = wp01.checked(Path(directory))
    state, code, data = run(exe, directory, "rev-parse", "--show-toplevel")
    text = data.decode("utf-8", "replace").lower()
    if state == "nonzero exit" and code == 128 and "not a git repository" in text:
        return None
    return "repository_discovered" if state == "ok" and code == 0 else "discovery_unverified"


def preflight(path, exe=None, protected=()):
    """Isolation policy check that must pass before any change at or below path.

    Order: path safety, repository markers, protected overlap, then (only if all
    passed and a trusted Git is supplied) one bounded probe. Each refusal returns
    immediately; nothing after it runs.
    """
    evidence = {"location": inspector.anonymous_path(path), "markers": [], "discovery": None,
                "protected_overlap": False, "git_started": False}

    def refuse(reason):
        return dict(evidence, allowed=False, reason=reason)

    try:
        location = wp01.checked(Path(path), missing=True)
    except (OSError, ValueError):
        return refuse("location_unverifiable")
    try:
        markers = outer_repositories(location)
    except (OSError, ValueError):
        return refuse("location_unverifiable")
    if markers:
        evidence["markers"] = [{"marker": inspector.anonymous_path(m), "state": s} for m, s in markers]
        return refuse("outer_repository_marker")
    for root in protected:
        root = Path(root)
        if location == root or location.is_relative_to(root) or root.is_relative_to(location):
            evidence["protected_overlap"] = True
            return refuse("protected_location")
    if exe is not None:
        existing = location
        while not existing.exists():
            existing = existing.parent
        try:
            evidence["git_started"] = True
            evidence["discovery"] = discovery_probe(exe, existing)
        except (OSError, ValueError):
            return refuse("location_unverifiable")
        if evidence["discovery"] is not None:
            return refuse(evidence["discovery"])
    return dict(evidence, allowed=True, reason=None)
