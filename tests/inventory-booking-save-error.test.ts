import { test } from "node:test";
import assert from "node:assert/strict";
import { bookingSaveError } from "../lib/inventory/booking-save-error";

test("calendar distinguishes copy and synchronization problems from authorization failures", () => {
  for (const message of ["inventory_copy_in_progress","登録処理を開始したコピー申請は内容を変更できません。連携状態を確認してください"]) {
    const result = bookingSaveError(message);
    assert.equal(result.code, "copy_processing");
    assert.match(result.error, /コピー.*連携/);
    assert.doesNotMatch(result.error, /権限/);
  }
  assert.equal(bookingSaveError("元の申請にはコピー先があります").code, "copy_source");
  assert.equal(bookingSaveError("延長に紐づく申請は通常の編集ができません").code, "extension_linked");
  assert.equal(bookingSaveError("business administrator required").code, "business_denied");
  assert.equal(bookingSaveError("active administrator required").code, "admin_inactive");
  assert.equal(bookingSaveError("request_busy_or_changed").code, "request_changed");
});
test("inventory races are retryable but unrelated failures do not disclose database details", () => {
  assert.equal(bookingSaveError("inventory_stale").code, "inventory_stale");
  assert.equal(bookingSaveError("inventory_conflict").code, "inventory_conflict");
  const unknown = bookingSaveError("private schema details");
  assert.equal(unknown.code,"save_failed");
  assert.doesNotMatch(unknown.error, /private|権限/);
});
