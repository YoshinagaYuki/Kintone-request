import { DSP_BRANDS, DSP_CARRIERS, DSP_KINDS, type DspCase, type DspKind } from "./shared";

function cell(value: string) {
  // Neutralise spreadsheet formulas and embedded control characters, including
  // values after leading whitespace. Never encode tracking as an Excel formula.
  const text = value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "");
  const safe = /^\s*[=+\-@＝＋－＠]/.test(text) || /^[\t\r\n]/.test(text) ? "'" + text : text;
  return '"' + safe.replace(/"/g, '""') + '"';
}
function columns(r: DspCase, kind: DspKind) {
  const l = r[kind];
  if (!l) return ["手配不要", ...Array<string>(9).fill("")];
  return [
    l.dates.join(" / "),
    l.charter ? "チャーター" : "通常",
    l.time,
    l.byDate.length ? l.byDate.map((v) => v.date + " " + v.items).join(" ／ ") : l.items,
    l.postal,
    l.address,
    l.person,
    l.phone,
    l.carrier ? DSP_CARRIERS[l.carrier] : "",
    l.number,
  ];
}
export function dspCsv(rows: DspCase[]) {
  const headers = [
    "管理番号",
    "ブランド",
    "店舗名",
    ...["納品", "集荷"].flatMap((prefix) =>
      [
        "日",
        "手配",
        "時間",
        "内容",
        "先郵便番号",
        "先住所",
        "先担当者",
        "先電話番号",
        "会社",
        "伝票番号",
      ].map((label) => prefix + label),
    ),
    "DSPへの共有事項",
  ];
  const lines = rows.map((row) => [
    row.number,
    DSP_BRANDS[row.business],
    row.store,
    ...DSP_KINDS.flatMap((kind) => columns(row, kind)),
    row.message,
  ]);
  return "\uFEFF" + [headers, ...lines].map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";
}
