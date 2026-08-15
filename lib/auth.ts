export const SESSION_COOKIE = "session";
export const SESSION_MAX_AGE = 2_592_000;

export type SessionPayload = {
  v: 1;
  iat: number;
  exp: number;
};

function utf8Bytes(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

function bytesToBase64url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64urlToBytes(s: string): Uint8Array | null {
  try {
    const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
    const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + pad;
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = "";
  for (const b of bytes) hex += b.toString(16).padStart(2, "0");
  return hex;
}

function hexToBytes(hex: string): Uint8Array | null {
  if (hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function hmacSha256(secret: string, data: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    utf8Bytes(secret) as BufferSource,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, utf8Bytes(data) as BufferSource);
  return new Uint8Array(sig);
}

async function sha256(data: string): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest("SHA-256", utf8Bytes(data) as BufferSource);
  return new Uint8Array(digest);
}

export function getAuthSecret(): string | null {
  const secret = process.env.AUTH_SECRET;
  if (!secret || utf8Bytes(secret).length < 32) return null;
  return secret;
}

export function sessionCookieOptions(maxAge: number = SESSION_MAX_AGE) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    maxAge,
    secure: process.env.NODE_ENV === "production",
  };
}

export async function createSessionValue(now = new Date()): Promise<string | null> {
  const secret = getAuthSecret();
  if (!secret) return null;
  const iat = Math.floor(now.getTime() / 1000);
  const exp = iat + SESSION_MAX_AGE;
  const payloadJson = `{"v":1,"iat":${iat},"exp":${exp}}`;
  const payloadB64 = bytesToBase64url(utf8Bytes(payloadJson));
  const mac = await hmacSha256(secret, payloadB64);
  return `${payloadB64}.${bytesToHex(mac)}`;
}

export async function verifySessionCookie(
  value: string | undefined | null,
  now = new Date(),
): Promise<boolean> {
  if (!value) return false;
  const secret = getAuthSecret();
  if (!secret) return false;

  const dot = value.lastIndexOf(".");
  if (dot <= 0) return false;
  const payloadB64 = value.slice(0, dot);
  const sigHex = value.slice(dot + 1);
  const given = hexToBytes(sigHex);
  if (!given) return false;

  const expected = await hmacSha256(secret, payloadB64);
  if (!timingSafeEqual(given, expected)) return false;

  const raw = base64urlToBytes(payloadB64);
  if (!raw) return false;
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return false;
  }
  if (
    typeof parsed !== "object" ||
    parsed === null ||
    (parsed as SessionPayload).v !== 1 ||
    typeof (parsed as SessionPayload).iat !== "number" ||
    typeof (parsed as SessionPayload).exp !== "number"
  ) {
    return false;
  }
  const { iat, exp } = parsed as SessionPayload;
  if (!Number.isSafeInteger(iat) || !Number.isSafeInteger(exp)) return false;
  const nowSec = Math.floor(now.getTime() / 1000);
  return exp >= nowSec;
}

export async function passwordsEqual(input: string, expected: string): Promise<boolean> {
  const a = await sha256(input);
  const b = await sha256(expected);
  return timingSafeEqual(a, b);
}

export async function delay(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}
