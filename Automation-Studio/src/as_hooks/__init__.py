"""Automation Studio hook modules (G0-06-02).

Independent modules only: H1 (path and authorization guard) and H2 (high-risk
shell command assistance). These modules are NOT wired into Claude Code.
Passing their unit tests does not mean Claude Code is protected by hooks.
H4 and H5 are reserved and not implemented.
"""

__all__ = ["common", "h1_path_guard", "h2_shell_guard"]
