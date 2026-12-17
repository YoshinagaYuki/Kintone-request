import type { InventoryModel, InventoryRecord } from "./model";
import type { LocalBooking } from "./custom-category";
import { validDate } from "./gantt";
import { manualDateRange } from "./manual-dates";

// Ignore obsolete padding from saved drafts and older clients. Date validation
// still runs on the original delivery, rental and pickup fields.
export function adminRange(d: {
  start?: unknown;
  end?: unknown;
  delivery?: unknown;
  pickup?: unknown;
  deliveryRequired?: unknown;
  pickupRequired?: unknown;
}) {
  const days = [
    d.start,
    d.end,
    d.deliveryRequired !== false && d.delivery,
    d.pickupRequired !== false && d.pickup,
  ]
    .filter(validDate)
    .sort();
  return { from: days[0] ?? "", to: days.at(-1) ?? "" };
}

export function adminRecord(r: InventoryRecord): InventoryRecord {
  return { ...r, booking: { ...r.booking, ...manualDateRange(r.booking) } };
}

// Use a separate view so customer availability and edit baselines retain transit.
export function adminModel(model: InventoryModel): InventoryModel {
  return {
    ...model,
    adminReservation: true,
    records: model.records.map(adminRecord),
    allRecords: model.allRecords.map(adminRecord),
  };
}

export function adminLocalBooking(b: LocalBooking): LocalBooking {
  const { from, to } = adminRange({
    start: b.start_date,
    end: b.end_date,
    delivery: b.delivery_date,
    pickup: b.pickup_date,
  });
  return { ...b, occupied_from: from, occupied_to: to };
}
