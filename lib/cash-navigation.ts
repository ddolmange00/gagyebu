export const CASH_LEDGER_ANCHOR = "cash-ledger";
export const LIVING_BUDGET_ANCHOR = "living-budget";

export function cashTxnAnchor(id: string): string {
  return `txn-${id}`;
}

export function cashLocation(opts: {
  ym?: string;
  ledger?: "personal" | "business";
  account?: string;
  category?: string;
  edit?: string;
  anchor?: string;
}): string {
  const params = new URLSearchParams();
  if (opts.ym) params.set("ym", opts.ym);
  if (opts.ledger) params.set("ledger", opts.ledger);
  if (opts.account) params.set("account", opts.account);
  if (opts.category) params.set("category", opts.category);
  if (opts.edit) params.set("edit", opts.edit);
  const query = params.toString();
  const hash = opts.anchor ? `#${encodeURIComponent(opts.anchor)}` : "";
  return `/cash${query ? `?${query}` : ""}${hash}`;
}
