import type { ShipmentDirection, ShipmentTracking, StoredShipment } from "../inventory/shipment-tracking";
import type { DeliveryTracking } from "../inventory/delivery-tracking";

export type DspOverlay = {
  delivery: ShipmentDirection | null;
  pickup: ShipmentDirection | null;
  updated_at: string;
};
type Snapshot = StoredShipment & { stale: boolean; warning?: string };

/** A deliberate clear is distinct from a direction never edited in the portal. */
export function withDspTracking(overlay: DspOverlay | null, base?: Snapshot): Snapshot {
  if (!overlay) {
    if (!base) throw Error("追跡情報を確認できません。");
    return base;
  }
  const legacy = base?.tracking.ambiguous ? null : base?.tracking;
  const blank = { carrier: "", number: "", url: "" };
  const tracking: ShipmentTracking = {
    delivery: overlay.delivery ?? legacy?.delivery ?? blank,
    pickup: overlay.pickup ?? legacy?.pickup ?? blank,
    found: true,
  };
  const partial = !overlay.delivery || !overlay.pickup;
  const warning = partial ? base?.warning : undefined;
  return {
    source: "rental",
    tracking,
    checked_at: overlay.updated_at,
    stale: partial && !!base?.stale,
    ...(warning && { warning }),
  };
}

/** The shared shipping list and automated delivery check use the same priority. */
export async function combineDeliveryTracking(
  numbers: string[],
  overrides: { management_no: string; delivery: ShipmentDirection | null }[],
  legacy: (remaining: string[]) => Promise<Record<string, DeliveryTracking>>,
) {
  const unique = new Set(numbers.filter((n) => /^\d{1,20}$/.test(n)));
  const result: Record<string, DeliveryTracking> = {};
  for (const { management_no, delivery } of overrides) {
    if (!delivery || !unique.has(management_no)) continue;
    result[management_no] = result[management_no]
      ? { found: true, ambiguous: true, number: "", carrier: "", url: "" }
      : { ...delivery, found: true };
  }
  const remaining = [...unique].filter((n) => !result[n]);
  if (!remaining.length) return result;
  const additional = await legacy(remaining);
  for (const n of remaining) if (Object.hasOwn(additional, n)) result[n] = additional[n];
  return result;
}
