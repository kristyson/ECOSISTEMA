PRAGMA foreign_keys = ON;

CREATE TABLE products (
  id TEXT PRIMARY KEY,
  sku TEXT NOT NULL UNIQUE CHECK(length(sku) BETWEEN 1 AND 64),
  name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 160),
  category TEXT NOT NULL DEFAULT 'Geral',
  description TEXT NOT NULL DEFAULT '',
  price_cents INTEGER NOT NULL CHECK(typeof(price_cents) = 'integer' AND price_cents >= 0),
  cost_cents INTEGER NOT NULL DEFAULT 0 CHECK(typeof(cost_cents) = 'integer' AND cost_cents >= 0),
  stock INTEGER NOT NULL DEFAULT 0 CHECK(typeof(stock) = 'integer' AND stock >= 0),
  min_stock INTEGER NOT NULL DEFAULT 3 CHECK(typeof(min_stock) = 'integer' AND min_stock >= 0),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
  image_key TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE sales (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  request_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'completed' CHECK(status IN ('completed', 'cancelled')),
  channel TEXT NOT NULL DEFAULT 'physical' CHECK(channel = 'physical'),
  payment_method TEXT NOT NULL CHECK(payment_method IN ('cash', 'pix_external', 'credit_external', 'debit_external')),
  total_cents INTEGER NOT NULL DEFAULT 0 CHECK(total_cents >= 0),
  actor TEXT NOT NULL,
  cancellation_reason TEXT,
  cancelled_by TEXT,
  cancelled_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE sale_items (
  sale_id TEXT NOT NULL REFERENCES sales(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  product_name TEXT NOT NULL,
  sku TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK(typeof(quantity) = 'integer' AND quantity BETWEEN 1 AND 9999),
  unit_price_cents INTEGER NOT NULL CHECK(unit_price_cents >= 0),
  unit_cost_cents INTEGER NOT NULL CHECK(unit_cost_cents >= 0),
  PRIMARY KEY(sale_id, product_id)
);

CREATE TABLE stock_movements (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id),
  delta INTEGER NOT NULL CHECK(typeof(delta) = 'integer' AND delta != 0),
  reason TEXT NOT NULL CHECK(length(reason) BETWEEN 3 AND 300),
  kind TEXT NOT NULL CHECK(kind IN ('entry', 'adjustment', 'sale', 'cancellation')),
  sale_id TEXT REFERENCES sales(id),
  actor TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  actor TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  credential_hash TEXT NOT NULL
);

CREATE TABLE login_attempts (
  bucket TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL DEFAULT 1,
  expires_at INTEGER NOT NULL
);

CREATE TABLE audit_log (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX sales_created_at ON sales(created_at);
CREATE INDEX stock_movements_product_date ON stock_movements(product_id, created_at);
CREATE INDEX sessions_expiry ON sessions(expires_at);

CREATE TRIGGER apply_stock_movement AFTER INSERT ON stock_movements
BEGIN
  UPDATE products SET stock = stock + NEW.delta,
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = NEW.product_id;
END;

CREATE TRIGGER validate_sale_item BEFORE INSERT ON sale_items
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM products WHERE id = NEW.product_id AND active = 1
      AND price_cents = NEW.unit_price_cents AND cost_cents = NEW.unit_cost_cents
  ) THEN RAISE(ABORT, 'PRODUCT_CHANGED') END;
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM sales WHERE id = NEW.sale_id AND status = 'completed'
  ) THEN RAISE(ABORT, 'INVALID_SALE') END;
END;

CREATE TRIGGER apply_sale_item AFTER INSERT ON sale_items
BEGIN
  INSERT INTO stock_movements(id, product_id, delta, reason, kind, sale_id, actor)
    SELECT lower(hex(randomblob(16))), NEW.product_id, -NEW.quantity, 'Venda presencial',
      'sale', NEW.sale_id, actor FROM sales WHERE id = NEW.sale_id;
  UPDATE sales SET total_cents = total_cents + NEW.quantity * NEW.unit_price_cents WHERE id = NEW.sale_id;
END;

CREATE TRIGGER prevent_sale_reopen BEFORE UPDATE OF status ON sales
WHEN OLD.status = 'cancelled' AND NEW.status != 'cancelled'
BEGIN
  SELECT RAISE(ABORT, 'SALE_ALREADY_CANCELLED');
END;

CREATE TRIGGER restore_cancelled_sale AFTER UPDATE OF status ON sales
WHEN OLD.status = 'completed' AND NEW.status = 'cancelled'
BEGIN
  INSERT INTO stock_movements(id, product_id, delta, reason, kind, sale_id, actor)
    SELECT lower(hex(randomblob(16))), product_id, quantity, NEW.cancellation_reason,
      'cancellation', NEW.id, NEW.cancelled_by FROM sale_items WHERE sale_id = NEW.id;
END;
