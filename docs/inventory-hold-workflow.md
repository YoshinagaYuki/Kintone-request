# 仮押さえの進捗とキャンセル確認

登録区分で「仮押さえ」「配送情報待ち」「本登録」をまとめて管理する。別の入力状況欄は設けず、「変更を保存」で反映する。仮押さえは黄色、配送情報待ちはオレンジ、本登録は緑で管理表に表示する。

- 仮押さえ一覧と編集画面に進捗を表示。変更は同じ案件の商品に連動する。
- 業務上の期限は原則1週間。システムでは登録から14日経過した「仮押さえ」にキャンセル確認を表示し、管理者が手動でキャンセルする。
- 配送情報待ち・本登録はアラート対象外。編集で登録日時は変わらない。登録日時不明の旧データは期限判定しない。
- 期限超過は過去の日程でも一覧に残す。管理表の表示商品・期間に依存しない。
- キャンセルは同じ案件の全商品・全月の元行に適用し、在庫を解放する。元データと監査履歴を残す。コピー元に未完了申請があれば先に取り消す。本登録済み案件はこの操作で取り消せない。
- 配送情報入力済みという独立した登録区分は設けない。本登録を選ぶと従来どおり申請情報の入力・承認・kintone登録へ進む。

2026-11-26時点の既存仮押さえ336案件（337枠）は配送情報待ちに初期設定。配送詳細が揃った未登録申請は0件。登録区分・日程・機器番号・kintoneは変更していない。今後の新規仮押さえは「仮押さえ」で開始する。

書き込みは担当事業を持つ有効な管理者のみ。在庫更新番号を照合して一括保存し、一般ユーザーから保存関数を直接呼ぶことはできない。

## 2026-12-07: cancel a reservation linked to a pending application

The calendar intentionally retains the original administrator reservation until final registration. Its awaiting-request editor previously returned only application links, hiding the cancellation control. The cancellation endpoint also loaded the internal model, which had already replaced that hold with its pending application. Finally, the database rejected any active application link.

The awaiting-request editor now includes the normal hold cancellation control and explicitly explains that the pending application remains and no notification is sent. The endpoint loads the same calendar reservations the user sees. Cancellation locks linked application rows, permits unlinking only pending applications with no processing/kintone/management identity, audits and removes those links, and cancels the native hold plus its board rows in the same transaction. Registered and processing applications remain protected.

Verified in a rollback-only SQL transaction using the affected hold: pending links release, cancelled_at and board deletion are set, the linked application is byte-for-byte unchanged, and processing applications are rejected. No real hold cancellation was committed during verification. All 431 inventory tests and TypeScript validation pass.

## 2026-12-07: choose status during reservation creation

The header's quick reservation form previously hardcoded `status: hold`. It now offers tentative, waiting for shipping information, and proceed to final registration. The third option first saves inventory as waiting-shipping and opens the normal confirmation form; only the normal final-registration flow issues a management number and synchronizes kintone. Closing that flow early leaves a real reservation, never a false registered record. The selected action is included in the existing form draft and cleared on a new reservation.

The calendar-cell creation form also offers waiting-shipping alongside its existing tentative and existing-management-number modes. The API validates creation phases as hold/waiting_shipping only. Initial phase is stored atomically inside the existing batch JSON payload, included in idempotency comparison, and read back by the inventory model. Later workflow edits take priority over that initial phase. No schema change or additional write per reservation is needed.

Validation: 433 inventory tests, including creation defaults, waiting-shipping persistence with no edit rows, alert exclusion, later explicit phase override, invalid phase rejection and protection against fake final registration without a management number.
