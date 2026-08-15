import { NextRequest, NextResponse } from "next/server";
import {
  SESSION_COOKIE,
  createSessionValue,
  delay,
  passwordsEqual,
  sessionCookieOptions,
} from "@/lib/auth";

function wantsHtml(req: NextRequest, contentType: string): boolean {
  if (contentType.includes("application/x-www-form-urlencoded")) return true;
  if (contentType.includes("multipart/form-data")) return true;
  return (req.headers.get("accept") ?? "").includes("text/html");
}

async function readPassword(req: NextRequest, contentType: string): Promise<string | null> {
  try {
    if (contentType.includes("application/json")) {
      const body: unknown = await req.json();
      if (
        typeof body === "object" &&
        body !== null &&
        "password" in body &&
        typeof (body as { password: unknown }).password === "string"
      ) {
        return (body as { password: string }).password;
      }
      return null;
    }
    const form = await req.formData();
    const password = form.get("password");
    return typeof password === "string" ? password : null;
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  const contentType = req.headers.get("content-type") ?? "";
  const html = wantsHtml(req, contentType);
  const password = await readPassword(req, contentType);
  const expected = process.env.SITE_PASSWORD ?? "";

  const ok =
    password !== null && expected.length > 0 && (await passwordsEqual(password, expected));

  if (!ok) {
    await delay(200);
    console.log(
      JSON.stringify({ level: "info", msg: "login_failed", route: "/api/auth/login" }),
    );
    if (html) {
      return NextResponse.redirect(new URL("/login?error=1", req.url), 303);
    }
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const session = await createSessionValue();
  if (!session) {
    await delay(200);
    console.log(
      JSON.stringify({ level: "info", msg: "login_failed", route: "/api/auth/login" }),
    );
    if (html) {
      return NextResponse.redirect(new URL("/login?error=1", req.url), 303);
    }
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const res = html
    ? NextResponse.redirect(new URL("/", req.url), 303)
    : NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, session, sessionCookieOptions());
  return res;
}
