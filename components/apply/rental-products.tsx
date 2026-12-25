"use client";
import type { ReactNode } from "react";

// Product selection, add/remove actions and progress are shared. A physical
// unit occupies one row. Material rows also capture the requested quantity.
type ProductLine = {
  id: string;
  name: string;
  options: string[];
  onName: (name: string) => void;
  quantity?: { id: string; min: number; value: string; onChange: (value: string) => void };
};

const control =
  "min-h-11 min-w-0 rounded-md border border-gray-300 bg-white px-2.5 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500";

export function RentalProducts({
  anchor,
  lines,
  count,
  limit,
  locked = false,
  help,
  onAdd,
  onRemove,
  kits,
  children,
}: {
  anchor?: boolean;
  lines: ProductLine[];
  count: number;
  limit: number;
  locked?: boolean;
  help: string;
  onAdd: () => void;
  onRemove: (index: number) => void;
  kits?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section id={anchor?"apply-products":undefined} className="min-w-0 rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-gray-800">
          貸出内容 <span className="text-red-600">*</span>
        </h2>
        <span className="text-xs tabular-nums text-gray-500">
          {count} / {limit} 件
        </span>
      </div>
      {kits}
      <p className={(kits ? "mt-3" : "mt-1") + " text-xs leading-5 text-gray-500"}>{help}</p>
      <div className="mt-3 space-y-2">
        {lines.map(({ id, name, options, quantity, onName }, i) => (
          <div key={id} className="flex items-center gap-2">
            <span className="shrink-0 text-xs tabular-nums text-gray-500 sm:w-5">{i + 1}.</span>
            <select
              id={id}
              aria-label={`商品${i + 1}`}
              value={name}
              disabled={locked}
              onChange={(e) => onName(e.currentTarget.value)}
              className={control + " flex-1 disabled:bg-slate-50"}
            >
              <option value="">{kits && !options.length ? "キットを確認してください" : "商品を選択"}</option>
              {name && !options.includes(name) && (
                <option value={name} disabled>
                  {name}
                  {kits ? "（レンタル品の候補から選び直してください）" : "（登録済み）"}
                </option>
              )}
              {options.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
            {quantity && (
              <input
                id={quantity.id}
                aria-label={`商品${i + 1}の数量`}
                type="number"
                inputMode="numeric"
                min={quantity.min}
                step={1}
                value={quantity.value}
                onChange={(e) => quantity.onChange(e.currentTarget.value)}
                placeholder="数量"
                className={control + " w-[4.5rem] shrink-0 sm:w-24"}
              />
            )}
            <button
              type="button"
              aria-label={`商品${i + 1}を削除`}
              onClick={() => onRemove(i)}
              disabled={locked || lines.length <= 1}
              className="min-h-11 w-10 shrink-0 rounded-md border border-gray-300 text-xs text-gray-500 hover:bg-gray-50 disabled:opacity-40"
            >
              ✕
            </button>
          </div>
        ))}
      </div>
      {!locked && lines.length < limit && (
        <button
          type="button"
          onClick={onAdd}
          className="mt-3 min-h-11 rounded-md border border-blue-300 bg-white px-3 py-1.5 text-sm font-medium text-blue-700 hover:bg-blue-50"
        >
          ＋ 商品を追加
        </button>
      )}
      {children}
    </section>
  );
}
