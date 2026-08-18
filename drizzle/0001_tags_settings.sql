-- Product / living tags, deal+txn tag FKs, and key-value settings (opening cash).
CREATE TYPE tag_kind AS ENUM ('product', 'living');

CREATE TABLE tags (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind       tag_kind NOT NULL,
  name       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT tags_name_len_chk CHECK (char_length(btrim(name)) >= 1 AND char_length(name) <= 40)
);

CREATE UNIQUE INDEX tags_kind_name_uidx ON tags (kind, lower(btrim(name)));

ALTER TABLE deals
  ADD COLUMN product_tag_id uuid REFERENCES tags(id) ON DELETE SET NULL;
CREATE INDEX deals_product_tag_idx ON deals (product_tag_id);

ALTER TABLE txns
  ADD COLUMN tag_id uuid REFERENCES tags(id) ON DELETE SET NULL;
CREATE INDEX txns_tag_idx ON txns (tag_id);

CREATE TABLE settings (
  key   text PRIMARY KEY,
  value text NOT NULL
);
