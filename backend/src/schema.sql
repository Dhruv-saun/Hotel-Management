-- Idempotent schema. Table names follow data-models.docx; "Table" is named
-- restaurant_tables because TABLE is an SQL keyword.
CREATE TABLE IF NOT EXISTS staff (
  id        SERIAL PRIMARY KEY,
  name      TEXT NOT NULL,
  role      TEXT NOT NULL CHECK (role IN ('chef','waiter','admin')),
  on_duty   BOOLEAN NOT NULL DEFAULT TRUE,
  pin_hash  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS station_assignments (
  id       SERIAL PRIMARY KEY,
  chef_id  INT NOT NULL REFERENCES staff(id),
  station  TEXT NOT NULL,
  UNIQUE (chef_id, station)
);

CREATE TABLE IF NOT EXISTS restaurant_tables (
  id       SERIAL PRIMARY KEY,
  label    TEXT NOT NULL UNIQUE,
  qr_link  TEXT NOT NULL,
  status   TEXT NOT NULL DEFAULT 'free' CHECK (status IN ('free','seated','closed'))
);

CREATE TABLE IF NOT EXISTS table_sessions (
  id                 SERIAL PRIMARY KEY,
  table_id           INT NOT NULL REFERENCES restaurant_tables(id),
  code               TEXT NOT NULL,
  start_time         TIMESTAMPTZ NOT NULL DEFAULT now(),
  close_time         TIMESTAMPTZ,
  seating_waiter_id  INT REFERENCES staff(id)
);
-- A table can have at most one open session, so items and bills can never
-- be attached to two seatings at once.
CREATE UNIQUE INDEX IF NOT EXISTS one_open_session_per_table
  ON table_sessions (table_id) WHERE close_time IS NULL;

CREATE TABLE IF NOT EXISTS menu_items (
  id              SERIAL PRIMARY KEY,
  name            TEXT NOT NULL,
  description     TEXT NOT NULL DEFAULT '',
  price           NUMERIC(10,2) NOT NULL CHECK (price >= 0),
  category        TEXT NOT NULL,
  station         TEXT NOT NULL,
  stock_quantity  INT NOT NULL DEFAULT 100,
  blocked         BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS orders (
  id                SERIAL PRIMARY KEY,
  session_id        INT NOT NULL REFERENCES table_sessions(id),
  time_quote        INT NOT NULL,
  status            TEXT NOT NULL DEFAULT 'queued'
                    CHECK (status IN ('queued','cooking','ready','served','cancelled')),
  assigned_chef_id  INT NOT NULL REFERENCES staff(id),
  station_group     TEXT NOT NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS order_items (
  id            SERIAL PRIMARY KEY,
  order_id      INT NOT NULL REFERENCES orders(id),
  menu_item_id  INT NOT NULL REFERENCES menu_items(id),
  quantity      INT NOT NULL CHECK (quantity >= 1),
  unit_price    NUMERIC(10,2) NOT NULL,  -- price snapshot taken at order time
  special_note  TEXT,
  locked        BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS bills (
  id              SERIAL PRIMARY KEY,
  session_id      INT NOT NULL UNIQUE REFERENCES table_sessions(id),
  total           NUMERIC(10,2) NOT NULL,
  payment_mode    TEXT NOT NULL CHECK (payment_mode IN ('cash','card','upi')),
  payment_status  TEXT NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('pending','paid'))
);

CREATE TABLE IF NOT EXISTS payment_records (
  id       SERIAL PRIMARY KEY,
  bill_id  INT NOT NULL REFERENCES bills(id),
  amount   NUMERIC(10,2) NOT NULL,
  mode     TEXT NOT NULL,
  paid_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
