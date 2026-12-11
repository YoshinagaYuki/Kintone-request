create table public.item_categories (
 code text primary key check (code ~ '^[a-z][a-z0-9_]{1,63}$'),
 name text not null check (length(btrim(name)) between 1 and 60),
 name_key text generated always as (lower(btrim(name))) stored unique,
 sort_order integer not null default 100,
 created_by uuid references auth.users(id),
 created_at timestamptz not null default now()
);
insert into public.item_categories(code,name,sort_order) values ('allmight','オールマイト',0),('tezukuru','てずくーる',1);
alter table public.item_categories enable row level security;
revoke all on public.item_categories from public,anon,authenticated;
grant select,insert on public.item_categories to authenticated;
grant all on public.item_categories to service_role;
create policy item_categories_admin_read on public.item_categories for select to authenticated using(exists(select 1 from public.admin_users u where u.auth_user_id=auth.uid() and u.status='active'));
create policy item_categories_admin_add on public.item_categories for insert to authenticated with check(created_by=auth.uid() and exists(select 1 from public.admin_users u where u.auth_user_id=auth.uid() and u.status='active'));
-- Preserve the existing category values; new categories are registry-backed, not arbitrary text.
alter table public.item_name_master drop constraint item_name_master_category_check;
alter table public.item_name_master add constraint item_name_master_category_fkey foreign key(category) references public.item_categories(code) on update restrict on delete restrict;
