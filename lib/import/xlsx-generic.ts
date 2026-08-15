import { inflateRawSync } from "node:zlib";
import { PostingError } from "@/lib/posting";
import { tableToParsedRows, type ImportAdapter, type ParsedImportRow } from "./types";

function u16(buf: Uint8Array, offset: number): number {
  return buf[offset]! | (buf[offset + 1]! << 8);
}

function u32(buf: Uint8Array, offset: number): number {
  return (
    (buf[offset]! |
      (buf[offset + 1]! << 8) |
      (buf[offset + 2]! << 16) |
      (buf[offset + 3]! << 24)) >>>
    0
  );
}

function findEocd(buf: Uint8Array): number {
  const sig = 0x06054b50;
  const min = Math.max(0, buf.length - 65_557);
  for (let i = buf.length - 22; i >= min; i--) {
    if (u32(buf, i) === sig) return i;
  }
  throw new PostingError("xlsx 형식이 올바르지 않습니다.", 400);
}

function unzip(buf: Uint8Array): Map<string, Uint8Array> {
  if (buf.length < 4 || buf[0] !== 0x50 || buf[1] !== 0x4b) {
    throw new PostingError("xlsx 형식이 올바르지 않습니다.", 400);
  }
  const eocd = findEocd(buf);
  const count = u16(buf, eocd + 10);
  let offset = u32(buf, eocd + 16);
  const files = new Map<string, Uint8Array>();

  for (let n = 0; n < count; n++) {
    if (u32(buf, offset) !== 0x02014b50) {
      throw new PostingError("xlsx 형식이 올바르지 않습니다.", 400);
    }
    const method = u16(buf, offset + 10);
    const compSize = u32(buf, offset + 20);
    const nameLen = u16(buf, offset + 28);
    const extraLen = u16(buf, offset + 30);
    const commentLen = u16(buf, offset + 32);
    const localOff = u32(buf, offset + 42);
    const name = new TextDecoder().decode(buf.subarray(offset + 46, offset + 46 + nameLen));
    const localNameLen = u16(buf, localOff + 26);
    const localExtraLen = u16(buf, localOff + 28);
    const dataStart = localOff + 30 + localNameLen + localExtraLen;
    const compressed = buf.subarray(dataStart, dataStart + compSize);
    let data: Uint8Array;
    if (method === 0) {
      data = compressed;
    } else if (method === 8) {
      data = inflateRawSync(compressed);
    } else {
      throw new PostingError("xlsx 압축 방식을 지원하지 않습니다.", 400);
    }
    files.set(name, data);
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

function xmlUnescape(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function parseSharedStrings(xml: string): string[] {
  const out: string[] = [];
  const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/gi;
  let m: RegExpExecArray | null;
  while ((m = siRe.exec(xml))) {
    const body = m[1] ?? "";
    const texts = [...body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/gi)].map((t) =>
      xmlUnescape(t[1] ?? ""),
    );
    out.push(texts.join(""));
  }
  return out;
}

function colIndex(ref: string): number {
  const letters = ref.match(/^[A-Z]+/i)?.[0] ?? "A";
  let n = 0;
  for (const ch of letters.toUpperCase()) {
    n = n * 26 + (ch.charCodeAt(0) - 64);
  }
  return n - 1;
}

function parseSheet(xml: string, shared: string[]): string[][] {
  const rows: string[][] = [];
  const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/gi;
  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRe.exec(xml))) {
    const body = rowMatch[1] ?? "";
    const cells: string[] = [];
    const cellRe = /<c\b([^>]*)>([\s\S]*?)<\/c>|<c\b([^>]*)\/>/gi;
    let cellMatch: RegExpExecArray | null;
    while ((cellMatch = cellRe.exec(body))) {
      const attrs = cellMatch[1] ?? cellMatch[3] ?? "";
      const inner = cellMatch[2] ?? "";
      const ref = attrs.match(/\br="([^"]+)"/)?.[1];
      const type = attrs.match(/\bt="([^"]+)"/)?.[1] ?? "";
      let value = "";
      if (type === "inlineStr") {
        const t = inner.match(/<t\b[^>]*>([\s\S]*?)<\/t>/i);
        value = xmlUnescape(t?.[1] ?? "");
      } else {
        const v = inner.match(/<v\b[^>]*>([\s\S]*?)<\/v>/i);
        const raw = xmlUnescape(v?.[1] ?? "");
        if (type === "s") {
          const idx = Number(raw);
          value = Number.isInteger(idx) ? (shared[idx] ?? "") : "";
        } else {
          value = raw;
        }
      }
      const idx = ref ? colIndex(ref) : cells.length;
      while (cells.length < idx) cells.push("");
      cells[idx] = value;
    }
    rows.push(cells);
  }
  return rows;
}

export function parseXlsxBytes(bytes: Uint8Array): string[][] {
  const files = unzip(bytes);
  const sheet =
    files.get("xl/worksheets/sheet1.xml") ??
    [...files.entries()].find(([name]) => name.startsWith("xl/worksheets/sheet"))?.[1];
  if (!sheet) {
    throw new PostingError("xlsx 시트를 찾을 수 없습니다.", 400);
  }
  const sharedXml = files.get("xl/sharedStrings.xml");
  const shared = sharedXml ? parseSharedStrings(new TextDecoder().decode(sharedXml)) : [];
  return parseSheet(new TextDecoder().decode(sheet), shared);
}

export const xlsxGeneric: ImportAdapter = {
  id: "xlsx-generic",
  async parse(input: { filename: string; bytes: Uint8Array }): Promise<ParsedImportRow[]> {
    void input.filename;
    const table = parseXlsxBytes(input.bytes).filter((r) => r.some((c) => c.trim() !== ""));
    if (table.length === 0) {
      throw new PostingError("xlsx에 행이 없습니다.", 400);
    }
    const headers = table[0]!.map((h) => h.trim());
    if (headers.every((h) => !h)) {
      throw new PostingError("xlsx 헤더가 없습니다.", 400);
    }
    return tableToParsedRows("xlsx-generic", { headers, rows: table.slice(1) });
  },
};
