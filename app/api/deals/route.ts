import { NextRequest, NextResponse } from "next/server";
import { DEAL_STATUSES, queryDeals, serializeDeal } from "@/lib/deals-view";
import { errorResponse, jsonOrRedirect, readJsonOrForm } from "@/lib/http";
import { parsePurchaseInput, purchaseDeal, PostingError } from "@/lib/posting";

export async function GET(req: NextRequest) {
  const url = req.nextUrl;
  const status = url.searchParams.get("status") ?? undefined;
  const ym = url.searchParams.get("ym") ?? undefined;
  const q = url.searchParams.get("q") ?? undefined;

  if (status && !(DEAL_STATUSES as readonly string[]).includes(status)) {
    return NextResponse.json({ error: "상태가 올바르지 않습니다." }, { status: 400 });
  }
  if (ym && !/^\d{4}-\d{2}$/.test(ym)) {
    return NextResponse.json({ error: "연월이 올바르지 않습니다." }, { status: 400 });
  }

  const result = await queryDeals({
    status: status || undefined,
    ym: ym || undefined,
    q: q?.trim() || undefined,
  });
  return NextResponse.json(result);
}

export async function POST(req: NextRequest) {
  try {
    const body = await readJsonOrForm(req);
    const input = parsePurchaseInput(body);
    const deal = await purchaseDeal(input);
    return jsonOrRedirect(req, { deal: serializeDeal(deal) }, `/deals/${deal.id}`, 200);
  } catch (err) {
    if (err instanceof PostingError) {
      return errorResponse(req, err, "/deals/new", { command: "purchaseDeal", route: "/api/deals" });
    }
    return errorResponse(req, err, "/deals/new", { command: "purchaseDeal", route: "/api/deals" });
  }
}
