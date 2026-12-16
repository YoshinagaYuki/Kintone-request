import { parseEmailRecipients } from "../email-recipients";
import { carrierTrackingLink } from "../inventory/shipment-tracking";
import {
  DSP_BRANDS,
  DSP_CARRIERS,
  DSP_KINDS,
  DSP_LABELS,
  dspDate,
  type DspCase,
  type DspKind,
} from "./shared";

export const MAIL_VARIABLES = [
  "管理番号",
  "ブランド",
  "店舗名",
  "日付",
  "内容",
  "配送会社",
  "伝票番号",
  "追跡URL",
] as const;
export type DspTemplate = { subject: string; body: string; auto: boolean };
export type DspTemplates = Record<DspKind, DspTemplate>;
export const DEFAULT_TEMPLATES: DspTemplates = {
  delivery: {
    auto: false,
    subject: "【{{ブランド}}】配送伝票番号のご案内（管理番号 {{管理番号}}）",
    body: `いつもお世話になっております。
ご利用の商品の配送伝票番号をお知らせします。

管理番号　{{管理番号}}
納品先　{{店舗名}}
納品予定日　{{日付}}
納品内容　{{内容}}
配送会社　{{配送会社}}
配送伝票番号　{{伝票番号}}

配送状況はこちらからご確認いただけます。
{{追跡URL}}

どうぞよろしくお願いいたします。`,
  },
  pickup: {
    auto: false,
    subject: "【{{ブランド}}】集荷伝票番号のご案内（管理番号 {{管理番号}}）",
    body: `いつもお世話になっております。
ご返却時に使用する集荷伝票番号をお知らせします。

管理番号　{{管理番号}}
集荷先　{{店舗名}}
集荷予定日　{{日付}}
集荷内容　{{内容}}
集荷会社　{{配送会社}}
集荷伝票番号　{{伝票番号}}

集荷後の輸送状況はこちらからご確認いただけます。
{{追跡URL}}

どうぞよろしくお願いいたします。`,
  },
};
export function validateTemplates(value: unknown): DspTemplates {
  const result = {} as DspTemplates;
  for (const kind of DSP_KINDS) {
    const t = (value as Partial<DspTemplates> | null)?.[kind];
    if (
      !t ||
      typeof t.auto !== "boolean" ||
      typeof t.subject !== "string" ||
      !t.subject.trim() ||
      t.subject.length > 180 ||
      /[\x00-\x1f]/.test(t.subject) ||
      typeof t.body !== "string" ||
      t.body.length > 5000 ||
      !t.body.trim()
    )
      throw Error(`${DSP_LABELS[kind]}の件名と本文を確認してください。`);
    if (!t.body.includes("{{伝票番号}}"))
      throw Error(`${DSP_LABELS[kind]}の本文に {{伝票番号}} を入れてください。`);
    for (const s of [t.subject, t.body]) {
      const rest = s.replace(/\{\{([^{}\r\n]+)\}\}/g, (match, key) =>
        MAIL_VARIABLES.some((k) => k === key) ? "" : match,
      );
      if (/\{\{|\}\}/.test(rest)) throw Error(`${DSP_LABELS[kind]}の差し込み項目を確認してください。`);
    }
    result[kind] = { auto: t.auto, subject: t.subject.trim(), body: t.body.trim() };
  }
  return result;
}

export function slipContacts(to: unknown, cc: unknown) {
  const main = parseEmailRecipients(typeof to === "string" ? to : "");
  if (!main.ok) return null;
  const additional = typeof cc === "string" && cc.trim() ? parseEmailRecipients(cc) : null;
  if (additional && !additional.ok) return null;
  const recipients = new Set(main.emails.map((s) => s.toLowerCase()));
  return { to: main.value, cc: (additional?.emails ?? []).filter((s) => !recipients.has(s.toLowerCase())) };
}

export function trackingContacts(business: DspCase["business"], data: Record<string, unknown>) {
  const local = business === "ryogames";
  const to = data[local ? "slip_to" : "to"];
  const contact = slipContacts(to, data[local ? "slip_cc" : "cc"]);
  const status = contact ? "ready" : typeof to === "string" && to.trim() ? "invalid" : "missing";
  return { contact, status } as const;
}

export function renderDspMail(row: DspCase, kind: DspKind, template: DspTemplate) {
  const leg = row[kind];
  if (!leg?.number || !leg.carrier) throw Error("伝票番号を確認してください。");
  const values: Record<(typeof MAIL_VARIABLES)[number], string> = {
    管理番号: row.number,
    ブランド: DSP_BRANDS[row.business],
    店舗名: row.store,
    日付: leg.dates.map((date) => dspDate(date, true)).join(" ／ "),
    内容: leg.items,
    配送会社: DSP_CARRIERS[leg.carrier],
    伝票番号: leg.number,
    追跡URL: carrierTrackingLink(leg.carrier, leg.number),
  };
  const replace = (s: string) =>
    s.replace(/\{\{([^{}]+)\}\}/g, (_, key: (typeof MAIL_VARIABLES)[number]) =>
      Object.hasOwn(values, key) ? values[key] : "",
    );
  return { subject: replace(template.subject).replace(/[\x00-\x1f]/g, " "), text: replace(template.body) };
}

export type DspMailState =
  | "sent"
  | "missing_address"
  | "failed"
  | "unknown"
  | "off"
  | "duplicate"
  | "unchanged";
export type DspMailResult = Partial<Record<DspKind, DspMailState>>;

/** Only the database transaction allocates claims. An ordinary save, a retry
 * or saving the other leg must never replay a previously handled number. */
export async function notifyClaims(
  row: DspCase,
  source: Record<string, unknown>,
  templates: DspTemplates,
  claims: Partial<Record<DspKind, string>>,
  ports: {
    send: (mail: {
      to: string;
      cc: string[];
      subject: string;
      text: string;
      skipAlwaysCc: true;
    }) => Promise<{ sent: boolean }>;
    mark: (claim: string, state: "sent" | "failed" | "missing_address") => Promise<void>;
  },
): Promise<DspMailResult> {
  const result: DspMailResult = {};
  const { contact } = trackingContacts(row.business, source);
  await Promise.all(
    DSP_KINDS.map(async (kind) => {
      const claim = claims[kind];
      if (!claim) return;
      let state: "sent" | "failed" | "missing_address" = "failed";
      try {
        if (!contact) state = "missing_address";
        else if (templates[kind].auto && row[kind]?.number) {
          const mail = renderDspMail(row, kind, templates[kind]);
          const res = await ports.send({ ...mail, ...contact, skipAlwaysCc: true });
          state = res.sent ? "sent" : "failed";
        }
      } catch {
        state = "failed";
      }
      try {
        await ports.mark(claim, state);
        result[kind] = state;
      } catch {
        result[kind] = "unknown";
      }
    }),
  );
  return result;
}
