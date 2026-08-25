-- Recurring monthly expense schedules. A schedule is planned, not a posted cash transaction.
CREATE TABLE fixed_expenses (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label      text NOT NULL,
  amount     integer NOT NULL,
  due_day    integer NOT NULL,
  account    account_kind NOT NULL,
  start_ym   char(7) NOT NULL,
  active     boolean NOT NULL DEFAULT true,
  notes      text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT fixed_expenses_label_len_chk
    CHECK (char_length(btrim(label)) >= 1 AND char_length(label) <= 80),
  CONSTRAINT fixed_expenses_amount_chk CHECK (amount > 0),
  CONSTRAINT fixed_expenses_due_day_chk CHECK (due_day >= 1 AND due_day <= 28),
  CONSTRAINT fixed_expenses_start_ym_chk CHECK (start_ym ~ '^\d{4}-\d{2}$')
);

CREATE INDEX fixed_expenses_active_due_idx ON fixed_expenses (active, due_day);
