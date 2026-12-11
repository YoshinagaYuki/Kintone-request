alter table public.item_name_master add column archived_at timestamptz;
alter table public.item_name_master add constraint item_archive_inactive check(archived_at is null or not is_active);
