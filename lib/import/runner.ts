import { randomUUID } from "node:crypto";
import { getDb } from "@/lib/db/client";
import { importBatches, txns } from "@/lib/db/schema";
import {
  isAccount,
  PostingError,
  type Account,
  type LedgerDb,
  type PostingOpts,
} from "@/lib/posting";
import { csvGeneric } from "./csv-generic";
import {
  applyExpenseSign,
  parseBookedAt,
  parseRawWon,
  pickRaw,
  type ColumnMapping,
  type ImportAdapter,
  type NormalizedRow,
  type ParsedImportRow,
} from "./types";
import { xlsxGeneric } from "./xlsx-generic";

const ADAPTERS: Record<Exclude<ImportAdapter["id"], "codef-card">, ImportAdapter> = {
  "csv-generic": csvGeneric,
  "xlsx-generic": xlsxGeneric,
};

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_ROWS = 5_000;

export type ImportBatchInput = {
  adapter: string;
  filename: string;
  bytes: Uint8Array;
  mapping: ColumnMapping;
};

export type ImportBatchResult = {
  batch: {
    id: string;
    adapter: string;
    filename: string;
    row_count: number;
    created_at: string;
  };
  inbox_count: number;
  parsed: number;
  inserted: number;
  dupes: number;
};

function resolveDb(opts?: PostingOpts): LedgerDb {
  return (opts?.db ?? getDb()) as LedgerDb;
}

export function resolveAdapter(id: string): ImportAdapter {
  if (id === "codef-card") {
    throw new PostingError("CODEF 어댑터는 v1에서 사용할 수 없습니다.", 400);
  }
  const adapter = ADAPTERS[id as keyof typeof ADAPTERS];
  if (!adapter) {
    throw new PostingError("알 수 없는 어댑터입니다.", 400);
  }
  return adapter;
}

function basename(filename: string): string {
  const trimmed = filename.replace(/\\/g, "/");
  const parts = trimmed.split("/");
  return parts[parts.length - 1] || "upload";
}

function rebuildExternalId(
  adapterId: ImportAdapter["id"],
  bookedAt: string,
  rawAmount: string,
  stableId: string,
  counts: Map<string, number>,
): string {
  if (stableId) return `${adapterId}:${stableId}`;
  const key = `${bookedAt}:${rawAmount}`;
  const n = (counts.get(key) ?? 0) + 1;
  counts.set(key, n);
  return `${adapterId}:${bookedAt}:${rawAmount}:${n}`;
}

export function mappedRows(
  adapterId: ImportAdapter["id"],
  parsed: ParsedImportRow[],
  mapping: ColumnMapping,
): NormalizedRow[] {
  if (!isAccount(mapping.account)) {
    throw new PostingError("계정이 올바르지 않습니다.", 400);
  }
  const counts = new Map<string, number>();
  const out: NormalizedRow[] = [];

  parsed.forEach((row, idx) => {
    const line = idx + 2;
    const rawDate = mapping.date_column
      ? pickRaw(row.raw, mapping.date_column)
      : row.booked_at;
    if (mapping.date_column && rawDate === undefined) {
      throw new PostingError(`날짜 컬럼 '${mapping.date_column}'을 찾을 수 없습니다.`, 400);
    }
    const booked_at = parseBookedAt(String(rawDate ?? ""));
    if (!booked_at) {
      throw new PostingError(`${line}행 날짜가 올바르지 않습니다.`, 400);
    }

    const rawAmountCell = mapping.amount_column
      ? pickRaw(row.raw, mapping.amount_column)
      : row.raw_amount;
    if (mapping.amount_column && rawAmountCell === undefined) {
      throw new PostingError(`금액 컬럼 '${mapping.amount_column}'을 찾을 수 없습니다.`, 400);
    }
    const raw_amount = String(rawAmountCell ?? "").trim();
    const parsedWon = parseRawWon(raw_amount);
    if (parsedWon === null) {
      throw new PostingError(`${line}행 금액이 올바르지 않습니다.`, 400);
    }
    const amount = applyExpenseSign(parsedWon, mapping.expense_is_negative);
    if (amount === 0) {
      throw new PostingError(`${line}행 금액은 0원일 수 없습니다.`, 400);
    }

    const memoCell = mapping.memo_column
      ? pickRaw(row.raw, mapping.memo_column)
      : row.memo;
    if (mapping.memo_column && memoCell === undefined) {
      throw new PostingError(`메모 컬럼 '${mapping.memo_column}'을 찾을 수 없습니다.`, 400);
    }

    const stable = mapping.id_column ? (pickRaw(row.raw, mapping.id_column) ?? "").trim() : "";
    if (mapping.id_column && pickRaw(row.raw, mapping.id_column) === undefined) {
      throw new PostingError(`거래 ID 컬럼 '${mapping.id_column}'을 찾을 수 없습니다.`, 400);
    }

    out.push({
      external_id: rebuildExternalId(adapterId, booked_at, raw_amount, stable, counts),
      booked_at,
      amount,
      account: mapping.account,
      memo: String(memoCell ?? "").trim(),
    });
  });

  return out;
}

export function parseImportMapping(raw: Record<string, unknown>, fallbackAccount: Account = "toss_check"): ColumnMapping {
  const account = raw.account ?? fallbackAccount;
  if (!isAccount(account)) {
    throw new PostingError("계정이 올바르지 않습니다.", 400);
  }
  const flag = raw.expense_is_negative;
  const expense_is_negative =
    flag === undefined ||
    flag === "" ||
    flag === true ||
    flag === "1" ||
    flag === "true" ||
    flag === "on";
  const col = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
  return {
    date_column: col(raw.date_column),
    amount_column: col(raw.amount_column),
    memo_column: col(raw.memo_column),
    id_column: col(raw.id_column),
    account,
    expense_is_negative,
  };
}

export async function importBatch(
  input: ImportBatchInput,
  opts: PostingOpts = {},
): Promise<ImportBatchResult> {
  if (input.bytes.byteLength === 0) {
    throw new PostingError("파일이 비어 있습니다.", 400);
  }
  if (input.bytes.byteLength > MAX_BYTES) {
    throw new PostingError("파일이 너무 큽니다.", 400);
  }

  const adapter = resolveAdapter(input.adapter);
  const filename = basename(input.filename);
  const parsed = await adapter.parse({ filename, bytes: input.bytes });
  if (parsed.length > MAX_ROWS) {
    throw new PostingError("행이 너무 많습니다.", 400);
  }

  const rows = mappedRows(adapter.id, parsed, input.mapping);
  console.log(
    JSON.stringify({
      level: "info",
      msg: "import_parsed",
      adapter: adapter.id,
      parsed: rows.length,
      filename,
    }),
  );

  const db = resolveDb(opts);
  return db.transaction(async (tx) => {
    const batchId = randomUUID();
    const insertedBatch = await tx
      .insert(importBatches)
      .values({
        id: batchId,
        adapter: adapter.id,
        filename,
        rowCount: rows.length,
      })
      .returning();
    const batch = insertedBatch[0]!;

    let inserted = 0;
    if (rows.length > 0) {
      const written = await tx
        .insert(txns)
        .values(
          rows.map((row) => ({
            id: randomUUID(),
            bookedAt: row.booked_at,
            amount: row.amount,
            account: row.account,
            category: "unclassified" as const,
            source: "csv" as const,
            externalId: row.external_id,
            reviewStatus: "inbox" as const,
            importBatchId: batchId,
            memo: row.memo || null,
          })),
        )
        .onConflictDoNothing({ target: txns.externalId })
        .returning({ id: txns.id });
      inserted = written.length;
    }

    const dupes = rows.length - inserted;
    console.log(
      JSON.stringify({
        level: "info",
        msg: "import_upserted",
        batch_id: batchId,
        inserted,
      }),
    );
    console.log(
      JSON.stringify({
        level: "info",
        msg: "import_dupes",
        batch_id: batchId,
        dupes,
      }),
    );

    return {
      batch: {
        id: batch.id,
        adapter: batch.adapter,
        filename: batch.filename,
        row_count: batch.rowCount,
        created_at:
          batch.createdAt instanceof Date ? batch.createdAt.toISOString() : String(batch.createdAt),
      },
      inbox_count: inserted,
      parsed: rows.length,
      inserted,
      dupes,
    };
  });
}
