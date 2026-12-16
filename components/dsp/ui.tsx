"use client";
import { useEffect, useRef, type ReactNode } from "react";
import { DSP_BRANDS, dspDate, type DspCase, type DspKind, type DspLeg } from "@/lib/dsp/shared";

const paths = {
  truck:
    "M2 6h12v11H7m-4 0H2V6m12 3h4l4 5v3h-2m-4 0h-2 M7 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0m13 0a2 2 0 1 1-4 0 2 2 0 1 1 4 0M14 14h8",
  download: "M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5",
  list: "M8 6h13M8 12h13M8 18h13M3 6h.2M3 12h.2M3 18h.2",
  calendar: "M4 5h16q1 0 1 1v14q0 1-1 1H4q-1 0-1-1V6q0-1 1-1M7 3v4M17 3v4M3 10h18M8 14h2m4 0h2m-8 3h2",
  chat: "M5 4h14q2 0 2 2v10q0 2-2 2H9l-6 4V6q0-2 2-2M8 9h8M8 13h5",
  search: "M18 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 5 6",
  refresh: "M20 4v6h-6m-10 10v-6h6m10-4a8.3 8.3 0 0 0-15-3M4 14a8.3 8.3 0 0 0 15 3",
  close: "M6 6l12 12M6 18 18 6",
  next: "m9 5 7 7-7 7",
  back: "m15 5-7 7 7 7",
  copy: "M8 8h12v13H8zM4 16V4h12",
  arrow: "M5 12h14m-6-6 6 6-6 6",
  check: "m4 12 5 5L20 6",
};
export function Icon({ name, size = 18 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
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
export function Modal({
  title,
  subtitle,
  close,
  children,
  actions,
  small = false,
  busy = false,
}: {
  title: string;
  subtitle?: string;
  close: () => void;
  children: ReactNode;
  actions: ReactNode;
  small?: boolean;
  busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      className={`ds-modal ${small ? "ds-small" : ""}`}
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="ds-modal-head">
        <div>
          {subtitle && <p>{subtitle}</p>}
          <h2>{title}</h2>
        </div>
        <button
          type="button"
          className="ds-btn ds-icon-btn"
          aria-label="閉じる"
          onClick={close}
          disabled={busy}
        >
          <Icon name="close" />
        </button>
      </div>
      <div className="ds-modal-scroll">{children}</div>
      <div className="ds-modal-foot">{actions}</div>
    </dialog>
  );
}
export function Brand({ row }: { row: DspCase }) {
  return <span className={"ds-brand ds-" + row.business}>{DSP_BRANDS[row.business]}</span>;
}
export function MessagePopup({
  rows,
  open,
  close,
}: {
  rows: DspCase[];
  open?: (r: DspCase) => void;
  close: () => void;
}) {
  return (
    <Modal
      title={open ? `DSPへの伝言（${rows.length}件）` : "この案件への伝言"}
      subtitle="レンタル管理からの共有事項"
      close={close}
      small
      actions={
        <button type="button" className="ds-btn ds-primary" onClick={close}>
          <Icon name="check" />
          確認しました
        </button>
      }
    >
      {rows.map((row) => (
        <article className="ds-note" key={row.id}>
          <div className="ds-line">
            <strong>管理番号 {row.number}</strong>
            <Brand row={row} />
          </div>
          <h3>{row.store || "店舗名未登録"}</h3>
          <p>{row.message}</p>
          {open && (
            <button type="button" className="ds-link" onClick={() => open(row)}>
              案件を開く <Icon name="arrow" size={16} />
            </button>
          )}
        </article>
      ))}
    </Modal>
  );
}
export function DateInfo({
  leg,
  kind,
  today,
  full = false,
}: {
  leg: DspLeg | null;
  kind: DspKind;
  today: string;
  full?: boolean;
}) {
  if (!leg) return <span className="ds-muted">手配不要</span>;
  return (
    <div className="ds-dates">
      {!leg.dates.length && <span className="ds-warn">日付未定</span>}
      {leg.dates.map((date) => (
        <time key={date} dateTime={date} className={date === today ? "ds-today-text" : ""}>
          {date === today && <span>本日 </span>}
          {dspDate(date, full || today.slice(0, 4) !== date.slice(0, 4))}
        </time>
      ))}
      {leg.charter && <small className="ds-warn">チャーター {leg.time || "時刻未定"}</small>}
      {!full && (
        <span className={`ds-status ${leg.number ? "ds-" + kind : ""}`}>
          {leg.number ? leg.number : "番号未入力"}
        </span>
      )}
    </div>
  );
}
