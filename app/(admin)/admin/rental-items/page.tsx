import { readCalendarContext } from "@/lib/inventory/calendar-context";
import { readInventoryRows } from "@/lib/inventory/read-pages";
import { createClient } from "@/lib/supabase/server";
import { RentalItemManager, type RentalMasterRow } from "@/components/admin/rental-item-manager";
import { stockOn } from "@/lib/inventory/board";
export const dynamic = "force-dynamic";
export default async function RentalItemsPage() {
  const db = await createClient();
  const [items, context, products] = await Promise.all([
    readInventoryRows(() =>
      db
        .from("item_name_master")
        .select("id,name,sort_order,is_active,updated_at,rental_product_ids")
        .eq("category", "tezukuru")
        .eq("inventory_role", "rental_kit")
        .order("sort_order")
        .order("id"),
    ),
    readCalendarContext(db, ["stocks", "plans"]),
    readInventoryRows(() =>
      db
        .from("item_name_master")
        .select("id,name")
        .eq("category", "tezukuru")
        .is("inventory_role", null)
        .eq("is_active", true)
        .order("sort_order")
        .order("id"),
    ),
  ]);
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(new Date());
  const rows: RentalMasterRow[] = (items.data ?? []).map((i) => {
    const s = context.data?.stocks.find((s) => s.item_id === i.id),
      schedule = context.data?.plans.filter((p) => p.item_id === i.id) ?? [],
      now = stockOn({ ...i, ...s, schedule }, today);
    return {
      ...i,
      total_count: now?.total ?? 0,
      reserve_count: now?.reserve ?? 0,
      futurePlans: schedule
        .filter((p) => p.effective_date > today)
        .sort((a, b) => a.effective_date.localeCompare(b.effective_date)),
    };
  });
  return (
    <main className="management-workspace mx-auto w-full max-w-5xl px-4 py-6 sm:py-9">
      <h1 className="text-2xl font-bold tracking-tight">レンタル品マスタ</h1>
      <p className="mt-2 text-sm leading-7 text-slate-500">
        てずくーるの貸出キットを管理します。ガントチャートはこのレンタル品の在庫を表示し、教材の商品名・数量とは別に管理します。
      </p>
      {items.error || context.error || products.error ? (
        <p role="alert" className="mt-6 rounded-xl bg-rose-50 p-4 text-rose-800">
          レンタル品を取得できませんでした。
        </p>
      ) : (
        <RentalItemManager items={rows} products={products.data ?? []} />
      )}
    </main>
  );
}
