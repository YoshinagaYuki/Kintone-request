import { REQUEST_BRANDS, requestListLink, requestBrand } from "@/lib/rental-requests";
import { requestSearchTerm } from "@/lib/admin-quick-navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { PushPermission } from "@/components/admin/push-permission";
import { PushTestButton } from "@/components/admin/push-test-button";
import { RequestsList, type RequestListRow } from "@/components/admin/requests-list";
import { REQUEST_STATUSES, STATUS_LABELS, type RequestStatus } from "@/types/request";

export const dynamic = "force-dynamic";

export default async function RequestsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; inventory?: string; q?: string; brand?: string; page?: string }>;
}) {
  const { status, inventory, q, brand, page } = await searchParams;
  const term = requestSearchTerm(q);
  const statusFilter = REQUEST_STATUSES.includes(status as RequestStatus) ? (status as RequestStatus) : null;

  const supabase = await createClient();
  const selectedBrand = requestBrand(brand);
  const current = typeof page === "string" && /^[1-9][0-9]{0,4}$/.test(page) ? Number(page) : 1;
  const offset = (current - 1) * 100;
  // Keep the large application payloads on the database side, including for searches.
  let query = supabase
    .from("rental_request_index")
    .select(
      "id,staff_review_state,status,management_no,created_at,form_type_name,applicant_name,applicant_email,store_name,staff_name",
    )
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .order("id")
    .range(offset, offset + 100);
  if (selectedBrand) query = query.eq("brand", selectedBrand);
  if (statusFilter) query = query.eq("status", statusFilter);
  if (term) query = query.ilike("search_text", `%${term}%`);
  const { data, error } = await query;
  const canNext = (data?.length ?? 0) > 100;
  const rows = (data ?? []).slice(0, 100) as unknown as RequestListRow[];
  const link = (keyword = term, state = statusFilter ?? undefined, b = selectedBrand, n = 1) =>
    requestListLink(keyword, state, b, n);

  return (
    <main className="requests-workspace mx-auto w-full max-w-5xl px-4 py-8 sm:py-10">
      {/* 初回のみ通知許可バナー(許可済みなら購読を自動メンテナンス) */}
      <PushPermission />
      {inventory === "unassigned" && (
        <p
          role="alert"
          className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
        >
          本登録が完了しましたが、機器番号が未割当の商品があります。在庫管理表で機器番号を確認してください。
        </p>
      )}

      <div className="requests-page-header mt-4 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <p className="ui-eyebrow">申請管理</p>
          <h1 className="text-xl font-bold sm:text-2xl">申請一覧</h1>
          <p className="mt-2 text-sm text-slate-500">届いた申請を確認し、承認・登録状況を管理します。</p>
        </div>
        <div className="flex flex-wrap items-baseline gap-3">
          <Link
            href="/admin/businesses/ryogames"
            className="text-sm font-medium text-indigo-700 hover:underline"
          >
            ЯyoGame&apos;S 売上・請求管理
          </Link>
          <Link href="/admin/requests/trash" className="text-sm font-medium text-gray-600 hover:underline">
            🗑 ゴミ箱
          </Link>
          <PushTestButton />
          <p className="text-sm text-gray-500">
            {statusFilter ? `${STATUS_LABELS[statusFilter]}: ` : ""}
            {rows.length ? `${offset + 1}〜${offset + rows.length}件を表示` : "0件"}
          </p>
        </div>
      </div>

      <nav
        aria-label="事業で絞り込み"
        className="mt-5 grid grid-cols-2 gap-1 rounded-2xl border border-slate-200 bg-slate-100/80 p-1 sm:grid-cols-4"
      >
        {[{ slug: undefined, name: "すべての事業" }, ...REQUEST_BRANDS].map((b) => (
          <Link
            key={b.slug ?? "all"}
            href={requestListLink(term, statusFilter ?? undefined, b.slug)}
            prefetch={false}
            aria-current={selectedBrand === b.slug ? "page" : undefined}
            className={`rounded-xl px-2 py-3 text-center text-sm font-semibold transition-colors ${selectedBrand === b.slug ? "bg-white text-indigo-700 shadow-sm" : "text-slate-600 hover:bg-white/80"}`}
          >
            {b.name}
          </Link>
        ))}
      </nav>
      <form
        action="/admin/requests"
        method="get"
        className="admin-request-search"
        role="search"
        aria-label="申請を検索"
      >
        {selectedBrand && <input type="hidden" name="brand" value={selectedBrand} />}
        {statusFilter && <input type="hidden" name="status" value={statusFilter} />}
        <label htmlFor="request-keyword">案件を探す</label>
        <div>
          <input
            key={term}
            id="request-keyword"
            type="search"
            name="q"
            maxLength={80}
            defaultValue={term}
            placeholder="管理番号・店舗名・担当者・入力者"
          />
          <button type="submit">検索</button>
          {term && <Link href={link("")}>解除</Link>}
        </div>
        <p>{term ? `「${term}」の検索結果` : "管理番号、店舗名、担当者などで過去の申請も検索できます。"}</p>
      </form>

      <nav
        className="request-status-filter mt-4 flex flex-wrap gap-2 text-sm"
        aria-label="ステータスで絞り込み"
      >
        <Link
          href={requestListLink(term, undefined, selectedBrand)}
          className={`rounded-full border px-3 py-1 transition-colors ${!statusFilter ? "border-blue-600 bg-blue-600 text-white" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-100"}`}
        >
          すべて
        </Link>
        {REQUEST_STATUSES.map((s) => (
          <Link
            key={s}
            href={link(term, s)}
            className={`rounded-full border px-3 py-1 transition-colors ${statusFilter === s ? "border-blue-600 bg-blue-600 text-white" : "border-gray-300 bg-white text-gray-700 hover:bg-gray-100"}`}
          >
            {STATUS_LABELS[s]}
          </Link>
        ))}
      </nav>

      {error && (
        <p className="mt-6 rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-700">
          申請一覧を取得できませんでした。再度読み込んでください。
        </p>
      )}

      {/* 一覧(チェックボックス選択+一括削除つき) */}
      {!error && (
        <RequestsList key={link(term, statusFilter ?? undefined, selectedBrand, current)} rows={rows} />
      )}
      {(current > 1 || canNext) && (
        <nav aria-label="ページ移動" className="mt-5 flex items-center justify-center gap-4 text-sm">
          {current > 1 && (
            <Link
              href={link(term, statusFilter ?? undefined, selectedBrand, current - 1)}
              className="rounded-xl border bg-white px-4 py-3 text-indigo-700"
            >
              ← 前の100件
            </Link>
          )}
          <span>{current} ページ</span>
          {canNext && (
            <Link
              href={link(term, statusFilter ?? undefined, selectedBrand, current + 1)}
              className="rounded-xl border bg-white px-4 py-3 text-indigo-700"
            >
              次の100件 →
            </Link>
          )}
        </nav>
      )}
    </main>
  );
}
