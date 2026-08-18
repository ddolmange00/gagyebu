import { NextRequest } from "next/server";
import { serializeTxn } from "@/lib/deals-view";
import { CASH_LEDGER_ANCHOR, cashLocation, cashTxnAnchor } from "@/lib/cash-navigation";
import { errorResponse, jsonOrRedirect, readJsonOrForm } from "@/lib/http";
import {
  deleteTxn,
  isUuid,
  parseTxnPatchInput,
  PostingError,
  updateTxn,
} from "@/lib/posting";

type Ctx = { params: Promise<{ id: string }> };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function wantsDelete(body: unknown, method: string): boolean {
  if (method === "DELETE") return true;
  if (!isRecord(body)) return false;
  const action = body.action ?? body._method;
  return action === "delete" || action === "DELETE";
}

function cashFallback(body: unknown, id?: string): string {
  if (isRecord(body) && typeof body.booked_at === "string" && body.booked_at.length >= 7) {
    return cashLocation({
      ym: body.booked_at.slice(0, 7),
      anchor: id ? cashTxnAnchor(id) : CASH_LEDGER_ANCHOR,
    });
  }
  return cashLocation({ anchor: id ? cashTxnAnchor(id) : CASH_LEDGER_ANCHOR });
}

async function mutate(req: NextRequest, ctx: Ctx, method: string) {
  const { id } = await ctx.params;
  let body: unknown = {};
  try {
    if (!isUuid(id)) throw new PostingError("내역을 찾을 수 없습니다.", 404);
    if (method !== "DELETE") {
      body = await readJsonOrForm(req);
    }
    if (wantsDelete(body, method)) {
      await deleteTxn(id);
      const ym = isRecord(body) && typeof body.booked_at === "string" ? body.booked_at.slice(0, 7) : undefined;
      return jsonOrRedirect(req, { ok: true }, cashLocation({ ym, anchor: CASH_LEDGER_ANCHOR }));
    }
    const patch = parseTxnPatchInput(body);
    const txn = await updateTxn(id, patch);
    return jsonOrRedirect(
      req,
      { txn: serializeTxn(txn) },
      cashLocation({ ym: txn.bookedAt.slice(0, 7), anchor: cashTxnAnchor(txn.id) }),
    );
  } catch (err) {
    return errorResponse(req, err, cashFallback(body, id), {
      command: wantsDelete(body, method) ? "deleteTxn" : "updateTxn",
      route: `/api/txns/${id}`,
    });
  }
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  return mutate(req, ctx, "PATCH");
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  return mutate(req, ctx, "DELETE");
}

export async function POST(req: NextRequest, ctx: Ctx) {
  return mutate(req, ctx, "POST");
}
