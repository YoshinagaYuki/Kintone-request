import { localHandoffs, localSlots, localSlotRange } from "./local-slots";
import type { LocalBooking } from "./custom-category";
import type { CapacityItem } from "./availability";
import { layoutBoard } from "./board";
import type { InventoryRecord } from "./model";
export function localBoardRecords(
  bookings: LocalBooking[],
  staff: { id: string; name: string }[],
  jobs: { booking_id: string; management_no: string | null }[],
  memos: Record<string, string> = {},
): InventoryRecord[] {
  const names = new Map(staff.map((s) => [s.id, s.name])),
    numbers = new Map(jobs.map((j) => [j.booking_id, j.management_no]));
  const links = localHandoffs(bookings);
  const source = new Map<string, string>();
  for (const [id, children] of links)
    for (const [n, child] of children) source.set(`local:${child.id}:${child.slot}`, `local:${id}:${n}`);
  const groupFor = (key: string) => {
    while (source.has(key)) key = source.get(key)!;
    return key;
  };
  return bookings
    .filter((b) => !b.cancelled_at)
    .flatMap((b) => {
      return localSlots(b).map((s) => {
        const globalSlot = s.slot;
        const { from, continued } = localSlotRange(b, s, links);
        const pickup = !!b.pickup_date && !continued;
        const delivery = s.delivery ? (b.delivery_date ?? "") : "";
        return {
          ...(s.hidden ? { deleted: true } : {}),
          itemId: s.item,
          booking: {
            ...(b.transport?._copy
              ? { slotDelivery: { required: s.delivery, date: delivery }, extension: s.source != null }
              : {}),
            id: `${b.id}:${globalSlot}`,
            key: `local:${b.id}:${globalSlot}`,
            group: groupFor(`local:${b.id}:${globalSlot}`),
            bundleKey: `local:${b.id}`,
            kind: "hold" as const,
            staff: b.external_staff_name ?? names.get(b.staff_id ?? "") ?? "担当者",
            staffExternal: !!b.external_staff_name,
            extensionPossible: !continued && !!b.extension_possible,
            store: b.store_name,
            managementNo: numbers.get(b.id) ?? "",
            status: b.booking_status === "registered" ? "registered" : "hold",
            holdPhase:
              b.booking_status === "waiting_shipping" ? ("waiting_shipping" as const) : ("hold" as const),
            holdCreatedAt: (b as any).created_at,
            from,
            to: continued ? b.end_date : (b.occupied_to ?? b.pickup_date ?? b.end_date),
            start: b.start_date,
            end: b.end_date,
            delivery,
            pickup: pickup ? (b.pickup_date ?? "") : "",
            deliveryRequired: s.delivery,
            pickupRequired: pickup,
            unitNumber: s.number,
            memo:
              memos["local:" + b.id] ??
              b.transport?._hold_note ??
              (b.booking_status !== "registered" && !b.transport?._copy && !b.source_application_id
                ? b.note
                : ""),
            href: b.booking_status === "registered" ? `/admin/requests/local-${b.id}` : "",

            transport: {
              deliveryArrangement: b.details?.delivery_arrangement,
              pickupArrangement: b.details?.pickup_arrangement,
              deliveryTime: b.details?.delivery_time,
              pickupTime: b.details?.pickup_time,
              ...b.transport,
              returnAddress: b.details?.pickup_address || b.transport?.returnAddress,
              address: b.details?.delivery_address || b.transport?.address || "",
            },
          },
        };
      });
    });
}
export function localBoardLanes(item: CapacityItem, dates: string[], records: InventoryRecord[]) {
  return layoutBoard(
    item,
    dates,
    records.filter((r) => !r.deleted && r.itemId === item.id).map((r) => r.booking),
  );
}
