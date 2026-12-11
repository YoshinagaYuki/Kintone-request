begin;
set local lock_timeout='5s';
create table public.inventory_local_bookings(
 id uuid primary key,
 item_id uuid not null references public.item_name_master(id) on delete restrict,
 staff_id uuid not null references public.staff_members(id) on delete restrict,
 store_name text not null check(length(btrim(store_name)) between 1 and 200),
 quantity integer not null check(quantity between 1 and 1000),
 start_date date not null check(start_date>='2000-01-01'),
 end_date date not null check(end_date<= '2100-12-31' and end_date>=start_date),
 delivery_date date check(delivery_date>='2000-01-01' and delivery_date<=start_date),
 pickup_date date check(pickup_date<='2100-12-31' and pickup_date>=end_date),
 booking_status text not null check(booking_status in('hold','waiting_shipping','registered')),
 note text not null default '' check(length(note)<=2000),
 revision integer not null default 1,
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 cancelled_at timestamptz
);
create index inventory_local_bookings_item_period on public.inventory_local_bookings(item_id,start_date,end_date) where cancelled_at is null;
alter table public.inventory_local_bookings enable row level security;
revoke all on public.inventory_local_bookings from public,anon,authenticated;
grant select,insert,update on public.inventory_local_bookings to authenticated;
grant all on public.inventory_local_bookings to service_role;
create policy local_bookings_read on public.inventory_local_bookings for select to authenticated using(exists(select 1 from public.admin_users where auth_user_id=(select auth.uid()) and status='active'));
create policy local_bookings_insert on public.inventory_local_bookings for insert to authenticated with check(created_by=(select auth.uid()) and exists(select 1 from public.admin_users where auth_user_id=(select auth.uid()) and status='active'));
create policy local_bookings_update on public.inventory_local_bookings for update to authenticated using(exists(select 1 from public.admin_users where auth_user_id=(select auth.uid()) and status='active')) with check(exists(select 1 from public.admin_users where auth_user_id=(select auth.uid()) and status='active'));
create function public.inventory_validate_local_booking() returns trigger language plpgsql set search_path='' as $$
begin
 if not exists(select 1 from public.admin_users where auth_user_id=auth.uid() and status='active') then raise exception 'active administrator required';end if;
 if tg_op='UPDATE' and new.cancelled_at is not null then
  if old.cancelled_at is not null then raise exception 'already cancelled';end if;
  new=old;new.cancelled_at=now();new.updated_at=now();new.revision=old.revision+1;return new;
 end if;
 if not exists(select 1 from public.item_name_master i join public.item_categories c on c.code=i.category where i.id=new.item_id and i.category ~ '^custom_[a-f0-9]{32}$' and (i.is_active or tg_op='UPDATE') and i.inventory_role is null) then raise exception 'active custom inventory item required';end if;
 if not exists(select 1 from public.staff_members where id=new.staff_id and is_active) then raise exception 'active staff required';end if;
 if tg_op='INSERT' then
  if new.created_by<>auth.uid() then raise exception 'invalid actor';end if;
  new.revision=1;new.created_at=now();new.cancelled_at=null;
 else
  if old.cancelled_at is not null then raise exception 'booking already cancelled';end if;
  if new.item_id<>old.item_id then raise exception 'item cannot change';end if;
  new.created_by=old.created_by;new.created_at=old.created_at;new.revision=old.revision+1;
  if new.cancelled_at is not null then new.cancelled_at=now();end if;
 end if;
 new.updated_at=now();return new;
end;$$;
revoke all on function public.inventory_validate_local_booking() from public,anon;
create trigger local_bookings_validate before insert or update on public.inventory_local_bookings for each row execute function public.inventory_validate_local_booking();
create trigger local_bookings_audit after insert or update on public.inventory_local_bookings for each row execute function public.inventory_audit_write();
create trigger local_bookings_clock after insert or update or delete on public.inventory_local_bookings for each statement execute function public.inventory_touch_clock();
-- The existing validation remains identical for legacy brands and cancellation rules.
-- Extend only the product predicate for registry-backed custom inventory stock.
do $$declare body text;old_predicate text:=$p$(category = 'allmight' or(category='tezukuru' and inventory_role='rental_kit'))$p$;begin
 select pg_get_functiondef('public.inventory_validate_write()'::regprocedure) into body;
 if position(old_predicate in body)=0 then raise exception 'unexpected inventory validator';end if;
 body:=replace(body,old_predicate,$p$(category = 'allmight' or(category='tezukuru' and inventory_role='rental_kit') or(category ~ '^custom_[a-f0-9]{32}$' and inventory_role is null))$p$);
 execute body;
end;$$;
commit;
