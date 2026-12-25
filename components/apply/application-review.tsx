export type ApplicationPreview = {
  name: string;
  email: string;
  venue: string;
  start: string;
  end: string;
  products: string[];
  billing: string;
  delivery: string;
  pickup: string;
};
export function ApplicationReview({ data: d }: { data: ApplicationPreview }) {
  const rows = [
    ["applicant", "お名前", d.name],
    ["applicant", "メール", d.email],
    ["applicant", "会場", d.venue],
    ["schedule", "利用期間", d.start && d.end ? d.start + " 〜 " + d.end : ""],
    ["schedule", "請求対象", d.billing],
    ["products", "商品", d.products.join("\n")],
    ["delivery", "納品", d.delivery],
    ["pickup", "集荷", d.pickup],
  ];
  return (
    <section className="apply-review">
      <h2>送信前のご確認</h2>
      <p>日付や住所に間違いはありませんか？ 修正したい行を押すと、入力欄に戻れます。</p>
      <ul>
        {rows.map(([id, title, value]) => (
          <li key={title}>
            <a href={id === "delivery" || id === "pickup" ? "#" + id + "-information" : "#apply-" + id}>
              <span>{title}</span>
              <strong>{value.trim() || <em>入力を確認</em>}</strong>
              <span aria-hidden="true">›</span>
            </a>
          </li>
        ))}
      </ul>
      <p>「申請する」を押すと内容が送信されます。受付後、担当者が内容を確認します。</p>
    </section>
  );
}
