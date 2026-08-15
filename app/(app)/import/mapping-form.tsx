"use client";

import { useMemo, useState } from "react";
import {
  applyExpenseSign,
  csvHeaders,
  detectColumns,
  parseBookedAt,
  parseCsvText,
  parseRawWon,
} from "@/lib/import/types";

const ACCOUNTS = [
  { id: "toss_check", label: "토스 체크" },
  { id: "cash", label: "현금" },
  { id: "other_card", label: "기타 카드" },
  { id: "transfer", label: "이체" },
] as const;

type PreviewRow = {
  booked_at: string;
  raw_amount: string;
  amount: number | null;
  memo: string;
};

export function ImportMappingForm() {
  const [adapter, setAdapter] = useState<"csv-generic" | "xlsx-generic">("csv-generic");
  const [headers, setHeaders] = useState<string[]>([]);
  const [sample, setSample] = useState<string[][]>([]);
  const [dateCol, setDateCol] = useState("date");
  const [amountCol, setAmountCol] = useState("amount");
  const [memoCol, setMemoCol] = useState("");
  const [idCol, setIdCol] = useState("");
  const [expenseNegative, setExpenseNegative] = useState(true);

  async function onFile(file: File | undefined) {
    if (!file) {
      setHeaders([]);
      setSample([]);
      return;
    }
    const lower = file.name.toLowerCase();
    if (lower.endsWith(".xlsx") || lower.endsWith(".xls")) {
      setAdapter("xlsx-generic");
      setHeaders([]);
      setSample([]);
      return;
    }
    setAdapter("csv-generic");
    const text = await file.text();
    const cols = csvHeaders(text);
    const rows = parseCsvText(text).slice(1, 6);
    const detected = detectColumns(cols);
    setHeaders(cols);
    setSample(rows);
    setDateCol(detected.date ?? cols[0] ?? "date");
    setAmountCol(detected.amount ?? cols[1] ?? "amount");
    setMemoCol(detected.memo ?? "");
    setIdCol(detected.id ?? "");
  }

  const preview: PreviewRow[] = useMemo(() => {
    if (headers.length === 0) return [];
    const di = headers.findIndex((h) => h.toLowerCase() === dateCol.toLowerCase());
    const ai = headers.findIndex((h) => h.toLowerCase() === amountCol.toLowerCase());
    const mi = memoCol
      ? headers.findIndex((h) => h.toLowerCase() === memoCol.toLowerCase())
      : -1;
    return sample.map((cells) => {
      const rawDate = di >= 0 ? (cells[di] ?? "") : "";
      const raw_amount = ai >= 0 ? (cells[ai] ?? "") : "";
      const parsed = parseRawWon(raw_amount);
      return {
        booked_at: parseBookedAt(rawDate) ?? rawDate,
        raw_amount,
        amount: parsed === null ? null : applyExpenseSign(parsed, expenseNegative),
        memo: mi >= 0 ? (cells[mi] ?? "") : "",
      };
    });
  }, [headers, sample, dateCol, amountCol, memoCol, expenseNegative]);

  const colOptions = headers.length > 0 ? headers : null;

  return (
    <form className="form-card" method="post" action="/api/import" encType="multipart/form-data">
      <h3>파일 업로드</h3>
      <p className="warn">
        같은 파일을 다시 올리면 동일 <code>external_id</code>는 추가되지 않습니다. 식별자는
        기본적으로 <code>어댑터:날짜:원본금액:등장순서</code>입니다. 재수출로 행 순서가 바뀌면
        등장순서가 달라져 중복으로 들어갑니다. 원본 거래 ID 컬럼이 있으면 그걸 지정하세요.
      </p>
      <div className="form-row">
        <label>
          파일
          <input
            name="file"
            type="file"
            accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            required
            onChange={(e) => void onFile(e.target.files?.[0])}
          />
        </label>
        <label>
          어댑터
          <select
            name="adapter"
            value={adapter}
            onChange={(e) =>
              setAdapter(e.target.value === "xlsx-generic" ? "xlsx-generic" : "csv-generic")
            }
          >
            <option value="csv-generic">csv-generic</option>
            <option value="xlsx-generic">xlsx-generic</option>
          </select>
        </label>
        <label>
          계정
          <select name="account" defaultValue="toss_check">
            {ACCOUNTS.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="form-row">
        <ColumnField
          label="날짜 컬럼"
          name="date_column"
          value={dateCol}
          onChange={setDateCol}
          options={colOptions}
        />
        <ColumnField
          label="금액 컬럼"
          name="amount_column"
          value={amountCol}
          onChange={setAmountCol}
          options={colOptions}
        />
        <ColumnField
          label="메모 컬럼"
          name="memo_column"
          value={memoCol}
          onChange={setMemoCol}
          options={colOptions}
          optional
        />
        <ColumnField
          label="거래 ID 컬럼"
          name="id_column"
          value={idCol}
          onChange={setIdCol}
          options={colOptions}
          optional
        />
      </div>
      <label className="check-label">
        <input
          name="expense_is_negative"
          type="checkbox"
          value="1"
          checked={expenseNegative}
          onChange={(e) => setExpenseNegative(e.target.checked)}
        />
        지출은 음수 (양수 금액을 유출로 저장)
      </label>
      {!expenseNegative ? <input type="hidden" name="expense_is_negative" value="0" /> : null}
      <p className="muted">
        파서는 부호를 추정하거나 뒤집지 않습니다. 부호는 이 토글이 확정합니다.
      </p>
      {preview.length > 0 ? (
        <div className="import-preview">
          <p className="muted">미리보기 (부호 확정 후, 최대 5행)</p>
          <table className="data-table">
            <thead>
              <tr>
                <th>날짜</th>
                <th>원본 금액</th>
                <th className="num">확정 금액</th>
                <th>메모</th>
              </tr>
            </thead>
            <tbody>
              {preview.map((r, i) => (
                <tr key={i}>
                  <td>{r.booked_at || "—"}</td>
                  <td>{r.raw_amount || "—"}</td>
                  <td className={`num ${r.amount != null && r.amount < 0 ? "neg" : ""}`}>
                    {r.amount == null ? "—" : r.amount.toLocaleString("ko-KR")}
                  </td>
                  <td>{r.memo}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      <div className="form-actions">
        <button className="primary-btn" type="submit">
          inbox에 넣기
        </button>
      </div>
    </form>
  );
}

function ColumnField({
  label,
  name,
  value,
  onChange,
  options,
  optional = false,
}: {
  label: string;
  name: string;
  value: string;
  onChange: (v: string) => void;
  options: string[] | null;
  optional?: boolean;
}) {
  return (
    <label>
      {label}
      {options ? (
        <select name={name} value={value} onChange={(e) => onChange(e.target.value)}>
          {optional ? <option value="">없음</option> : null}
          {options.map((h) => (
            <option key={h} value={h}>
              {h}
            </option>
          ))}
        </select>
      ) : (
        <input
          name={name}
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={optional ? "선택" : name}
        />
      )}
    </label>
  );
}
