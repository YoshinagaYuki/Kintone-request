"use client";
import { memo, useMemo } from "react";
import { PendingCaseCancellations } from "./inventory-case-cancel";
import { WarehouseReport } from "./warehouse-report";
import { InventoryHoldList } from "./inventory-hold-list";
import { InventoryPeriodForm } from "./inventory-period-form";
import { InventoryDeliveries } from "./inventory-deliveries";
import { deliveryRows } from "@/lib/inventory/deliveries";
import type { InventoryModel } from "@/lib/inventory/model";
import { inventoryPresets } from "@/lib/inventory/view-range";

export const InventoryToolbar = memo(function InventoryToolbar({
  model,
  business,
  businessName,
  start,
  period,
  customEnd,
  today,
  product,
  localEditor,
}: {
  model: InventoryModel;
  business: string;
  businessName: string;
  start: string;
  period: string;
  customEnd?: string;
  today: string;
  product?: string;
  localEditor?: (key: string, onClose: () => void) => React.ReactNode;
}) {
  const pickups = useMemo(() => deliveryRows(model.records, model.items,"pickup"), [model.records, model.items]);
  const rows = useMemo(() => deliveryRows(model.records, model.items), [model.records, model.items]);
  return (
    <>
      <div className="inventory-page-heading mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="workspace-kicker">
            <span />
            貸出スケジュール
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">{businessName} 在庫管理表</h1>
          <p className="mt-1 text-xs text-slate-500">貸出・仮押さえ・返却予定を、ひとつのスケジュールで。</p>
        </div>
        <div className="inventory-toolbar">
          <div className="inventory-quick-actions">
            <InventoryDeliveries pickups={pickups}
              business={business}
              endpoint={business.startsWith("custom_") ? "/api/admin/inventory/local-deliveries" : undefined}
              rows={rows}
              today={today}
            />
            <WarehouseReport business={business} rows={rows} today={today} businessName={businessName} />
            <InventoryHoldList model={model} today={today} localEditor={localEditor} />
          </div>
          <InventoryPeriodForm
            key={`${start}:${period}:${customEnd ?? ""}`}
            start={start}
            period={period}
            end={customEnd}
            product={product}
            presets={inventoryPresets}
          />
        </div>
      </div>
      <PendingCaseCancellations />
    </>
  );
});
