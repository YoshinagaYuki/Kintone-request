/** Only stable, user-actionable messages leave the server. */
export function bookingSaveError(message: string) {
  if (message.includes("inventory_stale")) {
    return { code: "inventory_stale", error: "在庫が更新されました。入力内容は残っています。もう一度保存してください。" };
  }
  if (message.includes("inventory_conflict")) {
    return { code: "inventory_conflict", error: "同じ商品で期間中に空いている機器番号を確保できませんでした。最新の空き状況を確認してください。" };
  }
  if (/inventory_copy_in_progress|登録処理を開始したコピー申請/.test(message)) {
    return { code: "copy_processing", error: "コピーした申請の連携が完了していません。「元の申請」で登録状況を確認してください。" };
  }
  if (message.includes("元の申請にはコピー先")) {
    return { code: "copy_source", error: "この申請にはコピー先があります。先にコピー先の申請と日程を確認してください。" };
  }
  if (message.includes("延長に紐づく申請")) {
    return { code: "extension_linked", error: "延長と紐づいているため、この画面からは変更できません。延長の連携状況を確認してください。" };
  }
  if (/request_busy_or_changed|inventory_one_request_change/.test(message)) {
    return { code: "request_changed", error: "申請が更新されたか、連携処理中です。入力内容を控え、「元の申請」で最新の状態を確認してください。" };
  }
  if (/business administrator required|business permission required/.test(message)) {
    return { code: "business_denied", error: "この事業を操作する権限がありません。マスター管理者に担当事業の設定を確認してください。" };
  }
  if (message.includes("active administrator required")) {
    return { code: "admin_inactive", error: "有効な管理者としてログインしているか確認してください。" };
  }
  return { code: "save_failed", error: "保存結果を確認できませんでした。入力内容は残っています。再度発生した場合は管理番号と発生時刻をお知らせください。" };
}
