import { test } from "node:test";
import assert from "node:assert/strict";
import { salesLabel, salesMonth, paymentMonth } from "../lib/sales-month";
import { normalizeBillingMonth } from "../lib/billing-month";
import { extensionInput, extensionParsed } from "../lib/inventory/extensions/model";
test("sales month is explicit across years and independent of payment and event dates", () => {
  assert.equal(salesMonth("2027年1月分", "2026-01-03"), "2027-01");
  assert.equal(salesMonth("２０２６年１２月分", "2027-01-01"), "2026-12");
  assert.equal(salesLabel("2028-02"), "2028年2月分");
  assert.equal(paymentMonth("2026-12"), "2027年1月");
  assert.equal(paymentMonth("2027-01"), "2027年2月");
  assert.equal(salesMonth("1月分", "2026-12-01"), "2027-01");
  assert.equal(salesMonth("12月分", "2027-01-01"), "2026-12");
  for (const invalid of ["", "2026-", "2026-00", "2026-13", "2026年13月分"])
    assert.equal(salesMonth(invalid), "");
  assert.deepEqual(normalizeBillingMonth("2026年12月分"), {
    ok: true,
    sourceMonth: 12,
    billingMonth: 1,
    value: "12月分1月請求",
  });
});
test("extension retains the selected sales year", () => {
  const body = {
    id: "11111111-1111-4111-8111-111111111111",
    usage_end: "2027-02-02",
    pickup_date: "2027-02-03",
    billing_month: 12,
    billing_year: 2026,
  };
  assert.equal(
    extensionParsed({ 利用最終日: "2027-01-01" }, extensionInput(body))["◯月分として請求"],
    "2026年12月分",
  );
  assert.throws(() => extensionInput({ ...body, billing_year: 0 }));
});
