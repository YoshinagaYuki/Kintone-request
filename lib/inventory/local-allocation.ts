import { stockOn, unitStart } from "./board";
import { bookingLines, type LocalEquipmentLine } from "./local-equipment";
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

export function allocateLocalLines(
  lines: LocalEquipmentLine[],
  raw: { numbers?: unknown[] }[],
  items: CapacityItem[],
  bookings: LocalBooking[],
  from: string,
  to: string,
) {
  if (!validDate(from) || !validDate(to) || from > to) throw Error("確保期間を確認してください");
  const relevant = bookings.filter(
    (b) =>
      !b.cancelled_at &&
      (b.occupied_from ?? b.delivery_date ?? b.start_date) <= to &&
      (b.occupied_to ?? b.pickup_date ?? b.end_date) >= from,
  );
  const used = new Map<string, Set<number>>(),
    allocated = new Map<string, number>();
  for (const b of relevant)
    for (const l of bookingLines(b)) {
      const set = used.get(l.item_id) ?? new Set<number>();
      l.numbers.forEach((n) => {
        if (n) set.add(n);
      });
      used.set(l.item_id, set);
    }
  return lines.map((l, index) => {
    const item = items.find((i) => i.id === l.item_id);
    if (!item) throw Error("商品を確認してください");
    const checks = [
      from,
      ...(item.schedule
        ?.filter((s) => s.effective_date > from && s.effective_date <= to)
        .map((s) => s.effective_date) ?? []),
      ...relevant
        .flatMap((b) => [
          b.occupied_from ?? b.delivery_date ?? b.start_date,
          addDays(b.occupied_to ?? b.pickup_date ?? b.end_date, 1),
        ])
        .filter((d) => d > from && d <= to),
    ];
    const usable = Math.min(...checks.map((d) => stockOn(item, d)?.usable ?? 0)),
      remaining = Math.min(
        ...checks.map(
          (d) =>
            (stockOn(item, d)?.usable ?? 0) -
            relevant
              .filter(
                (b) =>
                  (b.occupied_from ?? b.delivery_date ?? b.start_date) <= d &&
                  (b.occupied_to ?? b.pickup_date ?? b.end_date) >= d,
              )
              .reduce(
                (n, b) =>
                  n +
                  bookingLines(b)
                    .filter((x) => x.item_id === l.item_id)
                    .reduce((q, x) => q + x.quantity, 0),
                0,
              ),
        ),
      );
    if (l.quantity + (allocated.get(l.item_id) ?? 0) > remaining)
      throw Error("空き台数が足りません。機器・日程を確認してください");
    allocated.set(l.item_id, (allocated.get(l.item_id) ?? 0) + l.quantity);
    const first = unitStart(item),
      set = used.get(l.item_id) ?? new Set<number>();
    const numbers = Array.from({ length: l.quantity }, (_, slot) => {
      const choices = raw[index]?.numbers,
        choice = choices && slot < choices.length ? choices[slot] : "auto";
      if (choice === "unassigned" || choice === null) return null;
      let n =
        choice === "auto"
          ? Array.from({ length: Math.min(250, Math.max(0, usable)) }, (_, i) => i + first).find(
              (v) => v <= 250 && !set.has(v),
            )
          : Number(choice);
      if (choice !== "auto" && (!n || n < first || n > 250 || n >= first + usable || set.has(n)))
        n = Array.from({ length: Math.min(250, Math.max(0, usable)) }, (_, i) => i + first).find(
          (v) => v <= 250 && !set.has(v),
        );
      if (!n || n < first || n > 250 || n >= first + usable || set.has(n))
        throw Error("空き機器が確保できません。機器番号・日程を確認してください");
      set.add(n);
      return n;
    });
    used.set(l.item_id, set);
    return { ...l, numbers };
  });
}
