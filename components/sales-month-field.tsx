"use client";
import { salesMonth, salesLabel, paymentMonth } from "@/lib/sales-month";

export function SalesMonthField({
  id,
  value,
  reference,
  onChange,
}: {
  id: string;
  value: string;
  reference: string;
  onChange: (ym: string) => void;
}) {
  const ym = salesMonth(value, reference);
  const year =
    Number(ym.slice(0, 4)) ||
    (/^20[0-9][0-9]-$/.test(value) ? Number(value.slice(0, 4)) : 0) ||
    Number(reference?.slice(0, 4)) ||
    new Date().getFullYear();
  const cls = "min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2 text-base";
  return (
    <fieldset className="mt-3 min-w-0">
      <legend className="text-sm font-medium">
        請求対象年月<span className="text-red-600"> *</span>
      </legend>
      <div className="mt-1 grid grid-cols-2 gap-2">
        <select
          aria-label="請求対象年"
          className={cls}
          value={year}
          onChange={(e) => onChange(e.target.value + (ym ? ym.slice(4) : "-"))}
        >
          {Array.from({ length: 100 }, (_, i) => 2000 + i).map((y) => (
            <option key={y} value={y}>
              {y}年
            </option>
          ))}
        </select>
        <select
          id={id}
          aria-label="請求対象月"
          className={cls}
          value={ym.slice(5)}
          onChange={(e) => onChange(year + "-" + e.target.value)}
        >
          <option value="">月を選択</option>
          {Array.from({ length: 12 }, (_, i) => (
            <option key={i} value={String(i + 1).padStart(2, "0")}>
              {i + 1}月分
            </option>
          ))}
        </select>
      </div>
      {ym && (
        <p className="mt-2 text-xs font-medium text-indigo-700">
          {salesLabel(ym)} → {paymentMonth(ym)}末お支払い予定
        </p>
      )}
    </fieldset>
  );
}
