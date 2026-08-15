-- Hand-authored migrate artifact. schema.ts is a typed mirror only.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE source_channel AS ENUM ('coupang', 'other');
CREATE TYPE sell_channel AS ENUM ('daangn', 'other');
CREATE TYPE deal_status AS ENUM (
  'sourced', 'purchased', 'listed', 'sold', 'lost', 'cancelled'
);
CREATE TYPE payment_method AS ENUM (
  'toss_check', 'cash', 'other_card', 'transfer', 'installment'
);
CREATE TYPE account_kind AS ENUM (
  'toss_check', 'cash', 'other_card', 'transfer'
);
CREATE TYPE txn_category AS ENUM (
  'flip_buy', 'flip_sell', 'flip_extra',
  'living', 'card_bill', 'installment', 'adjust',
  'unclassified'
);
CREATE TYPE txn_source AS ENUM ('manual', 'csv', 'codef');
CREATE TYPE review_status AS ENUM ('posted', 'inbox');

CREATE TABLE deals (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title           text NOT NULL,
  source_channel  source_channel NOT NULL,
  sell_channel    sell_channel,
  status          deal_status NOT NULL DEFAULT 'purchased',
  purchased_at    date,
  sold_at         date,
  cost_amount     integer NOT NULL DEFAULT 0 CHECK (cost_amount >= 0),
  ship_in_amount  integer NOT NULL DEFAULT 0 CHECK (ship_in_amount >= 0),
  sell_price      integer NOT NULL DEFAULT 0 CHECK (sell_price >= 0),
  sell_fee        integer NOT NULL DEFAULT 0 CHECK (sell_fee >= 0),
  extra_cost      integer NOT NULL DEFAULT 0 CHECK (extra_cost >= 0),
  payment_method  payment_method,
  buy_txn_id      uuid UNIQUE,
  sell_txn_id     uuid UNIQUE,
  extra_txn_id    uuid UNIQUE,
  notes           text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'purchased' OR purchased_at IS NOT NULL),
  CHECK (status <> 'sold' OR (sold_at IS NOT NULL AND purchased_at IS NOT NULL)),
  CHECK (status <> 'lost' OR sold_at IS NOT NULL)
);

CREATE TABLE installments (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id           uuid UNIQUE REFERENCES deals(id),
  label             text NOT NULL,
  principal         integer NOT NULL CHECK (principal > 0),
  months            integer NOT NULL CHECK (months >= 2 AND months <= 36),
  start_ym          char(7) NOT NULL CHECK (start_ym ~ '^\d{4}-\d{2}$'),
  due_day           integer NOT NULL CHECK (due_day >= 1 AND due_day <= 28),
  monthly_amount    integer NOT NULL CHECK (monthly_amount > 0),
  last_amount       integer NOT NULL CHECK (last_amount > 0),
  remaining_months  integer NOT NULL CHECK (remaining_months >= 0),
  card_label        text NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  CHECK (monthly_amount * (months - 1) + last_amount = principal)
);

CREATE TABLE import_batches (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  adapter     text NOT NULL,
  filename    text NOT NULL,
  row_count   integer NOT NULL CHECK (row_count >= 0),
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE txns (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booked_at       date NOT NULL,
  amount          integer NOT NULL CHECK (amount <> 0),
  account         account_kind NOT NULL,
  category        txn_category NOT NULL,
  deal_id         uuid REFERENCES deals(id),
  installment_id  uuid REFERENCES installments(id),
  source          txn_source NOT NULL DEFAULT 'manual',
  external_id     text UNIQUE,
  review_status   review_status NOT NULL DEFAULT 'posted',
  import_batch_id uuid REFERENCES import_batches(id),
  memo            text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (review_status = 'inbox' AND category = 'unclassified')
    OR (review_status = 'posted' AND category <> 'unclassified')
  )
);

CREATE TABLE month_budgets (
  ym            char(7) PRIMARY KEY CHECK (ym ~ '^\d{4}-\d{2}$'),
  living_limit  integer NOT NULL CHECK (living_limit >= 0),
  notes         text
);

ALTER TABLE deals
  ADD CONSTRAINT deals_buy_txn_fk
    FOREIGN KEY (buy_txn_id) REFERENCES txns(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE deals
  ADD CONSTRAINT deals_sell_txn_fk
    FOREIGN KEY (sell_txn_id) REFERENCES txns(id) DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE deals
  ADD CONSTRAINT deals_extra_txn_fk
    FOREIGN KEY (extra_txn_id) REFERENCES txns(id) DEFERRABLE INITIALLY DEFERRED;

CREATE INDEX txns_booked_at_idx ON txns (booked_at);
CREATE INDEX txns_account_booked_idx ON txns (account, booked_at);
CREATE INDEX txns_category_booked_idx ON txns (category, booked_at);
CREATE INDEX txns_deal_id_idx ON txns (deal_id);
CREATE INDEX txns_inbox_idx ON txns (review_status) WHERE review_status = 'inbox';
CREATE UNIQUE INDEX txns_installment_booked_uidx
  ON txns (installment_id, booked_at)
  WHERE installment_id IS NOT NULL;
CREATE INDEX deals_status_idx ON deals (status);
CREATE INDEX deals_purchased_at_idx ON deals (purchased_at);
CREATE INDEX deals_sold_at_idx ON deals (sold_at);
