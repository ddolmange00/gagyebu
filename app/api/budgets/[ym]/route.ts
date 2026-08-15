import { NextRequest } from "next/server";
import { errorResponse, jsonOrRedirect, readJsonOrForm } from "@/lib/http";
import { isYm, parseMonthBudgetInput, PostingError, setMonthBudget } from "@/lib/posting";

type Ctx = { params: Promise<{ ym: string }> };

async function upsert(req: NextRequest, ctx: Ctx) {
  const { ym } = await ctx.params;
  const fallback = isYm(ym) ? `/cash?ym=${ym}` : "/cash";
  try {
    if (!isYm(ym)) throw new PostingError("연월이 올바르지 않습니다.", 400);
    const body = await readJsonOrForm(req);
    const input = parseMonthBudgetInput(body);
    const budget = await setMonthBudget(ym, input);
    return jsonOrRedirect(req, { budget }, `/cash?ym=${ym}`);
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
