-- Hotel Table Manager: PostgreSQL 16 schema (idempotent)

CREATE TABLE IF NOT EXISTS restaurant_tables (
  id SERIAL PRIMARY KEY,
  label TEXT NOT NULL UNIQUE,
  qr_link TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'free' CHECK (status IN ('free', 'seated', 'closed'))
);

CREATE TABLE IF NOT EXISTS staff (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('chef', 'waiter', 'helper', 'admin')),
  on_duty BOOLEAN NOT NULL DEFAULT TRUE,
  pin_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS stations (
  name TEXT PRIMARY KEY,
  label TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS station_assignments (
  id SERIAL PRIMARY KEY,
  chef_id INT NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  station TEXT NOT NULL REFERENCES stations(name) ON DELETE CASCADE,
  UNIQUE (chef_id, station)
);

CREATE TABLE IF NOT EXISTS table_sessions (
  id SERIAL PRIMARY KEY,
  table_id INT NOT NULL REFERENCES restaurant_tables(id) ON DELETE RESTRICT,
  code TEXT NOT NULL,
  start_time TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  close_time TIMESTAMPTZ,
  seating_waiter_id INT REFERENCES staff(id) ON DELETE SET NULL
);

-- Rule: at most one open session per table at any time
CREATE UNIQUE INDEX IF NOT EXISTS uniq_open_session_per_table
  ON table_sessions (table_id)
  WHERE close_time IS NULL;

CREATE TABLE IF NOT EXISTS menu_items (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  price NUMERIC(10, 2) NOT NULL CHECK (price >= 0),
  category TEXT NOT NULL DEFAULT 'mains',
  station TEXT NOT NULL DEFAULT 'general' REFERENCES stations(name) ON UPDATE CASCADE,
  stock_quantity INT NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
  blocked BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS orders (
  id SERIAL PRIMARY KEY,
  session_id INT NOT NULL REFERENCES table_sessions(id) ON DELETE RESTRICT,
  time_quote INT NOT NULL CHECK (time_quote > 0),
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'cooking', 'ready', 'served', 'cancelled', 'rejected')),
  assigned_chef_id INT NOT NULL REFERENCES staff(id) ON DELETE RESTRICT,
  station_group TEXT NOT NULL DEFAULT 'general' REFERENCES stations(name) ON UPDATE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ,
  ready_at TIMESTAMPTZ,
  handed_off_at TIMESTAMPTZ,
  handed_off_by_id INT REFERENCES staff(id) ON DELETE SET NULL,
  served_at TIMESTAMPTZ,
  reject_reason TEXT
);

CREATE INDEX IF NOT EXISTS idx_orders_session ON orders (session_id);
CREATE INDEX IF NOT EXISTS idx_orders_chef_status ON orders (assigned_chef_id, status, created_at);

CREATE TABLE IF NOT EXISTS order_items (
  id SERIAL PRIMARY KEY,
  order_id INT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  menu_item_id INT NOT NULL REFERENCES menu_items(id) ON DELETE RESTRICT,
  quantity INT NOT NULL CHECK (quantity >= 1),
  unit_price NUMERIC(10, 2) NOT NULL CHECK (unit_price >= 0),
  special_note TEXT,
  locked BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items (order_id);

CREATE TABLE IF NOT EXISTS bills (
  id SERIAL PRIMARY KEY,
  session_id INT NOT NULL UNIQUE REFERENCES table_sessions(id) ON DELETE RESTRICT,
  total NUMERIC(10, 2) NOT NULL CHECK (total >= 0),
  payment_mode TEXT NOT NULL CHECK (payment_mode IN ('cash', 'card', 'upi')),
  payment_status TEXT NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('pending', 'paid')),
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  paid_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS waiter_calls (
  id SERIAL PRIMARY KEY,
  session_id INT NOT NULL REFERENCES table_sessions(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'accepted')),
  accepted_by_id INT REFERENCES staff(id) ON DELETE SET NULL,
  accepted_at TIMESTAMPTZ,
  escalated BOOLEAN NOT NULL DEFAULT FALSE,
  escalated_at TIMESTAMPTZ
);

-- ASSUMPTION: one open waiter call per session at a time to throttle repeat calls
CREATE UNIQUE INDEX IF NOT EXISTS uniq_open_call_per_session
  ON waiter_calls (session_id)
  WHERE status = 'open';

CREATE TABLE IF NOT EXISTS empty_items_reports (
  id SERIAL PRIMARY KEY,
  reported_by_id INT NOT NULL REFERENCES staff(id) ON DELETE SET NULL,
  menu_item_id INT NOT NULL REFERENCES menu_items(id) ON DELETE CASCADE,
  note TEXT NOT NULL DEFAULT '',
  reported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  acknowledged BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS payment_records (
  id SERIAL PRIMARY KEY,
  bill_id INT NOT NULL REFERENCES bills(id) ON DELETE RESTRICT,
  amount NUMERIC(10, 2) NOT NULL CHECK (amount >= 0),
  mode TEXT NOT NULL CHECK (mode IN ('cash', 'card', 'upi')),
  provider TEXT NOT NULL DEFAULT 'simulated',
  reference TEXT,
  simulated BOOLEAN NOT NULL DEFAULT TRUE,
  collected_by_id INT REFERENCES staff(id) ON DELETE SET NULL,
  paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Ensure existing databases gain collected_by_id without data loss
ALTER TABLE payment_records
  ADD COLUMN IF NOT EXISTS collected_by_id INT REFERENCES staff(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_payment_records_bill ON payment_records (bill_id);

-- Kitchen helper task requests sent by chefs (e.g. "Chop onions", "Make dough ready")
CREATE TABLE IF NOT EXISTS helper_requests (
  id SERIAL PRIMARY KEY,
  requested_by_id INT NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'accepted', 'done')),
  accepted_by_id INT REFERENCES staff(id) ON DELETE SET NULL,
  accepted_at TIMESTAMPTZ,
  done_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_helper_requests_status ON helper_requests (status, created_at);
