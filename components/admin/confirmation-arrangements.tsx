"use client";

import { useId, type ReactNode } from "react";
import type { TransportInput } from "@/lib/inventory/shipping-policy";
import type { ShippingRequirements } from "@/lib/inventory/shipment-requirements";
import { InventoryTransportIcon } from "./inventory-transport-icon";
import "./registration-sheet.css";

type Direction = "delivery" | "pickup";
type Props = {
  value: TransportInput;
  onChange: (value: TransportInput) => void;
  requirements: ShippingRequirements;
  onRequirements: (value: ShippingRequirements) => void;
  dates?: { delivery: string; pickup: string };
  dateField?: (kind: Direction) => ReactNode;
  deferTime?: boolean;
};

export function calendarDay(day: string, year = false) {
  if (!/^\d{4}-\d\d-\d\d$/.test(day)) return "日付未設定";
  const date = new Date(day + "T00:00:00Z");
  return (
    (year ? day.slice(0, 4) + "/" : "") +
    Number(day.slice(5, 7)) +
    "/" +
    Number(day.slice(8)) +
    "（" +
    "日月火水木金土"[date.getUTCDay()] +
    "）"
  );
}

export function jumpToField(button: HTMLElement, selector: string) {
  const sheet = button.closest(".registration-sheet");
  const target = sheet?.querySelector<HTMLElement>(selector);
  if (!target) return;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  target.scrollIntoView({ block: "start", behavior: reduced ? "instant" : "smooth" });
  if (target.tabIndex < 0) target.tabIndex = -1;
  target.focus({ preventScroll: true });
}

export function ConfirmationArrangements({
  value,
  onChange,
  requirements,
  onRequirements,
  dates,
  dateField,
  deferTime,
}: Props) {
  const groupId = useId();
  return (
    <div className="shipment-options" role="group" aria-label="配送・集荷の手配">
      {(["delivery", "pickup"] as const).map((kind) => {
        const label = kind === "delivery" ? "配送" : "集荷";
        const requiredKey = `${kind}Required` as const;
        const modeKey = `${kind}Arrangement` as const;
        const timeKey = `${kind}Time` as const;
        const required = requirements[requiredKey];
        const mode = value[modeKey] ?? "normal";
        return (
          <div key={kind} className={"shipment-option shipment-" + kind} data-omitted={!required}>
            <div className="shipment-title">
              <div>
                <InventoryTransportIcon kind={kind} size={21} />
                {label}
              </div>
              <label>
                <input
                  type="checkbox"
                  checked={!required}
                  aria-label={label + "不要"}
                  onChange={(e) => onRequirements({ ...requirements, [requiredKey]: !e.target.checked })}
                />
                {label}不要
              </label>
            </div>
            {required ? (
              <>
                {dateField?.(kind)}
                {dates && (
                  <button
                    type="button"
                    className="shipment-day"
                    aria-label={label + "日を編集　" + calendarDay(dates[kind])}
                    onClick={(e) => jumpToField(e.currentTarget, "#" + kind + "-information")}
                  >
                    <span>{calendarDay(dates[kind], true)}</span>
                    <svg
                      aria-hidden="true"
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M15 5l4 4M4 16L17 3a3 3 0 014 4L8 20l-5 1z" />
                    </svg>
                  </button>
                )}
                <div className="shipment-mode" role="radiogroup" aria-label={label + "の手配"}>
                  {(["normal", "charter"] as const).map((option) => (
                    <label key={option}>
                      <input
                        type="radio"
                        className="sr-only"
                        name={groupId + kind}
                        value={option}
                        checked={mode === option}
                        onChange={() => onChange({ ...value, [modeKey]: option, [timeKey]: "" })}
                      />
                      <span>{option === "normal" ? "通常配送" : "チャーター"}</span>
                    </label>
                  ))}
                </div>
                {mode === "charter" &&
                  (deferTime ? (
                    <p className="shipment-help">時刻は本登録で指定します。</p>
                  ) : (
                    <label className="shipment-time">
                      指定時刻 <span>必須</span>
                      <input
                        type="time"
                        aria-label={label + "の指定時刻"}
                        aria-required="true"
                        value={value[timeKey] ?? ""}
                        onChange={(e) => onChange({ ...value, [timeKey]: e.target.value })}
                      />
                    </label>
                  ))}
              </>
            ) : (
              <div className="shipment-omitted">
                <span>{label}の手配はありません</span>
                <small>チェックを外すと入力できます</small>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
