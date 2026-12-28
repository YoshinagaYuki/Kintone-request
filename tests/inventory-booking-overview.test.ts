import { test } from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BookingOverview } from "../components/admin/booking-overview";
import type { BoardBooking } from "../lib/inventory/board";
(globalThis as any).React = React;
const booking: BoardBooking = {
  id: "demo",
  kind: "hold",
  group: "a",
  staff: "担当",
  store: "東京都の店舗名",
  managementNo: "",
  status: "hold",
  holdPhase: "waiting_shipping",
  from: "2026-12-30",
  to: "2027-01-02",
  start: "2026-12-31",
  end: "2027-01-01",
  delivery: "2026-12-30",
  pickup: "2027-01-02",
  href: "",
  unitNumber: 2,
};
const view = (data: Partial<BoardBooking>) =>
  renderToStaticMarkup(
    React.createElement(BookingOverview, { booking: { ...booking, ...data }, item: "商品" }),
  );
test("calendar overview distinguishes missing, per-unit no delivery and real destination", () => {
  assert.match(view({}), /住所未入力/);
  assert.match(view({ transport: { address: "兵庫県神戸市" } }), /兵庫県/);
  const html = view({ deliveryAddress: "大阪府大阪市", transport: { address: "兵庫県神戸市" } });
  for (const text of ["大阪府", "配送情報待ち", "2号機", "2026/12/31", "2027/1/1", "2027/1/2"])
    assert.ok(html.includes(text));
  const no = view({ deliveryAddress: "大阪府大阪市", slotDelivery: { required: false, date: "" } });
  assert.doesNotMatch(no, /大阪府/);
  assert.match(no, /手配なし/);
});
