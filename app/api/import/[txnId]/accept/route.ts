import { NextRequest } from "next/server";
import { serializeDeal, serializeTxn } from "@/lib/deals-view";
import { errorResponse, jsonOrRedirect, readJsonOrForm } from "@/lib/http";
import { acceptImportRow, isUuid, parseAcceptImportInput, PostingError } from "@/lib/posting";

type Ctx = { params: Promise<{ txnId: string }> };

export async function POST(req: NextRequest, ctx: Ctx) {
  const { txnId } = await ctx.params;
  try {
    if (!isUuid(txnId)) throw new PostingError("내역을 찾을 수 없습니다.", 404);
    const body = await readJsonOrForm(req);
    const input = parseAcceptImportInput(body);
    const result = await acceptImportRow(txnId, input);
    return jsonOrRedirect(
      req,
      {
        txn: serializeTxn(result.txn),
        ...(result.deal ? { deal: serializeDeal(result.deal) } : {}),
      },
      "/import",
    );
  } catch (err) {
    return errorResponse(req, err, "/import", {
      command: "acceptImportRow",
      route: `/api/import/${txnId}/accept`,
    });
  }
}
