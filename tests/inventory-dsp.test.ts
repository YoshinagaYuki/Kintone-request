import assert from "node:assert/strict";
import test from "node:test";
import { dspAllowed, dspEtag, dspListTag, dspToken } from "../lib/dsp/auth";
import { dspCase, trackingChanges, DspInputError, type DspSource } from "../lib/dsp/model";
import {
  compareDsp,
  dspToday,
  eventsByDate,
  monthGrid,
  moveMonth,
  searchDsp,
  visibleRow,
  normalized,
} from "../lib/dsp/shared";
import { dspCsv } from "../lib/dsp/csv";
import { reviewContacts } from "../lib/dsp/contact-review";
import { reviewWindow } from "../lib/dsp/review-window";
import { combineDeliveryTracking, withDspTracking } from "../lib/dsp/tracking";
import {
  DEFAULT_TEMPLATES,
  notifyClaims,
  validateTemplates,
  renderDspMail,
  slipContacts,
} from "../lib/dsp/notifications";
import { shipmentTracking } from "../lib/inventory/shipment-tracking";

const delivery = { carrier: "西濃運輸", number: "0123456789", url: "" };
const pickup = { carrier: "佐川急便", number: "009876543210", url: "" };
const source: DspSource = {
  case_key: "request:private",
  source_stamp: "stamp",
  business: "allmight",
  management_no: "100",
  message: "搬入口へ",
  arrangement: {},
  no_delivery: false,
  no_pickup: false,
  cached: null,
  revision: 0,
  delivery: null,
  pickup: null,
  data: {
    イベントブース名: "東京店",
    "機器商品①": "ゲーム A",
    "機器商品②": "ゲーム B",
    "機器商品③": "ゲーム A",
    配送日付: "2026-12-18",
    集荷日付: "2026-12-25",
    利用最終日: "2026-12-24",
    配送住所: "東京都港区",
    配送郵便番号: "001-0000",
    当日受領者氏名: "受取担当",
    配送連絡先: "000-0000-0001",
    集荷住所: "神奈川県横浜市",
    集荷郵便番号: "222-0000",
    当日引渡者氏名: "返送担当",
    集荷連絡先: "000-0000-0002",
    to: "test@example.net",
    cc: "staff@example.net",
    applicant_email: "not-for-dsp",
    _internal_rental_fee: "private",
    社内メモ: "private",
    memo: "private",
    note: "private",
    _inventory_transport: { deliveryArrangement: "charter", deliveryTime: "10:30:00" },
  },
};
const example = (delta: Partial<DspSource> = {}) => dspCase({ ...source, ...delta }, "etag")!;
test("DSP: conditional list refresh checks all visible fields and ignores only the check time", () => {
  const first = example();
  const list = { rows: [first], auto: { delivery: false, pickup: false }, conflicts: 0, updated: "10:00" };
  const tag = dspListTag("key", list);
  assert.match(tag, /^W\/"[A-Za-z0-9_-]{43}"$/);
  assert.equal(tag, dspListTag("key", { ...list, updated: "10:01" }));
  for (const delta of [
    { rows: [] },
    { rows: [{ ...first, message: "更新" }] },
    { rows: [{ ...first, etag: "rotated" }] },
    { rows: [{ ...first, pickup: { ...first.pickup!, number: "00999" } }] },
    { rows: [{ ...first, delivery: { ...first.delivery!, address: "変更" } }] },
    { auto: { delivery: false, pickup: true } },
    { conflicts: 1 },
  ])
    assert.notEqual(tag, dspListTag("key", { ...list, ...delta }));
  assert.notEqual(tag, dspListTag("another", list));
});
test("DSP: each leg uses its own contact, time, content & tracking, with a minimal public projection", () => {
  const row = example({ delivery, pickup });
  assert.equal(row.id, "allmight.100");
  assert.equal(row.delivery?.person, "受取担当");
  assert.equal(row.pickup?.person, "返送担当");
  assert.equal(row.pickup?.address, "神奈川県横浜市");
  assert.equal(row.delivery?.postal, "001-0000");
  assert.equal(row.delivery?.phone, "000-0000-0001");
  assert.equal(row.delivery?.time, "10:30");
  assert.equal(row.pickup?.time, "");
  assert.equal(row.delivery?.items, "ゲーム A × 2 ／ ゲーム B × 1");
  assert.equal(row.delivery?.carrier, "seino");
  assert.equal(row.pickup?.carrier, "sagawa");
  assert.equal(row.message, "搬入口へ");
  for (const text of [JSON.stringify(row), dspCsv([row]), searchDsp(row)])
    assert.doesNotMatch(text, /example\.net|private|not-for-dsp|社内メモ|case_key|url":/);
});
test("DSP: Tezukuru materials are delivered but never listed for collection, including zero quantity", () => {
  const row = example({
    business: "tezukuru",
    data: {
      ...source.data,
      _inventory_rental_items: [{ name: "セット", quantity: 2 }],
      コンテンツ1: "教材",
      数量1: "85",
      コンテンツ2: "不要な教材",
      数量2: 0,
    },
  });
  assert.equal(row.delivery?.items, "セット × 2 ／ 教材 × 85");
  assert.equal(row.pickup?.items, "セット × 2");
  const legacy = example({
    business: "tezukuru",
    data: { ...source.data, _inventory_kit_names: ["キットA", "キットB"] },
  });
  assert.equal(legacy.pickup?.items, "キットA × 1 ／ キットB × 1");
});
test("DSP: local pickup can exist without a delivery, ship number, applicant or billing info", () => {
  const row = example({
    business: "ryogames",
    no_delivery: true,
    data: {
      store: "大阪店",
      items: [{ name: "ぺったんお餅つき", quantity: 3 }],
      pickup_address: "大阪",
      pickup_date: "2027-01-02",
      pickup_recipient: "担当",
      pickup_phone: "0123",
      pickup_arrangement: "charter",
      pickup_time: "14:00",
      note: "private",
      slip_to: "hidden@example.com",
    },
  });
  assert.equal(row.delivery, null);
  assert.equal(row.pickup?.items, "ぺったんお餅つき × 3");
  assert.equal(row.pickup?.time, "14:00");
  assert.equal(row.pickup?.person, "担当");
  assert.equal(row.pickup?.phone, "0123");
  assert.equal(row.store, "大阪店");
  assert.equal(
    trackingChanges({ pickup: { number: "０１２３－４５６", carrier: "jitbox" } }, row).pickup?.number,
    "0123-456",
  );
  assert.throws(() => trackingChanges({ delivery }, row), DspInputError);
  assert.doesNotMatch(dspCsv([row]), /private|hidden/);
});
test("DSP: continuations, hidden schedules, no-leg and split billing requests do not create phantom shipments", () => {
  assert.equal(example({ no_delivery: true, no_pickup: true }), null);
  assert.equal(example({ no_pickup: true }).pickup, null);
  assert.equal(example({ data: { ...source.data, _monthly_index: 1 } }).delivery, null);
  assert.equal(
    example({
      data: { ...source.data, _dsp_slots: [{ removed: true }, { removed: true }, { removed: true }] },
    }),
    null,
  );
  const base = {
    ...source.data,
    _dsp_handoffs: [
      { start: "2026-12-25", slot: 0 },
      { start: "2026-12-26", slot: 1 },
    ],
    _dsp_slots: [{}, {}, { removed: true }],
  };
  const row = example({ data: base });
  assert.equal(row.delivery?.items, "ゲーム A × 1 ／ ゲーム B × 1");
  assert.equal(row.pickup?.items, "ゲーム B × 1");
  assert.equal(
    example({ data: { ...base, _dsp_handoffs: [0, 1].map((slot) => ({ slot, start: "2026-12-25" })) } })
      .pickup,
    null,
  );
});
test("DSP: per-unit extensions and new equipment group by actual delivery day", () => {
  const row = example({
    data: {
      ...source.data,
      _inventory_slot_deliveries: [
        { required: false, date: "" },
        { required: true, date: "2026-12-17" },
        { required: true, date: "2026-12-18" },
      ],
    },
  });
  assert.deepEqual(row.delivery?.dates, ["2026-12-17", "2026-12-18"]);
  assert.deepEqual(row.delivery?.byDate, [
    { date: "2026-12-17", items: "ゲーム B × 1" },
    { date: "2026-12-18", items: "ゲーム A × 1" },
  ]);
  assert.equal(eventsByDate([row]).size, 3);
  assert.match(dspCsv([row]), /2026-12-17 ゲーム B × 1/);
});
test("DSP: sort numbers naturally, toggle sort direction by date and always keep unspecified dates last", () => {
  const first = example({
    management_no: "9",
    data: { ...source.data, 配送日付: "2026-12-19", 集荷日付: "2026-12-22" },
  });
  const second = example({ management_no: "11" });
  const empty = example({ management_no: "2", no_delivery: true });
  const ordered = (key: "number" | "delivery" | "pickup", ascending = true) =>
    [second, first, empty].sort((a, b) => compareDsp(a, b, { key, ascending })).map((r) => r.number);
  assert.deepEqual(ordered("number"), ["2", "9", "11"]);
  assert.deepEqual(ordered("number", false), ["11", "9", "2"]);
  assert.deepEqual(ordered("delivery"), ["11", "9", "2"]);
  assert.deepEqual(ordered("delivery", false), ["9", "11", "2"]);
  assert.deepEqual(ordered("pickup"), ["9", "2", "11"]);
  assert.equal(visibleRow(first, "pickup", "2026-12-19"), false);
  assert.equal(visibleRow(first, "delivery", "2026-12-19"), true);
  assert.equal(visibleRow(example({ delivery, pickup }), "untracked", ""), false);
  assert.equal(visibleRow(example({ delivery }), "untracked", "2026-12-18"), false);
  assert.ok(searchDsp(example({ delivery })).includes(normalized("０１２３－４５６７８９")));
});
test("DSP: calendar starts on Monday, handles leap years and uses Japanese local day", () => {
  const days = monthGrid("2028-02");
  assert.ok(days.includes("2028-02-29"));
  assert.equal(days.length % 7, 0);
  assert.equal(new Date(days[0]).getUTCDay(), 1);
  assert.equal(moveMonth("2026-12", 1), "2027-01");
  assert.equal(moveMonth("2027-01", -1), "2026-12");
  assert.equal(dspToday(new Date("2026-12-31T15:01Z")), "2027-01-01");
});
test("DSP: CSV protects against formulas, quotes, line breaks and control characters", () => {
  const csv = dspCsv([{ ...example({ pickup }), store: '  =abc, "1"\0', message: "+test\n2行目" }]);
  assert.ok(csv.startsWith("\ufeff"));
  assert.ok(csv.includes('"\u0027  =abc, ""1"""'));
  assert.ok(csv.includes('"\u0027+test\n2行目"'));
  assert.doesNotMatch(csv, /\0|mailto:|example\.net/);
  assert.ok(csv.includes('"' + pickup.number + '"'));
  assert.ok(csv.endsWith("\r\n"));
});
test("DSP: external edits accept only selected carriers and numbers, never injected addresses, URLs or templates", () => {
  for (const input of [
    null,
    [],
    { to: "me@example.com" },
    { pickup: { carrier: "", number: "123" } },
    { delivery: { carrier: "__proto__", number: "123" } },
    { pickup: { carrier: "sagawa", number: "bad" } },
    { delivery: { carrier: "sagawa", number: "123", url: "https://example.net" } },
    { pickup: { carrier: "jitbox", number: "=cmd()" } },
    { delivery: { carrier: "seino", number: "1".repeat(49) } },
  ]) {
    assert.throws(() => trackingChanges(input, example()), DspInputError);
  }
  assert.deepEqual(
    trackingChanges({ delivery: { carrier: "seino", number: delivery.number } }, example({ delivery })),
    {},
  );
  assert.deepEqual(
    trackingChanges({ pickup: { carrier: "sagawa", number: "" } }, example({ delivery, pickup })),
    { pickup: { number: "", carrier: "佐川急便", url: "" } },
  );
});
test("DSP: revocation, rotation, version, source updates and tracking changes invalidate stale clients", () => {
  const secret = "test-key",
    settings = { access_id: "first", version: 1, enabled: true };
  const header = "Bearer " + dspToken(secret, settings.access_id);
  assert.equal(dspAllowed(header, secret, settings), true);
  for (const h of [null, "", "Bearer short", "Basic foo", header + "a"])
    assert.equal(dspAllowed(h, secret, settings), false);
  assert.equal(dspAllowed(header, secret, { ...settings, enabled: false }), false);
  assert.equal(dspAllowed(header, secret, { ...settings, access_id: "second" }), false);
  const etag = dspEtag(secret, settings, source);
  assert.notEqual(etag, dspEtag(secret, { ...settings, version: 2 }, source));
  assert.notEqual(etag, dspEtag(secret, settings, { ...source, revision: 2 }));
  assert.notEqual(etag, dspEtag(secret, settings, { ...source, source_stamp: "updated" }));
});
test("DSP: existing shipment tracking remains the fallback independently for each leg, even after refresh", async () => {
  const base = {
    tracking: { found: true, delivery, pickup },
    checked_at: "before",
    stale: false,
    source: "kintone" as const,
  };
  const overlay = { delivery: null, pickup: { ...pickup, number: "" }, updated_at: "after" };
  assert.deepEqual(withDspTracking(overlay, base).tracking, {
    delivery,
    pickup: overlay.pickup,
    found: true,
  });
  assert.equal(
    withDspTracking(overlay, { ...base, tracking: { ...base.tracking, ambiguous: true } }).tracking.delivery
      .number,
    "",
  );
  assert.equal(withDspTracking({ ...overlay, delivery }).tracking.delivery.number, delivery.number);
  assert.equal(example({ cached: base.tracking, pickup: overlay.pickup }).pickup?.number, "");
  assert.equal(example({ cached: shipmentTracking([]) }).pickup?.number, "");
  const result = await combineDeliveryTracking(
    ["1", "2", "3", "1"],
    [{ management_no: "2", delivery }],
    async (nums) => {
      assert.deepEqual(nums, ["1", "3"]);
      return { "1": { ...pickup, found: true }, "2": { ...pickup, found: true } };
    },
  );
  assert.equal(result[2].number, delivery.number);
  assert.equal(result[1].number, pickup.number);
});
test("DSP: reminder templates default off, reject invalid placeholders and never render the opposite number", () => {
  const templates = structuredClone(DEFAULT_TEMPLATES);
  assert.equal(templates.delivery.auto || templates.pickup.auto, false);
  assert.doesNotThrow(() => validateTemplates(templates));
  for (const body of ["no number", "{{伝票番号}} {{電話番号}}", "{{伝票番号}} {{bad"]) {
    assert.throws(() => validateTemplates({ ...templates, pickup: { ...templates.pickup, body } }));
  }
  assert.throws(() =>
    validateTemplates({ ...templates, pickup: { ...templates.pickup, subject: "hello\nCc: x" } }),
  );
  for (const k of ["delivery", "pickup"] as const) {
    const note = renderDspMail(
      { ...example({ delivery, pickup }), store: "name\r\nbcc: text" },
      k,
      templates[k],
    );
    assert.ok(note.text.includes(k === "delivery" ? delivery.number : pickup.number));
    assert.ok(!note.text.includes(k === "pickup" ? delivery.number : pickup.number));
    assert.doesNotMatch(note.subject, /[\r\n]/);
  }
});
test("DSP: pickup notification works with or without delivery tracking. Repeated saves without a claim do nothing", async () => {
  const templates = structuredClone(DEFAULT_TEMPLATES);
  templates.pickup.auto = true;
  const sent: Parameters<Parameters<typeof notifyClaims>[4]["send"]>[0][] = [];
  const ports = {
    send: async (args: (typeof sent)[number]) => {
      sent.push(args);
      return { sent: true };
    },
    mark: async () => {},
  };
  for (const prior of [null, delivery]) {
    const row = example({ delivery: prior, pickup });
    assert.deepEqual(await notifyClaims(row, source.data, templates, { pickup: "event" }, ports), {
      pickup: "sent",
    });
    assert.deepEqual(await notifyClaims(row, source.data, templates, {}, ports), {});
  }
  assert.equal(sent.length, 2);
  for (const mail of sent) {
    assert.equal(mail.skipAlwaysCc, true);
    assert.equal(mail.to, "test@example.net");
    assert.deepEqual(mail.cc, ["staff@example.net"]);
    assert.ok(!mail.text.includes(delivery.number));
    assert.ok(mail.text.includes(pickup.number));
  }
});
test("DSP: claims fail independently, missing slip addresses have no applicant fallback and SMTP failures are recorded", async () => {
  const templates = structuredClone(DEFAULT_TEMPLATES);
  templates.delivery.auto = templates.pickup.auto = true;
  assert.equal(slipContacts("", "valid@example.com"), null);
  assert.equal(slipContacts("main@example.net", "invalid"), null);
  assert.deepEqual(slipContacts("main@example.net", "MAIN@example.net,second@example.net"), {
    to: "main@example.net",
    cc: ["second@example.net"],
  });
  const sent: string[] = [];
  const ports = {
    send: async ({ subject, to }: { subject: string; to: string }) => {
      sent.push(to);
      if (subject.includes("集荷")) throw Error();
      return { sent: true };
    },
    mark: async () => {},
  };
  const row = example({ delivery, pickup });
  assert.deepEqual(
    await notifyClaims(row, { applicant_email: "wrong@example.com" }, templates, { delivery: "a" }, ports),
    { delivery: "missing_address" },
  );
  assert.equal(sent.length, 0);
  assert.deepEqual(
    await notifyClaims(
      { ...row, business: "ryogames" },
      { slip_to: "local@example.net", to: "wrong@example.net" },
      templates,
      { delivery: "a", pickup: "b" },
      ports,
    ),
    { delivery: "sent", pickup: "failed" },
  );
  assert.deepEqual(sent, ["local@example.net", "local@example.net"]);
  assert.deepEqual(
    await notifyClaims(
      row,
      source.data,
      templates,
      { delivery: "a" },
      {
        ...ports,
        mark: async () => {
          throw Error();
        },
      },
    ),
    { delivery: "unknown" },
  );
});

import { missingWarehouseNumbers } from "../lib/dsp/legacy";
test("DSP: initial import fills only empty legs without exposing non-numbers or ambiguous records", () => {
  const warehouse = { found: true, delivery, pickup };
  const base = {
    source: "kintone" as const,
    checked_at: "",
    tracking: {
      ...warehouse,
      delivery: { ...delivery, number: "77777" },
      pickup: { carrier: "", number: "", url: "" },
    },
  };
  const copy = missingWarehouseNumbers(base, warehouse)!;
  assert.equal(copy.delivery.number, "77777");
  assert.equal(copy.pickup.number, pickup.number);
  assert.equal(base.tracking.pickup.number, "");
  assert.equal(missingWarehouseNumbers({ ...base, tracking: copy }, warehouse), null);
  assert.equal(missingWarehouseNumbers({ ...base, source: "rental" }, warehouse), null);
  assert.equal(missingWarehouseNumbers(undefined, { ...warehouse, ambiguous: true }), null);
  const bad = { ...warehouse, pickup: { ...pickup, number: "社内のみ" } };
  assert.equal(missingWarehouseNumbers(undefined, bad)?.pickup.number, "");
  assert.equal(example({ cached: bad }).pickup?.number, "");
});

test("DSP: master review uses mail eligibility and never returns actual contacts", () => {
  const active = reviewContacts(source)!;
  assert.equal(active.mail, "ready");
  assert.equal(active.requestId, "private");
  assert.doesNotMatch(
    JSON.stringify(active),
    /東京店|東京都港区|搬入口|受取担当|000-0000|example\.net|社内メモ/,
  );
  const broken = reviewContacts({
    ...source,
    data: { ...source.data, cc: "invalid", 集荷連絡先: "", 配送住所: "" },
  })!;
  assert.equal(broken.mail, "invalid");
  const future = reviewWindow([broken], "2026-12-25", false);
  assert.deepEqual([future.total, future.missing, future.incomplete], [1, 1, 1]);
  assert.deepEqual(future.issues[0].legs, [{ kind: "pickup", dates: ["2026-12-25"], missing: "電話番号" }]);
  assert.equal(reviewWindow([broken], "2026-12-26", false).total, 0);
  assert.equal(reviewWindow([broken], "2026-12-26", true).issues[0].legs.length, 2);
  assert.equal(reviewContacts({ ...source, no_delivery: true, no_pickup: true }), null);
});
test("DSP: local contact review treats pickup-only cases independently and never falls back to applicant", () => {
  const data = {
    items: [{ name: "テスト", quantity: 1 }],
    pickup_date: "2026-12-20",
    pickup_address: "住所",
    pickup_phone: "000",
    pickup_recipient: "担当",
    to: "native@example.net",
    slip_cc: "cc@example.net",
    applicant_email: "fallback@example.net",
  };
  const input: DspSource = {
    ...source,
    business: "ryogames",
    case_key: "local:example",
    no_delivery: true,
    data,
  };
  const item = reviewContacts(input)!;
  assert.equal(item.requestId, "local-example");
  assert.equal(item.mail, "missing");
  assert.equal(item.legs.length, 1);
  assert.equal(item.legs[0].missing, "");
  assert.doesNotMatch(JSON.stringify(item), /@/);
  const good = reviewContacts({ ...input, data: { ...data, slip_to: "destination@example.net" } })!;
  assert.equal(good.mail, "ready");
  assert.equal(reviewWindow([good], "2026-12-20", false).issues.length, 0);
  assert.equal(reviewWindow([good, item], "2026-12-20", false).missing, 1);
});
