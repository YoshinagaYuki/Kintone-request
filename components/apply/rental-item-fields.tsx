"use client";
export type RentalDraft = { item_id: string; quantity: number };
const control =
  "min-h-11 w-full min-w-0 rounded-md border border-gray-300 bg-white px-2 text-sm focus:border-blue-500";
const limit = 5;

// Keep kit units separate from material quantities. Choosing a kit on the
// empty row creates it directly, so no extra button or blank draft line is needed.
export function RentalItemFields({
  id,
  options,
  value,
  onChange,
}: {
  id: string;
  options: { id: string; name: string }[];
  value: RentalDraft[];
  onChange: (lines: RentalDraft[]) => void;
}) {
  const total = value.reduce((s, l) => s + l.quantity, 0);
  const available = new Set(options.filter((o) => !value.some((l) => l.item_id === o.id)).map((o) => o.id));
  const choices = [...value];
  if (
    !value.length ||
    (total < limit && value.length < limit && available.size && value.every((l) => l.item_id))
  ) {
    choices.push({ item_id: "", quantity: 1 });
  }
  function choose(index: number, item_id: string) {
    if (!item_id) return onChange(value.filter((_, i) => i !== index));
    if (index === value.length) return onChange([...value, { item_id, quantity: 1 }]);
    onChange(value.map((line, i) => (i === index ? { ...line, item_id } : line)));
  }
  return (
    <fieldset className="mt-3 min-w-0 border-b border-slate-200 pb-4">
      <legend className="w-full text-sm font-medium text-slate-800">
        貸出キット <span className="text-red-600">*</span>
        <span className="float-right text-xs tabular-nums text-gray-500">
          {total} / {limit} 台
        </span>
      </legend>
      <p className="mt-1 text-xs leading-5 text-gray-500">
        {options.length
          ? "キットを選ぶと、下の商品欄に対応する教材が表示されます。"
          : "貸出キットが未登録です。担当者にお問い合わせください。"}
      </p>
      <div className="mt-2 space-y-2">
        {choices.map((line, i) => (
          <div className="flex items-center gap-2" key={i}>
            <select
              id={i === 0 ? id : `${id}-${i}`}
              aria-label={`レンタル品${i + 1}`}
              className={control + " flex-1"}
              value={line.item_id}
              onChange={(event) => choose(i, event.currentTarget.value)}
            >
              <option value="">
                {line.item_id ? "このキットを外す" : i ? "ほかのキットを追加（任意）" : "キットを選択"}
              </option>
              {line.item_id && !options.some((o) => o.id === line.item_id) && (
                <option disabled value={line.item_id}>
                  選び直してください
                </option>
              )}
              {options
                .filter((o) => o.id === line.item_id || available.has(o.id))
                .map((o) => (
                  <option value={o.id} key={o.id}>
                    {o.name}
                  </option>
                ))}
            </select>
            {line.item_id && (
              <select
                className="min-h-11 w-20 shrink-0 rounded-md border border-gray-300 bg-white px-2 text-sm focus:border-blue-500"
                aria-label={`レンタル品${i + 1}の台数`}
                value={line.quantity}
                onChange={(e) => {
                  const quantity = Number(e.currentTarget.value);
                  onChange(value.map((v, n) => (n === i ? { ...v, quantity } : v)));
                }}
              >
                {(!Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > limit) && (
                  <option disabled value={line.quantity}>
                    要選択
                  </option>
                )}
                {Array.from({ length: limit }, (_, n) => n + 1).map((n) => (
                  <option key={n} value={n} disabled={n > line.quantity && total - line.quantity + n > limit}>
                    {n}台
                  </option>
                ))}
              </select>
            )}
          </div>
        ))}
      </div>
    </fieldset>
  );
}
