import type { BoardBooking } from "@/lib/inventory/board";
import { destinationPrefecture } from "@/lib/inventory/shipping-policy";
import { holdPhases } from "@/lib/inventory/hold-workflow";
import { validDate } from "@/lib/inventory/gantt";

function day(value: string, year = false) {
  if (!validDate(value)) return "未定";
  const d = new Date(value + "T00:00:00Z");
  return (
    (year ? value.slice(0, 4) + "/" : "") +
    Number(value.slice(5, 7)) +
    "/" +
    d.getUTCDate() +
    "（" +
    "日月火水木金土"[d.getUTCDay()] +
    "）"
  );
}
export function BookingOverview({ booking: b, item }: { booking: BoardBooking; item: string }) {
  const required = b.slotDelivery?.required ?? b.deliveryRequired;
  const address = b.deliveryAddress?.trim() || b.transport?.address || "";
  const destination =
    required === false
      ? "手配なし"
      : destinationPrefecture(address) || (address ? "都道府県を確認" : "住所未入力");
  const phase =
    b.status === "blocked"
      ? "貸出停止"
      : b.awaitingRequestId
        ? "本登録待ち"
        : b.status === "hold"
          ? holdPhases[b.holdPhase ?? "hold"]
          : b.managementNo
            ? "本登録"
            : b.kind === "request"
              ? "承認待ち"
              : "管理番号未発行";
  const sameYear = (v: string) => v.slice(0, 4) === b.start.slice(0, 4);
  return (
    <section className="booking-overview" aria-label="登録中の予定">
      <div className="bo-banner">
        <div className="bo-identity">
          <div className="bo-status">
            <b data-hold={b.status === "hold"}>{phase}</b>
            {b.managementNo && <strong>管理番号 {b.managementNo}</strong>}
            <span>担当　{b.staff || "未設定"}</span>
          </div>
          <h3>{b.store || "店舗名未設定"}</h3>
          <div className="bo-item">
            <span>{item}</span>
            <b>{b.unitNumber ? b.unitNumber + "号機" : "番号未割当"}</b>
          </div>
        </div>
        <div className="bo-destination" title={required === false ? undefined : address}>
          <span>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" />
              <circle cx="12" cy="10" r="3" />
            </svg>
            納品先
          </span>
          <strong>{destination}</strong>
        </div>
      </div>
      <div className="bo-timeline">
        <div>
          <span>納品日</span>
          <b>
            {required === false
              ? "手配なし"
              : day(b.slotDelivery?.date || b.delivery, !sameYear(b.slotDelivery?.date || b.delivery))}
          </b>
        </div>
        <div>
          <span>利用期間</span>
          <b>
            {day(b.start, true)}
            {b.start !== b.end && (
              <>
                {" "}
                〜 <wbr />
                {day(b.end, !sameYear(b.end))}
              </>
            )}
          </b>
        </div>
        <div>
          <span>集荷日</span>
          <b>{b.pickupRequired === false ? "手配なし" : day(b.pickup, !sameYear(b.pickup))}</b>
        </div>
      </div>
    </section>
  );
}
