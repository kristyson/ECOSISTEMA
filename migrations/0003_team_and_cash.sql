CREATE TABLE users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  role TEXT NOT NULL CHECK(role IN ('admin','manager','cashier')),
  password_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  auth_version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TRIGGER keep_last_admin BEFORE UPDATE ON users
WHEN OLD.role='admin' AND OLD.active=1 AND (NEW.role!='admin' OR NEW.active=0)
  AND (SELECT COUNT(*) FROM users WHERE role='admin' AND active=1)=1
BEGIN SELECT RAISE(ABORT,'LAST_ADMIN'); END;
ALTER TABLE sessions ADD COLUMN user_id TEXT REFERENCES users(id);
ALTER TABLE sessions ADD COLUMN auth_version INTEGER;
DELETE FROM sessions;

CREATE TABLE cash_sessions (
  id TEXT PRIMARY KEY,
  operator_id TEXT NOT NULL REFERENCES users(id),
  opening_cents INTEGER NOT NULL CHECK(typeof(opening_cents)='integer' AND opening_cents>=0),
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','closed')),
  opened_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  closed_at TEXT,
  closed_by TEXT REFERENCES users(id),
  expected_cents INTEGER,
  counted_cents INTEGER,
  difference_cents INTEGER,
  payment_summary TEXT,
  closing_notes TEXT
);
CREATE UNIQUE INDEX one_open_cash_per_operator ON cash_sessions(operator_id) WHERE status='open';
ALTER TABLE sales ADD COLUMN cash_session_id TEXT REFERENCES cash_sessions(id);
CREATE INDEX sales_cash_session ON sales(cash_session_id);
CREATE TABLE cash_movements (
  id TEXT PRIMARY KEY,
  cash_session_id TEXT NOT NULL REFERENCES cash_sessions(id),
  delta_cents INTEGER NOT NULL CHECK(typeof(delta_cents)='integer' AND delta_cents!=0),
  reason TEXT NOT NULL CHECK(length(reason)>=3),
  actor_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE VIEW cash_balances AS SELECT c.*,
  c.opening_cents + COALESCE((SELECT SUM(total_cents) FROM sales s WHERE s.cash_session_id=c.id AND s.status='completed' AND s.payment_method='cash'),0)
  + COALESCE((SELECT SUM(delta_cents) FROM cash_movements m WHERE m.cash_session_id=c.id),0) AS balance_cents
  FROM cash_sessions c;
CREATE TRIGGER require_open_cash BEFORE INSERT ON sales
BEGIN
  SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM cash_sessions c JOIN users u ON u.id=c.operator_id
    WHERE c.id=NEW.cash_session_id AND c.status='open' AND u.email=NEW.actor COLLATE NOCASE AND u.active=1)
    THEN RAISE(ABORT,'CASH_REQUIRED') END;
END;
CREATE TRIGGER protect_closed_cash_cancel BEFORE UPDATE OF status ON sales
WHEN OLD.status='completed' AND NEW.status='cancelled' AND OLD.cash_session_id IS NOT NULL
BEGIN
  SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM cash_sessions WHERE id=OLD.cash_session_id AND status='open')
    THEN RAISE(ABORT,'CASH_CLOSED') END;
  SELECT CASE WHEN OLD.payment_method='cash' AND
    (SELECT balance_cents FROM cash_balances WHERE id=OLD.cash_session_id)<OLD.total_cents
    THEN RAISE(ABORT,'CASH_INSUFFICIENT') END;
END;
CREATE TRIGGER require_cash_for_movement BEFORE INSERT ON cash_movements
BEGIN
  SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM cash_sessions WHERE id=NEW.cash_session_id AND status='open')
    THEN RAISE(ABORT,'CASH_CLOSED') END;
  SELECT CASE WHEN (SELECT balance_cents FROM cash_balances WHERE id=NEW.cash_session_id)+NEW.delta_cents<0
    THEN RAISE(ABORT,'CASH_INSUFFICIENT') END;
END;
CREATE TRIGGER no_reopen_cash BEFORE UPDATE ON cash_sessions WHEN OLD.status='closed'
BEGIN SELECT RAISE(ABORT,'CASH_CLOSED'); END;
CREATE TRIGGER require_difference_reason BEFORE UPDATE ON cash_sessions
WHEN NEW.status='closed' AND NEW.difference_cents!=0 AND length(COALESCE(NEW.closing_notes,''))<3
BEGIN SELECT RAISE(ABORT,'CASH_DIFFERENCE_REASON'); END;
