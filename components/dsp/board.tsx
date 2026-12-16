"use client";
import { useMemo, useState } from "react";
import {
  DSP_KINDS,
  DSP_CARRIERS,
  dspDate,
  eventsByDate,
  itemsText,
  monthGrid,
  moveMonth,
  type DspCase,
  type DspKind,
  type DspEvent,
  type DspSort,
  type DspSortState,
} from "@/lib/dsp/shared";
import { Brand, Icon, DateInfo } from "./ui";

type BoardProps = { rows: DspCase[]; today: string; open: (row: DspCase) => void };
const sorts: Record<DspSort, string> = { number: "管理番号", delivery: "納品日", pickup: "集荷日" };

export function SortButton({
  kind,
  sort,
  change,
}: {
  kind: DspSort;
  sort: DspSortState;
  change: (v: DspSortState) => void;
}) {
  const active = sort.key === kind;
  return (
    <button
      type="button"
      className={`ds-sort ${active ? "is-active" : ""}`}
      onClick={() => change({ key: kind, ascending: !active || !sort.ascending })}
      aria-label={sorts[kind] + (active && sort.ascending ? "の降順に並べ替え" : "の昇順に並べ替え")}
    >
      {sorts[kind]} <span aria-hidden="true">{active ? (sort.ascending ? "↑" : "↓") : "↕"}</span>
    </button>
  );
}
const addressOf = (r: DspCase, k: DspKind) => {
  const leg = r[k];
  if (!leg) return "";
  return [leg.postal, leg.address, leg.person, leg.phone].filter(Boolean).join("　") || "住所・連絡先未入力";
};
export function CaseTable({
  rows,
  today,
  open,
  sort,
  change,
}: { sort: DspSortState; change: (v: DspSortState) => void } & BoardProps) {
  function heading(k: DspSort) {
    return (
      <th
        scope="col"
        className={"ds-col-" + k}
        aria-sort={sort.key === k ? (sort.ascending ? "ascending" : "descending") : "none"}
      >
        <SortButton kind={k} sort={sort} change={change} />
      </th>
    );
  }
  return (
    <>
      <div className="ds-mobile-sorts">
        <span>並び順</span>
        {(Object.keys(sorts) as DspSort[]).map((k) => (
          <SortButton key={k} kind={k} sort={sort} change={change} />
        ))}
      </div>
      <table className="ds-table" aria-label="配送案件一覧">
        <thead>
          <tr>
            {heading("number")}
            <th scope="col">店舗名・内容</th>
            {heading("delivery")}
            {heading("pickup")}
            <th scope="col">納品先・集荷先</th>
            <th aria-label="操作" />
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const delivery = addressOf(row, "delivery"),
              pickup = addressOf(row, "pickup");
            return (
              <tr key={row.id} onClick={() => open(row)}>
                <td className="ds-ident">
                  <strong>{row.number}</strong>
                  <Brand row={row} />
                  {row.message && (
                    <span className="ds-message-tag">
                      <Icon name="chat" size={13} />
                      伝言
                    </span>
                  )}
                </td>
                <td className="ds-name">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      open(row);
                    }}
                    aria-label={`管理番号 ${row.number}　${row.store} の詳細`}
                  >
                    {row.store || "店舗名未登録"}
                  </button>
                  <span>{itemsText(row) || "内容未登録"}</span>
                </td>
                {DSP_KINDS.map((k) => (
                  <td key={k} className="ds-date-cell">
                    <small>{k === "delivery" ? "納品日" : "集荷日"}</small>
                    <DateInfo leg={row[k]} kind={k} today={today} />
                    {row[k]?.carrier && <span className="ds-carrier">{DSP_CARRIERS[row[k].carrier]}</span>}
                  </td>
                ))}
                <td className="ds-contact">
                  {delivery && (
                    <p>
                      <b>納</b>
                      {delivery}
                    </p>
                  )}
                  {pickup && pickup !== delivery && (
                    <p>
                      <b>集</b>
                      {pickup}
                    </p>
                  )}
                  {pickup && pickup === delivery && <span className="ds-muted">集荷先も同じ</span>}
                </td>
                <td className="ds-row-arrow">
                  <Icon name="next" size={16} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}

export function CalendarBoard({
  rows,
  today,
  open,
  month,
  change,
  filter,
}: { month: string; change: (v: string) => void; filter: string } & BoardProps) {
  const [selected, select] = useState(today);
  const days = useMemo(() => monthGrid(month), [month]);
  const events = useMemo(() => eventsByDate(rows), [rows]);
  const relevant = (day: string) =>
    (events.get(day) ?? []).filter(({ kind, row }) =>
      filter === "delivery" || filter === "pickup"
        ? filter === kind
        : filter === "untracked"
          ? !row[kind]?.number
          : true,
    );
  const focusDay = selected.startsWith(month)
    ? selected
    : days.find((d) => d.startsWith(month) && relevant(d).length) || month + "-01";
  const agenda = relevant(focusDay);
  function choose(day: string) {
    select(day);
    if (!day.startsWith(month)) change(day.slice(0, 7));
  }
  return (
    <section className="ds-calendar" aria-label="納品と集荷のカレンダー">
      <div className="ds-cal-nav">
        <div className="ds-line">
          <button
            className="ds-btn ds-icon-btn"
            aria-label="前の月"
            type="button"
            onClick={() => change(moveMonth(month, -1))}
          >
            <Icon name="back" size={17} />
          </button>
          <strong>
            {month.slice(0, 4)}年{Number(month.slice(5))}月
          </strong>
          <button
            className="ds-btn ds-icon-btn"
            aria-label="次の月"
            type="button"
            onClick={() => change(moveMonth(month, 1))}
          >
            <Icon name="next" size={17} />
          </button>
          <button className="ds-btn" type="button" onClick={() => choose(today)}>
            今日
          </button>
        </div>
        <div className="ds-line ds-legend">
          <span className="ds-delivery">納品</span>
          <span className="ds-pickup">集荷</span>
        </div>
      </div>
      <div className="ds-cal-grid">
        {Array.from("月火水木金土日").map((day) => (
          <span className="ds-day-header" key={day}>
            {day}
          </span>
        ))}
        {days.map((day) => {
          const list = relevant(day);
          return (
            <div
              key={day}
              className={`ds-day ${day.startsWith(month) ? "" : "ds-other"} ${day === focusDay ? "ds-chosen" : ""} ${day === today ? "ds-today" : ""}`}
            >
              <button
                type="button"
                aria-label={dspDate(day, true) + `　${list.length}件の予定`}
                className="ds-day-number"
                aria-pressed={focusDay === day}
                onClick={() => choose(day)}
              >
                <span>{Number(day.slice(8))}</span>
                <div className="ds-totals">
                  {DSP_KINDS.map((k) => {
                    const count = list.filter((e) => e.kind === k).length;
                    return count ? (
                      <small key={k} className={"ds-" + k}>
                        {count}
                      </small>
                    ) : null;
                  })}
                </div>
              </button>
              {list.slice(0, 3).map((e) => (
                <button
                  className={`ds-cal-event ds-${e.kind}`}
                  key={e.kind + e.row.id}
                  type="button"
                  onClick={() => open(e.row)}
                >
                  {e.kind === "delivery" ? "納" : "集"} {e.row.number}　{e.row.store}
                </button>
              ))}
              {list.length > 3 && (
                <button
                  type="button"
                  className="ds-more"
                  onClick={() => {
                    choose(day);
                    document.getElementById("dsp-agenda")?.scrollIntoView({ block: "nearest" });
                  }}
                >
                  ほか {list.length - 3}件
                </button>
              )}
            </div>
          );
        })}
      </div>
      <div id="dsp-agenda" className="ds-agenda">
        <h3>
          {dspDate(focusDay, true)} の予定　{agenda.length}件
        </h3>
        {!agenda.length ? (
          <p className="ds-muted">この日の予定はありません。</p>
        ) : (
          agenda.map(({ kind, row }: DspEvent) => (
            <button type="button" className="ds-agenda-row" key={row.id + kind} onClick={() => open(row)}>
              <span className={"ds-status ds-" + kind}>{kind === "delivery" ? "納品" : "集荷"}</span>
              <strong>{row.number}</strong>
              <div>
                {row.store}
                <small>{row[kind]?.byDate.find((d) => d.date === focusDay)?.items || row[kind]?.items}</small>
              </div>
              {row.message && <Icon name="chat" size={16} />}
              <Icon name="next" size={15} />
            </button>
          ))
        )}
      </div>
    </section>
  );
}
