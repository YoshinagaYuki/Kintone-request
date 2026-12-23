import {rentalRecipients} from './rental-notification-policy';
import{parseEmailRecipients}from'../email-recipients';
import "server-only";

import nodemailer, { type Transporter } from "nodemailer";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAlwaysCcEmails, dedupeEmails } from "@/lib/system-settings";

/**
 * メール送信の共通抽象(Google Workspace SMTP / nodemailer)。
 *
 * ・SMTP認証情報は環境変数のみで管理し、ソースへ直書きしない
 * ・送信結果を返し、呼び出し側で「送信できたか」を判定する(申請保存は失敗させない)
 * ・未設定時は送信せず skipped を返す(ログにも本文/宛先を出さない)
 *
 * 環境変数:
 *   SMTP_HOST   例: smtp.gmail.com
 *   SMTP_PORT   例: 465(SSL) / 587(STARTTLS)
 *   SMTP_USER   Google Workspace のユーザー(例: contact@unity-corp.jp)
 *   SMTP_PASS   アプリパスワード等
 *   MAIL_FROM   送信元(例: 申請受付 <contact@unity-corp.jp>)
 */

export type MailInput = {
  to: string;
  /** 申請関連のみ。追加する担当者はサーバーで担当者マスターから取得する。 */
  rental?: { staffEmail?: string; applicantCc?: string };
  subject: string;
  /** プレーンテキスト本文(HTMLは埋め込まない) */
  text: string;
  /** Server-generated, escaped HTML alternative. */
  html?: string;
  /**
   * 呼び出し側が指定する既存CC(任意)。ここに常時CC(system_settings)を合流する。
   * 注意: これはサーバー側で組み立てた値のみを渡すこと(外部リクエスト値をそのまま渡さない)。
   */
  cc?: string | string[];
  /**
   * true のとき常時CC(system_settings)を合流しない(input.cc のみ使用)。
   * 管理者・担当者向け通知メールで使用(常時CCは申請者向けメール専用のため)。
   */
  skipAlwaysCc?: boolean;
};

export type MailResult =
  | { sent: true; provider: string; cc?: string[] }
  | { sent: false; skipped: true }
  | { sent: false; error: string };

/** 制御文字を除去(ヘッダインジェクション対策) */
function sanitizeHeader(v: string): string {
  return v.replace(/[\r\n]+/g, " ").trim();
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * 既存CC(呼び出し側)と常時CC(system_settings)を合流し、重複排除したCC配列を返す。
 * ・大文字小文字を無視して重複排除
 * ・To と同一のアドレスはCCから除外(二重送信防止)
 * ・不正形式・制御文字混入は除外
 * ・常時CCの取得失敗はログのみ(既存CCで継続)。CC取得エラーでTo送信を止めない。
 */
async function buildCcList(
  existingCc: string | string[] | undefined,
  to: string[],
  skipAlwaysCc: boolean
): Promise<string[]> {
  const existing = Array.isArray(existingCc)
    ? existingCc
    : existingCc
      ? [existingCc]
      : [];

  let always: string[] = [];
  if (!skipAlwaysCc) {
    try {
      always = await getAlwaysCcEmails(createAdminClient());
    } catch (err) {
      console.error("[mail] 常時CC設定の取得に失敗しました(Toへの送信は継続):", err);
      always = [];
    }
  }

  const toKeys = new Set(to.map(e=>e.toLowerCase()));
  const merged = dedupeEmails([...existing, ...always].map((e) => sanitizeHeader(e)))
    .filter((e) => EMAIL_RE.test(e) && !toKeys.has(e.toLowerCase()));
  return merged;
}

let cachedTransporter: Transporter | null = null;

function getTransporter(): Transporter | null {
  const host = process.env.SMTP_HOST;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  if (!host || !user || !pass) return null;

  if (!cachedTransporter) {
    const port = Number(process.env.SMTP_PORT || "465");
    cachedTransporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465, // 465=SSL, それ以外(587)はSTARTTLS
      auth: { user, pass },
    });
  }
  return cachedTransporter;
}

export async function sendMail(input: MailInput): Promise<MailResult> {
  const recipients=parseEmailRecipients(input.to);
  if(!recipients.ok)return{sent:false,error:recipients.error};
  let envelope;
  try {
    if(input.rental) envelope=rentalRecipients(recipients.emails,input.rental.staffEmail,input.rental.applicantCc);
  } catch { return {sent:false,error:'メールアドレス（To・CC）を確認してください。'}; }
  const to=envelope?.to??recipients.emails;
  const subject = sanitizeHeader(input.subject);
  const text = input.text;



  const from = process.env.MAIL_FROM;
  const transporter = getTransporter();
  if (!transporter || !from) {
    // 未設定: 送信せずスキップ(開発環境等)。宛先・本文はログに出さない
    console.info("[mail] SMTPが未設定のためメール送信をスキップしました");
    return { sent: false, skipped: true };
  }

  // CC合流: 既存CC(呼び出し側) + 常時CC(system_settings)。
  // ・大文字小文字を無視して重複排除。To と同一のアドレスもCCから除外。
  // ・常時CCの取得失敗はログのみで、To への送信は継続する(安全側)。
  const cc = envelope?.cc ?? await buildCcList(input.cc, to, input.skipAlwaysCc === true);

  try {
    await transporter.sendMail({ from, to, subject, text, ...(input.html?{html:input.html}:{}), ...(cc.length ? { cc } : {}) });
    return { sent: true, provider: "smtp", ...(input.rental ? {cc} : {}) };
  } catch (err) {
    // エラーメッセージに宛先が含まれ得るためログには出さず、呼び出し元へ返す
    return {
      sent: false,
      error: err instanceof Error ? err.message : "メール送信で不明なエラー",
    };
  }
}

/** メール送信が設定済みか(完了画面の文言判定用に使える) */
export function isMailConfigured(): boolean {
  return Boolean(
    process.env.SMTP_HOST &&
      process.env.SMTP_USER &&
      process.env.SMTP_PASS &&
      process.env.MAIL_FROM
  );
}
