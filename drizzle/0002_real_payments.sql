PRAGMA defer_foreign_keys = ON;
--> statement-breakpoint
CREATE TABLE __new_orders (
  id text PRIMARY KEY NOT NULL,
  number text NOT NULL,
  user_id text NOT NULL REFERENCES users(id),
  idempotency_key text NOT NULL,
  request_hash text NOT NULL,
  status text NOT NULL CHECK(status IN ('test_paid','awaiting_payment','paid','payment_review','payment_failed','cancellation_pending','shipped','delivered','cancelled')),
  payment_mode text DEFAULT 'test' NOT NULL CHECK(payment_mode IN ('test','toss_test','live')),
  subtotal integer NOT NULL,
  shipping_fee integer NOT NULL,
  total integer NOT NULL,
  shipping text NOT NULL,
  carrier text DEFAULT '' NOT NULL,
  tracking_number text DEFAULT '' NOT NULL,
  cancel_token text,
  created_at integer NOT NULL,
  updated_at integer NOT NULL
);
--> statement-breakpoint
INSERT INTO __new_orders SELECT * FROM orders;
--> statement-breakpoint
CREATE TABLE __payment_migration_items AS SELECT * FROM order_items;
--> statement-breakpoint
DROP TABLE order_items;
--> statement-breakpoint
DROP TABLE orders;
--> statement-breakpoint
ALTER TABLE __new_orders RENAME TO orders;
--> statement-breakpoint
CREATE UNIQUE INDEX orders_number_unique ON orders(number);
--> statement-breakpoint
CREATE UNIQUE INDEX order_idempotency ON orders(user_id,idempotency_key);
--> statement-breakpoint
CREATE INDEX orders_user ON orders(user_id,created_at);
--> statement-breakpoint
CREATE TABLE order_items (
  id text PRIMARY KEY NOT NULL,
  order_id text NOT NULL REFERENCES orders(id),
  product_id text NOT NULL REFERENCES products(id),
  variant_id text NOT NULL REFERENCES variants(id),
  name text NOT NULL,
  variant_name text NOT NULL,
  image text NOT NULL,
  quantity integer NOT NULL CHECK(quantity>0),
  unit_price integer NOT NULL
);
--> statement-breakpoint
INSERT INTO order_items SELECT * FROM __payment_migration_items;
--> statement-breakpoint
DROP TABLE __payment_migration_items;
--> statement-breakpoint
CREATE INDEX items_order ON order_items(order_id);
--> statement-breakpoint
CREATE TABLE payment_records (
  order_id text PRIMARY KEY NOT NULL REFERENCES orders(id),
  provider_order_id text NOT NULL,
  payment_key text,
  mode text NOT NULL CHECK(mode IN ('toss_test','live')),
  status text DEFAULT 'ready' NOT NULL CHECK(status IN ('ready','confirming','expiring','paid','cancelling','cancelled','expired','failed','review')),
  expires_at integer NOT NULL,
  created_at integer NOT NULL,
  updated_at integer NOT NULL,
  attempted_at integer DEFAULT 0 NOT NULL,
  last_error_code text DEFAULT '' NOT NULL,
  receipt_url text DEFAULT '' NOT NULL,
  refund_reason text DEFAULT '' NOT NULL,
  operation_token text,
  stock_released integer DEFAULT 0 NOT NULL,
  cart_applied integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX payment_records_provider_order_id_unique ON payment_records(provider_order_id);
--> statement-breakpoint
CREATE UNIQUE INDEX payment_records_payment_key_unique ON payment_records(payment_key);
--> statement-breakpoint
CREATE INDEX payments_status ON payment_records(status,expires_at);
