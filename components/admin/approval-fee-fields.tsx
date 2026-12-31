"use client";
import type { approvalQuote } from "@/lib/allmight/approval-quote";
export function ApprovalFeeFields({
  quote,
  resetDelivery,
  resetRental,
  delivery,
  rental,
  onDelivery,
  onRental,
  embedded = false,
  localOnly = false,
  material = false,
}: {
  quote?: ReturnType<typeof approvalQuote>;
  resetDelivery?: () => void;
  resetRental?: () => void;
  embedded?: boolean;
  localOnly?: boolean;
  material?: boolean;
  delivery: string;
  rental: string;
  onDelivery: (v: string) => void;
  onRental: (v: string) => void;
}) {
  return (
    <section className="rounded-xl border border-indigo-100 bg-indigo-50/40 p-3">
      {!embedded && <h3 className="text-sm font-semibold text-slate-800">費用（円・税抜）</h3>}
      {quote && (
        <div className="mt-3 rounded-lg border border-indigo-100 bg-white px-3 py-2 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-indigo-900">
            <span>利用 {quote.days}日間 ・ 最安プラン</span>
            <span aria-live="polite">
              {rental && delivery
                ? "税抜合計　" +
                  (Number(rental) + Number(delivery)).toLocaleString("ja-JP") +
                  "円"
                : "金額をご確認ください"}
            </span>
          </div>
          <ul className="mt-1 text-xs leading-6 text-slate-700">
            {quote.lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
            <li>
              {quote.route}
              {quote.delivery !== null
                ? "　" + quote.delivery.toLocaleString("ja-JP") + "円"
                : ""}
            </li>
          </ul>
          <p className="mt-1 text-xs text-slate-500">
            下の金額で承認します。合意額がある場合は直接変更できます。
          </p>
          <div className="flex flex-wrap gap-3 text-xs text-indigo-700">
            {resetDelivery && quote.delivery !== null && (
              <button
                className="min-h-10 underline"
                type="button"
                onClick={resetDelivery}
              >
                配送費を自動計算に戻す
              </button>
            )}
            {resetRental && quote.rental !== null && (
              <button
                className="min-h-10 underline"
                type="button"
                onClick={resetRental}
              >
                機器代を自動計算に戻す
              </button>
            )}
          </div>
        </div>
      )}
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="text-sm">
          配送費{embedded && "（円・税抜）"}
          <input
            aria-label="配送費"
            type="number"
            min={0}
            max={999999999}
            step={1}
            value={delivery}
            onChange={(e) => onDelivery(e.target.value)}
            className="mt-1 block min-h-11 w-full rounded-lg border bg-white px-3 text-base"
          />
          <span className="mt-1 block text-xs text-slate-500">
            {localOnly
              ? "売上・請求管理に保存します。"
              : "kintoneの「配送費」へ連携します。"}
          </span>
        </label>
        <label className="text-sm">
          機器代{embedded && "（円・税抜）"}
          <input
            aria-label="レンタル費用"
            type="number"
            min={0}
            max={999999999}
            step={1}
            value={rental}
            onChange={(e) => onRental(e.target.value)}
            className="mt-1 block min-h-11 w-full rounded-lg border bg-white px-3 text-base"
          />
          <span className="mt-1 block text-xs text-slate-500">
            {localOnly
              ? "合意済みの機器代を入力してください。"
              : material
                ? "合意済みの機器代をレンタル管理に保存します。"
                : "機器代と配送費を税抜合計へ連携します。"}
          </span>
        </label>
      </div>
    </section>
  );
}
