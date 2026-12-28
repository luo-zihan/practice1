CREATE TABLE schema_migrations (
    version INTEGER PRIMARY KEY CHECK (version > 0),
    checksum TEXT NOT NULL CHECK (length(checksum) = 64),
    applied_at TEXT NOT NULL CHECK (valid_timestamp(applied_at) = 1)
);

CREATE TABLE operation_events (
    request_id TEXT PRIMARY KEY
        CHECK (
            length(request_id) = 36
            AND request_id = lower(request_id)
            AND request_id GLOB '????????-????-4???-[89ab]???-????????????'
            AND request_id NOT GLOB '*[^0-9a-f-]*'
        ),
    operation_type TEXT NOT NULL CHECK (operation_type IN (
        'payment_create', 'payment_allocate', 'payment_plan_create',
        'payment_plan_edit', 'payment_plan_activate', 'payment_plan_freeze',
        'payment_plan_cancel',
        'payment_condition_confirm', 'cancelled_settlement_collect'
    )),
    created_at TEXT NOT NULL CHECK (valid_timestamp(created_at) = 1),
    operation_source TEXT NOT NULL CHECK (nonblank(operation_source) = 1),
    payload_version INTEGER NOT NULL CHECK (payload_version > 0),
    canonical_payload TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id INTEGER,
    before_json TEXT,
    after_json TEXT,
    result_json TEXT NOT NULL
);

ALTER TABLE payments
ADD COLUMN request_id TEXT
REFERENCES operation_events(request_id)
DEFERRABLE INITIALLY DEFERRED;

CREATE UNIQUE INDEX ux_payments_project_id_id
ON payments(project_id, id);

CREATE UNIQUE INDEX ux_payments_request_id
ON payments(request_id)
WHERE request_id IS NOT NULL;

CREATE TABLE payment_plans (
    id INTEGER PRIMARY KEY,
    project_id INTEGER NOT NULL,
    version INTEGER NOT NULL CHECK (version > 0),
    status TEXT NOT NULL CHECK (status IN ('draft', 'active', 'frozen', 'cancelled')),
    created_at TEXT NOT NULL CHECK (valid_timestamp(created_at) = 1),
    created_by TEXT NOT NULL CHECK (nonblank(created_by) = 1),
    created_request_id TEXT NOT NULL
        REFERENCES operation_events(request_id) DEFERRABLE INITIALLY DEFERRED,
    last_operation_id TEXT NOT NULL
        REFERENCES operation_events(request_id) DEFERRABLE INITIALLY DEFERRED,
    activated_at TEXT CHECK (activated_at IS NULL OR valid_timestamp(activated_at) = 1),
    activation_request_id TEXT UNIQUE
        REFERENCES operation_events(request_id) DEFERRABLE INITIALLY DEFERRED,
    UNIQUE(project_id, version),
    UNIQUE(project_id, id),
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE RESTRICT,
    CHECK (
        (status = 'draft' AND activated_at IS NULL AND activation_request_id IS NULL)
        OR
        (status IN ('active', 'frozen') AND activated_at IS NOT NULL
         AND activation_request_id IS NOT NULL)
        OR
        (status = 'cancelled')
    )
);

CREATE UNIQUE INDEX ux_one_effective_payment_plan
ON payment_plans(project_id)
WHERE status IN ('active', 'frozen');

CREATE TABLE payment_schedules (
    id INTEGER PRIMARY KEY,
    project_id INTEGER NOT NULL,
    plan_id INTEGER NOT NULL,
    sequence_no INTEGER NOT NULL CHECK (sequence_no > 0),
    installment_type TEXT CHECK (
        installment_type IS NULL OR installment_type IN
        ('deposit', 'prepayment', 'milestone', 'final')
    ),
    amount INTEGER CHECK (
        amount IS NULL OR
        (typeof(amount) = 'integer' AND amount > 0 AND amount <= 9223372036854775807)
    ),
    condition_type TEXT CHECK (
        condition_type IS NULL OR condition_type IN
        ('none', 'contract_signing', 'milestone', 'other')
    ),
    condition_description TEXT,
    due_rule TEXT CHECK (
        due_rule IS NULL OR due_rule IN
        ('on_condition', 'net_7', 'net_15', 'net_30', 'net_45', 'net_60', 'custom_date')
    ),
    custom_due_date TEXT CHECK (
        custom_due_date IS NULL OR valid_date(custom_due_date) = 1
    ),
    created_at TEXT NOT NULL CHECK (valid_timestamp(created_at) = 1),
    last_operation_id TEXT NOT NULL
        REFERENCES operation_events(request_id) DEFERRABLE INITIALLY DEFERRED,
    UNIQUE(project_id, id),
    UNIQUE(plan_id, sequence_no),
    FOREIGN KEY (project_id, plan_id)
        REFERENCES payment_plans(project_id, id) ON DELETE RESTRICT,
    CHECK (
        (due_rule = 'custom_date' AND custom_due_date IS NOT NULL)
        OR
        (due_rule IS NULL OR due_rule != 'custom_date')
    )
);

CREATE TABLE payment_condition_confirmations (
    id INTEGER PRIMARY KEY,
    project_id INTEGER NOT NULL,
    schedule_id INTEGER NOT NULL,
    condition_met_date TEXT NOT NULL CHECK (valid_date(condition_met_date) = 1),
    basis_date TEXT NOT NULL CHECK (valid_date(basis_date) = 1),
    due_date TEXT NOT NULL CHECK (valid_date(due_date) = 1),
    confirmed_at TEXT NOT NULL CHECK (valid_timestamp(confirmed_at) = 1),
    confirmed_by TEXT NOT NULL CHECK (nonblank(confirmed_by) = 1),
    evidence_reference TEXT,
    note TEXT,
    request_id TEXT NOT NULL
        REFERENCES operation_events(request_id) DEFERRABLE INITIALLY DEFERRED,
    UNIQUE(project_id, schedule_id),
    FOREIGN KEY (project_id, schedule_id)
        REFERENCES payment_schedules(project_id, id) ON DELETE RESTRICT
);

CREATE TABLE payment_settlement_approvals (
    id INTEGER PRIMARY KEY,
    project_id INTEGER NOT NULL,
    schedule_id INTEGER NOT NULL,
    payment_id INTEGER NOT NULL,
    confirmed_at TEXT NOT NULL CHECK (valid_timestamp(confirmed_at) = 1),
    confirmed_by TEXT NOT NULL CHECK (nonblank(confirmed_by) = 1),
    reason TEXT NOT NULL CHECK (nonblank(reason) = 1),
    evidence_reference TEXT,
    request_id TEXT NOT NULL
        REFERENCES operation_events(request_id) DEFERRABLE INITIALLY DEFERRED,
    UNIQUE(project_id, schedule_id, payment_id),
    UNIQUE(project_id, schedule_id, payment_id, id),
    FOREIGN KEY (project_id, schedule_id)
        REFERENCES payment_schedules(project_id, id) ON DELETE RESTRICT,
    FOREIGN KEY (project_id, payment_id)
        REFERENCES payments(project_id, id) ON DELETE RESTRICT
);

CREATE TABLE payment_allocations (
    id INTEGER PRIMARY KEY,
    project_id INTEGER NOT NULL,
    payment_id INTEGER NOT NULL,
    schedule_id INTEGER NOT NULL,
    amount INTEGER NOT NULL
        CHECK (typeof(amount) = 'integer' AND amount > 0 AND amount <= 9223372036854775807),
    request_id TEXT NOT NULL
        REFERENCES operation_events(request_id) DEFERRABLE INITIALLY DEFERRED,
    settlement_approval_id INTEGER,
    created_at TEXT NOT NULL CHECK (valid_timestamp(created_at) = 1),
    FOREIGN KEY (project_id, payment_id)
        REFERENCES payments(project_id, id) ON DELETE RESTRICT,
    FOREIGN KEY (project_id, schedule_id)
        REFERENCES payment_schedules(project_id, id) ON DELETE RESTRICT,
    FOREIGN KEY (project_id, schedule_id, payment_id, settlement_approval_id)
        REFERENCES payment_settlement_approvals(project_id, schedule_id, payment_id, id)
        ON DELETE RESTRICT
);

CREATE TRIGGER payments_require_request_id
BEFORE INSERT ON payments
WHEN NEW.request_id IS NULL
BEGIN
    SELECT RAISE(ABORT, 'V2 payments require an operation request id');
END;

CREATE TRIGGER payments_date_not_future
BEFORE INSERT ON payments
WHEN NEW.payment_date > substr(taiwan_now(), 1, 10)
BEGIN
    SELECT RAISE(ABORT, 'Payment date cannot be in the future');
END;

CREATE TRIGGER payments_no_update
BEFORE UPDATE ON payments
BEGIN
    SELECT RAISE(ABORT, 'Payments are immutable; use an approved adjustment workflow');
END;

CREATE TRIGGER payment_plan_update_guard
BEFORE UPDATE ON payment_plans
WHEN OLD.status IN ('active', 'frozen')
 AND NOT (
     OLD.status = 'active'
     AND NEW.status = 'frozen'
     AND NEW.project_id = OLD.project_id
     AND NEW.version = OLD.version
     AND NEW.created_at = OLD.created_at
     AND NEW.created_by = OLD.created_by
     AND NEW.created_request_id = OLD.created_request_id
     AND NEW.activated_at = OLD.activated_at
     AND NEW.activation_request_id = OLD.activation_request_id
 )
BEGIN
    SELECT RAISE(ABORT, 'Effective payment plans are immutable');
END;

CREATE TRIGGER payment_plan_draft_update_requires_event
BEFORE UPDATE ON payment_plans
WHEN OLD.status = 'draft'
 AND (
     NEW.project_id != OLD.project_id
     OR NEW.version != OLD.version
     OR NEW.status != OLD.status
     OR NEW.created_at != OLD.created_at
     OR NEW.created_by != OLD.created_by
     OR NEW.created_request_id != OLD.created_request_id
     OR NEW.last_operation_id != OLD.last_operation_id
 )
 AND (
     NEW.last_operation_id = OLD.last_operation_id
     OR EXISTS (
         SELECT 1 FROM operation_events WHERE request_id = NEW.last_operation_id
     )
 )
BEGIN
    SELECT RAISE(ABORT, 'Draft plan changes require a new operation event');
END;

CREATE TRIGGER payment_plan_delete_guard
BEFORE DELETE ON payment_plans
BEGIN
    SELECT RAISE(ABORT, 'Payment plans cannot be deleted; preserve their audit history');
END;

CREATE TRIGGER payments_no_delete
BEFORE DELETE ON payments
BEGIN
    SELECT RAISE(ABORT, 'Historical payments cannot be deleted');
END;

CREATE TRIGGER payment_plan_insert_guard
BEFORE INSERT ON payment_plans
WHEN (SELECT status FROM projects WHERE id = NEW.project_id) = '已取消'
BEGIN
    SELECT RAISE(ABORT, 'Cancelled projects cannot create payment plans');
END;

CREATE TRIGGER payment_schedule_insert_guard
BEFORE INSERT ON payment_schedules
WHEN (SELECT status FROM payment_plans WHERE id = NEW.plan_id) != 'draft'
  OR (SELECT status FROM projects WHERE id = NEW.project_id) = '已取消'
BEGIN
    SELECT RAISE(ABORT, 'Schedules can only be added to draft plans of non-cancelled projects');
END;

CREATE TRIGGER payment_schedule_update_guard
BEFORE UPDATE ON payment_schedules
WHEN (SELECT status FROM payment_plans WHERE id = OLD.plan_id) != 'draft'
  OR (SELECT status FROM payment_plans WHERE id = NEW.plan_id) != 'draft'
  OR EXISTS (SELECT 1 FROM payment_allocations WHERE schedule_id = OLD.id)
  OR NEW.last_operation_id = OLD.last_operation_id
  OR EXISTS (
      SELECT 1 FROM operation_events WHERE request_id = NEW.last_operation_id
  )
BEGIN
    SELECT RAISE(ABORT, 'Activated or allocated schedules cannot be overwritten');
END;

CREATE TRIGGER payment_schedule_delete_guard
BEFORE DELETE ON payment_schedules
BEGIN
    SELECT RAISE(ABORT, 'Payment schedules cannot be deleted; preserve their audit history');
END;

CREATE TRIGGER payment_allocations_no_update
BEFORE UPDATE ON payment_allocations
BEGIN
    SELECT RAISE(ABORT, 'Payment allocations are immutable');
END;

CREATE TRIGGER payment_allocations_no_delete
BEFORE DELETE ON payment_allocations
BEGIN
    SELECT RAISE(ABORT, 'Payment allocations are immutable');
END;

CREATE TRIGGER payment_approvals_no_update
BEFORE UPDATE ON payment_settlement_approvals
BEGIN
    SELECT RAISE(ABORT, 'Settlement approvals are immutable');
END;

CREATE TRIGGER payment_approvals_no_delete
BEFORE DELETE ON payment_settlement_approvals
BEGIN
    SELECT RAISE(ABORT, 'Settlement approvals are immutable');
END;

CREATE TRIGGER payment_confirmations_no_update
BEFORE UPDATE ON payment_condition_confirmations
BEGIN
    SELECT RAISE(ABORT, 'Condition confirmations are immutable');
END;

CREATE TRIGGER payment_confirmations_no_delete
BEFORE DELETE ON payment_condition_confirmations
BEGIN
    SELECT RAISE(ABORT, 'Condition confirmations are immutable');
END;

CREATE TRIGGER operation_events_no_update
BEFORE UPDATE ON operation_events
BEGIN
    SELECT RAISE(ABORT, 'Operation events are immutable');
END;

CREATE TRIGGER operation_events_no_delete
BEFORE DELETE ON operation_events
BEGIN
    SELECT RAISE(ABORT, 'Operation events are immutable');
END;

CREATE TRIGGER payment_plan_activation_guard
BEFORE UPDATE OF status ON payment_plans
WHEN NEW.status = 'active'
BEGIN
    SELECT CASE WHEN
        (SELECT status FROM projects WHERE id = NEW.project_id) = '已取消'
        OR NOT EXISTS (
            SELECT 1 FROM payment_schedules
            WHERE plan_id = NEW.id
        )
        OR EXISTS (
            SELECT 1 FROM payment_schedules
            WHERE plan_id = NEW.id
              AND (installment_type IS NULL OR amount IS NULL
                   OR condition_type IS NULL OR due_rule IS NULL
                   OR (condition_type IN ('milestone', 'other')
                       AND nonblank(condition_description) != 1))
        )
        OR COALESCE((SELECT SUM(amount) FROM payment_schedules WHERE plan_id = NEW.id), 0)
           != (SELECT quote_amount FROM projects WHERE id = NEW.project_id)
    THEN RAISE(ABORT, 'Payment plan is incomplete or does not equal project quote') END;
END;

CREATE TRIGGER projects_active_plan_quote_guard
BEFORE UPDATE OF quote_amount ON projects
WHEN NEW.quote_amount != OLD.quote_amount
 AND EXISTS (
     SELECT 1 FROM payment_plans
     WHERE project_id = OLD.id AND status IN ('active', 'frozen')
 )
BEGIN
    SELECT RAISE(ABORT, 'Quote cannot change while an effective payment plan exists');
END;

CREATE TRIGGER payment_allocation_insert_guard
BEFORE INSERT ON payment_allocations
BEGIN
    -- An event closes its allocation batch. Also reject implicit deletes via REPLACE.
    SELECT CASE WHEN EXISTS (
        SELECT 1 FROM operation_events WHERE request_id = NEW.request_id
    )
    THEN RAISE(ABORT, 'Allocation operation event already exists') END;
    SELECT CASE WHEN EXISTS (
        SELECT 1 FROM payment_allocations WHERE id = NEW.id
    )
    THEN RAISE(ABORT, 'Allocation id already exists') END;
    SELECT CASE WHEN NOT EXISTS (
        SELECT 1 FROM payment_schedules s
        JOIN payment_plans p ON p.id = s.plan_id
        WHERE s.id = NEW.schedule_id
          AND s.project_id = NEW.project_id
          AND p.status IN ('active', 'frozen')
    )
    THEN RAISE(ABORT, 'Allocation requires an effective schedule') END;
    SELECT CASE WHEN EXISTS (
        SELECT 1 FROM payment_schedules s
        WHERE s.id = NEW.schedule_id
          AND s.condition_type != 'none'
          AND NOT EXISTS (
              SELECT 1 FROM payment_condition_confirmations c
              WHERE c.schedule_id = s.id
          )
    )
    THEN RAISE(ABORT, 'Payment condition has not been confirmed') END;
    SELECT CASE WHEN NEW.amount >
        ((SELECT amount FROM payments WHERE id = NEW.payment_id)
         - COALESCE((SELECT SUM(amount) FROM payment_allocations
                     WHERE payment_id = NEW.payment_id), 0))
    THEN RAISE(ABORT, 'Allocation exceeds payment amount') END;
    SELECT CASE WHEN NEW.amount >
        ((SELECT amount FROM payment_schedules WHERE id = NEW.schedule_id)
         - COALESCE((SELECT SUM(amount) FROM payment_allocations
                     WHERE schedule_id = NEW.schedule_id), 0))
    THEN RAISE(ABORT, 'Allocation exceeds schedule amount') END;
    SELECT CASE WHEN
        (SELECT status FROM projects WHERE id = NEW.project_id) = '已取消'
        AND NOT EXISTS (
            SELECT 1 FROM payment_settlement_approvals
            WHERE project_id = NEW.project_id
              AND schedule_id = NEW.schedule_id
              AND payment_id = NEW.payment_id
              AND id = NEW.settlement_approval_id
              AND request_id = NEW.request_id
        )
    THEN RAISE(ABORT, 'Cancelled settlement requires approval') END;
END;

CREATE TRIGGER operation_event_validate
BEFORE INSERT ON operation_events
BEGIN
    -- A duplicate UUID must never overwrite a stored result via REPLACE.
    SELECT CASE WHEN EXISTS (
        SELECT 1 FROM operation_events WHERE request_id = NEW.request_id
    )
    THEN RAISE(ABORT, 'Operation event already exists') END;
    SELECT CASE WHEN EXISTS (
        SELECT 1 FROM payments WHERE request_id = NEW.request_id
    ) AND NEW.operation_type NOT IN ('payment_create', 'cancelled_settlement_collect')
    THEN RAISE(ABORT, 'Payment request id has an incompatible operation type') END;
    SELECT CASE WHEN EXISTS (
        SELECT 1 FROM payment_allocations WHERE request_id = NEW.request_id
    ) AND NEW.operation_type NOT IN (
        'payment_create', 'payment_allocate', 'cancelled_settlement_collect'
    )
    THEN RAISE(ABORT, 'Allocation request id has an incompatible operation type') END;
    SELECT CASE WHEN EXISTS (
        SELECT 1 FROM payment_condition_confirmations WHERE request_id = NEW.request_id
    ) AND NEW.operation_type != 'payment_condition_confirm'
    THEN RAISE(ABORT, 'Condition request id has an incompatible operation type') END;
    SELECT CASE WHEN EXISTS (
        SELECT 1 FROM payment_settlement_approvals WHERE request_id = NEW.request_id
    ) AND NEW.operation_type != 'cancelled_settlement_collect'
    THEN RAISE(ABORT, 'Settlement request id has an incompatible operation type') END;
    SELECT CASE WHEN EXISTS (
        SELECT 1 FROM payment_plans WHERE created_request_id = NEW.request_id
    ) AND NEW.operation_type != 'payment_plan_create'
    THEN RAISE(ABORT, 'Plan creation request has an incompatible operation type') END;
    SELECT CASE WHEN EXISTS (
        SELECT 1 FROM payment_plans
        WHERE activation_request_id = NEW.request_id
    ) AND NEW.operation_type != 'payment_plan_activate'
    THEN RAISE(ABORT, 'Plan activation request has an incompatible operation type') END;
    SELECT CASE WHEN EXISTS (
        SELECT 1 FROM payment_plans
        WHERE last_operation_id = NEW.request_id AND status = 'frozen'
    ) AND NEW.operation_type != 'payment_plan_freeze'
    THEN RAISE(ABORT, 'Plan freeze request has an incompatible operation type') END;
    SELECT CASE WHEN EXISTS (
        SELECT 1 FROM payment_plans
        WHERE last_operation_id = NEW.request_id AND status = 'active'
    ) AND NEW.operation_type != 'payment_plan_activate'
    THEN RAISE(ABORT, 'Plan activation request has an incompatible operation type') END;
    SELECT CASE WHEN EXISTS (
        SELECT 1 FROM payment_plans
        WHERE last_operation_id = NEW.request_id AND status = 'cancelled'
    ) AND NEW.operation_type != 'payment_plan_cancel'
    THEN RAISE(ABORT, 'Plan cancellation request has an incompatible operation type') END;
    SELECT CASE WHEN EXISTS (
        SELECT 1 FROM payment_plans p
        JOIN payment_schedules s ON s.plan_id = p.id
        WHERE p.last_operation_id = NEW.request_id
          AND s.last_operation_id = NEW.request_id
          AND p.status = 'draft'
    ) AND NEW.operation_type NOT IN ('payment_plan_create', 'payment_plan_edit')
    THEN RAISE(ABORT, 'Draft plan request has an incompatible operation type') END;
    SELECT CASE WHEN NEW.operation_type IN ('payment_create', 'cancelled_settlement_collect')
        AND NOT EXISTS (
            SELECT 1 FROM payments
            WHERE id = NEW.target_id AND request_id = NEW.request_id
        )
    THEN RAISE(ABORT, 'Operation event has no matching payment') END;
    SELECT CASE WHEN NEW.operation_type = 'payment_allocate'
        AND NOT EXISTS (
            SELECT 1 FROM payment_allocations
            WHERE request_id = NEW.request_id
        )
    THEN RAISE(ABORT, 'Allocation operation has no allocations') END;
    SELECT CASE WHEN EXISTS (
        SELECT 1 FROM payment_allocations
        WHERE request_id = NEW.request_id
          AND (NEW.target_type != 'payment' OR payment_id IS NOT NEW.target_id)
    )
    THEN RAISE(ABORT, 'Allocation event target must match every allocated payment') END;
    SELECT CASE WHEN NEW.operation_type = 'payment_plan_activate'
        AND NOT EXISTS (
            SELECT 1 FROM payment_plans
            WHERE id = NEW.target_id
              AND status = 'active'
              AND activation_request_id = NEW.request_id
        )
    THEN RAISE(ABORT, 'Activation event has no matching active plan') END;
    SELECT CASE WHEN NEW.operation_type IN ('payment_plan_create', 'payment_plan_edit')
        AND NOT EXISTS (
            SELECT 1 FROM payment_plans
            WHERE id = NEW.target_id AND last_operation_id = NEW.request_id
              AND (
                  (NEW.operation_type = 'payment_plan_create'
                   AND created_request_id = NEW.request_id)
                  OR
                  (NEW.operation_type = 'payment_plan_edit'
                   AND EXISTS (
                       SELECT 1 FROM payment_schedules
                       WHERE plan_id = NEW.target_id
                         AND last_operation_id = NEW.request_id
                   ))
              )
        )
    THEN RAISE(ABORT, 'Plan operation has no matching plan') END;
    SELECT CASE WHEN NEW.operation_type = 'payment_plan_cancel'
        AND NOT EXISTS (
            SELECT 1 FROM payment_plans
            WHERE id = NEW.target_id AND status = 'cancelled'
              AND last_operation_id = NEW.request_id
        )
    THEN RAISE(ABORT, 'Plan cancellation event has no matching plan') END;
    SELECT CASE WHEN NEW.operation_type = 'payment_plan_freeze'
        AND NOT EXISTS (
            SELECT 1 FROM payment_plans
            WHERE id = NEW.target_id AND status = 'frozen'
              AND last_operation_id = NEW.request_id
        )
    THEN RAISE(ABORT, 'Freeze event has no matching frozen plan') END;
    SELECT CASE WHEN NEW.operation_type = 'payment_condition_confirm'
        AND NOT EXISTS (
            SELECT 1 FROM payment_condition_confirmations
            WHERE schedule_id = NEW.target_id
              AND request_id = NEW.request_id
        )
    THEN RAISE(ABORT, 'Condition confirmation event has no matching confirmation') END;
    SELECT CASE WHEN NEW.operation_type = 'payment_create'
        AND (SELECT status FROM projects
             WHERE id = (SELECT project_id FROM payments WHERE id = NEW.target_id)) = '已取消'
    THEN RAISE(ABORT, 'Cancelled projects require settlement approval') END;
    SELECT CASE WHEN NEW.operation_type = 'cancelled_settlement_collect'
        AND (
            (SELECT status FROM projects
             WHERE id = (SELECT project_id FROM payments WHERE id = NEW.target_id)) != '已取消'
            OR
            (SELECT COALESCE(SUM(amount), 0) FROM payment_allocations
             WHERE payment_id = NEW.target_id AND request_id = NEW.request_id)
            != (SELECT amount FROM payments WHERE id = NEW.target_id)
        )
    THEN RAISE(ABORT, 'Cancelled settlement must be fully allocated') END;
END;
