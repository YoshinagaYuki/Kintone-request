import test from "node:test";
import assert from "node:assert/strict";
import {
  localRequestKey,
  requestBrand,
  requestListLink,
  REQUEST_BRANDS,
  splitRequestKeys,
} from "../lib/rental-requests";
import { localAllocationChoices, allocateLocalLines } from "../lib/inventory/local-allocation";
import type { CapacityItem } from "../lib/inventory/availability";
import type { LocalBooking } from "../lib/inventory/custom-category";

const id = "11111111-1111-4111-8111-111111111111";
test("requests use the same three brand filters, preserving status, term and page", () => {
  assert.deepEqual(
    REQUEST_BRANDS.map((r) => r.name),
    ["オールマイト", "てずくーる", "ЯyoGame'S"],
  );
  for (const { slug } of REQUEST_BRANDS) {
    const url = new URL(
      requestListLink("春 & 夏", "pending", requestBrand(slug), 2),
      "https://example.invalid",
    );
    assert.equal(url.pathname, "/admin/requests");
    assert.deepEqual(Object.fromEntries(url.searchParams), {
      q: "春 & 夏",
      status: "pending",
      brand: slug,
      page: "2",
    });
  }
  assert.equal(requestBrand("../admin"), undefined);
  assert.equal(requestListLink("", undefined, undefined, -1), "/admin/requests");
});
test("all branches are validated before any archive operation", () => {
  assert.deepEqual(splitRequestKeys([id, "application-" + id, "local-" + id]), {
    nativeIds: [id],
    localKeys: ["application-" + id, "local-" + id],
  });
  for (const keys of [
    [],
    {},
    [id, "invalid"],
    [id, id],
    [id, false],
    ["application-" + id + ":0"],
    ["local-" + id + "/edit"],
  ])
    assert.equal(splitRequestKeys(keys), null);
  assert.equal(localRequestKey(id), null);
  assert.deepEqual(localRequestKey("local-" + id), { id, application: false });
  assert.deepEqual(localRequestKey("application-" + id), { id, application: true });
});
test("the server distinguishes reassignment from leaving a unit unassigned, including new application slots", () => {
  const lines = [{ item_id: id, quantity: 2, numbers: [null, null] }];
  const manual = localAllocationChoices(lines, [{ numbers: ["auto", null] }], false);
  assert.deepEqual(manual, [{ numbers: ["auto", "unassigned"] }]);
  const fresh = localAllocationChoices(lines, undefined, true);
  const item = {
    id,
    name: "テスト",
    unit_number_start: 11,
    total_count: 5,
    reserve_count: 1,
    schedule: [{ item_id: id, effective_date: "2026-12-18", total_count: 4, reserve_count: 1 }],
  } as CapacityItem;
  const existing = {
    id: "other",
    item_id: id,
    quantity: 1,
    unit_numbers: [11],
    start_date: "2026-12-20",
    end_date: "2026-12-23",
    occupied_from: "2026-12-17",
  } as LocalBooking;
  const allocate = (choice: typeof fresh) =>
    allocateLocalLines(lines, choice, [item], [existing], "2026-12-16", "2026-12-19")[0].numbers;
  assert.deepEqual(allocate(fresh), [12, 13]);
  assert.deepEqual(allocate(manual), [12, null]);
  assert.deepEqual(existing.unit_numbers, [11]);
});
