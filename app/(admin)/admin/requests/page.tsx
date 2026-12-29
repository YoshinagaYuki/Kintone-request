import Link from "next/link";
import Form from "next/form";
import { REQUEST_BRANDS, requestListLink, requestBrand, type RequestBrand } from "@/lib/rental-requests";
import { requestSearchTerm } from "@/lib/admin-quick-navigation";
import { createClient } from "@/lib/supabase/server";
import { toListRow, type BoardRecord } from "@/lib/request-board";
import { PushPermission } from "@/components/admin/push-permission";
import { PushTestButton } from "@/components/admin/push-test-button";
import { RequestsList } from "@/components/admin/requests-list";
import { BoardIcon } from "@/components/admin/board-icon";
import { REQUEST_STATUSES, type RequestStatus } from "@/types/request";
import "@/components/admin/request-board.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "申請一覧｜レンタル管理" };
const filterLabels: Record<RequestStatus, string> = {
  pending: "承認待ち",
  approved: "登録処理中",
  registered: "本登録済み",
  register_failed: "kintone登録失敗",
  rejected: "差戻し",
};
const pageSize = 100;

export default async function RequestsPage({
  searchParams,
}: {
  searchParams: Promise<{
    status?: string;
    inventory?: string;
    q?: string;
    brand?: string;
    page?: string;
    order?: string;
  }>;
}) {
  const { status, inventory, q, brand, page, order } = await searchParams;
  const term = requestSearchTerm(q);
  const state = REQUEST_STATUSES.find((s) => s === status);
  const selectedBrand = requestBrand(brand);
  const ascending = order === "asc";
  const current = typeof page === "string" && /^[1-9][0-9]{0,4}$/.test(page) ? Number(page) : 1;
  const offset = (current - 1) * pageSize;
  const href = (n = 1) => requestListLink(term, state, selectedBrand, n, ascending);
  const db = await createClient();
  let query = db
    .from("rental_request_board")
    .select(
      "id,brand,category,staff_review_state,status,management_no,created_at,form_type_name,applicant_name,applicant_email,store_name,staff_name,summary",
      { count: "exact" },
    )
    .order("board_priority")
    .order("board_number", { ascending, nullsFirst: false })
    .order("created_at", { ascending: false, nullsFirst: false })
    .order("id")
    .range(offset, offset + pageSize - 1);
  if (selectedBrand) query = query.eq("brand", selectedBrand);
  if (state) query = query.eq("status", state);
  if (term) query = query.ilike("search_text", `%${term}%`);
  const { data, count, error } = await query;
  const records = (data ?? []) as BoardRecord[];
  const total = count ?? records.length;
  // The current waybill lookup runs separately; a stored snapshot may be out of date.
  const rows = records.map(toListRow);
  const pending =
    state === "pending"
      ? total
      : !state &&
          current === 1 &&
          (!rows.length || rows.at(-1)?.status !== "pending" || total === rows.length)
        ? rows.filter((r) => r.status === "pending").length
        : null;
  const brands: { slug?: RequestBrand; name: string }[] = [{ name: "すべての事業" }, ...REQUEST_BRANDS];
  return (
    <main className="request-board">
      <PushPermission />
      {inventory === "unassigned" && (
        <p className="rb-alert" role="alert">
          本登録が完了しましたが、機器番号が未割当の商品があります。在庫管理表で機器番号を確認してください。
        </p>
      )}
      <header className="rb-heading">
        <div className="rb-title">
          <span className="rb-mark">
            <BoardIcon name="requests" size={23} />
          </span>
          <h1>申請一覧</h1>
          {!error && <span className="rb-count">{total.toLocaleString("ja-JP")}件</span>}
        </div>
        <div className="rb-links">
          <Link prefetch={false} href="/admin/businesses/ryogames">
            <BoardIcon name="sales" />
            ЯyoGame&apos;S 売上・請求管理
          </Link>
          <Link prefetch={false} href="/admin/requests/trash">
            <BoardIcon name="trash" />
            ゴミ箱
          </Link>
          <PushTestButton />
        </div>
      </header>
      <section className="rb-controls" aria-label="申請を絞り込む">
        <nav aria-label="事業で絞り込み" className="rb-brands">
          {brands.map((b) => (
            <Link
              key={b.slug ?? "all"}
              href={requestListLink(term, state, b.slug, 1, ascending)}
              prefetch={false}
              aria-current={selectedBrand === b.slug ? "page" : undefined}
              data-brand={b.slug}
            >
              {b.slug ? <i aria-hidden="true" /> : <BoardIcon name="grid" />}
              {b.slug ? (
                b.name
              ) : (
                <span>
                  すべて<span className="rb-all-full">の事業</span>
                </span>
              )}
            </Link>
          ))}
        </nav>
        <Form action="/admin/requests" prefetch={false} role="search" className="rb-search">
          {selectedBrand && <input type="hidden" name="brand" value={selectedBrand} />}
          {state && <input type="hidden" name="status" value={state} />}
          {ascending && <input type="hidden" name="order" value="asc" />}
          <BoardIcon name="search" size={19} />
          <input
            key={term}
            aria-label="申請を検索"
            type="search"
            name="q"
            maxLength={80}
            defaultValue={term}
            placeholder="管理番号・店舗・担当者・入力者"
          />
          <button type="submit">検索</button>
        </Form>
        <nav aria-label="ステータスで絞り込み" className="rb-stages">
          <Link
            prefetch={false}
            aria-current={!state ? "page" : undefined}
            href={requestListLink(term, undefined, selectedBrand, 1, ascending)}
          >
            すべて
          </Link>
          {REQUEST_STATUSES.map((s) => (
            <Link
              key={s}
              prefetch={false}
              data-stage={s}
              aria-current={state === s ? "page" : undefined}
              href={requestListLink(term, s, selectedBrand, 1, ascending)}
            >
              <i aria-hidden="true" />
              {filterLabels[s]}
              {s === "pending" && !error && pending !== null && <b>{pending}</b>}
            </Link>
          ))}
        </nav>
        <Link
          prefetch={false}
          className="rb-sort"
          title={ascending ? "管理番号の大きい順に変更" : "管理番号の小さい順に変更"}
          href={requestListLink(term, state, selectedBrand, 1, !ascending)}
        >
          <BoardIcon name="sort" />
          {!state && "承認待ち優先 ・ "}管理番号{ascending ? "の小さい順 ↑" : "の大きい順 ↓"}
        </Link>
      </section>
      {term && (
        <p className="rb-results">
          「{term}」の検索結果　
          <Link prefetch={false} href={requestListLink("", state, selectedBrand, 1, ascending)}>
            検索を解除 ×
          </Link>
        </p>
      )}
      {error ? (
        <div role="alert" className="rb-alert">
          申請一覧を取得できませんでした。<Link href={href(current)}>再読み込み</Link>
        </div>
      ) : rows.length ? (
        <RequestsList key={href(current)} rows={rows} offset={offset} total={total} />
      ) : (
        <div className="rb-empty">
          <BoardIcon name="search" size={28} />
          <h2>該当する申請はありません</h2>
          <Link prefetch={false} href="/admin/requests">
            すべての申請を表示
          </Link>
        </div>
      )}
      {!error && (current > 1 || offset + rows.length < total) && (
        <nav aria-label="ページ移動" className="rb-pages">
          {current > 1 && (
            <Link prefetch={false} href={href(current - 1)}>
              ← 前の100件
            </Link>
          )}
          <span>
            {current} / {Math.max(1, Math.ceil(total / pageSize))} ページ
          </span>
          {offset + rows.length < total && (
            <Link prefetch={false} href={href(current + 1)}>
              次の100件 →
            </Link>
          )}
        </nav>
      )}
    </main>
  );
}
