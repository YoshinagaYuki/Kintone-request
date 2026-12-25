import { salesLabel } from "@/lib/sales-month";

const paths = {
  delivery:
    "M2 6h12v11H8m-4 0H2V6m12 4h4l4 5v2h-2m-6 0h2M8 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0m12 0a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
  rental: "M4 5h16v16H4zM4 10h16M8 3v4m8-4v4m-7 8 2 2 4-4",
  pickup: "M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4m-9 4v10M8 5l9 4",
  billing: "M5 3h14v18l-3-2-4 2-4-2-3 2zM9 7l3 4 3-4m-3 4v5m-3-5h6m-6 3h6",
};
function day(date?: string | null, short = false) {
  if (!date) return "未入力";
  if (!/^\d{4}-\d\d-\d\d$/.test(date)) return date;
  return (
    (short ? "" : date.slice(0, 4) + "/") +
    date.slice(5).replace("-", "/") +
    "（" +
    "日月火水木金土"[new Date(date + "T00:00:00Z").getUTCDay()] +
    "）"
  );
}
type Summary = {
  store?: string | null;
  staff?: string | null;
  number?: string | null;
  products: string[];
  start?: string | null;
  end?: string | null;
  delivery?: string | null;
  pickup?: string | null;
  month?: string | null;
  action?: string;
  history?: boolean;
  shipping?: boolean;
};
export function RequestOverview({
  store,
  staff,
  number,
  products,
  start,
  end,
  delivery,
  pickup,
  month,
  action,
  history,
  shipping,
}: Summary) {
  const period =
    start && start === end
      ? day(start)
      : !start && !end
        ? "未入力"
        : day(start) + " 〜 " + day(end, !!start && start.slice(0, 4) === end?.slice(0, 4));
  const totals = new Map<string, number>();
  products.filter(Boolean).forEach((name) => totals.set(name, (totals.get(name) ?? 0) + 1));
  const days = start && end ? (Date.parse(end) - Date.parse(start)) / 86400000 + 1 : 0;
  const fields = [
    ["delivery", "納品日", day(delivery)],
    ["rental", "利用期間", period],
    ["pickup", "集荷日", day(pickup)],
    ["billing", "請求対象年月", salesLabel(month ?? "") || month || "未入力"],
  ] as const;
  return (
    <>
      <section className="case-summary" aria-label="案件の概要">
        <div className="case-lead">
          <div className="case-meta">
            <span className="case-no">
              管理番号 <strong>{number || "未採番"}</strong>
            </span>
            <span>
              担当者　<strong>{staff || "未設定"}</strong>
            </span>
          </div>
          <h2>{store || "店舗・会場未入力"}</h2>
          {!!totals.size && (
            <ul aria-label="商品" className="mt-3 flex flex-wrap gap-2">
              {Array.from(totals, ([name, n]) => (
                <li key={name}>
                  <svg
                    aria-hidden="true"
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    fill="none"
                    strokeWidth="1.7"
                  >
                    <path d={paths.pickup} />
                  </svg>
                  {name}
                  {n > 1 && " × " + n}
                </li>
              ))}
            </ul>
          )}
        </div>
        <dl className="case-dates">
          {fields.map(([key, label, value]) => (
            <div key={key} data-tone={key}>
              <dt>
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  width="17"
                  height="17"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                >
                  <path d={paths[key]} />
                </svg>
                {label}
                {key === "rental" && Number.isInteger(days) && days > 0 && (
                  <span className="case-days">{days}日間</span>
                )}
              </dt>
              <dd className={value === "手配なし" || value === "未入力" ? "case-empty" : undefined}>
                {value}
              </dd>
            </div>
          ))}
        </dl>
      </section>
      <nav aria-label="申請詳細の目次" className="case-jumps">
        <a href="#case-top">概要</a>
        <a href="#case-info">申請内容</a>
        {shipping && <a href="#case-shipping">配送・集荷</a>}
        <a href="#case-person">入力者</a>
        {history && <a href="#case-history">履歴</a>}
        {action && (
          <a className="case-next" href="#request-approval">
            {action} ↓
          </a>
        )}
      </nav>
    </>
  );
}

export function sectionTone(title: string) {
  if (/費用|請求/.test(title)) return "billing";
  if (/要望|注意/.test(title)) return "attention";
  if (title === "集荷") return "pickup";
  if (/配送|手配/.test(title)) return "delivery";
  if (/連絡|入力者|履歴/.test(title)) return "person";
  return "rental";
}

export function groupRequestFields(entries: [string, string][]) {
  const result = new Map<string, [string, string][]>();
  for (const [label, value] of entries) {
    const title = /^(配送(?!料|費)|納品|当日受領)/.test(label)
      ? "配送"
      : /^(集荷|当日引渡)/.test(label)
        ? "集荷"
        : /^(to|cc|責任者|緊急|伝票)/i.test(label)
          ? "連絡先"
          : /請求|配送料|配送費|金額|料金/.test(label)
            ? "請求・費用"
            : label.startsWith("_")
              ? "システム項目"
              : "申請内容";
    const rows = result.get(title) ?? [];
    rows.push([label, value]);
    result.set(title, rows);
  }
  return result;
}
