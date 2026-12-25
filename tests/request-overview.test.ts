import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RequestOverview, groupRequestFields } from "../components/admin/request-overview";
(globalThis as any).React = React;

test("overview distinguishes service, shipping and sales dates and preserves repeated units", () => {
  const html = renderToStaticMarkup(
    React.createElement(RequestOverview, {
      store: "会場A",
      staff: "担当者A",
      number: "0001",
      products: ["商品A", "商品A", "商品B"],
      start: "2026-12-31",
      end: "2027-01-02",
      delivery: "手配なし",
      pickup: "2027-01-03",
      month: "2026-12",
      shipping: true,
      action: "承認・確認",
      history: true,
    }),
  );
  for (const text of [
    "0001",
    "3日間",
    "商品A × 2",
    "商品B",
    "2026/12/31（木）",
    "2027/01/02（土）",
    "手配なし",
    "2027/01/03（日）",
    "2026年12月分",
    "#case-shipping",
    "#request-approval",
    "#case-history",
  ])
    assert.ok(html.includes(text), text);
});
test("no inactive jump targets or guessed dates on incomplete requests", () => {
  const html = renderToStaticMarkup(React.createElement(RequestOverview, { products: [] }));
  assert.doesNotMatch(html, /#request-approval|#case-history|#case-shipping|undefined/);
  assert.match(html, /未入力/);
});
test("every application field survives grouping including zero, blank and unknown fields", () => {
  const inputs: [string, string][] = [
    ["配送住所", "東"],
    ["集荷住所", "西"],
    ["当日受領者氏名", "A"],
    ["当日引渡者氏名", "B"],
    ["内）配送料", "0"],
    ["配送料", "0"],
    ["◯月分として請求", "1月分"],
    ["cc", ""],
    ["追加項目", "本文"],
    ["_meta", "詳細"],
  ];
  const g = groupRequestFields(inputs);
  assert.deepEqual(g.get("配送"), [inputs[0], inputs[2]]);
  assert.deepEqual(g.get("集荷"), [inputs[1], inputs[3]]);
  assert.deepEqual(g.get("請求・費用"), inputs.slice(4, 7));
  assert.deepEqual([...g.values()].flat().sort(), inputs.slice().sort());
});
