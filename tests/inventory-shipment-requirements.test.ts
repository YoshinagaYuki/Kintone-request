import { test } from "node:test";
import assert from "node:assert/strict";
import { ALLMIGHT_FMT_LABELS as L, equipmentLabel } from "../lib/allmight-fmt";
import {
  activeShippingDates,
  activeTransport,
  parseActiveTransport,
  readShippingRequirements,
  bothRequired,
} from "../lib/inventory/shipment-requirements";
import { approvalShippingDates, shipmentCorrectionLabels } from "../lib/inventory/approval-shipping-dates";
import {
  confirmationMapping,
  applyConfirmationShipping,
  omitDisabledConfirmationShipping,
} from "../lib/inventory/confirmation-shipping";
import { ganttEntry, type InventoryRequest } from "../lib/inventory/gantt";
import { rentalHoldDates, rentalHoldError } from "../lib/inventory/rental-hold-dates";
import {
  followMonthlyShipping,
  monthlyBills,
  monthlyParsed,
  validateMonthlyBills,
} from "../lib/inventory/monthly-billing";
import { adaptLocalSharedForm } from "../lib/inventory/local-shared-form";
import { localShippingRecord } from "../lib/inventory/local-shipping";
import type { LocalBooking } from "../lib/inventory/custom-category";
import { buildKintoneRecord, type FieldMapping, type KintoneRecord } from "../lib/kintone/mapper";
import { assertOmittedShipping } from "../lib/kintone/omitted-shipping";
import { upsertShippingRecord } from "../lib/kintone/shipping";

const days = { start: "2027-01-04", end: "2027-01-31", delivery: "2027-01-03", pickup: "2027-02-01" };
const booking = {
  [L.usageStart]: days.start,
  [L.usageEnd]: days.end,
  [L.deliveryDate]: days.delivery,
  [L.pickupDate]: days.pickup,
  [L.deliveryAddress]: "東京都",
  [L.pickupAddress]: "神奈川県",
  [L.agencyName]: "テスト",
  [L.eventBooth]: "会場",
  [L.billingMonth]: "2027年1月分",
  [equipmentLabel(1)]: "JET Cola",
  _internal_rental_fee: 70000,
  _approved_delivery_fee: 20000,
};
const transport = {
  address: "東京都",
  returnAddress: "神奈川県",
  outboundDays: 2,
  returnDays: 3,
  deliveryArrangement: "charter",
  deliveryTime: "09:00",
  pickupArrangement: "charter",
  pickupTime: "18:00",
} as const;
const mapping: FieldMapping = {
  mappings: [
    { fmt_label: L.deliveryDate, kintone_code: "納品_日付", kintone_type: "DATE", required: true },
    { fmt_label: L.pickupDate, kintone_code: "集荷_日付", kintone_type: "DATE", required: true },
    {
      fmt_label: L.deliveryAddress,
      kintone_code: "納品_住所",
      kintone_type: "SINGLE_LINE_TEXT",
      required: true,
    },
    { fmt_label: L.pickupAddress, kintone_code: "集荷_住所", kintone_type: "SINGLE_LINE_TEXT", required: true },
  ],
  constants: [
    { kintone_code: "手配種別", value: "通常配送" },
    { kintone_code: "集荷_手配種別", value: "通常配送" },
  ],
};

function checkLegs(r: KintoneRecord, delivery: boolean, pickup: boolean) {
  assert.equal(r.手配種別.value, delivery ? "チャーター便" : "手配不要");
  assert.equal(r.集荷_手配種別.value, pickup ? "チャーター便" : "手配不要");
  assert.equal(r.納品_時間.value, delivery ? "09:00" : "");
  assert.equal(r.集荷_時刻.value, pickup ? "18:00" : "");
  assert.equal(r.納品_日付.value, delivery ? days.delivery : "");
  assert.equal(r.集荷_日付.value, pickup ? days.pickup : "");
  assert.equal(r.納品_住所.value, delivery ? "東京都" : "");
  assert.equal(r.集荷_住所.value, pickup ? "神奈川県" : "");
}

for (const deliveryRequired of [true, false])
  for (const pickupRequired of [true, false]) {
    const choice = { deliveryRequired, pickupRequired },
      title = JSON.stringify(choice);
    test("quick hold, transport and dates " + title, () => {
      const hold = rentalHoldDates(
        { delivery: days.start, pickup: days.end },
        { delivery: "", pickup: "" },
        [],
        choice,
      );
      assert.equal(rentalHoldError(hold), "");
      assert.deepEqual(hold, {
        ...activeShippingDates(days, choice),
        ...choice,
        from: deliveryRequired ? days.delivery : days.start,
        to: pickupRequired ? days.pickup : days.end,
      });
      const out = activeTransport(transport, choice);
      assert.equal(out.address, deliveryRequired ? transport.address : "");
      assert.equal(out.returnAddress, pickupRequired ? transport.returnAddress : undefined);
      assert.equal(out.outboundDays, deliveryRequired ? 2 : undefined);
      assert.equal(out.returnDays, pickupRequired ? 3 : undefined);
      assert.equal(transport.deliveryTime, "09:00");
      const rows = validateMonthlyBills(
        monthlyBills(days.start, "2027-02-13", days.delivery, "2027-02-14").map((r) =>
          activeShippingDates(r, choice),
        ),
      );
      assert.equal(monthlyParsed(booking, rows[0], "root", 0)._inventory_delivery_required, deliveryRequired);
      assert.equal(monthlyParsed(booking, rows[1], "root", 1)._inventory_pickup_required, pickupRequired);
    });
    for (const app of [10, 49])
      test("approval and inventory confirmation in App " + app + " " + title, () => {
        const submitted = { ...booking, ...(app === 49 ? { _inventory_kit_names: ["セット"] } : {}) };
        const approved = approvalShippingDates(submitted, { ...days, requirements: choice }, app);
        assert.equal(approved._internal_rental_fee, 70000);
        assert.equal(approved._approved_delivery_fee, 20000);
        const entry = ganttEntry(
          { id: "sample", parsed_data: approved } as InventoryRequest,
          app === 49 ? "tezukuru" : "allmight",
        )!;
        assert.equal(entry.start, days.start);
        assert.equal(entry.end, days.end);
        assert.equal(entry.from, deliveryRequired ? days.delivery : days.start);
        assert.equal(entry.to, pickupRequired ? days.pickup : days.end);
        const confirmed = omitDisabledConfirmationShipping(
          {
            ...submitted,
            _inventory_confirmation_keys: ["hold:key:0"],
            _inventory_delivery_required: deliveryRequired,
            _inventory_pickup_required: pickupRequired,
          },
          deliveryRequired,
          pickupRequired,
        );
        for (const data of [approved, confirmed]) {
          const parsed = { ...data, _inventory_transport: parseActiveTransport(transport, choice) };
          const mapped = buildKintoneRecord(
            data as Record<string, string>,
            confirmationMapping(mapping, parsed),
          );
          if (!mapped.ok) assert.fail(mapped.errors.join(","));
          applyConfirmationShipping(mapped.record, parsed, mapping);
          checkLegs(mapped.record, deliveryRequired, pickupRequired);
        }
      });
    test("custom business local record and App 11 " + title, () => {
      const id = "11111111-1111-4111-8111-111111111111";
      const base = {
        id,
        item_id: id,
        staff_id: id,
        unit_numbers: [9],
        quantity: 1,
        booking_status: "hold",
        delivery_date: null,
        pickup_date: null,
        transport,
      } as unknown as LocalBooking;
      const raw_text = Object.entries(booking)
        .map(([k, v]) => k + "：" + v)
        .join("\n");
      const saved = adaptLocalSharedForm(
        { raw_text, company_staff_name: "テスト担当", shipping_requirements: choice, transport },
        [{ id, name: "JET Cola" }],
        [{ id, name: "テスト担当" }],
        base,
      );
      assert.equal(saved.delivery_date, deliveryRequired ? days.delivery : null);
      assert.equal(saved.pickup_date, pickupRequired ? days.pickup : null);
      assert.deepEqual(saved.unit_numbers, [9]);
      const record = localShippingRecord(
        { ...base, ...saved, booking_status: "registered" } as LocalBooking,
        "9876",
        "JET Cola",
        "テスト事業",
        "テスト担当",
      );
      checkLegs(record, deliveryRequired, pickupRequired);
    });
  }

test("invalid choices fail closed, old holds keep their requirements, only enabled charters need times", () => {
  for (const input of [
    null,
    [],
    false,
    0,
    "false",
    { deliveryRequired: true },
    { deliveryRequired: "false", pickupRequired: true },
  ]) {
    assert.throws(() => readShippingRequirements(input), /要否/);
  }
  const pickupOnly = { deliveryRequired: false, pickupRequired: true };
  assert.deepEqual(readShippingRequirements(undefined, pickupOnly), pickupOnly);
  assert.doesNotThrow(() => parseActiveTransport({ ...transport, deliveryTime: "" }, pickupOnly));
  assert.throws(() => parseActiveTransport({ ...transport, pickupTime: "" }, pickupOnly), /集荷/);
  assert.throws(
    () => approvalShippingDates(booking, { ...days, requirements: bothRequired }, 10, true),
    /対象外/,
  );
  assert.throws(
    () => approvalShippingDates(booking, { ...days, requirements: bothRequired }, 10, false, "parent"),
    /対象外/,
  );
  assert.deepEqual(shipmentCorrectionLabels(bothRequired, pickupOnly), { [L.deliveryDate]: "配送不要" });
  assert.deepEqual(shipmentCorrectionLabels(pickupOnly, pickupOnly), {});
});

test("App 11 retries clear old dates and times and verify the saved dropdown even for App 49", async (t) => {
  const oldDomain = process.env.KINTONE_DOMAIN,
    oldToken = process.env.KINTONE_API_TOKEN;
  process.env.KINTONE_DOMAIN = "test.invalid";
  process.env.KINTONE_API_TOKEN = "fixture";
  t.after(() => {
    if (oldDomain === undefined) delete process.env.KINTONE_DOMAIN;
    else process.env.KINTONE_DOMAIN = oldDomain;
    if (oldToken === undefined) delete process.env.KINTONE_API_TOKEN;
    else process.env.KINTONE_API_TOKEN = oldToken;
  });
  const source = {
    手配種別: { value: "手配不要" },
    集荷_手配種別: { value: "通常配送" },
    集荷_日付: { value: days.pickup },
  };
  const row: KintoneRecord = {
    管理番号: { value: "123" },
    納品_日付: { value: days.delivery },
    納品_時間: { value: "11:00" },
  };
  let wrong = false;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(new URL(url).hostname, "test.invalid");
    if (url.includes("records.json")) return Response.json({ records: [{ $id: { value: "45" } }] });
    if (init.method === "PUT") {
      Object.assign(row, JSON.parse(String(init.body)).record);
      return Response.json({ revision: "2" });
    }
    assert.equal(init.method, "GET");
    return Response.json({ record: wrong ? { ...row, 手配種別: { value: "通常配送" } } : row });
  });
  assert.throws(() => assertOmittedShipping(source, row, 49), /配送不要/);
  await upsertShippingRecord("123", source, { verifyDates: false });
  assert.equal(row.納品_日付.value, "");
  assert.equal(row.納品_時間.value, "");
  assert.equal(row.集荷_手配種別.value, "通常配送");
  assert.equal(row.集荷_日付.value, days.pickup);
  wrong = true;
  await assert.rejects(upsertShippingRecord("123", source, { verifyDates: false }), /配送不要/);
});

test("switching transport back on restores only default monthly dates and preserves custom fees and dates", () => {
  const noShipping = { ...days, delivery: "", pickup: "" };
  const row = monthlyBills(days.start, days.end);
  const end = "2027-02-16";
  const withPickup = { ...days, end, pickup: "2027-02-17" };
  const rows = followMonthlyShipping(row, noShipping, withPickup);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].delivery, days.delivery);
  assert.equal(rows[0].pickup, "");
  assert.equal(rows[1].delivery, "");
  assert.equal(rows[1].pickup, withPickup.pickup);
  rows[0].sales = "12000";
  rows[1].pickup = "2027-02-19";
  const revised = followMonthlyShipping(rows, withPickup, {
    ...withPickup,
    delivery: "2027-01-02",
    pickup: "2027-02-18",
  });
  assert.equal(revised[0].sales, "12000");
  assert.equal(revised[0].delivery, "2027-01-02");
  assert.equal(revised[1].pickup, "2027-02-19");
});

test("App 49 keeps event dates without a physical kit when both legs are omitted", () => {
  const record: Record<string, { value: string }> = {};
  applyConfirmationShipping(
    record,
    {
      _inventory_shipping_choice: true,
      _inventory_delivery_required: false,
      _inventory_pickup_required: false,
      _inventory_usage_start: days.start,
      _inventory_usage_end: days.end,
    },
    mapping,
  );
  assert.equal(record.日付_0.value, days.start);
  assert.equal(record.日付_1.value, days.end);
  assert.equal(record.納品_日付.value, "");
  assert.equal(record.集荷_日付.value, "");
});
