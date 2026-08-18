import { NextRequest, NextResponse } from "next/server";
import { errorResponse, jsonOrRedirect, readJsonOrForm } from "@/lib/http";
import { PostingError } from "@/lib/posting";
import { createTag, isTagKind, listTags } from "@/lib/tags";

export async function GET(req: NextRequest) {
  const kind = req.nextUrl.searchParams.get("kind");
  if (!isTagKind(kind)) {
    return NextResponse.json({ error: "태그 종류가 올바르지 않습니다." }, { status: 400 });
  }
  const rows = await listTags(kind);
  return NextResponse.json({
    tags: rows.map((t) => ({ id: t.id, kind: t.kind, name: t.name })),
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = await readJsonOrForm(req);
    const rec = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
    if (!isTagKind(rec.kind)) throw new PostingError("태그 종류가 올바르지 않습니다.", 400);
    const tag = await createTag(rec.kind, String(rec.name ?? ""));
    const next = rec.kind === "product" ? "/settings?tab=product" : "/settings?tab=living";
    return jsonOrRedirect(req, { tag: { id: tag.id, kind: tag.kind, name: tag.name } }, next, 200);
  } catch (err) {
    return errorResponse(req, err, "/settings", { command: "createTag", route: "/api/tags" });
  }
}
