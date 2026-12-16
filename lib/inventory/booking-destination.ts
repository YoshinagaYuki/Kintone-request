import type { InventoryRecord } from "./model";
import { validDate } from "./gantt";
import { inventoryRange } from "./view-range";

export function bookingLink(category: string, id: string, start?: string | null) {
  const params = new URLSearchParams({ booking: id });
  if (validDate(start)) params.set("start", start);
  return `/admin/inventory/${encodeURIComponent(category)}?${params}`;
}

// The calendar model already contains effective products & hidden slot edits.
// Match by the scoped request ID, never by a store, name or management number.
export function bookingDestination(records: InventoryRecord[], id: string | undefined, local: boolean) {
  if (typeof id !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) return;
  const prefix = `${local ? "local" : "request"}:${id}:`;
  return records.find(
    (r) => !r.deleted && r.booking.status !== "blocked" && r.booking.key?.startsWith(prefix),
  );
}

// Start on the first visible date. The occupied interval can include days
// in transit, and an extension may have no outbound shipment.
export function destinationRange(target: InventoryRecord | undefined, period: string, today: string) {
  if (!target) return;
  const b = target.booking;
  const start = b.deliveryRequired !== false && validDate(b.delivery) ? b.delivery : b.start;
  return inventoryRange({ start, period }, today);
}
