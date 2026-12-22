// FeastUs database schema. Safe to run on every start: everything is "if not exists".
export default `

CREATE TABLE IF NOT EXISTS events (
  id           text PRIMARY KEY,
  name         text NOT NULL,
  event_date   text NOT NULL DEFAULT '',
  venue        text NOT NULL,
  sponsor      text NOT NULL,
  expected     integer NOT NULL,
  budget       numeric(12,2) NOT NULL,
  no_show_pct  numeric(5,2) NOT NULL,
  buffer_pct   numeric(5,2) NOT NULL,
  basis        text NOT NULL CHECK (basis IN ('rsvp','expected')),
  walk_ins     integer NOT NULL DEFAULT 0,
  closed       boolean NOT NULL DEFAULT false,
  food         jsonb,
  payment_id   text,
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS rsvps (
  id          uuid PRIMARY KEY,
  event_id    text NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  name        text NOT NULL,
  diet        text NOT NULL CHECK (diet IN ('veg','nonveg')),
  status      text NOT NULL CHECK (status IN ('yes','no')),
  code        char(4) NOT NULL,
  served      boolean NOT NULL DEFAULT false,
  demo        boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_id, code)
);
CREATE INDEX IF NOT EXISTS rsvps_event ON rsvps(event_id);

-- One row per payment attempt, whatever the gateway (simulated, arc, razorpay).
CREATE TABLE IF NOT EXISTS payments (
  id                   text PRIMARY KEY,
  event_id             text NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  provider             text NOT NULL,
  status               text NOT NULL CHECK (status IN ('pending','paid','failed','expired','cancelled')),
  amount_inr           numeric(12,2) NOT NULL,
  currency             text NOT NULL,             -- what the payer actually sends: INR, USDC
  amount_units         numeric(40,0) NOT NULL,    -- in the currency's smallest unit (paise, USDC 6-dp units)
  network              text,                      -- e.g. arc-testnet
  chain_id             integer,
  pay_to               text,                      -- receiving address / merchant id
  payer                text,
  tx_hash              text UNIQUE,
  provider_order_id    text,
  provider_payment_id  text,
  from_block           bigint,
  order_snapshot       jsonb NOT NULL,            -- meals, dishes, restaurant at the time of paying
  expires_at           timestamptz,
  paid_at              timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payments_event ON payments(event_id, created_at DESC);
CREATE INDEX IF NOT EXISTS payments_pending ON payments(status) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS payment_events (
  id          bigserial PRIMARY KEY,
  payment_id  text NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
  type        text NOT NULL,
  data        jsonb,
  at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payment_events_payment ON payment_events(payment_id, id);

-- Serverless-friendly payment progress (added for hosting on Vercel).
ALTER TABLE payments ADD COLUMN IF NOT EXISTS stage text;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS note text;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS confirmations integer NOT NULL DEFAULT 0;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS sim_started_at timestamptz;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS sim_outcome text;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS scan_block bigint;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS checked_at timestamptz;

-- Small key-value store (Swiggy sign-in, and anything else that must survive serverless restarts).
CREATE TABLE IF NOT EXISTS kv (
  key         text PRIMARY KEY,
  value       jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
`;
