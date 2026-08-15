import { NextRequest, NextResponse } from "next/server";
import { errorResponse } from "@/lib/http";
import { parseInstallmentRange, queryInstallments } from "@/lib/installments-view";
import { PostingError } from "@/lib/posting";

export async function GET(req: NextRequest) {
  try {
    const { from, to } = parseInstallmentRange(
      req.nextUrl.searchParams.get("from"),
      req.nextUrl.searchParams.get("to"),
    );
    const result = await queryInstallments(from, to);
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof PostingError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    return errorResponse(req, err, "/installments", {
      command: "queryInstallments",
      route: "/api/installments",
    });
  }
}
