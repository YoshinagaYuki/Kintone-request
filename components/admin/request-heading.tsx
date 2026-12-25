import Link from "next/link";
import type { ReactNode } from "react";
import type { RequestStatus } from "@/types/request";
import { StatusBadge } from "./status-badge";

export function RequestHeading({
  brand,
  status,
  editHref,
}: {
  brand: string;
  status: RequestStatus;
  editHref?: string;
}) {
  return (
    <div className="case-heading">
      <div className="case-tools">
        <Link href="/admin/requests">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M20 12H4m7-7-7 7 7 7" />
          </svg>
          申請一覧へ戻る
        </Link>
        {editHref && (
          <Link href={editHref} className="case-edit">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M14 6l4 4m-14 6 12-12a2.83 2.83 0 0 1 4 4L8 20l-5 1z" />
            </svg>
            申請内容を編集
          </Link>
        )}
      </div>
      <div className="case-title">
        <h1>
          申請詳細 <span>{brand}</span>
        </h1>
        <StatusBadge status={status} />
      </div>
    </div>
  );
}

// Business-specific integration metadata belongs below the same controls for
// every brand. Do not show successful delivery sync just because approval succeeded.
export function RegistrationCard({
  number,
  schedule,
  synced,
  recordId,
  results,
  children,
}: {
  number?: string | null;
  schedule?: string;
  synced?: boolean;
  recordId?: string | number | null;
  results?: { channel: string; ok: boolean; error?: string }[];
  children?: ReactNode;
}) {
  return (
    <section
      className="request-detail-success mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-950 shadow-sm sm:p-5"
      aria-label="本登録の状況"
    >
      <div className="flex flex-wrap items-center gap-3 sm:gap-6">
        <div>
          <p className="text-xs font-semibold text-emerald-800">管理番号</p>
          <strong className="text-xl tabular-nums">{number || "未採番"}</strong>
        </div>
        {synced !== undefined && (
          <div>
            <p className="text-xs font-semibold text-emerald-800">配送管理連携</p>
            <p className={synced ? "mt-1 text-sm font-bold" : "mt-1 text-sm font-bold text-amber-900"}>
              {synced ? "完了" : "未完了"}
            </p>
          </div>
        )}
        {schedule && (
          <Link
            href={schedule}
            prefetch={false}
            className="ml-auto rounded-lg border border-emerald-200 bg-white px-4 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-50"
          >
            在庫管理表を開く
          </Link>
        )}
        {children}
      </div>
      {recordId != null && <p className="mt-2 text-xs text-emerald-800">kintoneレコードID　{recordId}</p>}
      {!!results?.length && (
        <dl className="mt-3 space-y-1 border-t border-emerald-200 pt-3 text-sm">
          {results.map((n, i) => (
            <div key={i} className="flex gap-2">
              <dt className="w-40 shrink-0 text-emerald-800">{n.channel}</dt>
              <dd className={n.ok ? "font-bold" : "break-words font-bold text-red-700"}>
                {n.ok ? "成功" : `失敗${n.error ? `（${n.error}）` : ""}`}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

// Keep the navigation inside RentalFormHeader so that leaving an edit
// always respects the unsaved changes check, including a return from a hold.
export function RequestEditHeading({
  brand,
  registered,
  approving = false,
}: {
  brand: string;
  registered: boolean;
  approving?: boolean;
}) {
  return (
    <div className="mb-4">
      <h1 className="text-xl font-bold sm:text-2xl">
        {approving ? "申請内容の確認・本登録" : "申請内容を編集"}({brand})
      </h1>
      {!approving && (
        <p className="mt-2 text-sm leading-relaxed text-gray-600">
          {registered
            ? "現在の管理番号のまま、変更内容を申請・在庫表・配送管理に反映します。"
            : "承認前の申請内容を修正します。保存後、申請詳細から本登録できます。"}
        </p>
      )}
    </div>
  );
}
