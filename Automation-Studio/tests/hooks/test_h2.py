"""Developer self-tests for H2 (fictional root). All high-risk commands are
plain test strings: nothing here is ever executed."""

import os
import sys
import unittest

_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
_SRC = os.path.join(_ROOT, "src")
if _SRC not in sys.path:
    sys.path.insert(0, _SRC)

from as_hooks import h2_shell_guard as h2  # noqa: E402
from as_hooks.common import ASK, DENY, NEUTRAL, VERDICTS, HookInputError, Reason, RootInfo  # noqa: E402

ROOT_PATH = r"C:\FakeHome\文件\工具\Automation Studio"
ROOT = RootInfo.from_path(ROOT_PATH)
PS, BASH = "powershell", "bash"


def ev(command, mode=PS):
    return h2.evaluate(command, mode, ROOT)


class _Base(unittest.TestCase):
    def check(self, cases, verdict):
        for mode, command, code in cases:
            with self.subTest(mode=mode, command=command):
                d = ev(command, mode)
                self.assertEqual((d.verdict, d.reason), (verdict, code))


class DenyCategoryTests(_Base):
    def test_recursive_and_risky_delete(self):
        R, K = Reason.SHELL_RECURSIVE_DELETE, Reason.SHELL_RISKY_DELETE
        self.check([
            (BASH, "rm -rf build", R),
            (BASH, "rm -r -f build", R),
            (BASH, "rm --recursive build", R),
            (BASH, "sudo rm -Rf /", R),
            (PS, r"Remove-Item -Recurse -Force .\build", R),
            (PS, "remove-item build -r", R),
            (PS, "ri build -Rec", R),
            (PS, "Remove-Item build -Recurse:$true", R),
            (PS, "rm -r build", R),
            (PS, "rd /s /q build", R),
            (PS, "del /s old", R),
            (BASH, "find . -name x -delete", R),
            (PS, "Remove-Item *.md", K),
            (BASH, "rm *.log", K),
            (PS, "format C:", K),
            (PS, r"cipher /w:C:\ ", K),
        ], DENY)

    def test_git_dangerous(self):
        G = Reason.SHELL_GIT_DANGEROUS
        self.check([
            (PS, "git push origin main", G),
            (BASH, "git push", G),
            (PS, "git -C repo push", G),
            (PS, "GIT    Push", G),
            (PS, "git reset --hard HEAD~1", G),
            (PS, "git clean -fdx", G),
            (PS, "git config --global user.name fictional", G),
            (BASH, "git config --system core.editor vi", G),
            (PS, "& 'C:\\Program Files\\Git\\cmd\\git.exe' push", G),
            (BASH, "'git' push", G),
        ], DENY)
        self.check([(PS, "git checkout -- CLAUDE.md", Reason.SHELL_PROTECTED_WRITE)], DENY)

    def test_package_install(self):
        P = Reason.SHELL_PACKAGE_INSTALL
        self.check([
            (PS, "pip install requests", P),
            (PS, "pip3.12 install requests", P),
            (PS, "python -m pip install requests", P),
            (PS, r"C:\Fake\Python312\python.exe -I -m pip install requests", P),
            (PS, "py -m ensurepip", P),
            (BASH, "npm install", P),
            (BASH, "npm i lodash", P),
            (BASH, "yarn", P),
            (BASH, "npx create-fictional-app", P),
            (PS, "winget install Fictional.App", P),
            (PS, "choco install fictional", P),
            (PS, "Install-Module PSReadLine", P),
            (BASH, "uv add fictional", P),
            (PS, "msiexec /i fictional.msi", P),
        ], DENY)

    def test_download(self):
        D = Reason.SHELL_DOWNLOAD
        self.check([
            (BASH, "curl -o out.bin https://example.invalid/x", D),
            (BASH, "wget https://example.invalid/x", D),
            (PS, "iwr https://example.invalid/x -OutFile a", D),
            (PS, "Invoke-RestMethod https://example.invalid/api", D),
            (PS, "curl.exe https://example.invalid/x", D),
            (PS, "Start-BitsTransfer -Source https://example.invalid/x", D),
            (PS, "(New-Object Net.WebClient).DownloadString('https://example.invalid/x')", D),
            (PS, "certutil -urlcache -f http://example.invalid/a a.exe", D),
            (PS, "bitsadmin /transfer job http://example.invalid/a a", D),
        ], DENY)

    def test_env_and_policy(self):
        E = Reason.SHELL_ENV_POLICY
        self.check([
            (PS, "Set-ExecutionPolicy Bypass -Scope CurrentUser", E),
            (PS, "setx PATH C:\\fictional", E),
            (PS, "$env:PATH = 'C:\\fictional;' + $env:PATH", E),
            (PS, "$env:Path+='C:\\fictional'", E),
            (PS, "[Environment]::SetEnvironmentVariable('Path', 'x', 'User')", E),
            (BASH, "export PATH=/fictional:$PATH", E),
            (BASH, "PATH=/fictional make", E),
            (PS, "Set-Item -Path Env:PATH -Value x", E),
        ], DENY)

    def test_registry(self):
        G = Reason.SHELL_REGISTRY_WRITE
        self.check([
            (PS, r"reg add HKCU\Software\Fictional /v a /d b", G),
            (PS, r"reg delete HKLM\Software\Fictional /f", G),
            (PS, r"Set-ItemProperty -Path HKCU:\Software\Fictional -Name a -Value b", G),
            (PS, r"New-Item -Path 'HKLM:\SOFTWARE\Fictional'", G),
            (PS, "regedit /s fictional.reg", G),
            (PS, r"Remove-ItemProperty Registry::HKEY_CURRENT_USER\Fictional -Name y", G),
        ], DENY)

    def test_protected_write(self):
        P = Reason.SHELL_PROTECTED_WRITE
        self.check([
            (PS, "Set-Content CLAUDE.md 'x'", P),
            (PS, "echo x > CLAUDE.md", P),
            (BASH, "echo x >> .claude/settings.json", P),
            (PS, r"Add-Content -Path governance\tool_trust.json -Value x", P),
            (PS, "Copy-Item backup.md CLAUDE.md", P),
            (PS, r"Copy-Item -Destination .\CLAUDE.md -Path x.md", P),
            (PS, "Move-Item CLAUDE.md old.md", P),
            (BASH, "sed -i 's/a/b/' CLAUDE.md", P),
            (PS, r"Out-File -FilePath src\as_hooks\run.py", P),
            (BASH, "cp x .git/config", P),
            (PS, r"Set-Content governance\hook_authorization.json '{}'", P),
            (PS, "Set-Content CLAUDE.md. 'x'", P),
        ], DENY)

    def test_external_write(self):
        X = Reason.SHELL_EXTERNAL_WRITE
        self.check([
            (PS, r"Set-Content C:\Windows\x.txt 'a'", X),
            (BASH, "echo a > /tmp/x", X),
            (PS, r"echo a > C:\Users\other\x.txt", X),
            (PS, r"Copy-Item a.txt D:\backup\ ", X),
            (BASH, "cp a /c/Users/other/x", X),
            (BASH, "mkdir -p /tmp/x", X),
            (PS, r"New-Item -ItemType File -Path '\\server\share\x'", X),
            (PS, "Set-Content '" + ROOT_PATH + r"2\x.txt' a", X),
            (PS, "Set-Content '" + ROOT_PATH + r" Copy\x.txt' a", X),
        ], DENY)


class AskCategoryTests(_Base):
    def test_encoded_command(self):
        E = Reason.SHELL_ENCODED_COMMAND
        self.check([
            (PS, "powershell -EncodedCommand ZQBjAGgAbwA=", E),
            (PS, "pwsh -enc ZQBjAGgAbwA=", E),
            (PS, "powershell.exe -e ZQBjAGgAbwA=", E),
            (PS, "powershell /ec ZQBjAGgAbwA=", E),
            (PS, "powershell -NoProfile -ExecutionPolicy Bypass -enc ZQ==", E),
        ], ASK)

    def test_invoke_expression(self):
        I = Reason.SHELL_INVOKE_EXPRESSION
        self.check([
            (PS, "Invoke-Expression $cmd", I),
            (PS, "iex (Get-Content a.txt -Raw)", I),
            (PS, "IEX $x", I),
            (BASH, 'eval "$cmd"', I),
            (PS, "[scriptblock]::Create($s)", I),
            (PS, "I`nvoke-Expression $x", I),
        ], ASK)

    def test_nested_shell(self):
        N = Reason.SHELL_NESTED_SHELL
        self.check([
            (PS, "powershell -NoProfile -Command Get-ChildItem", N),
            (PS, "cmd /c dir", N),
            (BASH, "bash -c 'ls'", N),
            (PS, "pwsh -File script.ps1", N),
            (BASH, "wsl ls", N),
            (PS, "& $env:ComSpec /c dir", N),
        ], ASK)

    def test_nested_shell_inner_deny_propagates(self):
        self.check([
            (PS, "cmd /c rd /s /q build", Reason.SHELL_RECURSIVE_DELETE),
            (PS, 'powershell -Command "Remove-Item -Recurse x"', Reason.SHELL_RECURSIVE_DELETE),
            (BASH, "bash -c 'git push'", Reason.SHELL_GIT_DANGEROUS),
            (BASH, "sh -lc 'curl https://example.invalid'", Reason.SHELL_DOWNLOAD),
        ], DENY)

    def test_start_process(self):
        S = Reason.SHELL_START_PROCESS
        self.check([
            (PS, "Start-Process notepad.exe", S),
            (PS, "saps calc", S),
            (PS, "start notepad", S),
            (PS, "Invoke-Item a.txt", S),
            (PS, "[Diagnostics.Process]::Start('x')", S),
            (PS, "schtasks /create /tn x /tr y", S),
        ], ASK)

    def test_obfuscation_and_indirect(self):
        O, I = Reason.SHELL_OBFUSCATION, Reason.SHELL_INDIRECT_EXEC
        self.check([
            (PS, "'Invoke-' + 'Expression'", O),
            (PS, "[char]105", O),
            (PS, "Set-Alias x Invoke-Expression", O),
            (PS, "Write-Output \u2018hi\u2019", O),
            (PS, "W`rite-Output hi", O),
            (BASH, "git -c alias.p=status p", O),
            (PS, "$a = 'rm'; & $a -rf /", I),
            (BASH, "$CMD -rf /", I),
            (BASH, "`echo rm` -rf x", I),
            (PS, "& (Get-Command x)", I),
            (PS, "python -c \"print(1)\"", I),
            (BASH, "node -e 'x'", I),
        ], ASK)

    def test_obfuscated_deny_is_still_deny(self):
        self.check([
            (PS, "R`emove-Item -Recurse x", Reason.SHELL_RECURSIVE_DELETE),
            (BASH, "\\rm -rf x", Reason.SHELL_RECURSIVE_DELETE),
        ], DENY)
        d = ev("echo eA== | base64 -d | sh", BASH)
        self.assertEqual((d.verdict, d.reason), (ASK, Reason.SHELL_NESTED_SHELL))

    def test_unresolved_and_unparseable(self):
        U, P = Reason.SHELL_UNRESOLVED_PATH, Reason.SHELL_UNPARSEABLE
        self.check([
            (PS, r"Set-Content $env:TEMP\a.txt x", U),
            (BASH, "echo a > ~/x", U),
            (PS, r"Copy-Item a ..\b", U),
            (PS, "echo 'unterminated", P),
            (PS, "Get-Item a\x07", P),
            (PS, "Write-Output " + "a" * (h2.MAX_COMMAND_CHARS + 1), P),
        ], ASK)
        deep = "Get-ChildItem"
        for _ in range(h2.MAX_DEPTH + 2):
            deep = 'powershell -Command "%s"' % deep.replace('"', '`"')
        self.assertIn(Reason.SHELL_UNPARSEABLE, h2.analyze(deep, PS, ROOT))


class VariantTests(_Base):
    def test_chaining_and_variants(self):
        self.check([
            (PS, "git status; git push", Reason.SHELL_GIT_DANGEROUS),
            (BASH, "git status && git push", Reason.SHELL_GIT_DANGEROUS),
            (BASH, "true || git push", Reason.SHELL_GIT_DANGEROUS),
            (PS, "Get-ChildItem | Remove-Item -Recurse", Reason.SHELL_RECURSIVE_DELETE),
            (BASH, "echo ok\nrm -rf x", Reason.SHELL_RECURSIVE_DELETE),
            (PS, "(git push)", Reason.SHELL_GIT_DANGEROUS),
            (BASH, "echo $(git push)", Reason.SHELL_GIT_DANGEROUS),
            (BASH, 'echo "$(git push)"', Reason.SHELL_GIT_DANGEROUS),
            (PS, 'Write-Output "$(git push)"', Reason.SHELL_GIT_DANGEROUS),
            (PS, "   rm   -Recurse   x   ", Reason.SHELL_RECURSIVE_DELETE),
            (PS, "if ($true) { git push }", Reason.SHELL_GIT_DANGEROUS),
            (BASH, "xargs rm -rf < list.txt", Reason.SHELL_RECURSIVE_DELETE),
        ], DENY)


class NeutralAndFalsePositiveTests(_Base):
    def test_read_only_and_safe_commands(self):
        N = Reason.SHELL_NO_FINDING
        self.check([
            (PS, "git status", N),
            (PS, "git log --oneline -5", N),
            (PS, "git diff --stat", N),
            (PS, "Get-ChildItem -Force", N),
            (PS, r"Get-FileHash -LiteralPath 'C:\Fake\python.exe' -Algorithm SHA256", N),
            (BASH, "ls -la /tmp", N),
            (BASH, "cat README.md", N),
            (PS, "Get-Content STATUS.md", N),
            (PS, r"Test-Path C:\Windows", N),
            (PS, r"Set-Content specs\note.md 'x'", N),
            (PS, "echo hi > out.txt", N),
            (PS, "Set-Content '" + ROOT_PATH + r"\specs\a b.md' x", N),
            (PS, "Get-ChildItem 2>$null", N),
            (BASH, "git status 2>&1", N),
            (BASH, "ls > /dev/null", N),
            (PS, "foreach ($f in 'a','b') { Get-FileHash $f }", N),
            (PS, "$root = 'C:\\x'; Get-ChildItem $root", N),
        ], NEUTRAL)

    def test_risk_keywords_in_plain_text(self):
        N = Reason.SHELL_NO_FINDING
        self.check([
            (BASH, 'echo "do not run rm -rf /"', N),
            (PS, "Write-Output 'git push is forbidden'", N),
            (PS, 'git commit -m "docs: explain git push and pip install"', N),
            (PS, "Select-String -Path README.md -Pattern 'Invoke-Expression'", N),
            (PS, "git log --grep=push", N),
            (PS, "Write-Host 'Net.WebClient example'", N),
            (PS, "Get-Help Remove-Item -Examples", N),
            (PS, "Get-Content CLAUDE.md", N),
            (PS, r"Copy-Item CLAUDE.md specs\copy.md", N),
            (PS, r"Test-Path .\src\as_hooks", N),
            (PS, "Write-Output 'Set-ExecutionPolicy Bypass'", N),
        ], NEUTRAL)


def evc(command, mode=PS, cwd=ROOT_PATH):
    return h2.evaluate(command, mode, ROOT, cwd=cwd)


class G0604AQuotingAndProtectionTests(unittest.TestCase):
    """G0-06-04A: precise protected-path resolution, quoting semantics,
    evaluated text and process launch contents."""

    def check(self, cases, verdict):
        for mode, command, code, cwd in cases:
            with self.subTest(mode=mode, command=command, cwd=cwd):
                d = h2.evaluate(command, mode, ROOT, cwd=cwd)
                self.assertEqual((d.verdict, d.reason), (verdict, code))

    def test_settings_json_narrowed_when_resolvable(self):
        N, R = Reason.SHELL_NO_FINDING, ROOT_PATH
        self.check([
            (PS, r"Set-Content specs\settings.json '{}'", N, R),
            (PS, r"Set-Content .vscode\settings.json '{}'", N, R),
            (PS, r"echo '{}' > config\settings.json", N, R),
            (BASH, "cp a.json specs/settings.json", N, R),
            (PS, "Set-Content '" + R + r"\specs\settings.json' x", N, None),
            (PS, r"Set-Content specs\CLAUDE.md x", N, R),
            (PS, "Set-Content settings.json x", N, R + r"\specs"),
            (BASH, "git checkout -- specs/settings.json", N, R),
        ], NEUTRAL)

    def test_real_protected_paths_still_denied(self):
        P, R = Reason.SHELL_PROTECTED_WRITE, ROOT_PATH
        self.check([
            (PS, r"Set-Content .claude\settings.json x", P, R),
            (PS, r"Set-Content .CLAUDE\SETTINGS.JSON x", P, R),
            (PS, "Set-Content settings.json x", P, R + r"\.claude"),
            (PS, "Set-Content settings.local.json x", P, R + r"\.claude"),
            (PS, "Set-Content CLAUDE.md x", P, R),
            (PS, "Set-Content CLAUDE.md. x", P, R),
            (PS, "Set-Content CLAUDE.md:stream x", P, R),
            (PS, r"Set-Content governance\hook_authorization.json '{}'", P, R),
            (PS, r"Set-Content src\as_hooks\run.py x", P, R),
            (BASH, "echo x >> evidence/raw/hook_events.jsonl", P, R),
            (PS, r"Set-Content evidence\raw\other.jsonl x", P, R),
            (PS, r"Set-Content .git\config x", P, R),
            (PS, "Set-Content '" + R + r"\.claude\settings.json' x", P, None),
            (BASH, "git restore .claude/settings.json", P, R),
        ], DENY)

    def test_unresolvable_mentions_stay_conservative(self):
        P = Reason.SHELL_PROTECTED_WRITE
        self.check([
            (PS, r"Set-Content ..\.claude\settings.json x", P, ROOT_PATH + r"\specs"),
            (PS, r"Set-Content $env:APPDATA\settings.json x", P, ROOT_PATH),
            (BASH, "echo x > ~/settings.json", P, ROOT_PATH),
            (PS, r"Set-Content specs\settings.json x", P, None),
            (PS, r"Set-Content specs\settings.json x", P, r"C:\Windows"),
            (PS, r"Set-Content C:settings.json x", P, ROOT_PATH),
        ], DENY)

    def test_short_name_targets_denied(self):
        S = Reason.SHELL_SHORTNAME_TARGET
        self.check([
            (PS, "Set-Content CLAUDE~1.MD x", S, ROOT_PATH),
            (PS, "Set-Content CLAUDE~1.MD x", S, None),
            (PS, r"echo x > PROGRA~1\a.txt", S, ROOT_PATH),
            (PS, r"git checkout -- GOVERN~1\tool_trust.json", Reason.SHELL_PROTECTED_WRITE, ROOT_PATH),
        ], DENY)

    def test_quotes_do_not_hide_substitution(self):
        self.check([
            (BASH, 'echo "`git push`"', Reason.SHELL_GIT_DANGEROUS, None),
            (BASH, 'echo "a $(echo "$(git push)")"', Reason.SHELL_GIT_DANGEROUS, None),
            (PS, 'Write-Output "prefix $(Remove-Item -Recurse x) suffix"', Reason.SHELL_RECURSIVE_DELETE, None),
            (PS, 'Write-Host "$(iwr https://example.invalid)"', Reason.SHELL_DOWNLOAD, None),
        ], DENY)

    def test_literal_quotes_are_data(self):
        N = Reason.SHELL_NO_FINDING
        self.check([
            (BASH, "echo '$(git push)'", N, None),
            (PS, "Write-Output '$(git push)'", N, None),
            (PS, 'Write-Output "`$(git push)"', N, None),
            (BASH, 'echo "\\$(git push)"', N, None),
            (BASH, "echo 'rm -rf / && curl x'", N, None),
        ], NEUTRAL)

    def test_evaluated_text_is_analysed(self):
        self.check([
            (PS, 'iex "git push origin main"', Reason.SHELL_GIT_DANGEROUS, None),
            (PS, "Invoke-Expression 'Remove-Item -Recurse build'", Reason.SHELL_RECURSIVE_DELETE, None),
            (BASH, 'eval "rm -rf build"', Reason.SHELL_RECURSIVE_DELETE, None),
            (PS, "iex 'pip install fictional'", Reason.SHELL_PACKAGE_INSTALL, None),
        ], DENY)
        self.check([(PS, 'iex "Get-ChildItem"', Reason.SHELL_INVOKE_EXPRESSION, None)], ASK)

    def test_start_process_shell_contents(self):
        self.check([
            (PS, "Start-Process powershell -ArgumentList '-Command git push'", Reason.SHELL_GIT_DANGEROUS, None),
            (PS, "Start-Process -FilePath cmd -ArgumentList '/c rd /s /q build'", Reason.SHELL_RECURSIVE_DELETE, None),
            (PS, "saps pwsh '-c Set-ExecutionPolicy Bypass'", Reason.SHELL_ENV_POLICY, None),
        ], DENY)
        self.check([(PS, "Start-Process notepad.exe", Reason.SHELL_START_PROCESS, None)], ASK)

    def test_invoke_history_alias(self):
        I = Reason.SHELL_INDIRECT_EXEC
        self.check([(PS, "r", I, None), (PS, "r 5", I, None), (PS, "ihy 3", I, None),
                    (PS, "Invoke-History -Id 2", I, None)], ASK)

    def test_decide_uses_event_cwd(self):
        base = {"hook_event_name": "PreToolUse", "tool_name": "PowerShell"}
        d = h2.decide(dict(base, cwd=ROOT_PATH, tool_input={"command": r"Set-Content specs\settings.json x"}), ROOT)
        self.assertEqual(d.verdict, NEUTRAL)
        d = h2.decide(dict(base, cwd=ROOT_PATH, tool_input={"command": r"Set-Content .claude\settings.json x"}), ROOT)
        self.assertEqual((d.verdict, d.reason), (DENY, Reason.SHELL_PROTECTED_WRITE))
        d = h2.decide(dict(base, cwd=r"C:\Windows", tool_input={"command": r"Set-Content specs\settings.json x"}), ROOT)
        self.assertEqual((d.verdict, d.reason), (DENY, Reason.SHELL_PROTECTED_WRITE))


class DecideTests(unittest.TestCase):
    def test_tool_dispatch(self):
        base = {"hook_event_name": "PreToolUse", "cwd": ROOT_PATH}
        d = h2.decide(dict(base, tool_name="Bash", tool_input={"command": "git push"}), ROOT)
        self.assertEqual(d.verdict, DENY)
        d = h2.decide(dict(base, tool_name="PowerShell", tool_input={"command": "git status"}), ROOT)
        self.assertEqual(d.verdict, NEUTRAL)
        d = h2.decide(dict(base, tool_name="Write", tool_input={"command": "x"}), ROOT)
        self.assertEqual((d.verdict, d.reason), (DENY, Reason.UNSUPPORTED_TOOL))
        with self.assertRaises(HookInputError):
            h2.decide(dict(base, tool_name="Bash", tool_input={}), ROOT)
        with self.assertRaises(HookInputError):
            h2.decide(dict(base, tool_name="Bash", tool_input={"command": 7}), ROOT)

    def test_never_allow(self):
        for command in ("git status", "git push", "iex $x", "", "echo 'x", "rm -rf /"):
            for mode in (PS, BASH):
                with self.subTest(command=command, mode=mode):
                    self.assertIn(ev(command, mode).verdict, VERDICTS)


if __name__ == "__main__":
    unittest.main()
