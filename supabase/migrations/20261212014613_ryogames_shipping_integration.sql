begin;
set local lock_timeout='5s';
create table public.inventory_business_settings(
 category text primary key references public.item_categories(code),
 public_slug text not null unique check(public_slug ~ '^[a-z][a-z0-9-]{1,40}$'),
 shipping_enabled boolean not null default false,
 applications_enabled boolean not null default false
);
insert into public.inventory_business_settings(category,public_slug,shipping_enabled,applications_enabled)
 select code,'ryogames',true,true from public.item_categories where name=$brand$ЯyoGame'S$brand$;
alter table public.inventory_business_settings enable row level security;
revoke all on public.inventory_business_settings from public,anon,authenticated;
grant select on public.inventory_business_settings to authenticated;
grant all on public.inventory_business_settings to service_role;
create policy business_settings_read on public.inventory_business_settings for select to authenticated using(exists(select 1 from public.admin_users where auth_user_id=(select auth.uid()) and status='active'));
create table public.inventory_local_applications(
 id uuid primary key,
 category text not null references public.inventory_business_settings(category),
 item_id uuid not null references public.item_name_master(id),
 payload jsonb not null,
 status text not null default 'pending' check(status in('pending','approved','rejected')),
 created_at timestamptz not null default now(),
 reviewed_at timestamptz
);
alter table public.inventory_local_applications enable row level security;
revoke all on public.inventory_local_applications from public,anon,authenticated;
grant select,update(status,reviewed_at) on public.inventory_local_applications to authenticated;
grant all on public.inventory_local_applications to service_role;
create policy local_applications_read on public.inventory_local_applications for select to authenticated using(exists(select 1 from public.admin_users where auth_user_id=(select auth.uid()) and status='active'));
create policy local_applications_review on public.inventory_local_applications for update to authenticated using(status='pending' and exists(select 1 from public.admin_users where auth_user_id=(select auth.uid()) and status='active')) with check(status in('approved','rejected') and exists(select 1 from public.admin_users where auth_user_id=(select auth.uid()) and status='active'));
alter table public.inventory_local_bookings
 add column details jsonb not null default '{}',
 add column rental_amount integer check(rental_amount between 0 and 1000000000),
 add column delivery_fee integer not null default 0 check(delivery_fee between 0 and 1000000000),
 add column billing_month text check(billing_month ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'),
 add column source_application_id uuid unique references public.inventory_local_applications(id);
create table public.inventory_local_shipping_jobs(
 booking_id uuid primary key references public.inventory_local_bookings(id),
 management_no text unique,
 shipping_record_id text,
 status text not null default 'queued' check(status in('queued','running','succeeded','failed')),
 lease_token uuid,
 lease_until timestamptz,
 synced_revision integer,
 error text,
 tracking jsonb,
 tracking_checked_at timestamptz,
 updated_at timestamptz not null default now()
);
alter table public.inventory_local_shipping_jobs enable row level security;
revoke all on public.inventory_local_shipping_jobs from public,anon,authenticated;
grant select on public.inventory_local_shipping_jobs to authenticated;
grant all on public.inventory_local_shipping_jobs to service_role;
create policy local_shipping_jobs_read on public.inventory_local_shipping_jobs for select to authenticated using(exists(select 1 from public.admin_users where auth_user_id=(select auth.uid()) and status='active'));
create function public.inventory_queue_local_shipping() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.source_application_id is not null then
  if tg_op='INSERT' or new.source_application_id is distinct from old.source_application_id then
   if not exists(select 1 from public.inventory_local_applications a join public.item_name_master i on i.id=new.item_id where a.id=new.source_application_id and a.category=i.category and a.item_id=new.item_id and a.status='pending') then raise exception 'application unavailable';end if;
   update public.inventory_local_applications set status='approved',reviewed_at=now() where id=new.source_application_id;
  end if;
 end if;
 if exists(select 1 from public.inventory_business_settings s join public.item_name_master i on i.category=s.category where i.id=new.item_id and s.shipping_enabled)
 and (new.booking_status='registered' or exists(select 1 from public.inventory_local_shipping_jobs where booking_id=new.id)) then
  insert into public.inventory_local_shipping_jobs(booking_id) values(new.id)
   on conflict(booking_id) do update set status='queued',error=null,updated_at=now();
 end if;
 return new;
end;$$;
revoke all on function public.inventory_queue_local_shipping() from public,anon,authenticated;
create trigger local_shipping_enqueue after insert or update on public.inventory_local_bookings for each row execute function public.inventory_queue_local_shipping();
-- Reject concurrent edits while an external transfer owns the booking snapshot.
create function public.inventory_lock_local_shipping() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtextextended(coalesce(new.id,old.id)::text,913));
 if tg_op='UPDATE' and exists(select 1 from public.inventory_local_shipping_jobs where booking_id=old.id and lease_until>now()) then raise exception 'shipping synchronization in progress';end if;
 return new;
end;$$;
revoke all on function public.inventory_lock_local_shipping() from public,anon,authenticated;
create trigger a_local_shipping_lock before insert or update on public.inventory_local_bookings for each row execute function public.inventory_lock_local_shipping();
create function public.claim_local_shipping(p_id uuid,p_token uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare job public.inventory_local_shipping_jobs; b public.inventory_local_bookings; result jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_id::text,913));
 select * into job from public.inventory_local_shipping_jobs where booking_id=p_id for update;
 if not found then return null;end if;
 if job.lease_until>now() then return null;end if;
 select * into b from public.inventory_local_bookings where id=p_id;
 if job.status='succeeded' and job.synced_revision=b.revision then return null;end if;
 update public.inventory_local_shipping_jobs set status='running',lease_token=p_token,lease_until=now()+interval '3 minutes',error=null,updated_at=now() where booking_id=p_id;
 select jsonb_build_object('booking',to_jsonb(b),'job',to_jsonb(job),'item_name',i.name,'business_name',c.name,'staff_name',s.name,'staff_email',s.email) into result
 from public.item_name_master i join public.item_categories c on c.code=i.category left join public.staff_members s on s.id=b.staff_id where i.id=b.item_id;
 return result;
end;$$;
revoke all on function public.claim_local_shipping(uuid,uuid) from public,anon,authenticated;
grant execute on function public.claim_local_shipping(uuid,uuid) to service_role;
-- Extend the existing active-admin validation without weakening legacy access rules.
do $$declare body text;begin
 select pg_get_functiondef('public.inventory_validate_local_booking()'::regprocedure) into body;
 body:=replace(body,'new.updated_at=now();return new;', $p$
 if new.booking_status='registered' and (new.rental_amount is null or new.billing_month is null) then raise exception 'rental amount and billing month required';end if;
 new.updated_at=now();return new;$p$);
 execute body;
end;$$;
commit;
