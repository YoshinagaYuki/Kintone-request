# Rental Management owns pricing and approved amounts

## Confirmed production configuration (2026-12-08)

App10 field `計算` is CALC with expression `利用金額+利用金額_0+利用金額_1+利用金額_3+利用金額_2+配送費-調整額`. The API does not permit writing calculated values. `調整額` is a writable NUMBER without a positive-only constraint. The existing PC customization `kintone_pricing_with_ahiru_thunder_v2.js` duplicated an older 28-day price table, recomputed on equipment/date changes, and disabled amount entry. API registrations do not trigger this JS, so the rental system and kintone could calculate different prices. In addition `_internal_rental_fee` was previously stored internally but intentionally excluded from integration.

## Resulting authority and formula

- Rental Management's item master stores the ordinary rate packs, including excess-day charges. The calculation algorithm retains calendar-month semantics. Current production rates were copied without price changes. Empty rates remain explicitly unset; no price is invented for new products.
- An explicit approved equipment fee, including zero, is authoritative. The target tax-exclusive total is equipment fee plus delivery fee. The writable adjustment is the sum of all five equipment amount fields minus the approved equipment fee. Negative adjustment represents a surcharge. The CALC field itself is never sent.
- Blank equipment fee keeps ordinary pricing and existing adjustments. A missing normal tariff with no explicit fee fails registration rather than silently creating an unpriced record.
- Normal registration, retries, extension/copy drafts and registered edits use the same approved-fee helper. Registration checks the resulting kintone total before reporting success. Registered changes use revision-guarded prepared updates and verify the resulting total.
- The registered application editor exposes approved fees. Monthly-split invoices use the existing per-month sales manager instead, avoiding two competing amount controls. Whole-reservation quotes are not copied into every monthly invoice; quoted splits require explicit per-row sales.
- New system registrations and amount/date edits carry a source marker in the existing `external_project_id` field. The replacement kintone customization contains no product names or tariff table; it links back to the source editor and protects managed money inputs. Direct legacy records retain their existing amounts rather than being recalculated with an outdated table.
- Product names still must conform to existing kintone dropdown and shipping mappings. This work removes tariff-JS maintenance; it does not change dropdown field types or invent shipping item codes.

## Other UI change

Both application form variants (also reused by internal registration) provide an explicit “同上（配送先の受領者・連絡先）” button in emergency contact. It copies delivery receiver and phone once, leaves the result editable, does not link subsequent edits, and does not submit the form.

## Verification

Unit coverage includes exact positive/negative adjustment, explicit zero vs blank, idempotent reapplication, shipping-only preservation, an unknown product with master-supplied rates, clearing removed amount slots, tariff/date changes preserving a fixed quote, invalid tariff rejection, and kintone JS preserving managed values. Production field schema and the original JS were inspected; the original JS is backed up in local Downloads. No existing customer amounts or records were changed as a test and no registration notifications were sent.

## New product transfer: HAJI Check (2026-12-08)

The newly created master uses the exact name `HAJI  Check` (two internal spaces) and already has d3/d14/d21/month/extra tariffs. App10's five rental-equipment dropdowns lacked that exact option. Added it through the app settings UI, preserved all 11 pre-existing options in each field, and deployed the form settings. Verified all five live field definitions now contain the option (12 options each). Confirmed it is selectable in an unsaved kintone create form; no real record or management number was created and no mail was sent.

App11 equipment fields are free-text, so the new name can be copied directly. No short shipping code has been assigned; transfer now explicitly clears unknown or removed equipment codes instead of retaining a prior product's code. Registered edits use the same helper rather than rejecting a new product solely for lacking a legacy code. Existing known codes remain unchanged. Test covers the exact new name, its master-supplied 3-day price, clearing stale/removed codes, and preserving known-code mapping.

Adding future product names still requires matching App10 dropdown options. Tariffs require no JS edits; API tokens do not grant app-setting management access, so this settings synchronization is performed through the authorized admin UI.

## v1欠品時の代替対応（2026-12-08）

ユーザー指定の運用：v1希望のお客様に対し、在庫がない場合に「v2を2台、v1の価格」で対応することがある。実際の機器構成（v2・2台）と合意料金は独立した情報として保持する。v2の通常単価への自動変更や、在庫不足だけを根拠とする自動代替は行わない。機器構成や日付の修正でも、入力済みの合意料金を勝手に変更しない。今回の指示自体は既存案件の料金変更を求めるものではない。
