"""Drive the independent payment UI against a real, isolated SQLite fixture."""

from contextlib import ExitStack, closing
from copy import deepcopy
import json
from pathlib import Path
from unittest import TestCase
from unittest.mock import Mock, patch
from uuid import UUID

import test_payment_ui as ui_tests
from src import database, migrations, payments, projects


class PaymentUIWorkflowTests(TestCase):
    # Share the guarded fixture and AppTest widget drivers without inheriting its tests.
    setUp = ui_tests.PaymentOverviewTests.setUp
    app = ui_tests.PaymentOverviewTests.app
    run_app = ui_tests.PaymentOverviewTests.run_app
    project = ui_tests.PaymentOverviewTests.project
    receipt_app = ui_tests.PaymentOverviewTests.receipt_app
    choose = ui_tests.PaymentOverviewTests.choose
    click = ui_tests.PaymentOverviewTests.click
    draft_widget_key = staticmethod(ui_tests.PaymentOverviewTests.draft_widget_key)
    draft_text = ui_tests.PaymentOverviewTests.draft_text
    draft_option = ui_tests.PaymentOverviewTests.draft_option
    submit_draft = ui_tests.PaymentOverviewTests.submit_draft
    choose_activation = ui_tests.PaymentOverviewTests.choose_activation
    submit_activation = ui_tests.PaymentOverviewTests.submit_activation
    receipt_submit_button = staticmethod(ui_tests.PaymentOverviewTests.receipt_submit_button)
    submit_receipt = ui_tests.PaymentOverviewTests.submit_receipt
    choose_condition = ui_tests.PaymentOverviewTests.choose_condition
    submit_condition = ui_tests.PaymentOverviewTests.submit_condition
    choose_allocation = ui_tests.PaymentOverviewTests.choose_allocation
    enter_allocation = ui_tests.PaymentOverviewTests.enter_allocation
    submit_allocation = ui_tests.PaymentOverviewTests.submit_allocation
    snapshot = ui_tests.PaymentOverviewTests.activation_snapshot
    metrics = staticmethod(ui_tests.PaymentOverviewTests.metrics)
    table = staticmethod(ui_tests.PaymentOverviewTests.table)

    def prepare_draft(self, app):
        self.draft_text(app, 0, "amount", "400")
        self.click(app, "payment_plan_add")
        self.draft_text(app, 1, "amount", "600")
        self.draft_option(app, 0, "type", "deposit")
        self.draft_option(app, 0, "condition", "none")
        self.draft_option(app, 1, "type", "milestone")
        self.draft_option(app, 1, "condition", "milestone")
        self.draft_text(app, 1, "description", "交付確認")
        self.draft_option(app, 0, "rule", "custom_date")
        self.draft_option(app, 1, "rule", "net_30")
        self.run_app(app)
        self.draft_text(app, 0, "due", "2027-01-15")
        self.run_app(app)

    def read(self, sql, parameters=(), *, path=None):
        with closing(database.get_connection(path or self.path, read_only=True)) as connection:
            return connection.execute(sql, parameters).fetchall()

    def interrupted_step(self, app, project, other, api, intent_key, retry_key, submit):
        from src import payment_ui

        calls = []
        original = getattr(payments, api)

        def run_then_interrupt(*args, **kwargs):
            calls.append(deepcopy(kwargs))
            self.assertEqual(args[0], self.path)
            self.assertEqual(Path(kwargs["synthetic_root"]), self.root)
            result = original(*args, **kwargs)
            if len(calls) == 1:
                raise TimeoutError("AppTest lost response after real SQLite commit")
            return result

        prior_events = set(self.read("SELECT request_id FROM operation_events"))
        with (patch.object(payment_ui, api, side_effect=run_then_interrupt),
              patch.object(payment_ui, "uuid4", wraps=payment_ui.uuid4) as generate_uuid):
            submit()
            pending = deepcopy(app.session_state[intent_key])
            request = pending["request_id"]
            self.assertEqual(UUID(request).version, 4)
            self.assertEqual(pending["status"], "unknown", pending.get("message"))
            self.assertEqual(pending["payload"]["project_id"], project)
            self.assertEqual(set(self.read("SELECT request_id FROM operation_events")), prior_events | {(request,)})
            committed = self.snapshot()
            self.run_app(app)
            self.click(app, "payment_overview_refresh")
            self.choose(app, other)
            self.assertNotIn(retry_key, [button.key for button in app.button])
            self.assertEqual(app.session_state[intent_key], pending)
            self.choose(app, project)
            self.assertEqual(app.session_state[intent_key], pending)
            self.assertEqual(len(calls), 1)
            self.assertEqual(self.snapshot(), committed)
            app.button(key=retry_key).click()
            self.run_app(app, allow_write=True)
            self.assertEqual(calls, [calls[0], calls[0]])
            self.assertEqual(calls[0]["request_id"], request)
            self.run_app(app)
            self.assertEqual(len(calls), 2)
            generate_uuid.assert_called_once_with()
        saved = deepcopy(app.session_state[intent_key])
        self.assertEqual((saved["status"], saved["request_id"]), ("saved", request))
        self.assertEqual(self.snapshot(), committed)
        return saved

    def test_full_workflow_and_commit_then_retry_for_all_five_ui_intents(self):
        project = self.project("合成整合案", 1000)
        other = self.project("隔離對照案", 300)
        app = self.receipt_app(project)
        self.assertEqual(self.metrics(app)["案件報價"], "NT$ 1,000")
        self.prepare_draft(app)
        saved = {}

        def step(api, key, retry, submit):
            saved[key] = self.interrupted_step(app, project, other, api, key, retry, submit)
            for intent_key, intent in saved.items():
                self.assertEqual(app.session_state[intent_key], intent)
            return saved[key]["result"]

        draft = step("create_payment_plan_draft", "payment_plan_draft_intent", "payment_plan_retry",
                     lambda: self.submit_draft(app))
        plan = draft["plan_id"]
        first, second = draft["schedule_ids"]
        self.assertEqual(self.read("SELECT status, activated_at FROM payment_plans"), [("draft", None)])
        self.assertEqual([row["一般應收"] for row in self.table(app)], ["不列入", "不列入"])

        self.choose_activation(app, draft)
        activated = step("activate_payment_plan", "payment_plan_activation_intent", "payment_activation_retry",
                         lambda: self.submit_activation(app))
        self.assertEqual(self.read("SELECT status, activated_at FROM payment_plans"),
                         [("active", activated["activated_at"])])
        self.assertEqual(self.read("SELECT id FROM payments"), [])

        receipt = step("record_payment", "payment_receipt_intent", "payment_receipt_retry",
                       lambda: self.submit_receipt(app, "600"))
        payment = receipt["payment_id"]
        self.assertEqual(self.read("SELECT id FROM payment_allocations"), [])

        self.choose_allocation(app, payment)
        selector = next(item for item in app.selectbox if item.label == "第 1 筆分配期別")
        self.assertEqual(len(selector.options), 1)
        self.assertIn(f"期別 ID：{first}｜", selector.options[0])
        before = self.snapshot()
        from src import payment_ui
        next(item for item in app.text_input if item.label == "第 1 筆分配金額").set_value("150")
        with patch.object(payment_ui, "allocate_payment", wraps=payments.allocate_payment) as allocate:
            self.submit_allocation(app, allow_write=False)
            allocate.assert_not_called()
        self.assertIn("請為每筆分配選擇合法期別。", [message.value for message in app.error])
        self.assertEqual(self.snapshot(), before)

        self.choose_condition(app, second)
        step("confirm_payment_condition", "payment_condition_intent", "payment_condition_retry",
             lambda: self.submit_condition(app, second, evidence="合成驗收證明"))
        self.choose_allocation(app, payment)
        self.enter_allocation(app, 0, first, "250")
        self.click(app, "payment_allocation_add")
        self.enter_allocation(app, 1, second, "150")
        step("allocate_payment", "payment_allocation_intent", "payment_allocation_retry",
             lambda: self.submit_allocation(app))
        self.assertEqual(len({intent["request_id"] for intent in saved.values()}), 5)
        self.audit_workflow(app, project, plan, first, second, payment, saved)

    def audit_workflow(self, app, project, plan, first, second, payment, saved):
        draft, activation, receipt, confirmation, allocation = (
            saved[key]["request_id"] for key in (
                "payment_plan_draft_intent", "payment_plan_activation_intent", "payment_receipt_intent",
                "payment_condition_intent", "payment_allocation_intent",
            )
        )
        self.assertEqual(self.read("SELECT id, project_id, version, status, created_request_id, "
                                   "activation_request_id FROM payment_plans"),
                         [(plan, project, 1, "active", draft, activation)])
        schedules = self.read("SELECT id, project_id, plan_id, sequence_no, amount, condition_type "
                              "FROM payment_schedules ORDER BY sequence_no")
        self.assertEqual(schedules, [(first, project, plan, 1, 400, "none"),
                                     (second, project, plan, 2, 600, "milestone")])
        self.assertEqual(self.read("SELECT id, project_id, amount, payment_date, request_id FROM payments"),
                         [(payment, project, 600, "2026-01-01", receipt)])
        self.assertEqual(self.read("SELECT project_id, payment_id, schedule_id, amount, request_id, "
                                   "settlement_approval_id FROM payment_allocations ORDER BY schedule_id"),
                         [(project, payment, first, 250, allocation, None),
                          (project, payment, second, 150, allocation, None)])
        self.assertEqual(self.read("SELECT project_id, schedule_id, condition_met_date, basis_date, due_date, "
                                   "evidence_reference, request_id FROM payment_condition_confirmations"),
                         [(project, second, "2026-01-01", "2026-01-04", "2026-02-03", "合成驗收證明", confirmation)])
        events = self.read("SELECT request_id, operation_type, target_type, target_id, operation_source, "
                           "result_json FROM operation_events ORDER BY rowid")
        self.assertEqual([event[:4] for event in events], [
            (draft, "payment_plan_create", "plan", plan), (activation, "payment_plan_activate", "plan", plan),
            (receipt, "payment_create", "payment", payment), (confirmation, "payment_condition_confirm", "schedule", second),
            (allocation, "payment_allocate", "payment", payment),
        ])
        self.assertEqual([event[4] for event in events], ["可信測試入口"] * 5)
        self.assertEqual([json.loads(event[5]) for event in events], [intent["result"] for intent in saved.values()])
        self.assertEqual(self.read("PRAGMA foreign_key_check"), [])
        quote, paid, allocated = self.read(
            "SELECT quote_amount, (SELECT SUM(amount) FROM payments WHERE project_id = projects.id), "
            "(SELECT SUM(amount) FROM payment_allocations WHERE project_id = projects.id) "
            "FROM projects WHERE id = ?", (project,),
        )[0]
        self.assertEqual((quote, paid, allocated), (1000, 600, 400))
        def money(amount):
            return f"NT$ {amount:,}"

        self.assertEqual(self.metrics(app), {"案件報價": money(quote), "累計已收": money(paid),
                                            "一般未收": money(quote - paid), "實收未分配": money(paid - allocated)})
        history, = self.table(app)
        self.assertEqual((history["收款 ID"], history["實收金額"], history["已分配金額"], history["未分配金額"]),
                         (str(payment), money(paid), money(allocated), money(paid - allocated)))
        balances = self.read("SELECT amount, (SELECT SUM(amount) FROM payment_allocations WHERE schedule_id = s.id) "
                             "FROM payment_schedules s ORDER BY sequence_no")
        self.assertEqual(sum(amount for _, amount in balances), allocated)
        self.assertEqual([(row["原定金額"], row["已分配金額"], row["期別剩餘"]) for row in self.table(app, 1)],
                         [(money(amount), money(assigned), money(amount - assigned)) for amount, assigned in balances])
        self.assertIn("已確認", str(self.table(app, 1)[1]))

    def test_uuid_conflict_and_stale_quote_do_not_repeat_prior_operation(self):
        from src import payment_ui

        project = self.project("過期預檢案", 1000)
        app = self.receipt_app(project)
        self.prepare_draft(app)
        self.submit_draft(app)
        draft = deepcopy(app.session_state["payment_plan_draft_intent"])
        before = self.snapshot()
        with patch.object(payment_ui, "uuid4", return_value=UUID(draft["request_id"])):
            self.submit_receipt(app, "100")
        conflict = app.session_state["payment_receipt_intent"]
        self.assertEqual((conflict["status"], conflict["request_id"]), ("conflict", draft["request_id"]))
        self.assertTrue(any("已對應不同內容" in message.value for message in app.warning))
        self.assertEqual(self.snapshot(), before)

        self.choose_activation(app, draft["result"])
        self.assertFalse(app.button(key="payment_activation_submit").disabled)

        def change_quote_after_preview(path, **kwargs):
            current = projects.get_project(project, database_path=path)
            projects.update_project(project, client_name=current["client_name"], title=current["title"],
                                    description=current["description"], quote_amount=900,
                                    deadline=current["deadline"], expected_values=current, database_path=path)
            return payments.activate_payment_plan(path, **kwargs)

        with patch.object(payment_ui, "activate_payment_plan", side_effect=change_quote_after_preview) as activate:
            self.submit_activation(app)
            activate.assert_called_once()
        result = app.session_state["payment_plan_activation_intent"]
        self.assertEqual(result["status"], "rejected")
        self.assertNotEqual(result["request_id"], draft["request_id"])
        self.assertTrue(any("與當前報價不符" in message.value for message in app.error))
        self.assertEqual(self.metrics(app)["案件報價"], "NT$ 900")
        self.assertEqual(self.snapshot(), before)
        self.assertEqual(app.session_state["payment_plan_draft_intent"], draft)

    def test_cancelled_migrated_case_preserves_history_and_disables_all_writes(self):
        path = self.root / "legacy.sqlite"
        database.initialize_database(path)
        project = self.project("取消歷史案", 1000, path=path)
        with closing(database.get_connection(path)) as connection, connection:
            connection.execute("INSERT INTO payments VALUES (10, ?, 150, '2026-01-01')", (project,))
        projects.update_project_status(project, new_status="已取消", expected_status="待開始", database_path=path)
        migrations.migrate_v1_to_v2(path, **self.options)
        app = self.choose(self.app(database_path=str(path), operator="可信測試操作者", operation_source="可信測試入口"),
                          project)
        self.assertEqual(self.metrics(app), {"案件報價": "NT$ 1,000", "累計已收": "NT$ 150",
                                            "一般未收": "NT$ 0", "實收未分配": "NT$ 150"})
        row, = self.table(app)
        self.assertEqual((row["收款 ID"], row["請求識別"], row["實收金額"]), ("10", "歷史收款", "NT$ 150"))
        for label in ("送出收款", "儲存付款計畫草稿", "啟用付款計畫", "確認付款條件", "確認分配收款"):
            self.assertNotIn(label, [button.label for button in app.button if not button.disabled])
        self.click(app, "payment_overview_refresh")
        self.assertEqual(self.read("SELECT id, project_id, amount, payment_date, request_id FROM payments", path=path),
                         [(10, project, 150, "2026-01-01", None)])
        self.assertEqual(self.read("SELECT request_id FROM operation_events", path=path), [])
        self.assertEqual(self.read("SELECT id FROM payment_allocations", path=path), [])

    def test_unauthorized_path_fails_before_connection_and_setup(self):
        from src import payment_ui

        formal_path = Path(payment_ui.__file__).resolve().parents[1] / "data" / "freelance.db"
        calls = Mock(side_effect=AssertionError("UI must not open a database in this test"))
        with ExitStack() as stack:
            stack.enter_context(patch("sqlite3.connect", calls))
            for module, names in ((database, ("initialize_database",)),
                                  (migrations, ("create_v2", "migrate_v1_to_v2"))):
                for name in names:
                    stack.enter_context(patch.object(module, name, calls))
            for path in (formal_path, self.root / "missing.sqlite", None):
                with self.subTest(path=path):
                    app = self.app(database_path=str(path) if path else None)
                    self.assertTrue(app.error or app.warning)
                    self.assertFalse(app.selectbox)
            calls.assert_not_called()
        self.assertFalse((self.root / "missing.sqlite").exists())
