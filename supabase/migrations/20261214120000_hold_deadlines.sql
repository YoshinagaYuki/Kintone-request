begin;
create table public.inventory_hold_deadlines(
 case_key text primary key check(length(case_key) between 1 and 199), category text not null,
 source_keys text[] not null check(cardinality(source_keys) between 1 and 1000),
 deadline_date date check(deadline_date between '2000-01-01' and '2100-12-31'),
 review_state text not null default 'open' check(review_state in('open','checking')),
 revision bigint not null default 1,updated_by uuid not null,updated_at timestamptz not null default now()
);
alter table public.inventory_hold_deadlines enable row level security;
revoke all on public.inventory_hold_deadlines from public,anon,authenticated;
grant select on public.inventory_hold_deadlines to authenticated;
grant all on public.inventory_hold_deadlines to service_role;
create policy hold_deadlines_admin_read on public.inventory_hold_deadlines for select to authenticated using(exists(select 1 from public.admin_users where auth_user_id=(select auth.uid()) and status='active'));
create trigger hold_deadlines_clock after insert or update or delete on public.inventory_hold_deadlines for each statement execute function public.inventory_touch_clock();
create function public.manage_inventory_hold_deadline(p_actor uuid,p_expected bigint,p_case text,p_category text,p_keys text[],p_action text,p_date date,p_phase text)returns void
language plpgsql security definer set search_path='' as $$
declare k text;rid uuid;before_state jsonb;new_state jsonb;local_ids uuid[];app integer;
begin
 perform pg_advisory_xact_lock(842917,24);
 if not exists(select 1 from public.admin_users where auth_user_id=p_actor and status='active') then raise exception 'active administrator required';end if;
 if p_category in('allmight','tezukuru') then
  app:=case when p_category='allmight' then 10 else 49 end;
  if not exists(select 1 from public.admin_users u join public.admin_user_businesses b on b.admin_user_id=u.id join public.form_types f on f.id=b.form_type_id where u.auth_user_id=p_actor and f.kintone_app_id=app)then raise exception 'business permission required';end if;
 else
  if not exists(select 1 from public.admin_users u join public.admin_user_categories c on c.admin_user_id=u.id where u.auth_user_id=p_actor and c.category=p_category)then raise exception 'business permission required';end if;
 end if;
 if p_expected is null or p_expected<>(select version from public.inventory_change_clock where id=1)then raise exception 'inventory_stale';end if;
 if p_case is null or length(p_case) not between 1 and 199 or coalesce(cardinality(p_keys),0) not between 1 and 1000 or p_action is null or p_phase is null or p_action not in('deadline','checking','open','release') or p_phase not in('hold','waiting_shipping')then raise exception 'invalid hold action';end if;
 if p_action='deadline' and(p_date is null or p_date<(now() at time zone 'Asia/Tokyo')::date or p_date>'2100-12-31')then raise exception 'invalid deadline';end if;
 -- Validate each source against its current persisted business and registration state.
 foreach k in array p_keys loop
  if k like 'local:%' then
   rid:=split_part(k,':',2)::uuid;
   perform 1 from public.inventory_local_bookings b join public.item_name_master i on i.id=b.item_id where b.id=rid and b.cancelled_at is null and b.booking_status in('hold','waiting_shipping') and i.category=p_category and not exists(select 1 from public.inventory_local_shipping_jobs j where j.booking_id=b.id and (j.management_no is not null or j.lease_until>now())) for update of b;
   if not found then raise exception 'local hold changed';end if;
  elsif k like 'hold:%' then
   rid:=split_part(k,':',2)::uuid;
   perform 1 from public.inventory_holds h join public.item_name_master i on i.id=h.item_id where h.id=rid and h.cancelled_at is null and coalesce(h.booking_status,'hold')='hold' and coalesce(h.management_no,'')='' and i.category=p_category for update of h;
   if not found then raise exception 'hold changed';end if;
  elsif k like 'request:%' then
   rid:=split_part(k,':',2)::uuid;
   perform 1 from public.requests r join public.form_types f on f.id=r.form_type_id where r.id=rid and r.deleted_at is null and r.status='pending' and r.processing_at is null and coalesce(r.management_no,'')='' and coalesce(r.kintone_record_id,'')='' and f.kintone_app_id=app for update of r;
   if not found then raise exception 'request changed';end if;
  elsif k like 'sheet:%' then
   perform 1 from public.inventory_sheet_entries s join public.item_name_master i on i.id=s.item_id where s.source_key=substring(k from 7) and i.category=p_category;
   if not found then raise exception 'source changed';end if;
  else raise exception 'unknown source';end if;
 end loop;
 perform set_config('request.jwt.claim.sub',p_actor::text,true);
 select to_jsonb(d)into before_state from public.inventory_hold_deadlines d where case_key=p_case;
 if p_action='release' then
  if app is not null then perform public.save_inventory_hold_workflow(p_actor,p_expected,p_keys,p_phase,true,app);
  else
   select array_agg(distinct split_part(k2,':',2)::uuid)into local_ids from unnest(p_keys)k2;
   update public.inventory_local_bookings set cancelled_at=now() where id=any(local_ids);
  end if;
  insert into public.inventory_audit_logs(table_name,record_id,actor_id,action,before_data,after_data) values('inventory_hold_deadlines',p_case,p_actor,'hold_released',before_state,jsonb_build_object('source_keys',p_keys));return;
 end if;
 insert into public.inventory_hold_deadlines(case_key,category,source_keys,deadline_date,review_state,updated_by)
 values(p_case,p_category,p_keys,case when p_action='deadline' then p_date else null end,case when p_action='checking' then 'checking' else 'open' end,p_actor)
 on conflict(case_key)do update set source_keys=excluded.source_keys,
 deadline_date=case when p_action='deadline' then p_date else public.inventory_hold_deadlines.deadline_date end,
 review_state=case when p_action='checking' then 'checking' else 'open' end,revision=public.inventory_hold_deadlines.revision+1,updated_by=p_actor,updated_at=now();
 select to_jsonb(d)into new_state from public.inventory_hold_deadlines d where case_key=p_case;
 insert into public.inventory_audit_logs(table_name,record_id,actor_id,action,before_data,after_data) values('inventory_hold_deadlines',p_case,p_actor,'hold_'||p_action,before_state,new_state);
end;$$;
revoke all on function public.manage_inventory_hold_deadline(uuid,bigint,text,text,text[],text,date,text) from public,anon,authenticated;
grant execute on function public.manage_inventory_hold_deadline(uuid,bigint,text,text,text[],text,date,text) to service_role;
commit;
