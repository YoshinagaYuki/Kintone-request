"use client";
import type { ShippingRequirements } from "@/lib/inventory/shipment-requirements";
import { InventoryTransportIcon } from "../admin/inventory-transport-icon";

export function ShippingChoices({
  value,
  onChange,
  locked,
}: {
  value: ShippingRequirements;
  onChange: (next: ShippingRequirements) => void;
  locked?: Partial<ShippingRequirements>;
}) {
  return (
    <div role="group" aria-label="配送・集荷の要否" className="grid grid-cols-2 gap-2">
      {(["delivery", "pickup"] as const).map((kind) => {
        const outbound = kind === "delivery",
          key = `${kind}Required` as const;
        const title = outbound ? "配送不要" : "集荷不要";
        const color = outbound
          ? "border-sky-200 bg-sky-50 text-sky-900"
          : "border-violet-200 bg-violet-50 text-violet-900";
        return (
          <label
            key={kind}
            className={
              "flex min-h-12 items-center justify-center gap-2 rounded-xl border px-2 py-2 text-sm font-semibold " +
              (locked?.[key] ? "bg-slate-100 text-slate-600" : "cursor-pointer " + color)
            }
          >
            <InventoryTransportIcon kind={kind} size={19} />
            <input
              type="checkbox"
              disabled={locked?.[key]}
              aria-label={title}
              checked={!value[key]}
              onChange={(event) => onChange({ ...value, [key]: !event.currentTarget.checked })}
              className="h-4 w-4 shrink-0 accent-indigo-600"
            />
            {title}
          </label>
        );
      })}
    </div>
  );
}

export function AdminShippingChoices(props: Parameters<typeof ShippingChoices>[0]) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <h2 className="text-sm font-bold text-slate-800">
        配送・集荷の手配 <span className="ml-1 text-xs text-slate-500">管理者用</span>
      </h2>
      <p className="my-3 text-sm text-slate-600">手配がいらない方にチェックを入れてください。両方選べます。</p>
      <ShippingChoices {...props} />
    </section>
  );
}
