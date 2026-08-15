import { PostingError } from "@/lib/posting";
import {
  decodeUtf8,
  parseCsvText,
  tableToParsedRows,
  type ImportAdapter,
  type ParsedImportRow,
} from "./types";

export { csvHeaders, parseCsvText } from "./types";

export const csvGeneric: ImportAdapter = {
  id: "csv-generic",
  async parse(input: { filename: string; bytes: Uint8Array }): Promise<ParsedImportRow[]> {
    void input.filename;
    const text = decodeUtf8(input.bytes);
    const table = parseCsvText(text);
    if (table.length === 0) {
      throw new PostingError("CSV에 행이 없습니다.", 400);
    }
    const headers = table[0]!.map((h) => h.trim());
    if (headers.every((h) => !h)) {
      throw new PostingError("CSV 헤더가 없습니다.", 400);
    }
    return tableToParsedRows("csv-generic", { headers, rows: table.slice(1) });
  },
};
