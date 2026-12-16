import { loadLocalBookings, loadLocalJobs, loadLocalMemos } from "@/lib/inventory/local-data-server";
import { notFound } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getCurrentAdmin, isActiveAdmin } from "@/lib/admin-users";
import type { LocalBooking } from "@/lib/inventory/custom-category";
import { isCustomCategory } from "@/lib/inventory/custom-category";
import { CustomInventory } from "@/components/admin/custom-inventory";
export const dynamic = "force-dynamic";
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ business: string }>;
  searchParams: Promise<{
    product?: string;
    start?: string;
    reserve?: string;
    period?: string;
    end?: string;
    booking?: string;
    application?: string;
  }>;
}) {
  const { business } = await params;
  if (!isCustomCategory(business)) notFound();
  const db = await createClient();
  if (!isActiveAdmin(await getCurrentAdmin(db)))
    return <main className="p-8">管理者としてログインしてください。</main>;
  const initial = await searchParams;
  const [clock, category, deadlines, app, results] = await Promise.all([
    db.from("inventory_change_clock").select("version").eq("id", 1).single(),
    db.from("item_categories").select("code,name").eq("code", business).single(),
    db.from("inventory_hold_deadlines").select("*").eq("category", business).limit(1000),
    initial.application
      ? db
          .from("inventory_local_applications")
          .select("id,payload,review_revision")
          .eq("id", initial.application)
          .eq("category", business)
          .eq("status", "pending")
          .maybeSingle()
      : null,
    Promise.all([
      db
        .from("item_name_master")
        .select("id,name,is_active,unit_number_start")
        .eq("category", business)
        .order("sort_order"),
      db.from("inventory_stock").select("item_id,total_count,reserve_count"),
      db.from("inventory_stock_schedule").select("item_id,effective_date,total_count,reserve_count"),
      loadLocalBookings(db, business)
        .then(async (data) => {
          const ids = data.map((b) => b.id);
          const [jobs, memos] = await Promise.all([loadLocalJobs(db, ids), loadLocalMemos(db, ids)]);
          return { data, error: null, jobs, memos };
        })
        .catch(() => ({ data: [], error: true, jobs: [], memos: {} })),
      db.from("staff_members").select("id,name").eq("is_active", true).order("sort_order"),
    ]),
  ]);
  if (category.error || !category.data) notFound();
  if (clock.error || results.some((r) => r.error) || results[3].data!.length > 5000)
    return (
      <main className="p-8" role="alert">
        在庫データを取得できませんでした。画面を更新してください。
      </main>
    );
  if (deadlines.error || deadlines.data.length >= 1000)
    return <main className="p-8">仮押さえ期限を取得できませんでした。画面を更新してください。</main>;
  const application = app?.data
    ? {
        ...app.data.payload,
        id: app.data.id,
        revision: 0,
        source_application_id: app.data.id,
        review_revision: app.data.review_revision,
        booking_status: "registered",
      }
    : null;
  const referenced = new Set(
    results[3].data.flatMap((b) => [b.item_id, ...(b.equipment_lines ?? []).map((l) => l.item_id)]),
  );
  const items = (results[0].data ?? []).filter((i) => i.is_active || referenced.has(i.id)),
    stocks = results[1].data ?? [],
    plans = results[2].data ?? [],
    bookings = results[3].data ?? [],
    staff = results[4].data ?? [],
    ids = new Set(items.map((i) => i.id));
  return (
    <main className="inventory-workspace mx-auto w-full max-w-[1900px] px-4 py-4 sm:px-6">
      {items.length ? (
        <CustomInventory
          deadlines={deadlines.data ?? []}
          category={category.data.code}
          businessName={category.data.name}
          version={Number(clock.data?.version ?? 0)}
          items={items}
          stocks={stocks.filter((s) => ids.has(s.item_id))}
          plans={plans.filter((s) => ids.has(s.item_id))}
          bookings={bookings.filter((b) => ids.has(b.item_id)) as LocalBooking[]}
          staff={staff}
          initial={initial}
          shippingJobs={results[3].jobs}
          memos={results[3].memos}
          application={application}
        />
      ) : (
        <p>
          商品を追加すると在庫を設定できます。
          <Link className="ml-2 text-indigo-700 underline" href="/admin/items">
            商品マスタを開く
          </Link>
        </p>
      )}
    </main>
  );
}
