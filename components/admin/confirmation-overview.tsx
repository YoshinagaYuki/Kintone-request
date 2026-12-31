"use client";

import { useEffect, useRef, useState } from "react";
import { calendarDay, jumpToField } from "./confirmation-arrangements";
import { DspHandover, type useDspHandover } from "./dsp-handover";
import type { ShippingRequirements } from "@/lib/inventory/shipment-requirements";

export type RegistrationSummary = {
  store: string;
  staff: string;
  start: string;
  end: string;
  delivery: string;
  pickup: string;
};
type SummaryProps = {
  brand: string;
  heading: string;
  lines: { name: string; number?: number | null }[];
  summary: RegistrationSummary;
  requirements: ShippingRequirements;
};

const paths = {
  schedule: "M4 5h16v16H4zM4 10h16M8 3v4m8-4v4M8 15l3 3 5-5",
  user: "M16 8a4 4 0 11-8 0 4 4 0 018 0zM4 21a8 6 0 0116 0",
  fee: "M5 3h14v18l-3-2-4 2-4-2-3 2zM9 7l3 4 3-4m-6 4h6m-6 3h6m-3-3v5",
  route: "M5 9a3 3 0 100-6 3 3 0 000 6zM19 21a3 3 0 100-6 3 3 0 000 6zM8 6h9a3 3 0 010 6H7a3 3 0 000 6h9",
  message: "M4 4h16v13H10l-6 4zM8 9h8m-8 4h5",
  pin: "M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0116 0zM15 10a3 3 0 11-6 0 3 3 0 016 0z",
  form: "M6 4h12a2 2 0 012 2v14H4V6a2 2 0 012-2zM8 9h8m-8 4h8m-8 4h4",
};
function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      width="18"
      height="18"
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}

function ParcelArt() {
  return (
    <svg className="registration-art" viewBox="0 0 246 160" fill="none" aria-hidden="true">
      <path
        d="M1 125c44-5 55-58 98-54 51 4 79 85 131 28"
        stroke="#9cedff"
        strokeWidth="1.5"
        strokeDasharray="4 6"
      />
      <ellipse cx="145" cy="128" rx="62" ry="10" fill="#0d2668" opacity=".32" />
      <path d="m90 55 55-26 55 26v51l-55 27-55-27z" fill="#698ee8" />
      <path d="m90 55 55-26 55 26-55 27z" fill="#e1ecff" />
      <path d="m90 55 55 27v51l-55-27z" fill="#a2cbfc" />
      <path d="m111 45 13-6 55 26v21l-7-1-6 7V71z" fill="#4ddfce" />
      <path d="m111 45 13-6 55 26-13 6z" fill="#98f9eb" />
      <path d="m101 79 20 10v15l-20-10z" fill="#eef6ff" />
      <path d="m105 86 12 6m-12-2 7 4" stroke="#658ce7" strokeWidth="2" />
      <circle cx="196" cy="108" r="21" fill="#103c89" opacity=".22" />
      <circle cx="195" cy="104" r="20" fill="#54e4cf" stroke="white" strokeWidth="2.5" />
      <path
        d="m186 104 6 6 12-13"
        stroke="#103968"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M66 45v12m-6-6h12m139-23v13m-6-7h12M81 112v8m-4-4h8"
        stroke="#cbffff"
        strokeWidth="2.3"
        strokeLinecap="round"
      />
      <circle cx="64" cy="92" r="4" fill="#71ecdc" />
      <circle cx="187" cy="25" r="2.4" fill="#c0d2ff" />
    </svg>
  );
}

export function ConfirmationOverview({ brand, heading, lines, summary, requirements }: SummaryProps) {
  const top = useRef<HTMLElement>(null);
  const nav = useRef<HTMLElement>(null);
  const [active, setActive] = useState("route");
  useEffect(() => {
    const scroll = top.current?.closest(".inventory-editor-body,.inventory-list-body");
    if (scroll) scroll.scrollTop = 0;
  }, []);
  useEffect(() => {
    const menu = nav.current;
    const sheet = menu?.closest(".registration-sheet");
    if (!sheet || !menu) return;
    const scroll = menu.closest(".inventory-editor-body,.inventory-list-body") ?? window;
    const links = Array.from(menu.querySelectorAll<HTMLButtonElement>("button[data-target]")).map((button) => ({
      name: button.dataset.icon!,
      target: sheet.querySelector(button.dataset.target!),
    }));
    let frame = 0;
    function measure() {
      frame = 0;
      const edge = menu!.getBoundingClientRect().bottom + 40;
      const index = links.findLastIndex(({ target }) => target && target.getBoundingClientRect().top <= edge);
      setActive(links[Math.max(index, 0)]?.name ?? "route");
    }
    const update = () => {
      if (!frame) frame = window.requestAnimationFrame(measure);
    };
    scroll.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(sheet);
    update();
    return () => {
      scroll.removeEventListener("scroll", update);
      observer.disconnect();
      window.cancelAnimationFrame(frame);
    };
  }, [requirements.deliveryRequired, requirements.pickupRequired]);
  const { start, end, store, staff } = summary;
  const entries = [
    ["route", "手配", ".registration-logistics"],
    ["fee", "費用・請求", ".registration-billing"],
    ["form", "申請内容", ".application-form"],
    ["pin", "配送先・集荷先", requirements.deliveryRequired ? "#delivery-information" : "#pickup-information"],
    ["message", "連絡先", "#tracking-contact"],
  ] as const;
  return (
    <>
      <header className="registration-hero" ref={top}>
        <ParcelArt />
        <div className="registration-kicker">
          <span>{brand}</span>
          {heading}
        </div>
        <h3>{store.trim() || "店舗名未入力"}</h3>
        <div className="registration-info">
          <span>
            <Icon name="schedule" />
            {calendarDay(start, true)}
            {end !== start && <>〜 {calendarDay(end, end.slice(0, 4) !== start.slice(0, 4))}</>}
          </span>
          <span>
            <Icon name="user" />
            {staff.trim() || "担当者未選択"}
          </span>
        </div>
        <ul>
          {lines.map((line, i) => (
            <li key={i}>
              {line.name}
              <b>{line.number ? line.number + "号" : "自動割当"}</b>
            </li>
          ))}
        </ul>
      </header>
      <nav ref={nav} className="registration-links" aria-label="本登録の入力欄へ移動">
        {entries.map(([icon, text, selector]) =>
          icon === "pin" && !requirements.deliveryRequired && !requirements.pickupRequired ? null : (
            <button
              type="button"
              key={icon}
              data-target={selector}
              data-icon={icon}
              aria-current={active === icon ? "location" : undefined}
              onClick={(e) => jumpToField(e.currentTarget, selector)}
            >
              <Icon name={icon} />
              {icon === "pin"
                ? requirements.deliveryRequired
                  ? requirements.pickupRequired
                    ? text
                    : "配送先"
                  : "集荷先"
                : text}
            </button>
          ),
        )}
      </nav>
    </>
  );
}

export function RegistrationHeading({ fees, total }: { fees?: boolean; total?: number }) {
  return (
    <div className="registration-heading">
      <h3>
        <Icon name={fees ? "fee" : "route"} />
        {fees ? "費用・請求" : "配送・集荷の手配"}
      </h3>
      {fees && total !== undefined && (
        <span aria-live="polite">
          税抜合計 <b>{total.toLocaleString("ja-JP")} 円</b>
        </span>
      )}
    </div>
  );
}

export function feesTotal(delivery: string, rental: string) {
  if (!/^\d+$/.test(delivery) || !/^\d+$/.test(rental)) return;
  return Number(delivery) + Number(rental);
}

export function RegistrationMessage({ editor }: { editor: ReturnType<typeof useDspHandover> }) {
  const [open, setOpen] = useState(false);
  const initialMessage = !!editor.current?.before;
  useEffect(() => {
    if (initialMessage || editor.error) setOpen(true);
  }, [initialMessage, editor.error]);
  return (
    <details className="registration-message" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <Icon name="message" />
        DSPへの共有事項
        <span>{editor.dirty ? "未保存" : editor.current?.message ? "入力あり" : "任意"}</span>
        <small>配送会社に公開</small>
      </summary>
      <DspHandover editor={editor} />
    </details>
  );
}
