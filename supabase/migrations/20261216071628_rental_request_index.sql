-- One small, searchable projection for the three rental brands. Reads keep
-- the caller's RLS policies. Only active administrators can see this index.
begin;
create table public.rental_local_archives (
  case_key text not null check (case_key ~ '^(application|local)-[a-f0-9-]{36}$'),
  category text not null references public.item_categories(code),
  deleted_at timestamptz not null default now(),
  deleted_by uuid not null,
  restored_at timestamptz,
  restored_by uuid,
  primary key(case_key,deleted_at),
  check ((restored_at is null)=(restored_by is null))
);
create unique index rental_local_archives_current on public.rental_local_archives(case_key) where restored_at is null;
create index rental_local_archives_category on public.rental_local_archives(category);
alter table public.rental_local_archives enable row level security;
revoke all on public.rental_local_archives from public,anon,authenticated;
grant select on public.rental_local_archives to authenticated;
grant select,insert,update on public.rental_local_archives to service_role;
create policy rental_archives_admin_read on public.rental_local_archives for select to authenticated
  using (exists(select 1 from public.admin_users where auth_user_id=(select auth.uid()) and status='active'));

alter table public.inventory_local_applications add column review_revision int not null default 1;

-- Pending applications moved to the trash must not be approvable from an old tab.
create function public.rental_check_local_review() returns trigger language plpgsql security invoker set search_path='' as $$
begin
  if exists(select 1 from public.rental_local_archives where case_key='application-'||old.id and restored_at is null) then
    raise exception 'application_archived';
  end if;
  return new;
end;$$;
revoke all on function public.rental_check_local_review() from public,anon,authenticated;
create trigger rental_check_local_review before update of status,payload on public.inventory_local_applications
  for each row when (old.status is distinct from new.status or old.payload is distinct from new.payload) execute function public.rental_check_local_review();

-- Recheck an edited application in the transaction that creates its booking.
create function public.register_local_review(p_data jsonb,p_expected bigint,p_review_revision integer)
returns void language plpgsql security invoker set search_path='' as $$
begin
  perform pg_advisory_xact_lock(842917,24);
  perform 1 from public.inventory_local_applications
    where id=(p_data->>'source_application_id')::uuid and id=(p_data->>'id')::uuid
    and status='pending' and review_revision=p_review_revision and p_data->>'booking_status'='registered' for update;
  if not found then raise exception 'review_changed';end if;
  perform public.save_local_shared_booking(p_data,0,p_expected);
end;$$;
revoke all on function public.register_local_review(jsonb,bigint,integer) from public,anon,authenticated;
grant execute on function public.register_local_review(jsonb,bigint,integer) to authenticated;

create view public.rental_request_index with(security_invoker=true) as
with combined as (
 select r.id::text as id, r.form_type_id, null::text as category,
        case f.kintone_app_id when 10 then 'allmight' when 49 then 'tezukuru' else f.slug end as brand,
        f.name as form_type_name, r.status::text as status, r.staff_review_state::text as staff_review_state,
        r.management_no::text as management_no, r.created_at, r.applicant_name, r.applicant_email,
        coalesce(nullif(r.parsed_data->>'イベントブース名',''),r.parsed_data->>'イベントブース','') as store_name,
        coalesce(nullif(r.approved_staff_name,''),nullif(r.company_staff_name_input,''),r.parsed_data->>'担当者','') as staff_name,
        r.raw_text as extra, r.deleted_at as removed_at,r.deleted_by as removed_by
 from public.requests r join public.form_types f on f.id=r.form_type_id
 union all
 select 'application-'||a.id,null::uuid,a.category,s.public_slug,c.name,a.status::text,null::text,null::text,
        a.created_at,a.payload#>>'{details,applicant_name}',a.payload#>>'{details,applicant_email}',
        a.payload->>'store_name',coalesce(a.payload->>'external_staff_name',m.name),
        a.payload#>>'{details,company}',null::timestamptz,null::uuid
 from public.inventory_local_applications a
 join public.inventory_business_settings s on s.category=a.category
 join public.item_categories c on c.code=a.category
 left join public.staff_members m on m.id::text=a.payload->>'staff_id'
 where a.status in ('pending','rejected')
 union all
 select 'local-'||b.id,null::uuid,i.category,s.public_slug,c.name,'registered',null::text,j.management_no,
        coalesce(a.created_at,b.created_at),b.details->>'applicant_name',b.details->>'applicant_email',
        b.store_name,coalesce(b.external_staff_name,m.name),b.details->>'company',null::timestamptz,null::uuid
 from public.inventory_local_bookings b
 join public.item_name_master i on i.id=b.item_id
 join public.item_categories c on c.code=i.category
 join public.inventory_business_settings s on s.category=i.category
 left join public.inventory_local_applications a on a.id=b.source_application_id
 left join public.inventory_local_shipping_jobs j on j.booking_id=b.id
 left join public.staff_members m on m.id=b.staff_id
 where b.booking_status='registered' and b.cancelled_at is null
)
select r.id,r.form_type_id,r.category,r.brand,r.form_type_name,r.status,r.staff_review_state,
       r.management_no,r.created_at,r.applicant_name,r.applicant_email,r.store_name,r.staff_name,
       concat_ws(' ',r.management_no,r.applicant_name,r.applicant_email,r.store_name,r.staff_name,r.extra) as search_text,
       coalesce(r.removed_at,h.deleted_at) as deleted_at,coalesce(r.removed_by,h.deleted_by) as deleted_by
from combined r
left join public.rental_local_archives h on h.case_key=r.id and h.restored_at is null
where (select auth.role())='service_role'
   or exists(select 1 from public.admin_users where auth_user_id=(select auth.uid()) and status='active');
revoke all on public.rental_request_index from public,anon,authenticated;
grant select on public.rental_request_index to authenticated,service_role;

-- Mixed selections move to the trash together or roll back together. The
-- existing native RPC owns its history. Local schedules, money and shipping
-- stay intact; only the separate cancellation flow may cancel a booking.
create function public.archive_rental_requests(
  p_native uuid[],p_local text[],p_actor uuid,p_master boolean,p_restore boolean default false
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  actor public.admin_users;
  target text;
  item uuid;
  cat text;
  allowed uuid[];
  total int := cardinality(p_native)+cardinality(p_local);
  result jsonb;
begin
  select * into strict actor from public.admin_users where auth_user_id=p_actor and status='active' for share;
  if total is null or total not between 1 and 100 or cardinality(p_local)=0 or
     (p_restore and (cardinality(p_native)>0 or total<>1)) then raise exception 'invalid_selection'; end if;
  if cardinality(p_native)>0 then
    allowed=array(select form_type_id from public.admin_user_businesses where admin_user_id=actor.id);
    result=public.soft_delete_requests_bulk(p_native,allowed,p_actor::text,p_actor,actor.email);
    if result->>'ok' is distinct from 'true' then raise exception 'request_changed';end if;
  end if;
  for target in select unnest(p_local) order by 1 loop
    if target !~ '^(application|local)-[a-f0-9-]{36}$' then raise exception 'invalid_request';end if;
    item=right(target,36)::uuid;
    if target like 'application-%' then
      select category into cat from public.inventory_local_applications where id=item and status in('pending','rejected') for update;
    else
      select i.category into cat from public.inventory_local_bookings b join public.item_name_master i on i.id=b.item_id
        where b.id=item and b.booking_status='registered' and b.cancelled_at is null for update of b;
    end if;
    if cat is null or not exists(select 1 from public.inventory_business_settings where category=cat)
       or not (coalesce(p_master,false) and actor.role='master' or exists(
         select 1 from public.admin_user_categories where admin_user_id=actor.id and category=cat)) then
      raise exception 'request_unavailable';
    end if;
    if p_restore then
      update public.rental_local_archives set restored_at=now(),restored_by=p_actor
        where case_key=target and category=cat and restored_at is null;
      if not found then raise exception 'request_changed';end if;
    else
      insert into public.rental_local_archives(case_key,category,deleted_by) values(target,cat,p_actor);
    end if;
  end loop;
  return jsonb_build_object('ok',true,'deleted',case when p_restore then 0 else total end);
end;$$;
revoke all on function public.archive_rental_requests(uuid[],text[],uuid,boolean,boolean) from public,anon,authenticated;
grant execute on function public.archive_rental_requests(uuid[],text[],uuid,boolean,boolean) to service_role;
commit;
