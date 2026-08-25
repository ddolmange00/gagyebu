import { NextRequest, NextResponse } from "next/server";
import { queryTxns, serializeTxn, TXN_CATEGORIES } from "@/lib/deals-view";
import { cashLocation, cashTxnAnchor } from "@/lib/cash-navigation";
import { errorResponse, jsonOrRedirect, readJsonOrForm } from "@/lib/http";
import {
  isAccount,
  isYm,
  parseTxnWriteInput,
  recordAdjust,
  recordCardBill,
  recordLiving,
} from "@/lib/posting";

export async function GET(req: NextRequest) {
  const url = req.nextUrl;
  const ym = url.searchParams.get("ym") ?? undefined;
  const account = url.searchParams.get("account") ?? undefined;
  const category = url.searchParams.get("category") ?? undefined;

  if (ym && !isYm(ym)) {
    return NextResponse.json({ error: "연월이 올바르지 않습니다." }, { status: 400 });
  }
  if (account && !isAccount(account)) {
    return NextResponse.json({ error: "계정이 올바르지 않습니다." }, { status: 400 });
  }
  if (category && !(TXN_CATEGORIES as readonly string[]).includes(category)) {
    return NextResponse.json({ error: "카테고리가 올바르지 않습니다." }, { status: 400 });
  }

  const result = await queryTxns({
    ym: ym || undefined,
    account: account || undefined,
    category: category || undefined,
  });
  return NextResponse.json(result);
}

export async function POST(req: NextRequest) {
  try {
    const body = await readJsonOrForm(req);
    const input = parseTxnWriteInput(body);
    const rest = {
      booked_at: input.booked_at,
      amount: input.amount,
      account: input.account,
      memo: input.memo,
      tag: input.tag,
      tag_id: input.tag_id,
    };
    const txn =
      input.category === "living"
        ? await recordLiving(rest)
        : input.category === "card_bill"
          ? await recordCardBill(rest)
          : await recordAdjust(rest);
    const ym = txn.bookedAt.slice(0, 7);
    return jsonOrRedirect(
      req,
      { txn: serializeTxn(txn) },
      cashLocation({ ym, anchor: cashTxnAnchor(txn.id) }),
      200,
    );
  } catch (err) {
    return errorResponse(req, err, "/cash", { command: "recordCashTxn", route: "/api/txns" });
  }
}
