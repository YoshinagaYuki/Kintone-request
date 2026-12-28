import "@/components/admin/booking-overview.css";
import {AdminQuickNavigation} from '@/components/admin/admin-quick-navigation';
import {Suspense} from 'react';
import {AdminLiveRefresh} from '@/components/admin/admin-live-refresh';
import {InventoryViewMemory} from '@/components/admin/inventory-view-memory';
import {DraftOwnerProvider} from "@/components/drafts/form-draft";
import {WarehouseCalendarProvider} from '@/components/admin/warehouse-calendar-context';
import {loadWarehouseClosures} from '@/lib/inventory/warehouse-calendar-server';
import type {WarehouseClosure} from '@/lib/inventory/warehouse-calendar';
import { HomeScreenStart } from "@/components/admin/home-screen-start";
import {homePage} from "@/lib/home-screen";
import {AdminSectionNav} from "@/components/admin/admin-section-nav";
import { AdminHeader } from "@/components/admin/admin-header";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { currentAdminContext, touchLastLogin } from "@/lib/admin-users";

/** 管理画面共通レイアウト(全 /admin/* ページに共通ヘッダーを表示) */
export default async function AdminLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  let liveVersion:string|undefined;
  let inventoryCategories:{code:string;name:string}[]=[];
  let closures:WarehouseClosure[]=[];
  let draftOwner="anonymous";
  let preferred="/admin/requests";
  // 最終ログイン時刻の更新(10分間引き)。未ログイン(/admin/login)では admin=null で skip。
  try {
    const supabase = await createClient();
    const { user, admin } = await currentAdminContext(supabase);
    draftOwner=user?.id??"anonymous";
    preferred=homePage(user?.user_metadata?.home_start_path);
    if (admin) {
      const [categories, clock, , calendar] = await Promise.all([
        supabase.from('item_categories').select('code,name').order('sort_order').order('created_at'),
        supabase.from('inventory_change_clock').select('version').eq('id',1).maybeSingle(),
        touchLastLogin(createAdminClient(),admin).catch(() => {}),
        loadWarehouseClosures(supabase).catch(() => []),
      ]);
      inventoryCategories=categories.data??[];
      if(clock.data)liveVersion=String(clock.data.version);
      closures=calendar;
    }
  } catch {
    /* 失敗しても画面表示は止めない */
  }

  return (
    <DraftOwnerProvider value={draftOwner}><WarehouseCalendarProvider closures={closures}><div className="admin-shell min-h-screen">
      <Suspense fallback={null}><AdminLiveRefresh initialVersion={liveVersion}/><InventoryViewMemory/></Suspense>
      <HomeScreenStart preferred={preferred}/>
      <AdminHeader categories={inventoryCategories}/>
      <AdminSectionNav/>
      {children}
      <AdminQuickNavigation categories={inventoryCategories}/>
    </div></WarehouseCalendarProvider></DraftOwnerProvider>
  );
}
