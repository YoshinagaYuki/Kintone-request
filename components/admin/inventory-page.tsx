import { createClient } from "@/lib/supabase/server";
import { loadInventoryModel } from "@/lib/inventory/model";
import Link from "next/link";
import { InventoryWorkspace } from "./inventory-workspace";
import { inventoryRange } from "@/lib/inventory/view-range";

export async function InventoryPage({
  searchParams,
  business = "allmight",
}: {
  business?: "allmight" | "tezukuru";
  searchParams: Promise<{ start?: string; end?: string; period?: string; product?: string; booking?: string }>;
}) {
  const params = await searchParams;
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(new Date());
  const range = inventoryRange(params, today);
  if (!range)
    return (
      <main className="p-8">
        <p>表示期間は開始日以降、最大366日で指定してください。</p>
        <Link href={`/admin/inventory/${business}`}>期間をリセット</Link>
      </main>
    );
  let model;
  try {
    model = await loadInventoryModel(await createClient(), "", business, { calendar: true });
  } catch (e) {
    return (
      <main className="p-6">
        <p role="alert" className="rounded-xl bg-rose-50 p-4 text-rose-800">
          {e instanceof Error ? e.message : "在庫を取得できませんでした"}
        </p>
      </main>
    );
  }
  return (
    <main className="inventory-workspace mx-auto w-full max-w-[1900px] px-4 py-4 sm:px-6">
      <InventoryWorkspace
        model={model}
        today={today}
        business={business}
        businessName={business === "tezukuru" ? "てずくーる!!" : "オールマイト"}
        product={params.product}
        booking={params.booking}
        {...range}
      />
    </main>
  );
}
