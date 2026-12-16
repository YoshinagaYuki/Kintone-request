import test from "node:test";
import assert from "node:assert/strict";
import { localBoardRecords } from "../lib/inventory/local-board";
import { localBookingInput, type LocalBooking } from "../lib/inventory/custom-category";
import { localCalendarEdit } from "../lib/inventory/local-calendar-edit";
import { localSharedInitial } from "../lib/inventory/local-shared-form";
import { localControlPlan } from "../lib/inventory/local-controls";
import {
  allocateLocalLines,
  localAllocationChoices,
  localStart,
  localEnd,
} from "../lib/inventory/local-allocation";
import { localCopyDefaults, localCopyInput } from "../lib/inventory/local-copy";
import { localShippingRecord } from "../lib/inventory/local-shipping";

const uuid = (n: number) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const product = uuid(1),
  second = uuid(2),
  staff = [{ id: uuid(3), name: "担当者" }];
const items = [
  { id: product, name: "機器A", total_count: 3, reserve_count: 1 },
  { id: second, name: "機器B", total_count: 1, reserve_count: 0 },
];
function booking(i = 1): LocalBooking {
  return localBookingInput({
    id: uuid(10 + i),
    item_id: product,
    quantity: 1,
    staff_id: staff[0].id,
    store_name: "店舗" + i,
    start_date: "2027-01-05",
    end_date: "2027-01-10",
    delivery_date: "2027-01-04",
    pickup_date: "2027-01-11",
    billing_month: "2027-01",
    rental_amount: 10900,
    delivery_fee: 5400,
    invoice_state: "paid",
    paid_date: "2027-01-04",
    details: { delivery_address: "東京都", slip_to: "delivery@example.com", pickup_phone: "09000000000" },
    revision: 2,
    booking_status: "registered",
    note: "お客様のご要望",
    unit_numbers: [i],
    transport: { _hold_note: "private", address: "東京都" },
    equipment_lines: [{ item_id: product, quantity: 1, numbers: [i] }],
  });
}
const key = (b: LocalBooking) => "local:" + b.id + ":0";
function model(rows: LocalBooking[]) {
  const allRecords = localBoardRecords(
    rows,
    staff,
    rows.map((b, i) => ({ booking_id: b.id, management_no: String(500 + i) })),
  );
  return { allRecords, records: allRecords.filter((r) => !r.deleted), items, staff, version: 9 };
}
const patch = {
  key: key(booking()),
  staff: staff[0].name,
  store: "会場",
  from: "2027-01-04",
  to: "2027-01-11",
  start: "2027-01-05",
  end: "2027-01-10",
  delivery: "2027-01-04",
  pickup: "2027-01-11",
  item_id: product,
  unit_number: 1,
  additions: [],
};
test("shared calendar handles additions, holds and arrangement but cannot replace customer or money", () => {
  const b = booking();
  const result = localBookingInput(
    localCalendarEdit(
      b,
      {
        ...patch,
        rental_amount: 1,
        delivery_fee: 1,
        invoice_state: "not_issued",
        note: "overwrite",
        transport: { address: "東京都", deliveryArrangement: "charter", deliveryTime: "09:30" },
        additions: [{ item_id: second, quantity: 1, screen_quantity: 0, numbers: ["auto"] }],
      },
      staff,
    ),
  );
  assert.equal(result.details.delivery_time, "09:30");
  assert.equal(result.details.slip_to, b.details?.slip_to);
  assert.equal(result.invoice_state, "paid");
  assert.equal(result.rental_amount, 10900);
  assert.equal(result.delivery_fee, 5400);
  assert.equal(result.note, b.note);
  assert.equal(result.quantity, 2);
  assert.throws(() => localCalendarEdit(b, { ...patch, key: key(booking(2)) }, staff));
  assert.throws(
    () =>
      localCalendarEdit(b, { ...patch, transport: { address: "", deliveryArrangement: "charter" } }, staff),
    /時刻/,
  );
  const hold = localBookingInput(
    localCalendarEdit(
      { ...b, booking_status: "hold" },
      { ...patch, holdPhase: "waiting_shipping", transport: { address: "", deliveryArrangement: "charter" } },
      staff,
    ),
  );
  assert.equal(hold.booking_status, "waiting_shipping");
  assert.equal(hold.details.delivery_arrangement, "charter");
});
test("internal note, customer message and carrier data have different destinations", () => {
  const b = booking();
  assert.equal(model([b]).records[0].booking.memo, "private");
  assert.equal(localSharedInitial(b, items, staff).customerRequests, b.note);
  assert.equal(
    localSharedInitial({ ...b, booking_status: "hold", note: "private" }, items, staff).customerRequests,
    "",
  );
  assert.equal(model([{ ...b, transport: undefined }]).records[0].booking.memo, "");
  const ship = localShippingRecord({ ...b, quantity: 2 }, "500", "機器A", "事業", "担当", ["機器A", "機器B"]);
  assert.match(String(ship["補足欄"].value), /機器A × 1台、機器B × 1台/);
  assert(!JSON.stringify(ship).includes("private"));
});
test("local number puzzle applies both moves, rejects a third-party conflict and checks versions", () => {
  const a = booking(1),
    b = booking(2),
    rows = [a, b],
    view = model(rows);
  const operation = {
    action: "reassign" as const,
    key: key(a),
    item_id: product,
    version: 9,
    moves: [
      { key: key(a), number: 2 },
      { key: key(b), number: 1 },
    ],
  };
  const plan = localControlPlan(operation, view, rows);
  assert.deepEqual(
    plan.changes.map((c) => c.units?.[0]?.number),
    [2, 1],
  );
  assert.throws(() => localControlPlan({ ...operation, moves: operation.moves.slice(0, 1) }, view, rows));
  assert.throws(() => localControlPlan({ ...operation, version: 8 }, view, rows));
  assert.deepEqual(a.unit_numbers, [1]);
});
test("restoring a hidden slot finds the remaining number, never a spare", () => {
  const a = { ...booking(), hidden_slots: [0] },
    b = { ...booking(2), equipment_lines: booking().equipment_lines },
    rows = [a, b];
  const op = { action: "restore" as const, key: key(a), version: 9 };
  assert.equal(localControlPlan(op, model(rows), rows).changes[0].units?.[0].number, 2);
  const full = [...rows, { ...booking(2), id: uuid(19) }];
  assert.throws(() => localControlPlan(op, model(full), full), /空き/);
  assert.throws(() => localControlPlan({ ...op, action: "hide", revision: 1 }, model([b]), [b]));
});
test("extension marker reserves one month without changing an occupied number", () => {
  const a = booking(),
    later = {
      ...booking(),
      id: uuid(15),
      start_date: "2027-01-21",
      end_date: "2027-01-22",
      delivery_date: null,
      pickup_date: null,
    };
  const op = { action: "extension" as const, key: key(a), previous: false, possible: true };
  assert.equal(localControlPlan(op, model([a]), [a]).changes[0].possible, true);
  assert.throws(() => localControlPlan(op, model([a, later]), [a, later]), /延長/);
  assert.equal(localEnd({ ...a, extension_possible: true }), "2027-02-10");
});
function extension() {
  const b = booking(),
    defaults = localCopyDefaults(b, "custom_" + "a".repeat(32), "751", items, staff, 9);
  const body = {
    ...defaults,
    id: uuid(27),
    status: "registered",
    billing_month: 2,
    numbers: [1],
    delivery_choices: [false, true],
    deliveryRequired: true,
    delivery: "2027-01-10",
    from: "2027-01-09",
    pickupRequired: true,
    pickup: "2027-01-22",
    end: "2027-01-21",
    to: "2027-01-23",
    additions: [{ item_id: product, unit_number: null }],
    rental_fee: "100",
    delivery_fee: "10",
  };
  return { b, defaults, body };
}
test("separate extension and additional delivery preserve a physical handoff, restore on cancel", () => {
  const { b, body, defaults } = extension();
  const child = localCopyInput(b, defaults, body, staff, "hash");
  assert.equal(child.invoice_state, "not_issued");
  assert.equal(child.paid_date, null);
  assert.equal(child.rental_amount, 100);
  assert.equal(child.delivery_fee, 10);
  assert.equal(child.details.slip_to, b.details?.slip_to);
  assert(!JSON.stringify(child).includes("private"));
  const lines = child.equipment_lines;
  child.equipment_lines = allocateLocalLines(
    lines,
    localAllocationChoices(lines, undefined, true),
    items,
    [b],
    localStart(child),
    localEnd(child),
    [],
    child,
  );
  assert.deepEqual(
    child.equipment_lines.map((l) => l.numbers[0]),
    [1, 2],
  );
  const [original, continuation, added] = model([b, child]).records.map((r) => r.booking);
  assert.equal(original.pickup, "");
  assert.equal(original.to, b.end_date);
  assert.equal(original.group, continuation.group);
  assert.equal(continuation.from, child.start_date);
  assert.equal(continuation.deliveryRequired, false);
  assert.equal(added.delivery, child.delivery_date);
  assert.equal(added.deliveryRequired, true);
  assert.equal(model([b, { ...child, cancelled_at: "2027-01-01" }]).records[0].booking.pickup, b.pickup_date);
  const after = localBookingInput(
    localCalendarEdit(
      child,
      {
        ...patch,
        key: key(child),
        start: child.start_date,
        end: child.end_date,
        from: child.start_date,
        to: child.occupied_to,
        delivery: "",
        pickup: child.pickup_date,
        deliveryRequired: false,
      },
      staff,
      [b, child],
    ),
  );
  assert.equal(after.delivery_date, child.delivery_date);
  assert.equal(after.occupied_from, child.occupied_from);
  assert.equal(b.rental_amount, 10900);
  assert.equal(b.invoice_state, "paid");
});
test("stale or invalid extensions do not silently charge or copy the old price", () => {
  const { b, defaults, body } = extension();
  for (const invalid of [
    { baseline: "old" },
    { start: b.end_date },
    { rental_fee: "" },
    { delivery_choices: [true] },
    { billing_month: 14 },
  ])
    assert.throws(() => localCopyInput(b, defaults, { ...body, ...invalid }, staff, "hash"));
  const held = localCopyInput(b, defaults, { ...body, status: "hold" }, staff, "hash");
  assert.equal(held.rental_amount, null);
  assert.equal(held.delivery_fee, 0);
});
