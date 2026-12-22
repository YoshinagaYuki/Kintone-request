import { localHandoffs, localSlots, localSlotRange } from "./local-slots";
export { localStart, localEnd } from "./local-slots";
import { stockOn, unitStart } from "./board";
import { type LocalEquipmentLine } from "./local-equipment";
import type { LocalBooking } from "./custom-category";
import type { CapacityItem } from "./availability";
import { validDate, addDays } from "./gantt";
// Distinguish an explicit "未割当" from an automatic or newly added slot.
export function localAllocationChoices(lines: LocalEquipmentLine[], raw: unknown, sharedForm: boolean) {
  return lines.map((line, index) => ({
    numbers: Array.from({ length: line.quantity }, (_, slot) => {
      const choice = Array.isArray(raw) ? raw[index]?.numbers?.[slot] : undefined;
      const n = line.numbers[slot];
      if (n != null) return n;
      return sharedForm || choice === "auto" || choice === undefined ? "auto" : "unassigned";
    }),
  }));
}

type Reservation = { repair?: boolean; from: string; to: string; number: number | null };
type Demand = {
  from: string;
  to: string;
  i: number;
  slot: number;
  choice: unknown;
  options: number[];
  continuous: boolean;
};
type Pool = { item: CapacityItem; busy: Reservation[]; requested: Demand[] };

// Compute availability only on boundaries of stock, usage and transport.
// Every requested machine overlaps the common rental period, but a machine
// already on site does not need the transit days for an additional shipment.
export function allocateLocalLines(
  lines: LocalEquipmentLine[],
  raw: { numbers?: unknown[] }[],
  items: CapacityItem[],
  bookings: LocalBooking[],
  from: string,
  to: string,
  hidden: number[] = [],
  candidate?: LocalBooking,
): LocalEquipmentLine[] {
  if (!validDate(from) || !validDate(to) || from > to) throw Error("確保期間を確認してください");
  const byId = new Map(items.map((item) => [item.id, item]));
  const links = localHandoffs(candidate ? [...bookings, candidate] : bookings);
  const current = candidate ? localSlots(candidate) : [];
  const result = lines.map((l) => ({
    ...l,
    numbers: Array.from({ length: l.quantity }, () => null as number | null),
  }));
  const pools = new Map<string, Pool>();
  let ordinal = 0;
  for (const [i, line] of lines.entries()) {
    const item = byId.get(line.item_id);
    if (!item) throw Error("商品を確認してください");
    const pool: Pool = pools.get(line.item_id) ?? { item, busy: [], requested: [] };
    pools.set(line.item_id, pool);
    for (let slot = 0; slot < line.quantity; slot++) {
      const index = ordinal++;
      if (hidden.includes(index)) continue;
      const choices = raw[i]?.numbers,
        choice = choices && slot < choices.length ? choices[slot] : "auto";
      const s = current[index];
      const range = candidate && s ? localSlotRange(candidate, s, links) : { from, to };
      const parent = candidate?.transport?._copy?.parent;
      const continuous =
        !!parent && s?.source != null && links.get(parent)?.get(s.source)?.id === candidate?.id;
      pool.requested.push({ i, slot, choice, options: [], continuous, ...range });
    }
  }
  for (const b of bookings) {
    if (b.cancelled_at) continue;
    for (const s of localSlots(b)) {
      const pool = pools.get(s.item);
      if (!pool || s.hidden) continue;
      const range = localSlotRange(b, s, links);
      if (range.from > to || range.to < from) continue;
      pool.busy.push({ ...range, number: s.number });
    }
  }
  for (const { item, busy, requested } of pools.values()) {
    if (!requested.length) continue;
    const first = unitStart(item);
    for (const r of item.repairs ?? []) {
      if (r.start_date <= to && (!r.end_date || r.end_date >= from))
        busy.push({ from: r.start_date, to: r.end_date ?? to, number: r.unit_number, repair: true });
    }
    const timeline = new Map<string, number>([[from, 0]]);
    for (const r of [...busy, ...requested]) {
      const count = "repair" in r && r.repair ? 0 : 1;
      const start = r.from > from ? r.from : from;
      timeline.set(start, (timeline.get(start) ?? 0) + count);
      if (r.to < to) {
        const after = addDays(r.to, 1);
        timeline.set(after, (timeline.get(after) ?? 0) - count);
      }
    }
    for (const { effective_date: d } of item.schedule ?? [])
      if (d > from && d <= to && !timeline.has(d)) timeline.set(d, 0);
    let occupied = 0;
    const limits = requested.map(() => 250);
    for (const d of [...timeline.keys()].sort()) {
      occupied += timeline.get(d)!;
      const usable = stockOn(item, d)?.usable ?? 0;
      let needed = false;
      for (const [i, r] of requested.entries()) {
        if (r.from <= d && d <= r.to) {
          needed = true;
          limits[i] = Math.min(limits[i], usable);
        }
      }
      const unavailable = busy.filter(
        (r) =>
          r.repair &&
          r.from <= d &&
          d <= r.to &&
          r.number != null &&
          r.number >= first &&
          r.number < first + usable,
      ).length;
      if (needed && occupied > usable - unavailable)
        throw Error("空き台数が足りません。機器・日程を確認してください");
    }
    for (const [i, r] of requested.entries()) {
      if (r.choice === null || r.choice === "unassigned") continue;
      const used = new Set(busy.filter((b) => b.from <= r.to && r.from <= b.to).map((b) => b.number));
      const free = Array.from({ length: Math.max(0, limits[i]) }, (_, i) => first + i).filter(
        (n) => n <= 250 && !used.has(n),
      );
      const n = Number(r.choice);
      r.options = free.includes(n) ? [n, ...free.filter((x) => x !== n)] : free;
    }
    // Prefer a continuation, then a valid manual choice. A short augmenting
    // path can move a flexible choice if a different slot has only one option.
    const ordered = requested
      .filter((r) => r.choice !== null && r.choice !== "unassigned")
      .sort(
        (a, b) =>
          Number(b.continuous) - Number(a.continuous) ||
          Number(b.options.includes(Number(b.choice))) - Number(a.options.includes(Number(a.choice))) ||
          a.options.length - b.options.length,
      );
    const assignments = new Map<number, Demand>();
    function place(r: Demand, seen: Set<number>): boolean {
      for (const n of r.options) {
        if (!seen.has(n) && !assignments.has(n)) {
          assignments.set(n, r);
          return true;
        }
      }
      for (const n of r.options) {
        if (seen.has(n)) continue;
        seen.add(n);
        const prior = assignments.get(n);
        if (prior && !prior.continuous && place(prior, seen)) {
          assignments.set(n, r);
          return true;
        }
      }
      return false;
    }
    for (const r of ordered) {
      if (!place(r, new Set())) throw Error("空き機器が確保できません。機器番号・日程を確認してください");
    }
    for (const [n, r] of assignments) {
      if (r.continuous && n !== r.choice)
        throw Error("延長する機器を同じ番号で確保できません。配送要否を確認してください。");
      result[r.i].numbers[r.slot] = n;
    }
  }
  return result;
}
