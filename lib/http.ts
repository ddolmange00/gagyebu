import { NextResponse } from "next/server";
import { PostingError } from "./posting";

export function wantsHtml(req: Request): boolean {
  const ct = req.headers.get("content-type") ?? "";
  if (ct.includes("application/x-www-form-urlencoded")) return true;
  if (ct.includes("multipart/form-data")) return true;
  return (req.headers.get("accept") ?? "").includes("text/html");
}

export async function readJsonOrForm(req: Request): Promise<unknown> {
  const ct = req.headers.get("content-type") ?? "";
  try {
    if (ct.includes("application/json")) {
      return await req.json();
    }
    const form = await req.formData();
    const obj: Record<string, string> = {};
    for (const [k, v] of form.entries()) {
      if (typeof v === "string") obj[k] = v;
    }
    return obj;
  } catch {
    throw new PostingError("요청 본문을 읽을 수 없습니다.", 400);
  }
}

export function jsonOrRedirect(
  req: Request,
  body: unknown,
  location: string,
  status = 200,
): NextResponse {
  if (wantsHtml(req)) {
    return NextResponse.redirect(new URL(location, req.url), 303);
  }
  return NextResponse.json(body, { status });
}

export function errorResponse(
  req: Request,
  err: unknown,
  fallbackPath: string,
  meta?: { command?: string; route?: string },
): NextResponse {
  if (err instanceof PostingError) {
    if (wantsHtml(req)) {
      const url = new URL(fallbackPath, req.url);
      url.searchParams.set("error", err.message);
      return NextResponse.redirect(url, 303);
    }
    return NextResponse.json({ error: err.message }, { status: err.status });
  }

  console.log(
    JSON.stringify({
      level: "error",
      msg: "posting_failed",
      command: meta?.command ?? "unknown",
      route: meta?.route ?? new URL(req.url).pathname,
    }),
  );

  if (wantsHtml(req)) {
    const url = new URL(fallbackPath, req.url);
    url.searchParams.set("error", "저장에 실패했습니다.");
    return NextResponse.redirect(url, 303);
  }
  return NextResponse.json({ error: "internal_error" }, { status: 500 });
}
