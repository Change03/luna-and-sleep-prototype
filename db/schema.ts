import { sqliteTable, text, integer, uniqueIndex, index, check } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

export const users = sqliteTable('users', {
  id: text('id').primaryKey(), email: text('email').notNull().unique(), name: text('name').notNull(),
  forcePasswordChange: integer('force_password_change').notNull().default(0),
  emailVerifiedAt: integer('email_verified_at'), authMethod: text('auth_method').notNull().default('email'),
  passwordHash: text('password_hash').notNull(), role: text('role').notNull().default('customer'),
  createdAt: integer('created_at').notNull(), termsAcceptedAt: integer('terms_accepted_at').notNull(),
}, t => [check('user_role', sql`${t.role} in ('customer','admin')`)]);
export const sessions = sqliteTable('sessions', {
  tokenHash: text('token_hash').primaryKey(), userId: text('user_id').notNull().references(() => users.id),
  expiresAt: integer('expires_at').notNull(), createdAt: integer('created_at').notNull(),
}, t => [index('session_user').on(t.userId)]);
export const rateLimits = sqliteTable('rate_limits', {
  key: text('key').primaryKey(), count: integer('count').notNull(), resetAt: integer('reset_at').notNull(),
});
export const emailChallenges = sqliteTable('email_challenges', {
  id: text('id').primaryKey(), email: text('email').notNull().unique(), codeHash: text('code_hash').notNull(),
  attempts: integer('attempts').notNull().default(0), expiresAt: integer('expires_at').notNull(), sentAt: integer('sent_at').notNull(),
}, t => [index('email_challenge_expiry').on(t.expiresAt)]);
export const emailVerifications = sqliteTable('email_verifications', {
  tokenHash: text('token_hash').primaryKey(), email: text('email').notNull(), expiresAt: integer('expires_at').notNull(), createdAt: integer('created_at').notNull(),
}, t => [index('email_verification_expiry').on(t.expiresAt)]);
export const socialIdentities = sqliteTable('social_identities', {
  provider: text('provider').notNull(), subject: text('subject').notNull(), userId: text('user_id').notNull().unique().references(() => users.id), providerEmail: text('provider_email').notNull(),
}, t => [uniqueIndex('social_provider_subject').on(t.provider,t.subject)]);
export const socialSessions = sqliteTable('social_sessions', {
  tokenHash: text('token_hash').primaryKey(), kind: text('kind').notNull(), provider: text('provider').notNull(), browserHash: text('browser_hash').notNull(),
  payload: text('payload').notNull(), expiresAt: integer('expires_at').notNull(), createdAt: integer('created_at').notNull(),
}, t => [index('social_session_expiry').on(t.expiresAt)]);
export const products = sqliteTable('products', {
  id: text('id').primaryKey(), data: text('data').notNull(), status: text('status').notNull().default('active'),
  createdAt: integer('created_at').notNull(), updatedAt: integer('updated_at').notNull(),
}, t => [check('product_status', sql`${t.status} in ('active','draft')`)]);
export const variants = sqliteTable('variants', {
  id: text('id').primaryKey(), productId: text('product_id').notNull().references(() => products.id),
  name: text('name').notNull(), image: text('image'), price: integer('price'), stock: integer('stock').notNull().default(0),
  active: integer('active').notNull().default(1), sortOrder: integer('sort_order').notNull().default(0),
}, t => [check('stock_nonnegative', sql`${t.stock} >= 0`), check('price_positive', sql`${t.price} is null or ${t.price} > 0`), index('variant_product').on(t.productId)]);
export const carts = sqliteTable('carts', {
  userId: text('user_id').primaryKey().references(() => users.id), items: text('items').notNull(), updatedAt: integer('updated_at').notNull(),
});
export const orders = sqliteTable('orders', {
  id: text('id').primaryKey(), number: text('number').notNull().unique(), userId: text('user_id').notNull().references(() => users.id),
  idempotencyKey: text('idempotency_key').notNull(), requestHash: text('request_hash').notNull(),
  status: text('status').notNull(), paymentMode: text('payment_mode').notNull().default('test'),
  subtotal: integer('subtotal').notNull(), shippingFee: integer('shipping_fee').notNull(), total: integer('total').notNull(),
  shipping: text('shipping').notNull(), carrier: text('carrier').notNull().default(''), trackingNumber: text('tracking_number').notNull().default(''),
  cancelToken: text('cancel_token'), createdAt: integer('created_at').notNull(), updatedAt: integer('updated_at').notNull(),
}, t => [uniqueIndex('order_idempotency').on(t.userId, t.idempotencyKey), index('orders_user').on(t.userId, t.createdAt), check('order_status', sql`${t.status} in ('test_paid','awaiting_payment','paid','payment_review','payment_failed','cancellation_pending','shipped','delivered','cancelled')`), check('payment_mode_allowed', sql`${t.paymentMode} in ('test','toss_test','live')`)]);
export const orderItems = sqliteTable('order_items', {
  id: text('id').primaryKey(), orderId: text('order_id').notNull().references(() => orders.id),
  productId: text('product_id').notNull().references(() => products.id), variantId: text('variant_id').notNull().references(() => variants.id),
  name: text('name').notNull(), variantName: text('variant_name').notNull(), image: text('image').notNull(),
  quantity: integer('quantity').notNull(), unitPrice: integer('unit_price').notNull(),
}, t => [index('items_order').on(t.orderId), check('item_quantity_positive', sql`${t.quantity} > 0`)]);
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(), value: text('value').notNull(), revision: integer('revision').notNull().default(1),
});
export const audit = sqliteTable('audit', {
  id: text('id').primaryKey(), actorId: text('actor_id').notNull().references(() => users.id),
  action: text('action').notNull(), target: text('target').notNull(), createdAt: integer('created_at').notNull(),
});
export const inquiries = sqliteTable('inquiries', {
  id: text('id').primaryKey(), userId: text('user_id').notNull().references(() => users.id),
  subject: text('subject').notNull(), message: text('message').notNull(), status: text('status').notNull().default('open'),
  reply: text('reply').notNull().default(''), createdAt: integer('created_at').notNull(), updatedAt: integer('updated_at').notNull(),
}, t => [index('inquiry_user').on(t.userId)]);

export const paymentRecords = sqliteTable('payment_records', {
  orderId: text('order_id').primaryKey().references(() => orders.id),
  providerOrderId: text('provider_order_id').notNull().unique(), paymentKey: text('payment_key').unique(),
  mode: text('mode').notNull(), status: text('status').notNull().default('ready'),
  expiresAt: integer('expires_at').notNull(), createdAt: integer('created_at').notNull(), updatedAt: integer('updated_at').notNull(), attemptedAt: integer('attempted_at').notNull().default(0),
  lastErrorCode: text('last_error_code').notNull().default(''), receiptUrl: text('receipt_url').notNull().default(''),
  refundReason: text('refund_reason').notNull().default(''), operationToken: text('operation_token'),
  stockReleased: integer('stock_released').notNull().default(0), cartApplied: integer('cart_applied').notNull().default(0),
}, t => [index('payments_status').on(t.status, t.expiresAt), check('provider_payment_mode', sql`${t.mode} in ('toss_test','live')`), check('payment_state', sql`${t.status} in ('ready','confirming','expiring','paid','cancelling','cancelled','expired','failed','review')`)]);
