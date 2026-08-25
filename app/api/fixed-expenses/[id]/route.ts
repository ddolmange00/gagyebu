import { NextRequest } from "next/server";
import {
  deleteFixedExpense,
  parseFixedExpensePatch,
  updateFixedExpense,
} from "@/lib/fixed-expenses";
import { errorResponse, jsonOrRedirect, readJsonOrForm } from "@/lib/http";
import { isYm, PostingError } from "@/lib/posting";

type Ctx = { params: Promise<{ id: string }> };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function mutate(req: NextRequest, ctx: Ctx, method: "POST" | "PATCH" | "DELETE") {
  const { id } = await ctx.params;
  let ym = req.nextUrl.searchParams.get("ym") ?? "";
  try {
    const body = method === "DELETE" ? {} : await readJsonOrForm(req);
    if (isRecord(body) && typeof body.ym === "string") ym = body.ym;
    if (!isYm(ym)) throw new PostingError("연월이 올바르지 않습니다.", 400);
    const action = isRecord(body) ? body.action ?? body._method : undefined;
    if (method === "DELETE" || action === "delete" || action === "DELETE") {
      await deleteFixedExpense(id);
      return jsonOrRedirect(req, { ok: true }, `/cash?ym=${ym}#fixed-expenses`);
    }
    const item = await updateFixedExpense(id, parseFixedExpensePatch(body), ym);
    return jsonOrRedirect(req, { item }, `/cash?ym=${ym}#fixed-expenses`);
  } catch (err) {
    const fallback = isYm(ym) ? `/cash?ym=${ym}#fixed-expenses` : "/cash#fixed-expenses";
    return errorResponse(req, err, fallback, {
      command: method === "DELETE" ? "deleteFixedExpense" : "updateFixedExpense",
      route: `/api/fixed-expenses/${id}`,
    });
  }
}

export async function POST(req: NextRequest, ctx: Ctx) {
  return mutate(req, ctx, "POST");
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  return mutate(req, ctx, "PATCH");
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  return mutate(req, ctx, "DELETE");
}
