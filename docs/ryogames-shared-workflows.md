# ЯyoGame'S shared workflows (2026-12-14)

The custom business uses the actual AllmightApplyForm for public submission, admin confirmation and registered application editing. Shared InventoryQuickHold, InventoryHoldForm, InventoryHoldComplete, InventoryDeliveries, InventoryHoldList, InventoryPeriodForm, InventoryBoard and stock controls provide the common calendar actions. The retired bespoke public/contact forms have been removed.

Local data remains in inventory_local_applications / inventory_local_bookings. Physical equipment lines, transport, occupied dates and quoted rental/delivery fees are persisted independently. The shared FMT adapter maps existing form fields into local data without inferring a price from quantity. Date edits retain the existing device count and agreed amount. Allocation checks and persistence use the common inventory change clock, with an atomic optimistic check; a concurrent edit must be reviewed again.

Reserve dates are locked calendar cells. They are never synthesized into booking bars. The existing five physical devices and the dated reserve change on December 23 remain intact.

Admin business assignment combines legacy form IDs with category codes in the same existing invite/edit controls. Local categories are stored separately in admin_user_categories, without creating a fake sales app/form in kintone. A service-only transaction replaces both assignment sets and notification preferences atomically. Notification delivery selects only active assigned admins with the matching email/push preference; there is no fallback to all admins. Public submissions notify, internal direct registrations do not.

Only the common kintone shipping app is updated for this business. Its adapter uses stable management numbers and verifies the resulting fields. Sales and invoices remain local; App10/App49 are not used for this business. Failure preserves the saved application and exposes retry, rather than creating another record.

Validation: full inventory suite, shared form/contacts/slips round trips, multi-product projection, date-only amount/count preservation, reserve effective dates, unassigned capacity, SQL transactions for assignment rollback and stale inventory rejection. Database verification changes are rolled back and do not send mail or create external shipping records.
