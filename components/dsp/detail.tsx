"use client";
import { useState, useEffect } from "react";
import { carrierTrackingLink } from "@/lib/inventory/shipment-tracking";
import {
  DSP_BRANDS,
  DSP_CARRIERS,
  DSP_KINDS,
  DSP_LABELS,
  dspDate,
  normalized,
  type DspCase,
  type DspCarrier,
  type DspKind,
  type DspList,
  type DspTracking,
} from "@/lib/dsp/shared";
import type { DspMailResult, DspMailState } from "@/lib/dsp/notifications";
import { DateInfo, Icon, MessagePopup, Modal } from "./ui";

const mailStatus: Record<DspMailState, string> = {
  sent: "メール送信済み",
  missing_address: "連絡先に不備があり未送信です。管理者にご連絡ください。",
  failed: "メール送信失敗。管理者にご連絡ください。",
  unknown: "送信結果を確認できません。管理者にご確認ください。",
  off: "自動送信オフ",
  duplicate: "同じ番号のため送信なし",
  unchanged: "番号の新規入力がないため送信なし",
};
const trackingOf = (r: DspCase, k: DspKind): DspTracking => ({
  carrier: r[k]?.carrier ?? "",
  number: r[k]?.number ?? "",
});

export function ShipmentDetail({
  row,
  auto,
  today,
  close,
  update,
  reload,
  save,
}: {
  row: DspCase;
  auto: DspList["auto"];
  today: string;
  close: () => void;
  reload: () => void;
  update: (r: DspCase) => void;
  save: (
    changes: Partial<Record<DspKind, DspTracking>>,
  ) => Promise<{ row: DspCase; mail: DspMailResult; unchanged?: boolean }>;
}) {
  const [form, setForm] = useState(() => ({
    delivery: trackingOf(row, "delivery"),
    pickup: trackingOf(row, "pickup"),
  }));
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(""),
    [stale, setStale] = useState(false);
  const [note, setNote] = useState(false),
    [copied, setCopied] = useState(""),
    [mail, setMail] = useState<DspMailResult>({});
  useEffect(() => {
    setNote(!!row.message);
  }, [row.id, row.message]);
  function change(k: DspKind, patch: Partial<DspTracking>) {
    setForm((v) => ({ ...v, [k]: { ...v[k], ...patch } }));
    setError("");
    setSaved("");
    setMail({});
  }
  const dirty = DSP_KINDS.filter(
    (k) => row[k] && (row[k]?.carrier !== form[k].carrier || row[k]?.number !== form[k].number),
  );
  const outgoing = dirty.filter(
    (k) =>
      auto[k] && form[k].number.trim() && normalized(form[k].number) !== normalized(row[k]?.number ?? ""),
  );
  function leave() {
    if (!busy && (!dirty.length || confirm("伝票番号の変更を保存せずに閉じますか？"))) close();
  }
  useEffect(() => {
    if (!dirty.length) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty.length]);
  async function submit() {
    if (busy || !dirty.length) return;
    const missing = dirty.find((k) => !form[k].carrier && form[k].number.trim());
    if (missing) {
      setError(DSP_LABELS[missing] + "の会社を選択してください。");
      return;
    }
    const removed = dirty.filter((k) => row[k]?.number && !form[k].number.trim());
    if (
      removed.length &&
      !confirm(removed.map((k) => DSP_LABELS[k]).join("・") + "の登録済み伝票番号を消しますか？")
    )
      return;
    setBusy(true);
    setError("");
    setSaved("");
    setCopied("");
    try {
      const res = await save(Object.fromEntries(dirty.map((k) => [k, form[k]])));
      setForm({ delivery: trackingOf(res.row, "delivery"), pickup: trackingOf(res.row, "pickup") });
      setMail(res.mail);
      setSaved(res.unchanged ? "変更はありません。" : "保存しました。");
      update(res.row);
    } catch (e) {
      setError((e as Error).message);
      setStale((e as { status?: number }).status === 409);
    } finally {
      setBusy(false);
    }
  }
  async function copy(k: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(k);
    } catch {
      setError("コピーできませんでした。内容を選択してコピーしてください。");
    }
  }
  return (
    <>
      <Modal
        title={row.store || "案件詳細"}
        subtitle={`管理番号 ${row.number}　·　${DSP_BRANDS[row.business]}`}
        close={leave}
        busy={busy}
        actions={
          <>
            <div className="ds-feedback" role="status">
              {error ? (
                <strong className="ds-error">{error}</strong>
              ) : saved ? (
                <strong className="ds-success">{saved}</strong>
              ) : outgoing.length ? (
                <strong className="ds-warn">
                  保存すると{outgoing.map((k) => DSP_LABELS[k]).join("・")}の伝票番号を連絡先にメールします。
                </strong>
              ) : (
                <span>配送・集荷は片方だけでも保存できます。</span>
              )}
              {DSP_KINDS.map(
                (k) =>
                  mail[k] && (
                    <p
                      key={k}
                      className={["failed", "missing_address", "unknown"].includes(mail[k]!) ? "ds-warn" : ""}
                    >
                      {DSP_LABELS[k]}　{mailStatus[mail[k]!]}
                    </p>
                  ),
              )}
            </div>
            <div className="ds-line">
              <button type="button" className="ds-btn" onClick={leave} disabled={busy}>
                閉じる
              </button>
              {stale ? (
                <button
                  type="button"
                  className="ds-btn ds-primary"
                  onClick={() => {
                    if (confirm("入力中の内容を破棄して最新情報に更新しますか？")) reload();
                  }}
                >
                  最新情報を読み込む
                </button>
              ) : (
                <button
                  type="button"
                  className="ds-btn ds-primary"
                  disabled={busy || !dirty.length}
                  onClick={() => void submit()}
                >
                  {busy ? "保存中…" : "変更を保存"}
                </button>
              )}
            </div>
          </>
        }
      >
        {row.message && (
          <button type="button" className="ds-message-pin" onClick={() => setNote(true)}>
            <Icon name="chat" />
            <span>{row.message}</span>
            <Icon name="next" size={16} />
          </button>
        )}
        <div className="ds-legs">
          {DSP_KINDS.map((k) => {
            const leg = row[k],
              tracking = form[k],
              label = DSP_LABELS[k],
              delivery = k === "delivery";
            const address = leg
              ? [leg.postal && "〒" + leg.postal, leg.address, leg.person, leg.phone]
                  .filter(Boolean)
                  .join("\n")
              : "";
            return (
              <section key={k} className={`ds-leg ds-${k}`}>
                <div className="ds-leg-head">
                  <h3>{delivery ? "納品・配送" : "集荷"}</h3>
                  {leg && <span>自動メール {auto[k] ? "オン" : "オフ"}</span>}
                </div>
                {!leg ? (
                  <div className="ds-empty">この案件は{label}手配が不要です。</div>
                ) : (
                  <>
                    <DateInfo kind={k} leg={leg} today={today} full />
                    <h4>{delivery ? "納品するもの" : "集荷するもの"}</h4>
                    {leg.byDate.length ? (
                      leg.byDate.map((v) => (
                        <p key={v.date}>
                          {dspDate(v.date)}　{v.items}
                        </p>
                      ))
                    ) : (
                      <p className="ds-items">{leg.items || "内容を確認してください"}</p>
                    )}
                    <div className="ds-address">
                      <div className="ds-line ds-spread">
                        <h4>{delivery ? "納品先" : "集荷先"}</h4>
                        {address && (
                          <button
                            className="ds-link"
                            type="button"
                            onClick={() => void copy(k + "address", address)}
                          >
                            <Icon name="copy" size={14} />
                            {copied === k + "address" ? "コピー済み" : "宛先をコピー"}
                          </button>
                        )}
                      </div>
                      {leg.postal && <p>〒{leg.postal}</p>}
                      <p>{leg.address || <span className="ds-warn">住所未入力</span>}</p>
                      <p>{leg.person || "氏名未入力"}</p>
                      {leg.phone ? (
                        <a href={"tel:" + leg.phone.normalize("NFKC").replace(/[^\d+]/g, "")}>{leg.phone}</a>
                      ) : (
                        <span className="ds-muted">電話番号未入力</span>
                      )}
                    </div>
                    <fieldset disabled={busy || stale} className="ds-entry">
                      <label>
                        {label}会社
                        <select
                          value={tracking.carrier}
                          onChange={(e) => change(k, { carrier: e.target.value as DspCarrier })}
                        >
                          <option value="">会社を選択</option>
                          {Object.entries(DSP_CARRIERS).map(([key, name]) => (
                            <option key={key} value={key}>
                              {name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        {label}伝票番号（追跡番号）
                        <input
                          type="text"
                          autoComplete="off"
                          inputMode="text"
                          maxLength={64}
                          spellCheck="false"
                          placeholder="伝票番号を入力"
                          value={tracking.number}
                          onChange={(e) => change(k, { number: e.target.value })}
                        />
                      </label>
                      {tracking.number && (
                        <div className="ds-line ds-spread">
                          <button
                            type="button"
                            className="ds-link"
                            onClick={() => void copy(k, tracking.number)}
                          >
                            <Icon name="copy" size={15} />
                            {copied === k ? "コピー済み" : "番号をコピー"}
                          </button>
                          {tracking.carrier && (
                            <a
                              className="ds-link"
                              href={carrierTrackingLink(tracking.carrier, tracking.number)}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              追跡サイト ↗
                            </a>
                          )}
                        </div>
                      )}
                    </fieldset>
                  </>
                )}
              </section>
            );
          })}
        </div>
      </Modal>
      {note && <MessagePopup rows={[row]} close={() => setNote(false)} />}
    </>
  );
}
