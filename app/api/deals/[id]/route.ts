import { NextRequest, NextResponse } from "next/server";
import { queryDealById, serializeDeal } from "@/lib/deals-view";
import { errorResponse, jsonOrRedirect, readJsonOrForm } from "@/lib/http";
import {
  applyDealPatch,
  deleteDeal,
  isUuid,
  parsePatchDealInput,
  PostingError,
} from "@/lib/posting";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  if (!isUuid(id)) {
    return NextResponse.json({ error: "딜을 찾을 수 없습니다." }, { status: 404 });
  }
  const found = await queryDealById(id);
  if (!found) {
    return NextResponse.json({ error: "딜을 찾을 수 없습니다." }, { status: 404 });
  }
  return NextResponse.json({
    deal: found.deal,
    txns: found.txns.map((t) => ({
      id: t.id,
      booked_at: t.bookedAt,
      amount: t.amount,
      account: t.account,
      category: t.category,
      review_status: t.reviewStatus,
      memo: t.memo,
    })),
  });
}

async function mutate(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const fallback = isUuid(id) ? `/deals/${id}` : "/deals";
  let command = "applyDealPatch";
  try {
    if (!isUuid(id)) throw new PostingError("딜을 찾을 수 없습니다.", 404);
    const body = await readJsonOrForm(req);
    if (
      typeof body === "object" &&
      body !== null &&
      !Array.isArray(body) &&
      (body as Record<string, unknown>).action === "delete"
    ) {
      command = "deleteDeal";
      await deleteDeal(id);
      return jsonOrRedirect(req, { ok: true }, "/deals");
    }
    const patch = parsePatchDealInput(body);
    command =
      patch.action === "list"
        ? "markListed"
        : patch.action === "unlist"
          ? "unlistDeal"
          : patch.action === "sell"
            ? "markSold"
            : patch.action === "lose"
              ? "markLost"
              : patch.action === "cancel"
                ? "cancelDeal"
                : "updateDealAmounts";
    const deal = await applyDealPatch(id, patch);
    const location = patch.action === "cancel" ? "/deals" : `/deals/${deal.id}`;
    return jsonOrRedirect(req, { deal: serializeDeal(deal) }, location);
  } catch (err) {
    return errorResponse(req, err, fallback, {
      command,
      route: `/api/deals/${id}`,
    });
  }
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  return mutate(req, ctx);
}

export async function POST(req: NextRequest, ctx: Ctx) {
  return mutate(req, ctx);
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const fallback = isUuid(id) ? `/deals/${id}` : "/deals";
  try {
    if (!isUuid(id)) throw new PostingError("딜을 찾을 수 없습니다.", 404);
    await deleteDeal(id);
    return jsonOrRedirect(req, { ok: true }, "/deals");
  } catch (err) {
    return errorResponse(req, err, fallback, {
      command: "deleteDeal",
      route: `/api/deals/${id}`,
    });
  }
}
