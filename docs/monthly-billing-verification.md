

## 2026-11-29 申請者の分割希望
- オールマイト・てずくーるの申請フォームで請求・配送を利用期間の直後へ移動。配送料の公開入力を撤去し、1都3県以外の有料案内へ変更。
- 月をまたぐ日程だけ分割選択を表示。請求月・対象期間の行を追加・削除でき、1/29〜3/5を2回または3回にまとめられる。元の利用期間・配送日は変更しない。
- 分割希望は parsed_data の読みやすい「請求分割希望」と _billing_request(JSON文字列)に保存。売上・管理番号を確定する _monthly_* メタデータとは分離し、管理画面の月別登録に希望を読み込む。実際の分割には管理者による売上確認・登録が必要。
- 作成・修正APIとも対象期間の完全被覆、隙間・重複、請求月の重複、24行上限を検証。編集・下書き復元にも対応。
- 公開申請からの通知ルールは維持。管理表からの登録ではメール・通知を送らない既存ルールを維持。
- 支払案内は翌月末、休日は直前の平日、年末例外の文面へ変更。支払日計算処理は追加していない。
- Chrome 390px幅で公開フォームの横はみ出しを修正（fieldsetの既定最小幅を解除）。申請の送信や実在顧客の登録・メール配信は実施せず検証。

## 2026-12-07: applicant split preferences and management number 1274

Cause: `_billing_request` was displayed as a preference in the monthly manager but ordinary approval did not convert it into monthly members. The single ordinary kintone registration therefore covered the entire usage period.

Approval now validates and persists the requested invoice rows before issuing any kintone record. The normal register pipeline refuses an unplanned split preference. Once the first invoice is registered, the server runs the same leased monthly steps as the resume screen. Later rows receive independent kintone records and management numbers, a monthly-extension note, no new delivery, and no intermediate collection. The completion screen waits for all monthly members. Long or failed runs remain resumable with marker-based duplicate prevention.

A blank monthly sales field means ordinary pricing (SQL NULL), while an entered zero remains an explicit zero. After registration the calculated tax-exclusive total is stored as the month's sales, and can subsequently be edited. No zero-yen placeholder is applied to kintone. Shared steps retain group authorization, lease protection, root sync, and revenue verification. Repair calls and child registrations explicitly suppress all registration notifications.

1274 was repaired without deleting its identity. Original request and kintone/shipping snapshots were saved locally before modification. Verified via the kintone API and database:

| Month | Management no. | App10 record | Usage | Delivery | Collection | Tax-exclusive sales |
| --- | --- | --- | --- | --- | --- | --- |
| 2027-01 | 1274 | 880 | 2027-01-03–01-31 | 2026-12-28 | Not required | 125000 |
| 2027-02 | 1275 | 881 | 2027-02-01–02-28 | Not required | Not required | 125000 |
| 2027-03 | 1276 | 882 | 2027-03-01–03-31 | Not required | 2027-04-01 | 125000 |

Each management number has exactly one App11 shipping record. All three monthly members are registered and applied. The root approval-mail timestamp remains unchanged; children have no approval-mail timestamp, and there are no notification histories since the split.

Validation: 431 inventory tests; TypeScript check; production build; rollback-only SQL verifies pending invoice planning with separate request identities and distinguishes automatic sales from explicit zero. Unit coverage includes exact outer shipping dates, three monthly invoices, two freely chosen invoices across three months, invalid preference rejection, and zero preservation. No test registration emails were sent.
