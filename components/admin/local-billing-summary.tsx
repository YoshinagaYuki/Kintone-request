import Link from "next/link";
import type { LocalBooking } from "@/lib/inventory/custom-category";

export function LocalBillingSummary({ booking: b }: { booking: LocalBooking }) {
  const money = (price: number | undefined | null) =>
    price == null ? "未設定" : price.toLocaleString("ja-JP") + "円";
  return (
    <section className="mt-2 rounded-xl border border-slate-200 bg-white p-3 text-sm">
      <h3 className="font-semibold">{b.billing_month?.replace("-", "年")}月分（税抜）</h3>
      <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
        <dt>機器代</dt>
        <dd className="text-right">{money(b.rental_amount)}</dd>
        <dt>配送費</dt>
        <dd className="text-right">{money(b.delivery_fee)}</dd>
        <dt className="font-semibold">合計</dt>
        <dd className="text-right font-semibold">
          {money(b.rental_amount == null ? null : b.rental_amount + (b.delivery_fee ?? 0))}
        </dd>
      </dl>
      {!!b.billing_parts?.length && (
        <div className="mt-3 text-xs text-slate-600">
          <p className="font-semibold">申請時の請求分割希望</p>
          {b.billing_parts.map((p) => (
            <p key={p.month}>
              {p.month}　{p.start} 〜 {p.end}
            </p>
          ))}
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-4 text-xs text-indigo-700 underline">
        <Link href={`/admin/requests/local-${b.id}/edit`}>請求月・金額を編集</Link>
        <Link href={`/admin/businesses/ryogames?month=${b.billing_month ?? ""}`}>売上・請求管理を開く</Link>
      </div>
    </section>
  );
}
