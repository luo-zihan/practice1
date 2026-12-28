"""驗收人工啟動入口，所有測試均不啟動 Streamlit 服務。"""

from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import MagicMock, call, patch

from src import database, migrations, projects
from tools import payment_ui_sandbox as sandbox


class PaymentUISandboxTests(unittest.TestCase):
    def test_fresh_import_does_not_load_app_connect_or_launch(self):
        probe = """
import sys

def guard(event, args):
    if event in ('sqlite3.connect', 'os.mkdir', 'subprocess.Popen'):
        raise AssertionError(event)

sys.addaudithook(guard)
from tools import payment_ui_sandbox
assert 'app' not in sys.modules
assert 'streamlit' not in sys.modules
"""
        subprocess.run([sys.executable, "-B", "-c", probe], check=True, timeout=15)

    def test_prepares_only_a_fresh_v2_fixture(self):
        with TemporaryDirectory(prefix=sandbox._ROOT_PREFIX) as folder:
            root = Path(folder).resolve()
            with patch.object(migrations, "migrate_v1_to_v2", side_effect=AssertionError), \
                    patch.object(database, "initialize_database", side_effect=AssertionError):
                entry = sandbox._prepare(root)
            path = root / sandbox._DATABASE_NAME
            self.assertEqual({entry, path}, set(root.iterdir()))
            self.assertIs(migrations.inspect_version(path, synthetic_root=root),
                          migrations.DatabaseVersion.V2)
            rows = projects.list_projects(database_path=path)
            self.assertEqual([(row["client_name"], row["quote_amount"]) for row in rows],
                             [("合成測試資料", 1000)])
            with self.assertRaises(FileExistsError):
                sandbox._prepare(root)

    def test_invalid_paths_fail_before_sqlite(self):
        with TemporaryDirectory(prefix=sandbox._ROOT_PREFIX) as folder:
            root = Path(folder).resolve()
            with patch("sqlite3.connect", side_effect=AssertionError) as connect:
                for candidate in (database.DATABASE_PATH.parent, Path(root.name), root / ".." / root.name):
                    with self.subTest(candidate=candidate), self.assertRaises(ValueError):
                        sandbox._render(candidate)
                with patch.object(sandbox, "_DATABASE_NAME", str(database.DATABASE_PATH)):
                    with self.assertRaises(ValueError):
                        sandbox._prepare(root)
                connect.assert_not_called()

    def test_cli_rejects_formal_path_and_mode_before_preparation(self):
        with patch.object(sandbox, "_prepare") as prepare, patch("sys.stderr"):
            for args in (["--database", str(database.DATABASE_PATH)], ["--production"]):
                with self.subTest(args=args), patch.object(sys, "argv", ["sandbox", *args]):
                    self.assertEqual(sandbox.main(), 2)
            prepare.assert_not_called()

    def test_actual_child_cli_and_apptest_reruns_share_fixture(self):
        # 真實子行程及 Click 參數解析。只替換會啟動服務的呼叫。
        probe = """
from pathlib import Path
import sys
from os import fsdecode
from tempfile import gettempdir
from unittest.mock import patch
from urllib.parse import urlsplit
from urllib.request import url2pathname

from streamlit.testing.v1 import AppTest
from streamlit import config
from streamlit.web import bootstrap, cli
from src import projects
from tools import payment_ui_sandbox as sandbox

expected_root = Path(sys.argv[-1]).parent

def guard(event, args):
    if event == 'sqlite3.connect' and fsdecode(args[0]) != ':memory:':
        raw = fsdecode(args[0])
        target = Path(url2pathname(urlsplit(raw).path) if raw.startswith('file:') else raw)
        assert expected_root.parent == Path(gettempdir()).resolve(), target
        assert target == sandbox._sandbox_path(expected_root), target
    # Windows asyncio 用本機的臨時連接埠建立事件迴圈內部通道。
    if event == 'socket.bind' and args[1] != ('127.0.0.1', 0):
        raise AssertionError('unexpected service')

sys.addaudithook(guard)

def test_script(target, args, *, flag_options):
    assert not args, args
    bootstrap.load_config_options(flag_options=flag_options)
    assert config.get_option('server.address') == '127.0.0.1', flag_options
    assert config.get_option('server.port') == 8501, flag_options
    assert config.get_option('server.headless') is True, flag_options
    assert config.get_option('server.fileWatcherType') == 'none', flag_options
    assert config.get_option('browser.gatherUsageStats') is False, flag_options
    from src import payment_ui
    path = Path(target).parent / sandbox._DATABASE_NAME
    with patch.object(payment_ui, 'render_payment_overview',
                      wraps=payment_ui.render_payment_overview) as render:
        app = AppTest.from_file(target).run()
        assert not app.exception and not app.error, app
        assert app.title[0].value == sandbox._LABEL
        assert len(app.selectbox[0].options) == 1
        projects.create_project(sandbox._LABEL, 'Rerun fixture', sandbox._LABEL, 500,
                                '2027-01-15', database_path=sandbox._sandbox_path(path.parent))
        app.button(key='payment_overview_refresh').click().run()
        assert not app.exception and not app.error, app
        assert len(app.selectbox[0].options) == 2
        assert render.call_count == 2
        for call in render.call_args_list:
            assert call.args == (path,), call
            assert call.kwargs == dict(synthetic_root=path.parent, operator=sandbox._OPERATOR,
                                       operation_source='payment_ui_sandbox'), call
        assert '\u5408\u6210' in sandbox._OPERATOR and '\u975e\u6b63\u5f0f' in sandbox._OPERATOR
        assert 'app' not in sys.modules

sys.argv = ['streamlit', *sys.argv[1:]]
with patch.object(cli, '_main_run', side_effect=test_script):
    cli.main()
"""
        popen = subprocess.Popen
        roots = []

        def run_child(command, *, cwd):
            self.assertEqual(command[:4], [sys.executable, "-B", "-m", "streamlit"])
            roots.append(Path(command[-1]).parent)
            return popen([sys.executable, "-B", "-c", probe, *command[4:]], cwd=cwd)

        with patch.object(sandbox.subprocess, "Popen", side_effect=run_child) as child, \
                patch.object(sys, "argv", ["sandbox"]), patch("builtins.print"):
            result = sandbox.main()
        self.assertEqual(result, 0, child.call_args)
        self.assertEqual(len(roots), 1)
        self.assertFalse(roots[0].exists())

    def test_cleans_only_its_own_directory_after_child_exit_or_interrupt(self):
        with TemporaryDirectory(prefix=sandbox._ROOT_PREFIX) as neighbor:
            marker = Path(neighbor) / "keep.txt"
            marker.touch()
            for expected in (7, 130):
                roots = []
                process = MagicMock()
                child = process.__enter__.return_value

                def start(command, **kwargs):
                    root = Path(command[-1]).parent
                    roots.append(root)
                    self.assertTrue((root / sandbox._DATABASE_NAME).is_file())
                    return process

                def wait(*, timeout=None):
                    self.assertTrue(roots[0].is_dir())
                    outcome = next(outcomes)
                    if isinstance(outcome, BaseException):
                        raise outcome
                    return outcome

                outcomes = iter([7] if expected == 7 else [
                    KeyboardInterrupt(), subprocess.TimeoutExpired("streamlit", 5), 1,
                ])
                child.wait.side_effect = wait

                with self.subTest(expected=expected), patch.object(sys, "argv", ["sandbox"]), \
                        patch.object(sandbox.subprocess, "Popen", side_effect=start), patch("builtins.print"):
                    self.assertEqual(sandbox.main(), expected)
                    if expected == 130:
                        self.assertEqual(child.method_calls,
                                         [call.wait(), call.wait(timeout=5), call.terminate(), call.wait()])
                    self.assertEqual(len(roots), 1)
                    self.assertTrue(marker.is_file())
                    self.assertFalse(roots[0].exists())
