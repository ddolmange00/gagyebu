import { NextRequest } from "next/server";
import { cashLocation, LIVING_BUDGET_ANCHOR } from "@/lib/cash-navigation";
import { errorResponse, jsonOrRedirect, readJsonOrForm } from "@/lib/http";
import { isYm, parseMonthBudgetInput, PostingError, setMonthBudget } from "@/lib/posting";

type Ctx = { params: Promise<{ ym: string }> };

async function upsert(req: NextRequest, ctx: Ctx) {
  const { ym } = await ctx.params;
  const fallback = isYm(ym)
    ? cashLocation({ ym, anchor: LIVING_BUDGET_ANCHOR })
    : cashLocation({ anchor: LIVING_BUDGET_ANCHOR });
  try {
    if (!isYm(ym)) throw new PostingError("연월이 올바르지 않습니다.", 400);
    const body = await readJsonOrForm(req);
    const input = parseMonthBudgetInput(body);
    const budget = await setMonthBudget(ym, input);
    return jsonOrRedirect(req, { budget }, cashLocation({ ym, anchor: LIVING_BUDGET_ANCHOR }));
  } catch (err) {
    return errorResponse(req, err, fallback, {
      command: "setMonthBudget",
      route: `/api/budgets/${ym}`,
    });
  }
}

export async function PUT(req: NextRequest, ctx: Ctx) {
  return upsert(req, ctx);
}

export async function POST(req: NextRequest, ctx: Ctx) {
  return upsert(req, ctx);
}
