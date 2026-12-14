begin;
create table public.inventory_case_cancellations(
 source_key text primary key, source_kind text not null check(source_kind in('request','local')),source_id uuid not null,
 form_type_id uuid,category text,management_no text not null default '',store_name text not null default '',
 actor_id uuid not null,reason text not null,snapshot jsonb not null,targets jsonb not null,
 status text not null default 'pending' check(status in('pending','succeeded')),error text,
 created_at timestamptz not null default now(),completed_at timestamptz,
 unique(source_kind,source_id)
);
alter table public.inventory_case_cancellations enable row level security;
revoke all on public.inventory_case_cancellations from anon,authenticated;
grant all on public.inventory_case_cancellations to service_role;
create function public.begin_inventory_case_cancellation(p_actor uuid,p_key text,p_kind text,p_id uuid,p_expected text,p_reason text,p_targets jsonb)returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.requests;b public.inventory_local_bookings;j public.inventory_case_cancellations;who text;cat text;result jsonb;
begin
 perform pg_advisory_xact_lock(842917,24);
 select coalesce(display_name,email)into who from public.admin_users where auth_user_id=p_actor and status='active';
 if who is null or length(trim(p_reason)) not between 1 and 500 or jsonb_typeof(p_targets)<>'array' then raise exception 'invalid cancellation';end if;
 select * into j from public.inventory_case_cancellations where source_key=p_key;
 if found then
  if j.source_kind<>p_kind or j.source_id<>p_id then raise exception 'cancellation target changed';end if;
  return to_jsonb(j);
 end if;
 perform set_config('request.jwt.claim.sub',p_actor::text,true);
 if p_kind='request' then
  select * into r from public.requests where id=p_id for update;
  if not found or r.deleted_at is not null or r.updated_at::text::timestamptz<>p_expected::timestamptz or r.processing_at is not null or r.status='approved' then raise exception 'request changed or processing';end if;
  if not exists(select 1 from public.admin_users u join public.admin_user_businesses x on x.admin_user_id=u.id where u.auth_user_id=p_actor and x.form_type_id=r.form_type_id) then raise exception 'business permission required';end if;
  if exists(select 1 from public.inventory_change_jobs where request_id=p_id and status<>'succeeded') then raise exception 'request synchronization pending';end if;
  insert into public.inventory_case_cancellations(source_key,source_kind,source_id,form_type_id,management_no,store_name,actor_id,reason,snapshot,targets)
   values(p_key,p_kind,p_id,r.form_type_id,coalesce(r.management_no,''),coalesce(r.parsed_data->>'イベントブース名',''),p_actor,p_reason,to_jsonb(r),p_targets);
  result:=public.soft_delete_request(p_id,p_actor::text,p_actor,who);
  if result->>'ok'<>'true' then raise exception 'request cancellation failed';end if;
  -- Deleted requests must not make their original linked holds reappear.
  update public.inventory_holds set cancelled_at=now() where id in(select hold_id from public.inventory_hold_links where request_id=p_id) and cancelled_at is null;
  insert into public.request_histories(request_id,action,actor,detail) values(p_id,'edited',who,jsonb_build_object('operation','case_cancelled','reason',p_reason,'external_deletion','pending'));
 elsif p_kind='local' then
  perform pg_advisory_xact_lock(hashtextextended(p_id::text,913));
  select * into b from public.inventory_local_bookings where id=p_id for update;
  if not found or b.cancelled_at is not null or b.revision::text<>p_expected then raise exception 'booking changed';end if;
  select category into cat from public.item_name_master where id=b.item_id;
  if not exists(select 1 from public.admin_users u join public.admin_user_categories x on x.admin_user_id=u.id where u.auth_user_id=p_actor and x.category=cat)then raise exception 'business permission required';end if;
  if exists(select 1 from public.inventory_local_shipping_jobs where booking_id=p_id and lease_until>now())then raise exception 'shipping synchronization in progress';end if;
  insert into public.inventory_case_cancellations(source_key,source_kind,source_id,category,management_no,store_name,actor_id,reason,snapshot,targets)
   values(p_key,p_kind,p_id,cat,coalesce((select management_no from public.inventory_local_shipping_jobs where booking_id=p_id),''),b.store_name,p_actor,p_reason,to_jsonb(b),p_targets);
  update public.inventory_local_bookings set cancelled_at=now() where id=p_id;
 else raise exception 'invalid source';end if;
 insert into public.inventory_audit_logs(table_name,record_id,actor_id,action,before_data,after_data)
  select 'inventory_case_cancellations',p_key,p_actor,'case_cancelled',snapshot,jsonb_build_object('reason',p_reason,'external_deletion','pending') from public.inventory_case_cancellations where source_key=p_key;
 select to_jsonb(c)into result from public.inventory_case_cancellations c where source_key=p_key;return result;
end;$$;
revoke all on function public.begin_inventory_case_cancellation(uuid,text,text,uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.begin_inventory_case_cancellation(uuid,text,text,uuid,text,text,jsonb) to service_role;
-- External records cannot be recreated by a generic trash restore after cancellation.
create function public.guard_case_cancellation_restore()returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.deleted_at is null and old.deleted_at is not null and exists(select 1 from public.inventory_case_cancellations where source_kind='request' and source_id=old.id)then raise exception 'キャンセル案件は通常の復元はできません。新規申請を作成してください';end if;return new;
end;$$;
create trigger guard_case_cancellation_restore before update on public.requests for each row execute function public.guard_case_cancellation_restore();
-- Existing shipping reconciliation must never recreate a cancelled case's deleted record.
do $$declare d text;begin
 select pg_get_functiondef('public.claim_local_shipping(uuid,uuid)'::regprocedure) into d;
 d:=replace(d,'if not found then return null;end if;','if not found then return null;end if; if exists(select 1 from public.inventory_case_cancellations where source_kind=''local'' and source_id=p_id) then return null;end if;');
 execute d;
end;$$;
-- Permit cancelling a completed invoice copy itself, while preserving the existing
-- protection for parents with live descendants and for running/uncertain copies.
do $$declare d text;begin
 select pg_get_functiondef('public.protect_inventory_copy_request()'::regprocedure) into d;
 d:=replace(d,'begin', $guard$begin
 if old.deleted_at is null and new.deleted_at is not null
 and new.parsed_data is not distinct from old.parsed_data
 and new.form_type_id is not distinct from old.form_type_id
 and exists(select 1 from public.inventory_case_cancellations where source_kind='request' and source_id=old.id)
 and not exists(select 1 from public.inventory_copy_requests where state<>'cancelled' and source_snapshot->>'source_request_id'=old.id::text)
 and not exists(select 1 from public.inventory_copy_requests where id=old.id and state='running')
 then return new;end if;
 $guard$);
 execute d;
end;$$;
commit;
