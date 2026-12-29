import { test } from "node:test";
import assert from "node:assert/strict";
import { boardSummary, usagePeriod, toListRow, type BoardRecord } from "../lib/request-board";
import {
  both,
  canReadArrangement,
  indexSources,
  legacyStates,
  needsLegacyLookup,
  readLegacyStates,
  sourceStates,
  type BoardSource,
} from "../lib/request-arrangements";
import { requestListLink } from "../lib/rental-requests";

const id = "00000000-0000-4000-8000-000000000001";
const row: BoardRecord = {
  id,
  management_no: "1402",
  status: "registered",
  brand: "allmight",
  staff_review_state: null,
  created_at: "2026-12-13T12:00:00Z",
  applicant_name: "申請者",
  applicant_email: null,
  staff_name: "営業担当",
  store_name: "店舗",
  form_type_name: "オールマイト",
  category: null,
  summary: {
    "機器商品①": "JET Cola",
    "機器商品②": "JET Cola",
    "機器商品⑤": "あひるサンダーv2",
    利用開始日: "2027-01-04",
    利用最終日: "2027-01-31",
    配送日付: "2027-01-01",
    集荷日付: "2027-02-02",
  },
};
const source: BoardSource = {
  case_key: "request:" + id,
  business: "allmight",
  management_no: "1402",
  data: row.summary!,
  no_delivery: false,
  no_pickup: false,
  rental_owned: false,
  delivery: null,
  pickup: null,
  cached: { found: true, delivery: { number: "1234-1234" }, pickup: { number: "" } },
};
test("board presents actual rental dates, grouped content, independent staff and approved number", () => {
  const view = toListRow(row);
  assert.deepEqual(view.period, ["2027/01/04（月）", "01/31（日）"]);
  assert.deepEqual(view.contents, ["JET Cola × 2", "あひるサンダーv2 × 1"]);
  assert.equal(view.staff_name, "営業担当");
  assert.equal(view.applicant_name, "申請者");
  assert.equal(view.management_no, "1402");
  assert.ok(!("summary" in view) && !("category" in view));
});
test("Tezukuru includes materials and kits; zero amounts are not treated as one", () => {
  const fields = {
    コンテンツ1: "星",
    数量1: "0",
    コンテンツ2: "花",
    数量2: "130",
    コンテンツ10: "花",
    数量10: 55,
    配送日付: "2026-12-31",
    集荷日付: "2027-01-03",
    _inventory_kit_names: ["旧商品"],
    _inventory_rental_items: [{ name: "シールLAB", quantity: 2 }],
  };
  assert.deepEqual(boardSummary("tezukuru", fields), {
    contents: ["花 × 185", "シールLAB × 2"],
    start: "2027-01-01",
    end: "2027-01-02",
  });
  const saved = boardSummary("tezukuru", {
    ...fields,
    _inventory_usage_start: "2026-12-31",
    _inventory_usage_end: "2027-01-01",
  });
  assert.equal(saved.start, "2026-12-31");
  assert.equal(saved.end, "2027-01-01");
  assert.deepEqual(
    boardSummary("tezukuru", { _inventory_rental_items: [], _inventory_kit_names: ["キット", "キット"] })
      .contents,
    ["キット × 2"],
  );
});
test("local items and cross-year ranges do not invent dates", () => {
  const info = boardSummary("ryogames", {
    items: [
      { name: "餅つき", quantity: "2" },
      { name: "餅つき", quantity: 1 },
    ],
    start: "2026-12-31",
    end: "2027-01-02",
  });
  assert.deepEqual(info.contents, ["餅つき × 3"]);
  assert.equal(usagePeriod(info.start, info.end), "2026/12/31（木） 〜 2027/01/02（土）");
  assert.equal(usagePeriod(info.start, info.start), "2026/12/31（木）");
  assert.equal(usagePeriod(info.end, info.start), "日程要確認");
  assert.equal(boardSummary("allmight", { 利用開始日: "2027-02-29" }).start, "");
  assert.equal(usagePeriod("", ""), "利用期間未設定");
});
test("empty, pickup-only, delivery-only and two-way tracking are independent; deliberate clears win", () => {
  assert.deepEqual(sourceStates(source), { delivery: "arranged", pickup: "missing" });
  const pickup = { number: " ０８０−１２３４ " };
  assert.deepEqual(sourceStates({ ...source, delivery: { number: "" }, pickup }, both("arranged")), {
    delivery: "missing",
    pickup: "arranged",
  });
  assert.deepEqual(
    sourceStates({ ...source, delivery: { number: "　" }, pickup: { number: "   " } }),
    both("missing"),
  );
  assert.deepEqual(sourceStates({ ...source, pickup }), both("arranged"));
  assert.deepEqual(sourceStates({ ...source, delivery: { number: "後日確認" } }), {
    delivery: "unknown",
    pickup: "missing",
  });
  assert.deepEqual(sourceStates({ ...source, rental_owned: true }, both("missing")), sourceStates(source));
});
test("missing or ambiguous records are not presented as unarranged or confirmed", () => {
  assert.deepEqual(sourceStates({ ...source, cached: null }), both("unknown"));
  assert.deepEqual(
    sourceStates({ ...source, cached: { ...source.cached!, ambiguous: true }, pickup: { number: "88" } }),
    { delivery: "unknown", pickup: "arranged" },
  );
  assert.deepEqual(
    sourceStates({ ...source, no_delivery: true, no_pickup: true }, both("arranged")),
    both("none"),
  );
  assert.equal(sourceStates({ ...source, data: { ...source.data, _monthly_index: 1 } }).delivery, "none");
  assert.equal(
    sourceStates({ ...source, data: { ...source.data, _inventory_pickup_required: false } }).pickup,
    "none",
  );
  assert.equal(
    sourceStates({
      ...source,
      data: {
        "機器商品①": "商品",
        利用最終日: "2026-12-31",
        _dsp_handoffs: [{ start: "2027-01-01", slot: 0 }],
      },
    }).pickup,
    "none",
  );
  assert.deepEqual(
    sourceStates({
      ...source,
      business: "ryogames",
      data: { items: [{ name: "テスト", quantity: 1 }], _dsp_slots: { "0": { delivery: false } } },
    }),
    { delivery: "none", pickup: "missing" },
  );
});
test("permissions, case id, business and unique management number are all required", () => {
  const access = { apps: new Set([10]), categories: new Set(["custom"]) };
  assert.equal(canReadArrangement(row, access), true);
  assert.equal(canReadArrangement({ ...row, brand: "tezukuru" }, access), false);
  assert.equal(canReadArrangement({ ...row, brand: "tezukuru" }, "master"), true);
  assert.equal(canReadArrangement({ ...row, status: "pending" }, "master"), false);
  assert.equal(canReadArrangement({ ...row, management_no: null }, "master"), false);
  const local = { ...row, id: "local-" + id, brand: "ryogames", category: "custom" };
  assert.equal(canReadArrangement(local, access), true);
  assert.equal(canReadArrangement({ ...local, category: "other" }, access), false);
  assert.equal(indexSources([row], [source, { ...source, business: "tezukuru" }]).size, 1);
  assert.equal(indexSources([row], [source, source]).size, 0);
  assert.equal(indexSources([row], [{ ...source, case_key: "request:other" }]).size, 0);
  assert.equal(indexSources([local], [{ ...source, case_key: "local:" + id, business: "ryogames" }]).size, 1);
});
test("batched legacy lookup respects warehouse blanks, rejects duplicates and falls back only on absence", async () => {
  const rec = {
    管理番号: { value: "1402" },
    tracking_no_ship: { value: "" },
    tracking_no_pickup: { value: "012-3333" },
  };
  assert.deepEqual(legacyStates([rec, rec])["1402"], both("unknown"));
  const calls: [number, string[]][] = [];
  const second = { ...source, case_key: "request:next", management_no: "1403" };
  const external = await readLegacyStates([source, second], 11, async (app, numbers) => {
    calls.push([app, numbers]);
    return app === 11 ? legacyStates([rec]) : { "1403": both("arranged") };
  });
  assert.deepEqual(calls, [
    [11, ["1402", "1403"]],
    [10, ["1403"]],
  ]);
  assert.deepEqual(sourceStates(source, external.get(source.case_key)), {
    delivery: "missing",
    pickup: "arranged",
  });
  assert.deepEqual(external.get(second.case_key), both("arranged"));
});
test("changing pages keeps the selected brand, query, filter and numeric direction", () => {
  assert.equal(
    requestListLink("123", "registered", "allmight", 2, true),
    "/admin/requests?q=123&status=registered&brand=allmight&order=asc&page=2",
  );
  assert.equal(requestListLink(""), "/admin/requests");
});

test("do not contact the legacy warehouse for local overrides or directions needing no transport", () => {
  assert.equal(needsLegacyLookup(source), true);
  assert.equal(needsLegacyLookup({ ...source, no_delivery: true, no_pickup: true }), false);
  assert.equal(needsLegacyLookup({ ...source, no_delivery: true, pickup: { number: "" } }), false);
  assert.equal(needsLegacyLookup({ ...source, no_pickup: true, delivery: { number: "321" } }), false);
  assert.equal(needsLegacyLookup({ ...source, rental_owned: true }), false);
});
test("an unreadable tracking field is distinct from an explicitly blank one", () => {
  assert.deepEqual(legacyStates([{ 管理番号: { value: "1402" }, tracking_no_ship: { value: "" } }])["1402"], {
    delivery: "missing",
    pickup: "unknown",
  });
  assert.deepEqual(
    legacyStates([{ 管理番号: { value: "1403" }, tracking_no_pickup: { value: "4321" } }])["1403"],
    { delivery: "unknown", pickup: "arranged" },
  );
});
