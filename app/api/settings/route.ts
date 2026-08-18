import { NextRequest } from "next/server";
import { getOpeningCash, setOpeningCash } from "@/lib/analytics";
import { errorResponse, jsonOrRedirect, readJsonOrForm } from "@/lib/http";
import { PostingError } from "@/lib/posting";
import { isYmd } from "@/lib/posting";

export async function GET() {
  const opening = await getOpeningCash();
  return Response.json({ opening });
}

export async function POST(req: NextRequest) {
  try {
    const body = await readJsonOrForm(req);
    const rec = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
    const raw = rec.opening_cash;
    if (raw === undefined || raw === "") throw new PostingError("기초 현금은 필수입니다.", 400);
    const n =
      typeof raw === "number"
        ? raw
        : typeof raw === "string" && /^-?\d+$/.test(raw.replace(/,/g, "").trim())
          ? Number(raw.replace(/,/g, "").trim())
          : NaN;
    if (!Number.isSafeInteger(n) || n < 0) {
      throw new PostingError("기초 현금은 0원 이상 정수여야 합니다.", 400);
    }
    const asRaw = rec.opening_as_of;
    const as_of =
      asRaw === undefined || asRaw === null || asRaw === ""
        ? null
        : isYmd(asRaw)
          ? asRaw
          : null;
    if (asRaw && as_of == null) throw new PostingError("기준일이 올바르지 않습니다.", 400);
    const opening = await setOpeningCash({ amount: n, as_of });
    return jsonOrRedirect(req, { opening }, "/settings", 200);
  } catch (err) {
    return errorResponse(req, err, "/settings", { command: "setOpeningCash", route: "/api/settings" });
  }
}
