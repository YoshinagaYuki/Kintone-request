# Shipment tracking in rental management

The inventory booking editor displays outbound and pickup/return tracking separately, replacing the previous links to application address fields. Each direction shows the stored carrier and original tracking number, a copy action, and official Seino/Sagawa/JITBOX tracking links. Seino supports passing a validated ten-digit number. Other sites open their official input pages for pasting the copied number; no unverified JITBOX or Sagawa query parameters are invented. Existing HTTPS tracking URLs are accepted only on those official tracking hosts.

The authenticated API resolves the selected booking server-side, then verifies its business permission before reading or importing tracking. App11 is the current import source; legacy bookings absent from App11 fall back to App10/App49. No per-field mixing between warehouse/business records, no mixing between delivery and pickup, and duplicate management numbers suppress tracking rather than selecting an arbitrary record.

`inventory_shipment_tracking` is rental-owned persistent storage. Normal reads reuse snapshots for five minutes; explicit refresh imports again. Both external reads are bounded to five seconds each. Failed refresh or an absent external record retains the last stored shipment and displays a warning. A successful explicit blank in an existing shipment clears a previously stored number. The service-only save RPC rejects out-of-order snapshots and never overwrites future `source=rental` data with a kintone snapshot. The kintone adapter can therefore be removed without losing copied numbers. A native tracking editor/waybill ingestion can later write this same model; it is not implemented by this change. Neither carrier automatic status scraping nor customer notifications are added.

Security: RLS enabled; anon/authenticated have no direct table or RPC access. API requires active admin plus business grant. Stock counts, rental dates, item quantities, charges and existing Kintone records are not updated by tracking reads. Existing weekly delivery automation is unchanged.

Verified: 453 inventory tests, TypeScript and production build; a real App11 shipment for management 1240 imported with different delivery/pickup numbers and persisted to rental storage. No kintone writes were performed. Database checks verified no direct public access. Security advisor's no-policy info is intentional for this service-only table; other existing project findings are outside this change.

Official references (verified 2026-12-10):
- https://www.seino.co.jp/seino/tts/howto/
- https://www.sagawa-exp.co.jp/contact/about-luggage/
- https://boxtoi.jitbox.co.jp/boxtoi/inquiry
