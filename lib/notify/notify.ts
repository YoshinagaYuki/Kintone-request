import {silentNotificationKind} from './request-origin';
// Push stays business-specific. One internal email reaches the staff member
// and the rental list, without separate mail to individual administrators.
import { sendPushToBusiness } from "./push";
import { sendStaffNewRequestMail } from "./staff-mail";

/** 新規申請通知の内容 */
export type NewRequestNotification = {
  /** 申請事業(form_types.id)。通知振り分けのキー */
  requestId?:string;
  notificationKind?:"submitted"|"staff_approved"|"internal"|"extension";
  staffReviewPending?:boolean;
  skipStaffNotification?:boolean;
  formTypeId: string;
  /** 申請種別名(例: てずくーる) */
  formTypeName: string;
  /** 申請者名 */
  applicantName: string;
  /** 取次店名 */
  agencyName: string;
  /** イベントブース名 */
  boothName: string;
  /** 配送日 */
  deliveryDate: string;
  /** 集荷日 */
  pickupDate: string;
  /** 申請日時(ISO) */
  submittedAt: string;
  /** 管理画面URL(申請詳細) */
  adminUrl: string;
  /** 弊社担当者(申請入力の原文。担当者マスターとの完全一致判定に使用) */
  staffNameInput: string;
};

/** 通知チャネルの共通インターフェース(後方互換のため型は保持) */
export type Notifier = {
  name: string;
  isConfigured: () => boolean;
  sendNewRequest: (notification: NewRequestNotification) => Promise<void>;
};

function pushUrl(adminUrl: string): string {
  // 通知タップで該当申請(詳細)を開く。URLが不正なら申請一覧へ。
  try {
    // 絶対URLならそのまま使用
    new URL(adminUrl);
    return adminUrl;
  } catch {
    return "/admin/requests";
  }
}

/**
 * 新規申請を事業別に通知する。失敗しても throw しない(ログのみ)。
 */
export async function notifyNewRequest(n: NewRequestNotification): Promise<void> {
  if(n.staffReviewPending||silentNotificationKind(n.notificationKind))return;
  // 1) 事業別Push
  try {
    await sendPushToBusiness(n.formTypeId, {
      title: `【${n.formTypeName}】新規申請`,
      body:
        [n.agencyName, n.boothName].filter((v) => v && v.trim()).join(" / ") ||
        "新しい申請があります",
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      image: "/icons/icon-512.png",
      tag: "request",
      renotify: true,
      requireInteraction: true,
      url: pushUrl(n.adminUrl),
    });
  } catch (err) {
    console.error("[notify] 事業別Pushに失敗しました:", err instanceof Error ? err.message : err);
  }

  // 2) 担当者とメーリスへの通知(完全一致1件)
  try {
    await sendStaffNewRequestMail(n);
  } catch (err) {
    console.error("[notify] 担当者メールに失敗しました:", err instanceof Error ? err.message : err);
  }
}
