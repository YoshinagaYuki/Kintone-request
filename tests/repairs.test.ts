import test from "node:test";
import assert from "node:assert/strict";
import { repairRecords, repairConflict } from "../lib/inventory/repairs";
import { automaticNumberAvailable } from "../lib/inventory/operations";
import { allocateLocalLines } from "../lib/inventory/local-allocation";
import { layoutBoard } from "../lib/inventory/board";
import type { InventoryModel, InventoryRecord } from "../lib/inventory/model";

const start = "2027-01-04",
  end = "2027-01-06";
const repair = { id: "r", item_id: "item", unit_number: 1, start_date: start, end_date: end, note: "" };
const item = { id: "item", name: "機器", total_count: 2, reserve_count: 0 };
const records = repairRecords([repair], [item]);
const model: InventoryModel = { items: [item], records, allRecords: records, version: 2, staff: [] };
function rental(day: string): InventoryRecord {
  return {
    itemId: item.id,
    booking: {
      key: "b",
      id: "b",
      group: "b",
      kind: "request",
      status: "registered",
      staff: "",
      store: "",
      managementNo: "123",
      unitNumber: 1,
      deliveryRequired: false,
      pickupRequired: false,
      start: day,
      end: day,
      from: day,
      to: day,
      delivery: "",
      pickup: "",
      href: "",
    },
  };
}
test("repair is fixed, inclusive, no extra turnaround, both allocation modes", () => {
  for (const adminReservation of [true, false]) {
    const m = { ...model, adminReservation };
    for (const d of [start, end]) {
      assert.equal(automaticNumberAvailable(m, rental(d), 1), false);
      assert.equal(automaticNumberAvailable(m, rental(d), 2), true);
    }
    assert.equal(automaticNumberAvailable(m, rental("2027-01-07"), 1), true);
    assert.equal(automaticNumberAvailable(m, rental("2027-01-03"), 1), adminReservation); // customer bookings also require turnaround time
  }
  assert.equal(
    layoutBoard(
      item,
      [start, end],
      records.map((r) => r.booking),
    )[0].bookings[0].repair?.id,
    "r",
  );
  assert.match(repairConflict([rental(end)], repair)!, /123/);
  assert.equal(repairConflict(records, repair), undefined);
  assert.match(repairConflict([rental("2030-01-01")], { ...repair, end_date: null })!, /123/);
});
test("custom assignment skips a repaired machine and reserve repairs do not reduce normal stock", () => {
  const allocate = (unit_number: number, total_count: number, reserve_count: number) =>
    allocateLocalLines(
      [{ item_id: item.id, quantity: 1, numbers: [1] }],
      [{ numbers: [1] }],
      [{ ...item, total_count, reserve_count, repairs: [{ ...repair, unit_number, end_date: null }] }],
      [],
      start,
      end,
    );
  assert.equal(allocate(1, 2, 0)[0].numbers[0], 2);
  assert.throws(() => allocate(1, 1, 0), /空き/);
  assert.equal(allocate(2, 2, 1)[0].numbers[0], 1);
});
test("moving a repair checks the destination and releases the original machine", () => {
  const moved = { ...repair, unit_number: 2 };
  const reserved = rental(end);
  assert.equal(repairConflict([...records, reserved], moved), undefined);
  reserved.booking.unitNumber = 2;
  assert.match(repairConflict([...records, reserved], moved)!, /123/);
  const updated = repairRecords([moved], [item]);
  const after = { ...model, records: updated, allRecords: updated };
  assert.equal(automaticNumberAvailable(after, rental(start), 1), true);
  assert.equal(automaticNumberAvailable(after, rental(start), 2), false);
});
