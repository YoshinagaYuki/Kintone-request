"use client";
import { useEffect, useRef, useState } from "react";
import { DspContactReview } from "./dsp-contact-review";
import {
  DEFAULT_TEMPLATES,
  MAIL_VARIABLES,
  renderDspMail,
  validateTemplates,
  type DspTemplates,
  type DspTemplate,
} from "@/lib/dsp/notifications";
import { DSP_KINDS, DSP_LABELS, type DspKind, type DspCase } from "@/lib/dsp/shared";

type Config = { enabled: boolean; version: number; templates: DspTemplates };
type LogRow = {
  id: string;
  management_no: string;
  kind: DspKind;
  state: "sending" | "sent" | "failed" | "missing_address" | "off";
  created_at: string;
};
const statusText = {
  sending: "送信結果を確認中",
  sent: "送信済み",
  failed: "送信失敗",
  missing_address: "連絡先の確認が必要",
  off: "自動送信オフ",
};
const sampleLeg = {
  items: "サンプル商品 × 1",
  postal: "",
  person: "",
  address: "",
  phone: "",
  time: "",
  charter: false,
  byDate: [],
};
const sample: DspCase = {
  id: "preview",
  etag: "",
  business: "allmight",
  number: "1234",
  store: "サンプル店舗",
  message: "",
  delivery: { ...sampleLeg, dates: ["2027-01-12"], carrier: "seino", number: "0123456789" },
  pickup: { ...sampleLeg, dates: ["2027-01-15"], carrier: "sagawa", number: "123456789012" },
};
const btn =
  "inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50";
const primary =
  "inline-flex min-h-11 items-center justify-center rounded-xl bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50";
const box = "mt-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6";
async function request(body?: unknown) {
  const res = await fetch("/api/admin/dsp", {
    cache: "no-store",
    ...(body
      ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
      : {}),
  });
  const data = await res.json();
  if (!res.ok) throw Error(data.error || "設定を確認できませんでした。");
  return data;
}

export function DspSettingsPanel() {
  const [config, setConfig] = useState<Config | null>(null),
    [templates, setTemplates] = useState(DEFAULT_TEMPLATES);
  const [history, setHistory] = useState<LogRow[]>([]),
    [kind, setKind] = useState<DspKind>("delivery");
  const [url, setUrl] = useState(""),
    [reveal, setReveal] = useState(false),
    [busy, setBusy] = useState(false);
  const [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [mailNotice, setMailNotice] = useState("");
  const editor = useRef<HTMLTextAreaElement>(null);
  const current = templates[kind];
  async function updateLink(c: Config) {
    setUrl("");
    setReveal(false);
    if (!c.enabled) return;
    const data = await request({ action: "link", version: c.version });
    setUrl(new URL("/dsp#" + data.token, window.location.origin).href);
  }
  useEffect(() => {
    let active = true;
    request()
      .then(async (data) => {
        if (!active) return;
        setConfig(data);
        setTemplates(data.templates);
        setHistory(data.history);
        if (location.hash === "#templates")
          requestAnimationFrame(() => document.getElementById("templates")?.scrollIntoView());
        await updateLink(data);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, []);
  function change(patch: Partial<DspTemplate>) {
    setTemplates({ ...templates, [kind]: { ...current, ...patch } });
    setMailNotice("");
  }
  function insert(variable: string) {
    const el = editor.current;
    if (!el) return;
    const pos = el.selectionStart,
      end = el.selectionEnd,
      token = "{{" + variable + "}}";
    change({ body: current.body.slice(0, pos) + token + current.body.slice(end) });
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(pos + token.length, pos + token.length);
    });
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setNotice("共有URLをコピーしました。配送会社にお渡しください。");
    } catch {
      setReveal(true);
      setNotice("表示された共有URLを選択してコピーしてください。");
    }
  }
  async function save(action: "templates" | "disable" | "reissue") {
    if (!config || busy) return;
    const mail = action === "templates";
    setNotice("");
    setMailNotice("");
    try {
      if (mail) {
        const next = validateTemplates(templates);
        const activate = DSP_KINDS.filter((k) => next[k].auto && !config.templates[k].auto);
        if (
          activate.length &&
          !confirm(
            activate.map((k) => DSP_LABELS[k]).join("・") +
              "の自動送信を開始しますか？ 今後、新しい伝票番号が保存されると伝票番号連絡先にメールが届きます。保存済みの番号は送信しません。",
          )
        )
          return;
      } else if (
        !confirm(
          action === "disable"
            ? "共有を停止しますか？ 現在のURLは無効になり、以後は新しいURLが必要です。"
            : config.enabled
              ? "新しい共有URLを発行しますか？ 現在のURLは使えなくなります。"
              : "新しいURLで共有を開始しますか？",
        )
      )
        return;
      setBusy(true);
      const data = await request({
        action,
        templates: mail ? templates : undefined,
        version: config.version,
        confirm: true,
      });
      setConfig(data);
      if (mail) {
        setTemplates(data.templates);
        setMailNotice("配送・集荷の設定を保存しました。");
      } else {
        await updateLink(data);
        setNotice(
          data.enabled ? "共有URLを発行しました。新しいURLをお渡しください。" : "共有を停止しました。",
        );
      }
    } catch (e) {
      (mail ? setMailNotice : setNotice)(e instanceof Error ? e.message : "操作できませんでした。");
    } finally {
      setBusy(false);
    }
  }
  const preview = renderDspMail(sample, kind, current);
  if (!config)
    return (
      <div className={box} role="status">
        {error || "設定を読み込んでいます…"}
      </div>
    );
  return (
    <>
      <section className={box}>
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-lg font-bold">配送会社専用URL</h2>
          <span
            className={`rounded-full px-3 py-1 text-xs font-bold ${config.enabled ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-600"}`}
          >
            {config.enabled ? "共有中" : "停止中"}
          </span>
        </div>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          このURLを知っている方は、納品先・集荷先の情報と「DSPへの共有事項」を閲覧し、CSVの保存や伝票番号の登録ができます。共有先は配送担当者に限ってください。
        </p>
        <p className="mt-1 text-xs text-slate-500">
          社内メモ・料金・伝票番号連絡先のメールアドレスは表示されません。
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-2">
          {config.enabled && (
            <>
              <button type="button" className={primary} disabled={busy || !url} onClick={() => void copy()}>
                共有URLをコピー
              </button>
              <button
                type="button"
                className={btn}
                disabled={busy || !url}
                onClick={() => window.open(url, "_blank", "noopener,noreferrer")}
              >
                配送画面を開く ↗
              </button>
              <button
                type="button"
                className="p-2 text-sm text-indigo-700"
                disabled={!url}
                onClick={() => setReveal(!reveal)}
              >
                {reveal ? "URLを隠す" : "URLを表示"}
              </button>
            </>
          )}
          <button
            className={config.enabled ? "p-2 text-sm text-slate-700 sm:ml-auto" : primary}
            disabled={busy}
            onClick={() => void save("reissue")}
          >
            {config.enabled ? "URLを再発行" : "URLを発行して共有を再開"}
          </button>
          {config.enabled && (
            <button
              className="p-2 text-sm text-rose-700"
              disabled={busy}
              onClick={() => void save("disable")}
            >
              共有を停止
            </button>
          )}
        </div>
        {reveal && url && (
          <input
            aria-label="配送会社専用URL"
            value={url}
            onFocus={(e) => e.target.select()}
            readOnly
            className="mt-3 w-full rounded-lg border p-3 text-sm"
          />
        )}
        <p className="mt-2 text-sm text-indigo-800" role="status">
          {notice || error}
        </p>
      </section>
      <section id="templates" className={box + " scroll-mt-24"}>
        <h2 className="text-lg font-bold">伝票番号メール</h2>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          配送と集荷は別々に設定できます。自動送信をオンにすると、新しい番号を保存したときに、その区分のメールだけを「伝票番号連絡先」のTo・CCに送ります。
        </p>
        <DspContactReview />
        <fieldset disabled={busy} className="min-w-0">
          <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1.5">
            {DSP_KINDS.map((k) => (
              <button
                type="button"
                key={k}
                aria-pressed={kind === k}
                className={`flex min-h-12 flex-wrap items-center justify-center gap-2 rounded-lg text-sm font-bold ${kind === k ? "bg-white text-indigo-700 shadow-sm" : "text-slate-600"}`}
                onClick={() => setKind(k)}
              >
                {DSP_LABELS[k]}伝票番号
                <span
                  className={`rounded-full px-2 py-1 text-xs ${templates[k].auto ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-600"}`}
                >
                  自動送信{templates[k].auto ? "オン" : "オフ"}
                </span>
              </button>
            ))}
          </div>
          <label className="mt-5 flex cursor-pointer items-center gap-2 text-sm font-semibold">
            <input
              type="checkbox"
              checked={current.auto}
              className="h-5 w-5 accent-indigo-600"
              onChange={(e) => change({ auto: e.target.checked })}
            />
            {DSP_LABELS[kind]}伝票番号の保存時に自動送信する
          </label>
          <p className="mt-1 text-xs leading-5 text-slate-500">
            連絡先が未入力の場合は送信しません。
            {kind === "pickup"
              ? "配送番号がなくても集荷番号だけで送れます。"
              : "番号が同じ場合は再送しません。"}
          </p>
          <label className="mt-5 block text-sm font-semibold">
            件名
            <input
              value={current.subject}
              className="mt-1 block w-full rounded-lg border p-3 text-sm font-normal"
              maxLength={180}
              onChange={(e) => change({ subject: e.target.value })}
            />
          </label>
          <div className="mt-4 flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-sm font-semibold">本文に挿入</span>
            {MAIL_VARIABLES.map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => insert(v)}
                className="rounded-lg border border-indigo-100 bg-indigo-50 px-2 py-1.5 text-xs text-indigo-800 hover:bg-indigo-100"
              >
                ＋{v}
              </button>
            ))}
          </div>
          <textarea
            aria-label={DSP_LABELS[kind] + "伝票番号メール本文"}
            ref={editor}
            rows={11}
            maxLength={5000}
            value={current.body}
            onChange={(e) => change({ body: e.target.value })}
            className="mt-3 block w-full resize-y rounded-xl border p-3 text-sm leading-6"
          />
          <details className="mt-3 rounded-xl border bg-slate-50 p-3 text-sm">
            <summary className="cursor-pointer font-semibold">サンプルで送信内容を確認</summary>
            <p className="mt-3 font-bold">{preview.subject}</p>
            <p className="mt-2 whitespace-pre-wrap break-words leading-6">{preview.text}</p>
          </details>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button type="button" className={primary} onClick={() => void save("templates")}>
              {busy ? "処理中…" : "配送・集荷の設定を保存"}
            </button>
            <button
              type="button"
              className={btn}
              onClick={() => {
                if (confirm("選択中の件名と本文を初期文に戻しますか？"))
                  change({ ...DEFAULT_TEMPLATES[kind], auto: current.auto });
              }}
            >
              初期文に戻す
            </button>
            {JSON.stringify(templates) !== JSON.stringify(config.templates) && (
              <span className="text-xs text-amber-800">未保存の変更があります</span>
            )}
          </div>
          <p role="status" className="mt-2 text-sm text-indigo-800">
            {mailNotice}
          </p>
        </fieldset>
      </section>
      <section className={box}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold">伝票番号の保存・送信履歴</h2>
          <span className="text-xs text-slate-500">直近30件</span>
        </div>
        {!history.length ? (
          <p className="mt-3 text-sm text-slate-500">伝票番号を登録すると、ここに送信状況が表示されます。</p>
        ) : (
          <ul className="mt-3 divide-y">
            {history.map((r) => (
              <li className="flex flex-wrap items-center gap-3 py-3 text-sm" key={r.id}>
                <span className="text-xs text-slate-600">
                  {new Date(r.created_at).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" })}
                </span>
                <strong>管理番号 {r.management_no}</strong>
                {DSP_LABELS[r.kind]}
                <span className={["sent", "off"].includes(r.state) ? "text-slate-700" : "text-amber-800"}>
                  {statusText[r.state]}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
