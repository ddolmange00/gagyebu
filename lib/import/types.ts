export type Account = "toss_check" | "cash" | "other_card" | "transfer";

export type NormalizedRow = {
  external_id: string;
  booked_at: string;
  amount: number;
  account: Account;
  memo: string;
};

export type ParsedImportRow = Omit<NormalizedRow, "amount"> & {
  raw_amount: string;
  raw: Record<string, string>;
};

export interface ImportAdapter {
  readonly id: "csv-generic" | "xlsx-generic" | "codef-card";
  parse(input: { filename: string; bytes: Uint8Array }): Promise<ParsedImportRow[]>;
}

export type ColumnMapping = {
  date_column?: string;
  amount_column?: string;
  memo_column?: string;
  id_column?: string;
  account: Account;
  expense_is_negative: boolean;
};

export type ImportTable = {
  headers: string[];
  rows: string[][];
};

const DATE_HEADERS = /^(date|booked_at|booked|날짜|일자|거래일|거래일자|승인일|이용일)$/i;
const AMOUNT_HEADERS = /^(amount|raw_amount|금액|거래금액|이용금액|출금|입출금)$/i;
const MEMO_HEADERS = /^(memo|적요|내용|가맹점|메모|설명|summary|비고)$/i;
const ID_HEADERS = /^(id|external_id|txn_id|거래id|거래번호|승인번호)$/i;
const ACCOUNT_HEADERS = /^(account|계정|계좌)$/i;
const YMD_RE = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})(?:[T\s].*)?$/;

export function decodeUtf8(bytes: Uint8Array): string {
  const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

export function lookupHeader(headers: string[], name: string): string | undefined {
  if (headers.includes(name)) return name;
  const lower = name.toLowerCase();
  return headers.find((h) => h.toLowerCase() === lower);
}

export function pickRaw(raw: Record<string, string>, name: string | undefined): string | undefined {
  if (!name) return undefined;
  if (Object.prototype.hasOwnProperty.call(raw, name)) return raw[name];
  const lower = name.toLowerCase();
  const key = Object.keys(raw).find((k) => k.toLowerCase() === lower);
  return key !== undefined ? raw[key] : undefined;
}

export function detectColumns(headers: string[]): {
  date?: string;
  amount?: string;
  memo?: string;
  id?: string;
  account?: string;
} {
  const find = (re: RegExp) => headers.find((h) => re.test(h.trim()));
  return {
    date: find(DATE_HEADERS),
    amount: find(AMOUNT_HEADERS),
    memo: find(MEMO_HEADERS),
    id: find(ID_HEADERS),
    account: find(ACCOUNT_HEADERS),
  };
}

function isValidYmd(ymd: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return false;
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function parseBookedAt(raw: string): string | null {
  const t = raw.trim();
  if (!t) return null;
  const iso = t.match(YMD_RE);
  if (iso) {
    const ymd = `${iso[1]}-${iso[2]!.padStart(2, "0")}-${iso[3]!.padStart(2, "0")}`;
    return isValidYmd(ymd) ? ymd : null;
  }
  if (/^\d{8}$/.test(t)) {
    const ymd = `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}`;
    return isValidYmd(ymd) ? ymd : null;
  }
  if (/^\d+(\.\d+)?$/.test(t)) {
    const n = Number(t);
    // Excel serial dates; parser still does not flip amount signs.
    if (Number.isFinite(n) && n >= 20000 && n <= 80000) {
      // Floor the fraction so ≥12:00 stays on the same calendar day.
      const utc = Date.UTC(1899, 11, 30) + Math.floor(n) * 86_400_000;
      const d = new Date(utc);
      const ymd = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
      return isValidYmd(ymd) ? ymd : null;
    }
  }
  return null;
}

/** Parse a won integer from a cell. Never flips the sign. */
export function parseRawWon(raw: string): number | null {
  const t = raw.trim().replace(/[,\s₩￦원]/g, "");
  if (!t) return null;
  if (/^-?\d+$/.test(t)) {
    const n = Number(t);
    return Number.isSafeInteger(n) ? n : null;
  }
  if (/^-?\d+\.0+$/.test(t)) {
    const n = Number(t.slice(0, t.indexOf(".")));
    return Number.isSafeInteger(n) ? n : null;
  }
  return null;
}

export function applyExpenseSign(rawAmount: number, expenseIsNegative: boolean): number {
  if (expenseIsNegative && rawAmount > 0) return -rawAmount;
  return rawAmount;
}

export function parseCsvText(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let i = 0;
  let inQuotes = false;
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  while (i < src.length) {
    const c = src[i]!;
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      field += c;
      i += 1;
      continue;
    }
    if (c === '"') {
      inQuotes = true;
      i += 1;
      continue;
    }
    if (c === ",") {
      row.push(field);
      field = "";
      i += 1;
      continue;
    }
    if (c === "\r") {
      i += 1;
      continue;
    }
    if (c === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      i += 1;
      continue;
    }
    field += c;
    i += 1;
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
}

export function csvHeaders(text: string): string[] {
  return (parseCsvText(text)[0] ?? []).map((h) => h.trim());
}

export function tableToParsedRows(
  adapterId: "csv-generic" | "xlsx-generic",
  table: ImportTable,
): ParsedImportRow[] {
  const headers = table.headers.map((h) => h.trim());
  const detected = detectColumns(headers);
  const dateCol = detected.date;
  const amountCol = detected.amount;
  const memoCol = detected.memo;
  const idCol = detected.id;
  const counts = new Map<string, number>();
  const out: ParsedImportRow[] = [];

  for (const cells of table.rows) {
    const raw: Record<string, string> = {};
    let empty = true;
    for (let i = 0; i < headers.length; i++) {
      const key = headers[i]!;
      if (!key) continue;
      const value = (cells[i] ?? "").trim();
      raw[key] = value;
      if (value) empty = false;
    }
    if (empty) continue;

    const rawDate = dateCol ? (raw[dateCol] ?? "") : (cells[0] ?? "");
    const raw_amount = amountCol ? (raw[amountCol] ?? "") : (cells[1] ?? "");
    if (!rawDate.trim() && !raw_amount.trim()) continue;

    const booked_at = parseBookedAt(rawDate) ?? rawDate.trim();
    const memo = memoCol ? (raw[memoCol] ?? "") : "";
    const stable = idCol ? (raw[idCol] ?? "").trim() : "";
    const occKey = `${booked_at}:${raw_amount}`;
    const n = (counts.get(occKey) ?? 0) + 1;
    counts.set(occKey, n);
    const external_id = stable
      ? `${adapterId}:${stable}`
      : `${adapterId}:${booked_at}:${raw_amount}:${n}`;

    out.push({
      external_id,
      booked_at,
      account: "toss_check",
      memo,
      raw_amount,
      raw,
    });
  }
  return out;
}
