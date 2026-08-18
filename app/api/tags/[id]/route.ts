import { NextRequest } from "next/server";
import { errorResponse, jsonOrRedirect } from "@/lib/http";
import { isUuid, PostingError } from "@/lib/posting";
import { deleteTag } from "@/lib/tags";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, ctx: Ctx) {
  return remove(req, ctx);
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  return remove(req, ctx);
}

async function remove(req: NextRequest, ctx: Ctx) {
  try {
    const { id } = await ctx.params;
    if (!isUuid(id)) throw new PostingError("태그를 찾을 수 없습니다.", 404);
    await deleteTag(id);
    const kind = req.nextUrl.searchParams.get("kind");
    const next = kind === "product" || kind === "living" ? `/settings?tab=${kind}` : "/settings";
    return jsonOrRedirect(req, { ok: true }, next);
  } catch (err) {
    return errorResponse(req, err, "/settings", { command: "deleteTag", route: "/api/tags/[id]" });
  }
}
