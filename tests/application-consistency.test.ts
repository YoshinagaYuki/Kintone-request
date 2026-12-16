import type { InventoryRecord } from "../lib/inventory/model";
import { bookingDestination, bookingLink, destinationRange } from "../lib/inventory/booking-destination";

import test from "node:test";
import assert from "node:assert/strict";
import { eventShippingDates, reviewedEventPeriod } from "../lib/tezukuru-application";
import { requestKits } from "../lib/inventory/request-kits";
import { ganttEntry, type InventoryRequest } from "../lib/inventory/gantt";
import { rentalMetadata } from "../lib/inventory/rental-items";

test("staff can change dates without replacing the customer's event period", () => {
  const dates = eventShippingDates("2027-01-01", "2027-01-08");
  const approved = reviewedEventPeriod(dates.start, dates.end, "2026-12-28", "2027-01-11");
  assert.deepEqual(approved, { _inventory_usage_start: "2027-01-01", _inventory_usage_end: "2027-01-08" });
  const entry = ganttEntry(
    {
      id: "record",
      parsed_data: {
        ...approved,
        配送日付: "2026-12-28",
        集荷日付: "2027-01-11",
        _inventory_kit_names: ["キット"],
      },
      created_at: "2026-12-21",
      status: "registered",
    } as unknown as InventoryRequest,
    "tezukuru",
  );
  assert.equal(entry?.start, dates.start);
  assert.equal(entry?.end, dates.end);
  assert.equal(entry?.delivery, "2026-12-28");
  assert.equal(entry?.pickup, "2027-01-11");
});
test("same-day events and legitimately omitted legs keep valid boundaries", () => {
  const day = "2027-01-01";
  assert.deepEqual(reviewedEventPeriod(day, day, "", day), reviewedEventPeriod(day, day, day, null));
  assert.throws(() => reviewedEventPeriod(day, day, "2027-01-02", ""));
  assert.throws(() => reviewedEventPeriod(day, day, day, "2026-12-31"));
  assert.throws(() => reviewedEventPeriod(day, day, day, "not a date"));
});
const kits = [
  { id: "a", name: "キットA", is_active: true },
  { id: "b", name: "キットB", is_active: false },
];
test("request-specific kits resolve current names, archived items, overrides and quantities", () => {
  const parsed = rentalMetadata([{ item_id: "a", quantity: 3, name: "旧名称" }]);
  const lines = requestKits("id", parsed, kits, [
    { booking_key: "request:id:1", patch: { item_id: "b" } },
    { booking_key: "request:other:0", patch: { item_id: "b" } },
  ]);
  assert.deepEqual(lines, [
    { item_id: "a", quantity: 2, name: "キットA", inactive: false },
    { item_id: "b", quantity: 1, name: "キットB", inactive: true },
  ]);
  assert.deepEqual(
    requestKits("id", { _inventory_kit_names: ["キットA", "キットA", "キットB"] }, kits, []),
    lines,
  );
  assert.deepEqual(
    requestKits("id", { _inventory_rental_items: [], _inventory_kit_names: ["キットA"] }, kits, []),
    [],
  );
  assert.throws(() => requestKits("id", { _inventory_kit_names: ["不明"] }, kits, []));
});

test("the same inventory link opens the first visible item across businesses, not a matching hold or a hidden slot", () => {
  const id = "738f9980-f54d-4788-a4af-8518b739ecb2";
  const base: InventoryRecord["booking"] = {
    id,
    group: id,
    kind: "request",
    staff: "",
    store: "",
    managementNo: "10",
    status: "registered",
    from: "2026-12-27",
    to: "2027-01-03",
    start: "2027-01-01",
    end: "2027-01-02",
    delivery: "2026-12-29",
    pickup: "2027-01-03",
    href: "",
  };
  const records: InventoryRecord[] = [
    { itemId: "hold", booking: { ...base, key: `hold:${id}:0` } },
    { itemId: "hidden", booking: { ...base, key: `request:${id}:0` }, deleted: true },
    { itemId: "other", booking: { ...base, key: "request:739f9980-f54d-4788-a4af-8518b739ecb2:0" } },
    {
      itemId: "visible",
      booking: {
        ...base,
        key: `request:${id}:1`,
        from: "2026-12-27",
        delivery: "2026-12-29",
        start: "2027-01-01",
      },
    },
    { itemId: "blocked", booking: { ...base, key: `local:${id}:0`, status: "blocked" } },
    {
      itemId: "local",
      booking: {
        ...base,
        key: `local:${id}:1`,
        delivery: "2026-12-22",
        deliveryRequired: false,
        start: "2027-01-02",
      },
    },
  ];
  const native = bookingDestination(records, id, false),
    local = bookingDestination(records, id, true);
  assert.equal(native?.itemId, "visible");
  assert.equal(local?.itemId, "local");
  assert.equal(destinationRange(native, "quarter", "2026-12-16")?.start, "2026-12-29");
  assert.equal(destinationRange(local, "quarter", "2026-12-16")?.start, "2027-01-02");
  assert.equal(bookingDestination(records, "", false), undefined);
  assert.equal(bookingDestination(records, id.slice(0, -1), true), undefined);
  for (const category of ["allmight", "tezukuru", "custom_f00"]) {
    const link = bookingLink(category, id, "2026-12-29");
    assert.equal(link, `/admin/inventory/${category}?booking=${id}&start=2026-12-29`);
  }
});
