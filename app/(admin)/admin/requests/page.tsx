import {requestSearchTerm,requestSearchHref} from '@/lib/admin-quick-navigation';
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { PushPermission } from "@/components/admin/push-permission";
import { PushTestButton } from "@/components/admin/push-test-button";
import {
  RequestsList,
  type RequestListRow,
} from "@/components/admin/requests-list";
import {
  REQUEST_STATUSES,
  STATUS_LABELS,
  type RequestStatus,
} from "@/types/request";

export const dynamic = "force-dynamic";

type Row = {
  id: string;
  staff_review_state?:import('@/lib/staff-review/model').ReviewState;
  status: RequestStatus;
  management_no: string | null;
  created_at: string;
  applicant_name: string | null;
  applicant_phone: string | null;
  applicant_email: string | null;
  form_types: { name: string } | null;
  parsed_data: Record<string,unknown> | null;
  company_staff_name_input:string|null;
  approved_staff_name:string|null;
};

export default async function RequestsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; inventory?:string; q?:string }>;
}) {
  const { status, inventory, q } = await searchParams;
  const term=requestSearchTerm(q);
  const statusFilter = REQUEST_STATUSES.includes(status as RequestStatus)
    ? (status as RequestStatus)
    : null;

  const supabase = await createClient();
  let query = supabase
    .from("requests")
    .select(
      "id, staff_review_state, status, management_no, created_at, applicant_name, applicant_phone, applicant_email, parsed_data, company_staff_name_input, approved_staff_name, form_types(name)"
    )
    .is("deleted_at", null) // 削除済み(ゴミ箱)は通常一覧に表示しない
    .order("created_at", { ascending: false })
    .limit(100);

  if (statusFilter) query = query.eq("status", statusFilter);
  if(term)query=query.or(["management_no","applicant_name","applicant_email","company_staff_name_input","raw_text"].map(field=>`${field}.ilike.%${term}%`).join(","));

  const { data, error } = await query;
  const rows: RequestListRow[] = ((data ?? []) as unknown as Row[]).map((row) => ({
    id: row.id,
    staff_review_state:row.staff_review_state,
    status: row.status,
    management_no: row.management_no,
    created_at: row.created_at,
    form_type_name: row.form_types?.name ?? "-",
    applicant_name: row.applicant_name,
    applicant_phone: row.applicant_phone,
    applicant_email: row.applicant_email,
    store_name:String(row.parsed_data?.["イベントブース名"]||row.parsed_data?.["イベントブース"]||""),
    staff_name:String(row.approved_staff_name||row.company_staff_name_input||row.parsed_data?.["担当者"]||""),
  }));

  return (
    <main className="requests-workspace mx-auto w-full max-w-5xl px-4 py-8 sm:py-10">
      <Link href="/admin/businesses/ryogames" className="mb-4 inline-flex min-h-11 items-center rounded-xl border border-indigo-100 bg-indigo-50 px-4 text-sm font-medium text-indigo-800">ЯyoGame'Sの申請・売上・請求管理 →</Link>
      {/* 初回のみ通知許可バナー(許可済みなら購読を自動メンテナンス) */}
      <PushPermission />
      {inventory==="unassigned"&&<p role="alert" className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">承認・kintone登録は完了しましたが、4日間の間隔を満たす空き機器がないか、自動割当に失敗したため未割当があります。在庫管理表で機器番号を確認してください。</p>}

      <div className="requests-page-header mt-4 flex flex-wrap items-baseline justify-between gap-2">
        <div><p className="ui-eyebrow">申請管理</p><h1 className="text-xl font-bold sm:text-2xl">申請一覧</h1><p className="mt-2 text-sm text-slate-500">届いた申請を確認し、承認・登録状況を管理します。</p></div>
        <div className="flex flex-wrap items-baseline gap-3">
          <Link href="/admin/requests/trash" className="text-sm font-medium text-gray-600 hover:underline">
            🗑 ゴミ箱
          </Link>
          <PushTestButton />
          <p className="text-sm text-gray-500">
            {statusFilter ? `${STATUS_LABELS[statusFilter]}: ` : ""}
            {rows.length} 件{rows.length === 100 ? "(最新100件)" : ""}
          </p>
        </div>
      </div>

      <form action="/admin/requests" method="get" className="admin-request-search" role="search" aria-label="申請を検索">
        {statusFilter&&<input type="hidden" name="status" value={statusFilter}/>}
        <label htmlFor="request-keyword">案件を探す</label><div><input key={term} id="request-keyword" type="search" name="q" maxLength={80} defaultValue={term} placeholder="管理番号・店舗名・担当者・入力者"/><button type="submit">検索</button>{term&&<Link href={requestSearchHref('',statusFilter??undefined)}>解除</Link>}</div>
        <p>{term?`「${term}」の検索結果：${rows.length}件${rows.length===100?'（先頭100件）':''}`:'管理番号、店舗名、担当者などで過去の申請も検索できます。'}</p>
      </form>

      <nav className="request-status-filter mt-4 flex flex-wrap gap-2 text-sm" aria-label="ステータスで絞り込み">
        <Link
          href={requestSearchHref(term)}
          className={`rounded-full border px-3 py-1 transition-colors ${!statusFilter ? "border-blue-600 bg-blue-600 text-white" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-100"}`}
        >
          すべて
        </Link>
        {REQUEST_STATUSES.map((s) => (
          <Link
            key={s}
            href={requestSearchHref(term,s)}
            className={`rounded-full border px-3 py-1 transition-colors ${statusFilter === s ? "border-blue-600 bg-blue-600 text-white" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-100"}`}
          >
            {STATUS_LABELS[s]}
          </Link>
        ))}
      </nav>

      {error && (
        <p className="mt-6 rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-700">
          一覧の取得に失敗しました: {error.message}
        </p>
      )}

      {/* 一覧(チェックボックス選択+一括削除つき) */}
      <RequestsList key={`${statusFilter??"all"}:${term}`} rows={rows} />
    </main>
  );
}
