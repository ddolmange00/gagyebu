import { NextRequest, NextResponse } from "next/server";
import { queryTxns } from "@/lib/deals-view";
import { errorResponse, jsonOrRedirect } from "@/lib/http";
import { importBatch, parseImportMapping } from "@/lib/import/runner";
import { isAccount, PostingError } from "@/lib/posting";

export async function GET() {
  const inbox = await queryTxns({ review_status: "inbox" });
  return NextResponse.json({ txns: inbox.txns, count: inbox.txns.length });
}

export async function POST(req: NextRequest) {
  try {
    const form = await req.formData();
    const adapter = String(form.get("adapter") ?? "");
    const file = form.get("file");
    if (!(file instanceof File)) {
      throw new PostingError("파일이 필요합니다.", 400);
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const fields: Record<string, string> = {};
    for (const [k, v] of form.entries()) {
      if (typeof v === "string") fields[k] = v;
    }
    const account = fields.account;
    if (account && !isAccount(account)) {
      throw new PostingError("계정이 올바르지 않습니다.", 400);
    }
    const result = await importBatch({
      adapter,
      filename: file.name || "upload",
      bytes,
      mapping: parseImportMapping(fields),
    });
    return jsonOrRedirect(
      req,
      { batch: result.batch, inbox_count: result.inbox_count, parsed: result.parsed, dupes: result.dupes },
      `/import?inserted=${result.inserted}&dupes=${result.dupes}&parsed=${result.parsed}`,
    );
  } catch (err) {
    return errorResponse(req, err, "/import", { command: "importBatch", route: "/api/import" });
  }
}
