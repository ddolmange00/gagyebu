import { NextRequest, NextResponse } from "next/server";
import { createFixedExpense, parseFixedExpenseInput, queryFixedExpenses } from "@/lib/fixed-expenses";
import { errorResponse, jsonOrRedirect, readJsonOrForm } from "@/lib/http";
import { isYm, PostingError } from "@/lib/posting";

export async function GET(req: NextRequest) {
  try {
    const ym = req.nextUrl.searchParams.get("ym") ?? "";
    if (!isYm(ym)) throw new PostingError("연월이 올바르지 않습니다.", 400);
    return NextResponse.json(await queryFixedExpenses(ym));
  } catch (err) {
    return errorResponse(req, err, "/cash", { command: "queryFixedExpenses", route: "/api/fixed-expenses" });
  }
}

export async function POST(req: NextRequest) {
  let ym: string | undefined;
  try {
    const body = await readJsonOrForm(req);
    const input = parseFixedExpenseInput(body);
    ym = input.start_ym;
    const item = await createFixedExpense(input);
    return jsonOrRedirect(req, { item }, `/cash?ym=${ym}#fixed-expenses`, 201);
  } catch (err) {
    return errorResponse(req, err, ym ? `/cash?ym=${ym}#cash-entry` : "/cash#cash-entry", {
      command: "createFixedExpense",
      route: "/api/fixed-expenses",
    });
  }
}
