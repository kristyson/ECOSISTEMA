CREATE TABLE expenses (
 id TEXT PRIMARY KEY,create_hash TEXT NOT NULL,description TEXT NOT NULL,category TEXT NOT NULL,
 supplier TEXT NOT NULL DEFAULT '',reference TEXT NOT NULL DEFAULT '',notes TEXT NOT NULL DEFAULT '',
 amount_cents INTEGER NOT NULL CHECK(typeof(amount_cents)='integer' AND amount_cents BETWEEN 1 AND 100000000),
 competence_day TEXT NOT NULL,due_day TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN('pending','paid','cancelled')),
 payment_day TEXT,payment_method TEXT,payment_reference TEXT,
 cancellation_reason TEXT,cancelled_by TEXT REFERENCES users(id),paid_by TEXT REFERENCES users(id),
 created_by TEXT NOT NULL REFERENCES users(id),version INTEGER NOT NULL DEFAULT 1,
 created_at TEXT NOT NULL DEFAULT(strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 updated_at TEXT NOT NULL DEFAULT(strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 CHECK((status='paid' AND payment_day IS NOT NULL AND payment_method IS NOT NULL AND paid_by IS NOT NULL) OR (status!='paid' AND payment_day IS NULL AND payment_method IS NULL AND paid_by IS NULL)),
 CHECK(status!='cancelled' OR (cancellation_reason IS NOT NULL AND cancelled_by IS NOT NULL))
);
CREATE INDEX expenses_competence ON expenses(competence_day,status);
CREATE INDEX expenses_due ON expenses(status,due_day);
CREATE INDEX expenses_paid ON expenses(payment_day,status);
