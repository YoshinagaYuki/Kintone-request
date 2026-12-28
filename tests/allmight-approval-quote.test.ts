import { test } from "node:test";
import assert from "node:assert/strict";
import { approvalQuote } from "../lib/allmight/approval-quote";
import { PRICING_TABLE } from "../lib/allmight/pricing";
import { PREFECTURES } from "../lib/inventory/shipping-policy";
const v2 = "あひるサンダーv2",
  crane = "クレーンゲーム";
const rates = {
  ...PRICING_TABLE,
  "JET Cola": {
    d3: 70000,
    d14: 105000,
    d21: 140000,
    month: 175000,
    extra: 12000,
  },
  "HAJI  Check": {
    d3: 50000,
    d14: 70000,
    d21: 90000,
    month: 100000,
    extra: 5000,
  },
};
const dates = { start: "2027-01-01", end: "2027-01-03" };
const quote = (names: string[], address = "東京都", days = 3) =>
  approvalQuote(
    names,
    { ...dates, end: "2027-01-" + String(days).padStart(2, "0") },
    { address },
    rates,
  )!;
test("inclusive rentals cap extension charges at the cheapest available pack", () => {
  for (const [d, n] of [
    [1, 40000],
    [3, 40000],
    [5, 60000],
    [7, 70000],
    [14, 70000],
    [15, 80000],
    [18, 90000],
    [22, 100000],
    [31, 100000],
  ])
    assert.equal(quote([v2], "東京都", d).rental, n);
  assert.equal(
    approvalQuote(
      [v2],
      { ...dates, end: "2027-02-01" },
      { address: "東京都" },
      rates,
    )?.rental,
    110000,
  );
  assert.equal(quote(["JET Cola"], "東京都", 7).rental, 105000);
  assert.equal(
    quote(["スティックキャッチ（大）", "スティックキャッチ（小）"]).rental,
    140000,
  );
  assert.equal(quote(["あひるサンダー", "あひるサンダー"]).rental, 50000);
  assert.equal(quote([v2, v2]).rental, 80000);
});
test("all nine products and all 47 prefectures have round trip tariffs", () => {
  for (const n of [
    "スティックキャッチ（大）",
    "スティックキャッチ（小）",
    "イライラスティック",
    "イライラスティックver.2",
    crane,
    v2,
    "あひるサンダー",
    "JET Cola",
    "HAJI  Check",
  ]) {
    for (const p of PREFECTURES) {
      const q = quote([n], p);
      assert.notEqual(q.rental, null, n);
      assert.notEqual(q.delivery, null, p);
    }
  }
  assert.equal(quote([v2], "東京都").delivery, 0);
  assert.equal(quote([v2], "新潟県").delivery, 15000);
  assert.equal(quote(["JET Cola"], "新潟県").delivery, 20000);
  assert.equal(quote(["HAJI Check"], "大阪府").delivery, 20000);
  assert.equal(quote([crane], "沖縄県").delivery, 160000);
  assert.equal(quote([crane, "JET Cola"], "北海道").delivery, 130000);
});
test("unpriced, one-way, charter and ambiguous routes remain manual", () => {
  assert.equal(quote(["未設定"]).rental, null);
  assert.equal(quote([v2], "").delivery, null);
  assert.equal(
    approvalQuote(
      [v2],
      { ...dates, pickupRequired: false },
      { address: "大阪府" },
      rates,
    )?.delivery,
    null,
  );
  assert.equal(
    approvalQuote(
      [v2],
      dates,
      { address: "大阪府", deliveryArrangement: "charter" },
      rates,
    )?.delivery,
    null,
  );
  assert.equal(
    approvalQuote(
      [v2],
      dates,
      { address: "大阪府", returnAddress: "東京都" },
      rates,
    )?.delivery,
    null,
  );
});
