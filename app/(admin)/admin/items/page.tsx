import { readCalendarContext } from "@/lib/inventory/calendar-context";
import { readInventoryRows } from "@/lib/inventory/read-pages";
import { ItemPricingManager } from "@/components/admin/item-pricing-manager";
import Link from "next/link";
import { inventoryEnabled } from "@/lib/inventory/access";
import { InventoryControls } from "@/components/admin/inventory-controls";
import { createClient } from "@/lib/supabase/server";
import { ItemMasterManager, type ItemRow } from "@/components/admin/item-master-manager";

export const dynamic = "force-dynamic";

/** 名称正規化マスター管理(CRUD)。middleware により認証必須 */
export default async function ItemsPage() {
  const supabase = await createClient();
  const [categories, catalog, settings] = await Promise.all([
    readInventoryRows(() =>
      supabase
        .from("item_categories")
        .select("code,name")
        .order("sort_order")
        .order("created_at")
        .order("code"),
    ),
    readInventoryRows(() =>
      supabase
        .from("item_name_master")
        .select("id, category, name, aliases, sort_order, is_active, archived_at, rental_pricing")
        .or("inventory_role.is.null,inventory_role.eq.background_screen")
        .order("category")
        .order("sort_order")
        .order("id"),
    ),
    inventoryEnabled() ? readCalendarContext(supabase, ["stocks", "plans"]) : null,
  ]);
  if (catalog.error || categories.error)
    return (
      <main role="alert" className="p-8">
        商品・種別を取得できませんでした。画面を更新してください。
      </main>
    );
  const data = catalog.data;
  const items = (data ?? []).map((row) => ({
    ...row,
    aliases: Array.isArray(row.aliases) ? row.aliases : [],
  })) as ItemRow[];

  return (
    <main className="management-workspace mx-auto w-full max-w-5xl px-4 py-8 sm:py-10">
      <Link href="/admin/requests" className="text-sm text-blue-600 hover:underline">
        ← 申請一覧へ戻る
      </Link>
      <h1 className="mt-5 text-xl font-bold sm:text-2xl">商品・教材マスタ</h1>
      <p className="mt-2 text-sm text-slate-500">
        事業・ブランドごとの商品名と、てずくーるの教材を管理します。貸出キットは「レンタル品マスタ」で別に管理します。
      </p>
      <p className="mt-3 text-sm text-gray-600">
        在庫数・内予備数は
        <Link className="text-blue-600 underline" href="/admin/inventory/allmight">
          在庫管理表
        </Link>
        で商品ごとに設定できます。背景スクリーンは大小共通の備品です。下の在庫設定で保有数を入力してください。
      </p>
      <ItemMasterManager items={items} categories={categories.data ?? []} />
      <ItemPricingManager
        items={(data ?? []).filter((i) => i.category === "allmight" && i.is_active) as any}
      />
      {settings &&
        (settings.error ? (
          <p role="alert" className="mt-4 text-red-700">
            在庫数を取得できませんでした。画面を更新してください。
          </p>
        ) : (
          <InventoryControls
            includeHolds={false}
            items={items.filter((i) => i.category === "allmight" && i.is_active)}
            staff={[]}
            stocks={settings.data.stocks}
            plans={settings.data.plans}
          />
        ))}
    </main>
  );
}
