CREATE TABLE experience_sessions (
 id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
 kind TEXT NOT NULL CHECK(kind IN('workshop','course','visit','vr')),
 location TEXT NOT NULL, starts_at TEXT NOT NULL, ends_at TEXT NOT NULL CHECK(ends_at>starts_at),
 capacity INTEGER NOT NULL CHECK(capacity BETWEEN 1 AND 10000),
 price_cents INTEGER NOT NULL CHECK(price_cents>=0),
 status TEXT NOT NULL CHECK(status IN('draft','published','closed','cancelled')),
 created_at TEXT NOT NULL DEFAULT(strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE experience_registrations (
 id TEXT PRIMARY KEY,session_id TEXT NOT NULL REFERENCES experience_sessions(id),
 name TEXT NOT NULL,email TEXT NOT NULL,token_hash TEXT NOT NULL UNIQUE,
 status TEXT NOT NULL DEFAULT 'issued' CHECK(status IN('issued','checked_in','cancelled')),
 created_at TEXT NOT NULL DEFAULT(strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 checked_in_at TEXT,checked_in_by TEXT REFERENCES users(id),cancelled_by TEXT REFERENCES users(id)
);
CREATE UNIQUE INDEX one_active_enrollment ON experience_registrations(session_id,email) WHERE status!='cancelled';
CREATE INDEX experience_enrollments ON experience_registrations(session_id,status);
CREATE TRIGGER experience_capacity BEFORE INSERT ON experience_registrations BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM experience_sessions s WHERE s.id=NEW.session_id AND s.status='published' AND s.price_cents=0 AND s.starts_at>strftime('%Y-%m-%dT%H:%M:%fZ','now') AND s.capacity>(SELECT count(*) FROM experience_registrations r WHERE r.session_id=s.id AND r.status!='cancelled')) THEN RAISE(ABORT,'EXPERIENCE_UNAVAILABLE') END;
END;
CREATE TRIGGER experience_edit BEFORE UPDATE ON experience_sessions BEGIN
 SELECT CASE WHEN NEW.capacity<(SELECT count(*) FROM experience_registrations WHERE session_id=OLD.id AND status!='cancelled') THEN RAISE(ABORT,'EXPERIENCE_CAPACITY') END;
 SELECT CASE WHEN OLD.status='cancelled' AND NEW.status!='cancelled' THEN RAISE(ABORT,'EXPERIENCE_CANCELLED') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM experience_registrations WHERE session_id=OLD.id) AND (NEW.starts_at!=OLD.starts_at OR NEW.ends_at!=OLD.ends_at OR NEW.price_cents!=OLD.price_cents OR NEW.location!=OLD.location OR NEW.title!=OLD.title OR NEW.kind!=OLD.kind) THEN RAISE(ABORT,'EXPERIENCE_HAS_REGISTRATIONS') END;
END;
CREATE TRIGGER experience_cancel AFTER UPDATE OF status ON experience_sessions WHEN NEW.status='cancelled' BEGIN
 UPDATE experience_registrations SET status='cancelled' WHERE session_id=NEW.id AND status='issued';
END;
