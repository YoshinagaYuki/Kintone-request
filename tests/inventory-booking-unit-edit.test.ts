import { adminModel, adminRange, adminRecord, adminLocalBooking } from "../lib/inventory/admin-reservation";
import { assignBatchUnits } from "../lib/inventory/batch-unit-allocation";
import type { LocalBooking } from "../lib/inventory/custom-category";

import test from "node:test";
import assert from "node:assert/strict";
import { layoutBoard } from "../lib/inventory/board";
import { planBookingUnitEdit } from "../lib/inventory/booking-unit-edit";
import { applyInventoryEdits, type InventoryModel, type InventoryRecord } from "../lib/inventory/model";
import { resolveUnitNumber, slotSchedule } from "../lib/inventory/operations";
import { manualDateRange, manualSlotSchedule } from "../lib/inventory/manual-assignment";
import { inventoryUnitOptions, manualUnitOptions } from "../lib/inventory/unit-options";

const item = { id: "a", name: "あひるサンダーv2", total_count: 9, reserve_count: 0 };
function booking(id: string, number: number): InventoryRecord {
  return {
    itemId: item.id,
    booking: {
      key: id,
      id,
      group: id,
      unitNumber: number,
      kind: "request",
      status: "registered",
      start: "2026-12-26",
      end: "2026-12-27",
      delivery: "2026-12-25",
      pickup: "2026-12-28",
      from: "2026-12-23",
      to: "2027-01-05",
      staff: "担当",
      store: "店舗",
      managementNo: "1000",
      href: "",
    },
  };
}
function scene() {
  const old = booking("edited", 6),
    previous = booking("previous", 9);
  Object.assign(previous.booking, {
    start: "2026-12-19",
    end: "2026-12-20",
    delivery: "2026-12-18",
    pickup: "2026-12-21",
    from: "2026-12-16",
    to: "2026-12-23",
  });
  const existing = [previous, ...[1, 2, 3, 4, 5, 7, 8].map((n) => booking("busy" + n, n))];
  const records = [...existing, old];
  const model: InventoryModel = { items: [item], records, allRecords: records, staff: [], version: 1 };
  return { model, old, previous, existing };
}

test("the editor's buffer-only 9 stays selected through save, reload and another edit", () => {
  const { model, existing, old, previous } = scene();
  const initial = JSON.stringify(model);
  const { from, to } = manualDateRange(old.booking);
  const strict = inventoryUnitOptions(
    model,
    item.id,
    old.booking.from,
    old.booking.to,
    slotSchedule(existing),
  );
  const customer = inventoryUnitOptions(model, item.id, from, to, manualSlotSchedule(existing));
  assert.equal(strict[8].available, false);
  const options = manualUnitOptions(strict, customer);
  assert.equal(options[8].bufferOnly, true);
  assert.equal(options[8].available, true);
  assert.equal(options[7].available, false);
  assert.equal(options[5].bufferOnly, undefined);
  const unitNumber = resolveUnitNumber(model, old, 9, existing);
  const selected = { ...old, booking: { ...old.booking, unitNumber } };
  const plan = planBookingUnitEdit(model, [selected], [], existing, 9);
  assert.equal(plan.records[0].booking.unitNumber, 9);
  assert.equal(plan.patch.manualUnitOverride, true);
  assert.deepEqual(plan.patch.automaticUnitSlides, []);
  assert.deepEqual(plan.patch.unitSwitches, []);
  assert.deepEqual(plan.changes, []);
  assert.ok(plan.warnings.some((w) => w.includes("9号機") && w.includes("2026-12-23")));
  assert.deepEqual(plan.conflictSchedule.candidate, [
    { group_key: "edited", item_id: "a", unit_number: 9, occupied_from: from, occupied_to: to },
  ]);
  const [saved] = applyInventoryEdits(
    [old],
    [{ booking_key: "edited", patch: plan.patch, deleted: false }],
    [{ group_key: "edited", item_id: "a", unit_number: 9 }],
  );
  assert.equal(saved.booking.manualUnitOverride, true);
  assert.equal(saved.booking.unitNumber, 9);
  const board = layoutBoard(item, ["2026-12-23", from, to], [previous.booking, saved.booking]);
  assert.deepEqual(board[8].bookings.map((b) => b.key).sort(), ["edited", "previous"]);
  const reopened = planBookingUnitEdit({ ...model, records: [...existing, saved] }, [saved], [], existing, 9);
  assert.equal(reopened.records[0].booking.unitNumber, 9);
  assert.equal(reopened.patch.manualUnitOverride, true);
  assert.equal(JSON.stringify(model), initial);
});

test("real delivery, use, pickup and blocked conflicts still slide, without carrying the manual flag", () => {
  for (const d of ["2026-12-25", "2026-12-26", "2026-12-27", "2026-12-28", "blocked"]) {
    const { model, existing, old, previous } = scene();
    if (d === "blocked") Object.assign(previous.booking, { status: "blocked", to: "2026-12-25" });
    else Object.assign(previous.booking, { start: d, end: d, delivery: d, pickup: d, from: d, to: d });
    old.booking.manualUnitOverride = true;
    const unitNumber = resolveUnitNumber(model, old, 9, existing);
    const plan = planBookingUnitEdit(
      model,
      [{ ...old, booking: { ...old.booking, unitNumber } }],
      [],
      existing,
      9,
    );
    assert.equal(plan.records[0].booking.unitNumber, 6, d);
    assert.equal(plan.patch.manualUnitOverride, false);
    assert.equal(previous.booking.unitNumber, 9);
    assert.deepEqual(plan.warnings, []);
  }
});

test("auto, untouched numbers, and unassigned rows do not inherit a buffer exception", () => {
  const { model, existing, old } = scene();
  old.booking.unitNumber = 9;
  const same = planBookingUnitEdit(model, [old], [], existing, 9);
  assert.equal(same.records[0].booking.unitNumber, 6);
  assert.equal(same.patch.manualUnitOverride, false);
  const reselected = planBookingUnitEdit(model, [old], [], existing, 9, true);
  assert.equal(reselected.records[0].booking.unitNumber, 9);
  assert.equal(reselected.patch.manualUnitOverride, true);
  old.booking.manualUnitOverride = true;
  const auto = planBookingUnitEdit(model, [old], [], existing, "auto");
  assert.equal(auto.records[0].booking.unitNumber, 6);
  assert.equal(auto.patch.manualUnitOverride, false);
  const cleared = planBookingUnitEdit(
    model,
    [{ ...old, booking: { ...old.booking, unitNumber: null } }],
    [],
    existing,
    null,
  );
  assert.equal(cleared.records[0].booking.unitNumber, null);
  assert.equal(cleared.patch.manualUnitOverride, false);
});

test("a missing unit during the full period is never advertised as a buffer-only option", () => {
  const { model, old } = scene();
  model.items = [
    {
      ...item,
      schedule: [{ item_id: item.id, effective_date: "2027-01-01", total_count: 8, reserve_count: 0 }],
    },
  ];
  const { from, to } = manualDateRange(old.booking);
  const strict = inventoryUnitOptions(model, item.id, old.booking.from, old.booking.to, []);
  const customer = inventoryUnitOptions(model, item.id, from, to, []);
  const option = manualUnitOptions(strict, customer)[8];
  assert.equal(option.available, false);
  assert.equal(option.bufferOnly, undefined);
  assert.equal(option.reason, "保有数の対象外");
});

test("automatic sibling reassignment cannot overwrite the manually selected 9", () => {
  const { model, old, existing } = scene();
  const sibling = booking("sibling", 7);
  model.records.push(sibling);
  const selected = { ...old, booking: { ...old.booking, unitNumber: 9 } };
  const plan = planBookingUnitEdit(model, [selected, sibling], [], existing, 9);
  assert.deepEqual(
    plan.records.map((r) => r.booking.unitNumber),
    [9, 6],
  );
  assert.deepEqual(
    plan.patch.automaticUnitSlides.map((s) => [s.key, s.number]),
    [["sibling", 6]],
  );
  assert.equal(plan.patch.manualUnitOverride, true);
  assert.equal(sibling.booking.unitNumber, 7);
});

test("admin holds ignore transit and turnaround, while customer allocation keeps both", () => {
  const { model, old, previous } = scene();
  previous.booking.pickup = "2026-12-24";
  previous.booking.to = "2026-12-29";
  const source = { ...model, records: [previous], items: [{...item, total_count: 1}] };
  previous.booking.unitNumber = 1;
  const admin = adminModel(source);
  const next = adminRecord(old);
  assert.throws(() => assignBatchUnits(source, [old], ["auto"]));
  assert.throws(() => assignBatchUnits({...source, records: admin.records}, [next], ["auto"]));
  assert.equal(assignBatchUnits(admin, [next], ["auto"])[0].booking.unitNumber, 1);
  assert.equal(previous.booking.to, "2026-12-29");
  assert.equal(admin.records[0].booking.to, "2026-12-24");
  assert.equal(next.booking.from, "2026-12-25");
  assert.equal(next.booking.to, "2026-12-28");
  for (const choice of ["auto", 1]) {
    const busy = adminRecord({...previous, booking:{...previous.booking,pickup: next.booking.delivery}});
    assert.throws(() => assignBatchUnits(admin, [next], [choice], [busy]));
  }
});

test("admin calendar keeps 9 without confirmation when only shipping overlaps", () => {
  const { model, old, existing } = scene();
  const selected = adminRecord(old);
  selected.booking.unitNumber = 9;
  const plan = planBookingUnitEdit(adminModel(model), [selected], [], existing.map(adminRecord), 9, true);
  assert.deepEqual(plan.warnings, []);
  assert.equal(plan.records[0].booking.unitNumber, 9);
  assert.equal(plan.conflictSchedule.candidate[0].occupied_from, "2026-12-25");
});

test("admin range drops stale padding, respects disabled trips and explicit blocks", () => {
  const { old } = scene();
  const d = old.booking;
  assert.deepEqual(adminRange({...d,deliveryRequired:false,pickupRequired:false}),{from:d.start,to:d.end});
  assert.deepEqual(adminRange(d),{from:d.delivery,to:d.pickup});
  const local = adminLocalBooking({start_date:d.start,end_date:d.end,delivery_date:d.delivery,pickup_date:d.pickup,occupied_from:d.from,occupied_to:d.to} as LocalBooking);
  assert.equal(local.occupied_from,d.delivery);
  assert.equal(local.occupied_to,d.pickup);
  d.status = "blocked";
  assert.equal(adminRecord(old).booking.from,d.from);
});
