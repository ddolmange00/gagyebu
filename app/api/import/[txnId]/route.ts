import { NextRequest } from "next/server";
import { errorResponse, jsonOrRedirect, readJsonOrForm } from "@/lib/http";
import { deleteInboxRow, isUuid, PostingError } from "@/lib/posting";

type Ctx = { params: Promise<{ txnId: string }> };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function wantsDelete(body: unknown, method: string): boolean {
  if (method === "DELETE") return true;
  if (!isRecord(body)) return false;
  const action = body.action ?? body._method;
  return action === "delete" || action === "DELETE";
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  return remove(req, ctx, "DELETE");
}

export async function POST(req: NextRequest, ctx: Ctx) {
  return remove(req, ctx, "POST");
}

async function remove(req: NextRequest, ctx: Ctx, method: string) {
  const { txnId } = await ctx.params;
  try {
    if (!isUuid(txnId)) throw new PostingError("내역을 찾을 수 없습니다.", 404);
    const body = method === "DELETE" ? {} : await readJsonOrForm(req);
    if (!wantsDelete(body, method)) {
      throw new PostingError("잘못된 요청입니다.", 400);
    }
    await deleteInboxRow(txnId);
    return jsonOrRedirect(req, { ok: true }, "/import");
  } catch (err) {
    return errorResponse(req, err, "/import", {
      command: "deleteInboxRow",
      route: `/api/import/${txnId}`,
    });
  }
}
