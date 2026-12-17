import type { ChangeEvent } from "react";
import { formatPhoneNumber } from "@/lib/phone";

// Use the post-paste value, including any unselected digits. Avoid moving the
// cursor during mid-number edits or putting back a just-deleted separator.
export function phoneInputValue(event: ChangeEvent<HTMLInputElement>): string {
  const { value, selectionStart } = event.currentTarget;
  const { inputType, isComposing } = event.nativeEvent as InputEvent;
  if (isComposing || inputType?.startsWith("delete") ||
      (inputType !== "insertFromPaste" && selectionStart !== null && selectionStart < value.length)) {
    return value;
  }
  return formatPhoneNumber(value);
}
