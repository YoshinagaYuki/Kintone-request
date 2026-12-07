begin;
-- NULL means use the ordinary rental pricing, not a zero-yen invoice.
alter table public.monthly_billing_members alter column sales drop not null;
commit;
