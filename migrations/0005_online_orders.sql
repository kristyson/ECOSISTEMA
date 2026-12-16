CREATE TABLE online_orders (
 id TEXT PRIMARY KEY, token_hash TEXT NOT NULL, request_hash TEXT NOT NULL,
 customer_name TEXT NOT NULL, email TEXT NOT NULL, items_json TEXT NOT NULL,
 total_cents INTEGER NOT NULL CHECK(total_cents>0),
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN('pending','paid','expired','review')),
 mode TEXT NOT NULL CHECK(mode IN('test','live')), preference_id TEXT, checkout_url TEXT,
 payment_id TEXT, payment_status TEXT, fulfillment TEXT NOT NULL DEFAULT 'awaiting' CHECK(fulfillment IN('awaiting','collected')),
 expires_at TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT(strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE online_stock (
 order_id TEXT NOT NULL REFERENCES online_orders(id), product_id TEXT NOT NULL REFERENCES products(id),
 quantity INTEGER NOT NULL CHECK(quantity>0), unit_price_cents INTEGER NOT NULL, unit_cost_cents INTEGER NOT NULL,
 released INTEGER NOT NULL DEFAULT 0 CHECK(released IN(0,1)), PRIMARY KEY(order_id,product_id)
);
CREATE TRIGGER reserve_online BEFORE INSERT ON online_stock BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM products WHERE id=NEW.product_id AND active=1 AND stock>=NEW.quantity AND price_cents=NEW.unit_price_cents AND cost_cents=NEW.unit_cost_cents) THEN RAISE(ABORT,'ONLINE_STOCK_CHANGED') END;
END;
CREATE TRIGGER deduct_online AFTER INSERT ON online_stock BEGIN
 UPDATE products SET stock=stock-NEW.quantity WHERE id=NEW.product_id;
END;
CREATE TRIGGER release_online AFTER UPDATE OF released ON online_stock WHEN OLD.released=0 AND NEW.released=1 BEGIN
 UPDATE products SET stock=stock+NEW.quantity WHERE id=NEW.product_id;
END;
CREATE TRIGGER expire_online AFTER UPDATE OF status ON online_orders WHEN OLD.status='pending' AND NEW.status='expired' BEGIN
 UPDATE online_stock SET released=1 WHERE order_id=NEW.id;
END;
CREATE TABLE online_payments (
 id TEXT PRIMARY KEY,order_id TEXT NOT NULL REFERENCES online_orders(id),status TEXT NOT NULL,
 amount_cents INTEGER NOT NULL,updated_at TEXT NOT NULL
);
CREATE INDEX online_expiry ON online_orders(status,expires_at);
CREATE TABLE online_payment_events (
 payment_id TEXT NOT NULL, order_id TEXT NOT NULL REFERENCES online_orders(id),
 status TEXT NOT NULL, amount_cents INTEGER NOT NULL, provider_updated_at TEXT NOT NULL,
 received_at TEXT NOT NULL DEFAULT(strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 PRIMARY KEY(payment_id,status,provider_updated_at)
);
