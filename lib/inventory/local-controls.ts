import { allocateLocalLines, localStart, localEnd } from "./local-allocation";
import { bookingLines } from "./local-equipment";
import type { LocalBooking } from "./custom-category";
import type { InventoryModel } from "./model";
import type { PuzzleMove } from "./unit-puzzle";
import { prepareUnitPuzzle } from "./unit-puzzle-server";

export function localSlotKey(key: unknown) {
  const match =
    typeof key === "string" && /^local:([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}):([0-9]{1,4})$/.exec(key);
  if (!match) throw Error("在庫表から予定を選択してください。");
  return { id: match[1], slot: Number(match[2]) };
}

type Unit = { slot: number; item_id: string; number: number };
type Change = { id: string; revision: number; slot?: number; possible?: boolean; units?: Unit[] };
type Input = {
  key: string;
  action: "hide" | "restore" | "extension" | "reassign";
  previous?: boolean;
  possible?: boolean;
  item_id?: string;
  moves?: PuzzleMove[];
  revision?: number;
  version?: number;
};

export function localControlPlan(
  input: Input,
  model: InventoryModel,
  bookings: LocalBooking[],
): { changes: Change[]; warnings: string[] } {
  const { id, slot } = localSlotKey(input.key);
  const found = model.allRecords.find((r) => r.booking.key === input.key);
  const b = bookings.find((row) => row.id === id);
  const stale = "在庫が更新されました。最新の予定を確認してください。";
  if (!b || !found || b.cancelled_at || !!found.deleted !== (input.action === "restore")) throw Error(stale);
  if (input.action === "reassign") {
    if (model.version !== input.version || input.item_id !== found.itemId || !Array.isArray(input.moves))
      throw Error(stale);
    const plan = prepareUnitPuzzle(model, found.itemId, input.moves);
    const physical = new Map<string, Change>();
    for (const candidate of plan.candidates) {
      const target = localSlotKey(candidate.booking.key);
      const original = bookings.find((x) => x.id === target.id);
      if (!original || !candidate.booking.unitNumber) throw Error(stale);
      const group = physical.get(target.id) ?? {
        id: target.id,
        revision: original.revision,
        units: [] as Unit[],
      };
      group.units!.push({ slot: target.slot, item_id: found.itemId, number: candidate.booking.unitNumber });
      physical.set(target.id, group);
    }
    return { changes: [...physical.values()], warnings: plan.warnings };
  }
  const change: Change = { id, revision: b.revision };
  if (input.action === "extension") {
    if (
      typeof input.possible !== "boolean" ||
      !!b.extension_possible !== input.previous ||
      !found.booking.managementNo ||
      b.booking_status !== "registered"
    )
      throw Error(stale);
    change.possible = input.possible;
    if (input.possible) {
      const lines = bookingLines(b);
      const check = allocateLocalLines(
        lines,
        lines,
        model.items,
        bookings.filter((o) => o.id !== id),
        localStart(b),
        localEnd({ ...b, extension_possible: true }),
        b.hidden_slots,
        { ...b, extension_possible: true },
      );
      let n = 0;
      for (const [i, l] of lines.entries())
        for (let j = 0; j < l.quantity; j++) {
          if (b.hidden_slots?.includes(n++)) continue;
          if (!l.numbers[j] || check[i].numbers[j] !== l.numbers[j])
            throw Error(
              "延長期間に別の予定、未割当または在庫不足があります。先に機器番号を確認してください。",
            );
        }
    }
  } else if (input.action === "hide" || input.action === "restore") {
    if (input.version !== model.version || (input.action === "hide" && input.revision !== b.revision))
      throw Error(stale);
    change.slot = slot;
    if (input.action === "restore") {
      const line = { item_id: found.itemId, quantity: 1, numbers: [found.booking.unitNumber ?? null] };
      const n = allocateLocalLines(
        [line],
        [{ numbers: [found.booking.unitNumber ?? "auto"] }],
        model.items,
        bookings,
        localStart(b),
        localEnd(b),
      )[0].numbers[0];
      if (!n) throw Error("空き番号を確保できませんでした。");
      change.units = [{ slot, item_id: found.itemId, number: n }];
    }
  } else throw Error("操作をもう一度選択してください。");
  return { changes: [change], warnings: [] };
}
