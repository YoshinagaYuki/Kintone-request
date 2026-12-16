import { dspCase, type DspSource } from "./model";
import { trackingContacts } from "./notifications";
import { DSP_KINDS } from "./shared";

// This projection is for the master screen only. It includes no address,
// name, phone number, company, email, message or tracking number.
export function reviewContacts(source: DspSource) {
  const row = dspCase(source, "");
  if (!row) return null;
  const local = row.business === "ryogames";
  const key = source.case_key.replace(local ? /^local:/ : /^request:/, "");
  const legs = DSP_KINDS.flatMap((kind) => {
    const leg = row[kind];
    if (!leg) return [];
    const missing = [
      !leg.dates.length && "日付",
      !leg.items && "内容",
      !leg.address && "住所",
      !leg.person && "氏名",
      !leg.phone && "電話番号",
    ]
      .filter(Boolean)
      .join("・");
    return [{ kind, dates: leg.dates, missing }];
  });
  return {
    id: row.id,
    number: row.number,
    business: row.business,
    requestId: (local ? "local-" : "") + key,
    mail: trackingContacts(row.business, source.data).status,
    legs,
  };
}
export type ContactReview = NonNullable<ReturnType<typeof reviewContacts>>;
