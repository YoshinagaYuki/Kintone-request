# 1245: date edit unexpectedly added equipment (2026-12-08)

The successful inventory job 86980f93-ca69-4616-9388-57d7923daa36 changed delivery from December 11 to December 10 and added slot 3 in rental App10/866 and shipping App11/1420. The request history records slot 3 as previously absent. The previous raw application contains exactly two v2 units. The resulting third unit added 40,000 yen to the existing 65,000 yen total.

The calendar save route overlaid equipment from every calendar model row onto parsed application data before computing its change set. That allowed a display-side extra slot to become a real application and Kintone equipment change during a date-only save. Historical display state does not establish why that extra row first existed; it must never authorize an equipment addition.

The route now derives equipment from application data and changes only the explicitly selected replacement and explicit additions. A separate intent check rejects any other equipment-slot change before database persistence or Kintone synchronization. Application editor and monthly billing flows retain their separate explicit equipment editing behavior.

Repair: removed only slot 3 from App10 and App11 using one revision-guarded bulk request; cleared its amount/code; corrected parsed data, approved contents and raw text; wrote an incident history entry. No mail or application notification was invoked. Verified App10 total 65,000 yen, App11 two equipment slots, and live calendar model v2 units 13 and 14. Dates preserved: delivery December 10, usage December 12–13, pickup December 14. Original snapshot saved locally outside the repository. December 8 successful inventory jobs with App10 equipment changes were checked; this was the only matching job.

Regression checks cover delivery-only edits retaining two units and other dates, rejection of an unintended third slot, and explicitly authorized additions/replacements.
