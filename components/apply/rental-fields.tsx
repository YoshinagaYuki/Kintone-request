"use client";
import { ApplicationReview, type ApplicationPreview } from "./application-review";
import { formatPhoneNumber } from "@/lib/phone";
import { phoneInputValue } from "@/components/apply/phone-input";
import React, { useRef } from "react";
import { SHIPPING_DATE_REQUEST_NOTE, automaticShippingDay } from "@/lib/application-shipping";

type Change = (text: string) => void;
type Field = [value: string, change: Change];
type FieldId = (name: string) => string;
const box = "min-w-0 rounded-lg border border-gray-200 bg-white p-4 shadow-sm";
const title = "text-sm font-semibold text-gray-800";
const label = "block text-sm font-medium text-gray-700";
const input =
  "mt-1 min-h-11 min-w-0 w-full rounded-md border border-gray-300 bg-white p-2.5 text-sm focus:border-blue-500 focus:outline-none";
const readOnly =
  "mt-1 min-h-11 min-w-0 w-full rounded-md border border-gray-200 bg-gray-100 p-2.5 text-sm text-gray-600";
const mark = <span className="text-red-600">*</span>;

export function UsagePeriodFields({
  fieldId,
  start,
  end,
  automatic,
  deliveryRequired = true,
  pickupRequired = true,
  onDate,
  readOnlyPeriod = false,
}: {
  fieldId: FieldId;
  start: string;
  end: string;
  automatic: boolean;
  deliveryRequired?: boolean;
  pickupRequired?: boolean;
  readOnlyPeriod?: boolean;
  onDate: (kind: "start" | "end", date: string) => void;
}) {
  return (
    <section className={box} id={automatic?"apply-schedule":undefined}>
      <h2 className={title}>利用期間</h2>
      {automatic&&<p className="apply-hint">イベントで使う日を選びます。1日だけの場合は、両方に同じ日を選んでください。</p>}
      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {(["start", "end"] as const).map((kind) => (
          <label key={kind} className={label}>
            {kind === "start" ? "利用開始日" : "利用最終日"} {!readOnlyPeriod && mark}
            <input
              id={fieldId(kind === "start" ? "usageStart" : "usageEnd")}
              type="date"
              readOnly={readOnlyPeriod}
              value={kind === "start" ? start : end}
              min={kind === "end" && start ? start : "2000-01-02"}
              max="2100-12-30"
              className={readOnlyPeriod ? readOnly : input}
              onInput={(e) => onDate(kind, e.currentTarget.value)}
              onChange={(e) => onDate(kind, e.currentTarget.value)}
            />
          </label>
        ))}
      </div>
      {automatic && (
        <p className="mt-3 rounded-xl bg-blue-50 p-3 text-xs leading-6 text-slate-600">
          {deliveryRequired && pickupRequired
            ? SHIPPING_DATE_REQUEST_NOTE
            : deliveryRequired
              ? "配送のみ手配します。納品日は利用開始日の前日です。"
              : pickupRequired
                ? "集荷のみ手配します。集荷日は利用最終日の翌日です。"
                : "配送・集荷の手配はありません。利用期間のみで在庫を確保します。"}
          {start && end && start <= end && (deliveryRequired || pickupRequired) && (
            <span className="apply-dates">
              {deliveryRequired && <span>納品予定　{automaticShippingDay(start, -1)}</span>}
              {pickupRequired && <span>集荷予定　{automaticShippingDay(end, 1)}</span>}
            </span>
          )}
        </p>
      )}
    </section>
  );
}

type Leg = { required: boolean; date: Field; postal: Field; address: Field; contact: Field; name: Field };
type Props = {
  fieldId: FieldId;
  delivery: Leg;
  pickup: Leg;
  locked: boolean;
  optional: boolean;
  pickupNameId: "effPickupHandover" | "effPickupReceiver";
  same: boolean;
  onSame: (checked: boolean) => void;
  to: Field;
  cc: Field;
  emergencyName: Field;
  emergencyPhone: Field;
};

function TextField({
  id,
  title,
  value: [value, onChange],
  optional = false,
  disabled = false,
  mode = "text",
  maxLength,
  placeholder,
}: {
  id: string;
  title: string;
  value: Field;
  optional?: boolean;
  disabled?: boolean;
  mode?: "text" | "email" | "tel" | "numeric";
  maxLength: number;
  placeholder?: string;
}) {
  return (
    <label className={label}>
      {title} {!optional && mark}
      <input
        id={id}
        type={mode === "tel" ? "tel" : "text"}
        inputMode={mode}
        maxLength={maxLength}
        value={value}
        readOnly={disabled}
        onChange={(e) => onChange(mode === "tel" ? phoneInputValue(e) : e.currentTarget.value)}
        placeholder={placeholder}
        autoCapitalize={mode === "email" ? "none" : undefined}
        className={disabled ? readOnly : input}
      />
    </label>
  );
}
export function RentalShippingFields(p: Props) {
  const { fieldId, delivery, pickup, locked, optional } = p;
  return (
    <>
      {(["delivery", "pickup"] as const).map((kind) => {
        const leg = p[kind];
        const outbound = kind === "delivery";
        const name = outbound ? "配送" : "集荷";
        const sameOption = !outbound && delivery.required;
        const same = sameOption && p.same;
        return (
          <section key={kind} id={kind + "-information"} className={box + " scroll-mt-24"}>
            <h2 className={title}>
              {name}
              {!leg.required && "（不要）"}
            </h2>
            {leg.required && !optional && (
              <p className="apply-hint">
                {outbound
                  ? "商品をお届けする住所と、当日受け取る方の連絡先です。"
                  : "ご利用後に商品を引き取りに行く場所です。"}
                {sameOption && "受け取り時と同じなら、下のチェックを入れてください。"}
              </p>
            )}
            {leg.required && (
              <>
                {optional && (
                  <p className="mt-2 text-xs text-slate-500">
                    住所・郵便番号・氏名・連絡先は後から入力できます。
                  </p>
                )}
                {sameOption && (
                  <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-blue-200 bg-blue-50 p-2.5 text-sm font-medium text-blue-800">
                    <input
                      type="checkbox"
                      checked={same}
                      onChange={(e) => p.onSame(e.currentTarget.checked)}
                      className="h-4 w-4 shrink-0 accent-blue-600"
                    />
                    配送先と同じ郵便番号・住所・氏名・電話番号を使う
                  </label>
                )}
                <div className="mt-3 grid min-w-0 gap-3 sm:grid-cols-2">
                  <label className={label}>
                    {outbound ? "納品日" : "集荷日"} {mark}
                    {locked && (
                      <span className="ml-2 text-xs font-normal text-slate-500">利用期間から自動設定</span>
                    )}
                    <input
                      type="date"
                      id={fieldId(kind + "Date")}
                      value={leg.date[0]}
                      readOnly={locked}
                      aria-readonly={locked}
                      onInput={(e) => {
                        if (!locked) leg.date[1](e.currentTarget.value);
                      }}
                      onChange={(e) => {
                        if (!locked) leg.date[1](e.currentTarget.value);
                      }}
                      className={locked ? readOnly : input}
                    />
                  </label>
                  <TextField
                    id={fieldId(outbound ? "deliveryPostal" : "effPickupPostal")}
                    title="郵便番号"
                    value={leg.postal}
                    mode="numeric"
                    maxLength={10}
                    placeholder="123-4567"
                    disabled={same}
                    optional={optional}
                  />
                  <div className="sm:col-span-2">
                    <TextField
                      id={fieldId(outbound ? "deliveryAddress" : "effPickupAddress")}
                      title={name + "先住所"}
                      value={leg.address}
                      maxLength={300}
                      placeholder="都道府県、市区町村、番地、建物名"
                      disabled={same}
                      optional={optional}
                    />
                  </div>
                  <TextField
                    id={fieldId(outbound ? "deliveryReceiver" : p.pickupNameId)}
                    title={outbound ? "受領者氏名" : "引渡者氏名"}
                    value={leg.name}
                    maxLength={100}
                    disabled={same}
                    optional={optional}
                  />
                  <TextField
                    id={fieldId(outbound ? "deliveryContact" : "effPickupContact")}
                    title="電話番号"
                    value={leg.contact}
                    mode="tel"
                    maxLength={30}
                    placeholder="090-1234-5678"
                    disabled={same}
                    optional={optional}
                  />
                </div>
              </>
            )}
          </section>
        );
      })}
      <section id="tracking-contact" className={box + " scroll-mt-24"}>
        <h2 className={title}>
          伝票番号連絡先 <span className="text-xs font-normal text-gray-500">（任意）</span>
        </h2>
        <p className="mt-2 text-xs leading-6 text-slate-600">
          配送・集荷の伝票番号の通知先です。宛先とCCにはそれぞれ1件のメールアドレスを入力できます。
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <TextField
            id={fieldId("slipTo")}
            title="宛先（To）"
            value={p.to}
            mode="email"
            maxLength={254}
            optional
          />
          <TextField id={fieldId("slipCc")} title="CC" value={p.cc} mode="email" maxLength={254} optional />
        </div>
      </section>
      <section className={box}>
        <h2 className={title}>
          緊急時責任者 <span className="text-xs font-normal text-gray-500">（任意）</span>
        </h2>
        {delivery.required && (
          <button
            type="button"
            className="mt-2 min-h-11 rounded-lg border border-blue-200 bg-blue-50 px-3 text-xs font-medium text-blue-800 disabled:opacity-50"
            disabled={!delivery.name[0].trim() && !delivery.contact[0].trim()}
            onClick={() => {
              p.emergencyName[1](delivery.name[0]);
              p.emergencyPhone[1](formatPhoneNumber(delivery.contact[0]));
            }}
          >
            配送先の氏名・電話番号をコピー
          </button>
        )}
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <TextField
            id={fieldId("emergencyName")}
            title="氏名"
            value={p.emergencyName}
            maxLength={100}
            optional
          />
          <TextField
            id={fieldId("emergencyPhone")}
            title="電話番号"
            value={p.emergencyPhone}
            mode="tel"
            maxLength={30}
            optional
          />
        </div>
      </section>
    </>
  );
}

// Only change shipping if it was following the rental date. A manual date
// or an earlier approval's override stays intact when the form is edited.
export function useRentalDateChanges(start: Field, end: Field, delivery: Field, pickup: Field) {
  const manual = useRef({ delivery: false, pickup: false });
  function changeUsageDate(kind: "start" | "end", date: string) {
    const first = kind === "start";
    const period = first ? start : end;
    const shipping = first ? delivery : pickup;
    const offset = first ? -1 : 1;
    if (
      !manual.current[first ? "delivery" : "pickup"] &&
      (!shipping[0] || shipping[0] === automaticShippingDay(period[0], offset))
    )
      shipping[1](automaticShippingDay(date, offset));
    period[1](date);
    if (first && date && (!end[0] || end[0] < date)) changeUsageDate("end", date);
  }
  function changeShippingDate(kind: "delivery" | "pickup", date: string) {
    manual.current[kind] = true;
    (kind === "delivery" ? delivery : pickup)[1](date);
  }
  return { changeUsageDate, changeShippingDate };
}

export const MAX_CUSTOMER_REQUESTS = 2000;

export function RentalFormHeader({
  editing,
  inventory,
  backToRequest = false,
  onBack,
}: {
  editing: boolean;
  inventory: boolean;
  backToRequest?: boolean;
  onBack: () => void;
}) {
  return (
    <>
      <button
        type="button"
        onClick={onBack}
        className="inline-flex min-h-10 items-center gap-1 text-sm font-medium text-blue-600 hover:underline"
      >
        ← {backToRequest || editing ? "申請詳細に戻る" : inventory ? "予定の編集に戻る" : "事業選択に戻る"}
      </button>
      {!editing&&!inventory&&<span className="apply-required"><strong>＊</strong> は必須</span>}
      {editing && (
        <p className="rounded-md border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800">
          管理者による申請内容の編集です。保存しても申請完了メール・承認完了メールは再送されません。
        </p>
      )}
      {(editing || inventory) && (
        <p className="text-xs leading-5 text-slate-600">
          機器番号が重なる場合は、確保期間を通して空いている番号へ自動で振り替えて保存します。
        </p>
      )}
    </>
  );
}

export function RentalFormFooter({
  preview,
  fieldId,
  value,
  deliveryRequired,
  editing,
  inventory,
  submitting,
  disabled = false,
}: {
  preview?: ApplicationPreview;
  fieldId: FieldId;
  value: Field;
  deliveryRequired: boolean;
  editing: boolean;
  inventory: boolean;
  submitting: boolean;
  disabled?: boolean;
}) {
  const [note, change] = value;
  const labelText = editing ? "編集内容を保存" : inventory ? "本登録して管理番号を発行" : "申請する";
  return (
    <>
      <div id={preview?"apply-review":undefined}>
        <label htmlFor={fieldId("customerRequests")} className={label}>
          お客様からの要望 <span className="text-xs font-normal text-gray-500">（任意）</span>
        </label>
        <textarea
          id={fieldId("customerRequests")}
          value={note}
          onChange={(e) => change(e.currentTarget.value)}
          rows={4}
          maxLength={MAX_CUSTOMER_REQUESTS}
          placeholder="ご相談や、配送・集荷のご希望などがあればご記入ください。"
          className="mt-1 w-full rounded-md border border-gray-300 bg-white p-3 text-sm focus:border-blue-500 focus:outline-none"
        />
        <p className="mt-1 text-right text-xs text-gray-500">
          {note.length} / {MAX_CUSTOMER_REQUESTS}
        </p>
      </div>
      {deliveryRequired && (
        <aside className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-950">
          <p className="text-sm font-semibold">商品のお引き渡しについて</p>
          <p className="mt-2 text-sm leading-relaxed">
            建物の搬入ルールやイベント会場の都合により、ドライバーが到着時にお電話し、搬入口などで商品をお渡しする場合があります。連絡が取れない場合は翌日以降の再配達となることがあります。配送当日はドライバーからの着信にご対応ください。
          </p>
        </aside>
      )}
      {preview&&<ApplicationReview data={preview}/>}
      <button
        type="submit"
        disabled={submitting || disabled}
        className="min-h-12 w-full rounded-lg bg-blue-600 px-4 py-3 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-gray-300"
      >
        {submitting ? (editing ? "保存中…" : inventory ? "本登録中…" : "送信中…") : labelText}
      </button>
    </>
  );
}
