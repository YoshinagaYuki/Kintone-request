alter table public.inventory_local_bookings
 add column invoice_state text not null default 'not_issued' check(invoice_state in('not_issued','invoiced','paid')),
 add column paid_date date,
 add constraint local_invoice_paid_date check(invoice_state<>'paid' or paid_date is not null);
