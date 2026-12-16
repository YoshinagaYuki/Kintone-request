import { shiftMonth } from "./calendar";
import { addDays, validDate } from "./gantt";
import { bookingLines } from "./local-equipment";
import type { LocalBooking } from "./custom-category";

export function localStart(b: LocalBooking) {
  return b.occupied_from ?? b.delivery_date ?? b.start_date;
}
export function localEnd(b: LocalBooking) {
  const to = b.occupied_to ?? b.pickup_date ?? b.end_date;
  return b.extension_possible ? [to, shiftMonth(b.end_date, 1)].sort()[1] : to;
}
export function localSlots(b: LocalBooking) {
  let slot = -1;
  return bookingLines(b).flatMap((line) =>
    Array.from({ length: line.quantity }, (_, i) => {
      slot++;
      const meta = b.transport?._copy?.slots?.[slot];
      const matches = meta?.item === line.item_id;
      return {
        slot,
        item: line.item_id,
        number: line.numbers[i] ?? null,
        source: matches ? meta.source : null,
        delivery: !!b.delivery_date && (!matches || meta.delivery !== false),
        hidden: !!b.hidden_slots?.includes(slot),
      };
    }),
  );
}

export type Handoffs = Map<string, Map<number, { id: string; slot: number }>>;

// A continuous, unshipped extension remains on the premises. Derive handoffs
// from active children. Cancelling a child restores the original return trip.
export function localHandoffs(rows: LocalBooking[]): Handoffs {
  const result: Handoffs = new Map();
  const byId = new Map(rows.filter((b) => !b.cancelled_at).map((b) => [b.id, b]));
  const cache = new Map<string, ReturnType<typeof localSlots>>();
  for (const child of byId.values()) {
    const copy = child.transport?._copy;
    if (!copy || !copy.parent || copy.parent === child.id) continue;
    const parent = byId.get(copy.parent);
    if (
      !parent ||
      parent.booking_status !== "registered" ||
      !validDate(parent.end_date) ||
      child.start_date !== addDays(parent.end_date, 1)
    )
      continue;
    const parents = cache.get(parent.id) ?? localSlots(parent);
    cache.set(parent.id, parents);
    for (const s of localSlots(child)) {
      if (s.hidden || s.delivery || s.source == null) continue;
      const p = parents[s.source];
      if (!p || p.hidden || p.item !== s.item || !p.number || p.number !== s.number) continue;
      const links = result.get(parent.id) ?? new Map<number, { id: string; slot: number }>();
      links.set(p.slot, { id: child.id, slot: s.slot });
      result.set(parent.id, links);
    }
  }
  return result;
}
export function localSlotRange(b: LocalBooking, s: ReturnType<typeof localSlots>[number], links: Handoffs) {
  const continued = !!links.get(b.id)?.has(s.slot);
  const onsite = !!b.transport?._copy && !s.delivery;
  const from = onsite ? b.start_date : localStart(b);
  const to = continued ? b.end_date : localEnd(b);
  return { from, to, continued };
}
