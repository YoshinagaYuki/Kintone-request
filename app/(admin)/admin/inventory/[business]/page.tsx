import { readCalendarContext } from "@/lib/inventory/calendar-context";
import { readInventoryRows } from "@/lib/inventory/read-pages";
import { readInventorySnapshot } from "@/lib/inventory/snapshot";
import { loadLocalBookings, loadLocalJobs, loadLocalMemos } from "@/lib/inventory/local-data-server";
import { notFound } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getCurrentAdmin, isActiveAdmin } from "@/lib/admin-users";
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
  const snapshot = await readInventorySnapshot(db, (signal) =>
    Promise.all([
      db.from("item_categories").select("code,name").eq("code", business).abortSignal(signal).maybeSingle(),
      readCalendarContext(db, ["repairs", "stocks", "plans", "staff", "deadlines"], signal),
      initial.application
        ? db
            .from("inventory_local_applications")
            .select("id,payload,review_revision")
            .eq("id", initial.application)
            .eq("category", business)
            .eq("status", "pending")
            .abortSignal(signal)
            .maybeSingle()
        : null,
      readInventoryRows(
        () =>
          db
            .from("item_name_master")
            .select("id,name,is_active,unit_number_start")
            .eq("category", business)
            .order("sort_order")
            .order("id"),
        signal,
      ),
      loadLocalBookings(db, business, false, signal).then(async (bookings) => {
        const ids = bookings.map((b) => b.id);
        const [jobs, memos] = await Promise.all([
          loadLocalJobs(db, ids, signal),
          loadLocalMemos(db, ids, signal),
        ]);
        return { bookings, jobs, memos };
      }),
    ]),
  ).catch(() => null);
  const unavailable = (
    <main className="p-8" role="alert">
      在庫データを取得できませんでした。画面を更新してください。
    </main>
  );
  if (!snapshot) return unavailable;
  const {
    value: [category, context, app, catalog, local],
    version,
  } = snapshot;
  if (category.error || context.error || app?.error || catalog.error || local.bookings.length > 5000)
    return unavailable;
  if (!category.data) notFound();
  const { stocks, plans, staff, deadlines } = context.data;
  const { bookings, jobs, memos } = local;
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
    bookings.flatMap((b) => [b.item_id, ...(b.equipment_lines ?? []).map((l) => l.item_id)]),
  );
  const items = catalog.data.filter((i) => i.is_active || referenced.has(i.id));
  const ids = new Set(items.map((i) => i.id));
  return (
    <main className="inventory-workspace mx-auto w-full max-w-[1900px] px-4 py-4 sm:px-6">
      {items.length ? (
        <CustomInventory
          repairs={context.data.repairs.filter(r=>ids.has(r.item_id))}
          deadlines={deadlines.filter((d) => d.category === business)}
          category={category.data.code}
          businessName={category.data.name}
          version={version}
          items={items}
          stocks={stocks.filter((s) => ids.has(s.item_id))}
          plans={plans.filter((s) => ids.has(s.item_id))}
          bookings={bookings.filter((b) => ids.has(b.item_id))}
          staff={staff}
          initial={initial}
          shippingJobs={jobs}
          memos={memos}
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
