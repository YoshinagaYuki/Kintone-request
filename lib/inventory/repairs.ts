import type { InventoryRecord } from "./model";
import { unitSegments } from "./unit-switches";
import { occupiedCycle } from "./occupied-cycle";

export type Repair = {
  id: string;
  item_id: string;
  unit_number: number;
  start_date: string;
  end_date: string | null;
  note: string;
};
export const openRepairEnd = "9999-12-31";

export function repairRecords(rows: Repair[], items: { id: string }[]): InventoryRecord[] {
  const ids = new Set(items.map((i) => i.id));
  return rows
    .filter((r) => ids.has(r.item_id))
    .map((repair) => {
      const id = "repair:" + repair.id,
        end = repair.end_date ?? openRepairEnd;
      return {
        itemId: repair.item_id,
        booking: {
          repair,
          key: id,
          id,
          group: id,
          kind: "imported",
          status: "blocked",
          staff: "貸出停止",
          store: "故障・修理中",
          managementNo: "",
          unitNumber: repair.unit_number,
          deliveryRequired: false,
          pickupRequired: false,
          start: repair.start_date,
          from: repair.start_date,
          end,
          to: end,
          delivery: "",
          pickup: "",
          href: "",
        },
      };
    });
}

export function repairConflict(records: InventoryRecord[], r: Repair) {
  for (const { itemId, booking, deleted } of records) {
    if (deleted || itemId !== r.item_id || booking.repair?.id === r.id) continue;
    for (const b of unitSegments(booking)) {
      if (b.unitNumber !== r.unit_number) continue;
      const { from, to } = occupiedCycle(b);
      if (from <= (r.end_date ?? openRepairEnd) && to >= r.start_date) {
        const label = b.repair
          ? "登録済みの修理"
          : b.managementNo
            ? "管理番号 " + b.managementNo
            : b.store || "別の予定";
        return (
          label +
          "（" +
          from +
          " ～ " +
          (to === openRepairEnd ? "未定" : to) +
          "）と重なります。先に予定の番号か期間を変更してください。"
        );
      }
    }
  }
}
