begin;
set local lock_timeout='5s';
create table public.monthly_billing_groups(id uuid primary key,root_request_id uuid not null unique references public.requests(id),created_by uuid not null references auth.users(id),input_hash text not null,lease_token uuid,lease_at timestamptz,created_at timestamptz not null default now());
create table public.monthly_billing_members(request_id uuid primary key references public.requests(id),group_id uuid not null references public.monthly_billing_groups(id),position int not null check(position between 0 and 23),billing_month text not null,sales numeric(12,0)not null check(sales between 0 and 999999999),applied_at timestamptz,registration_attempted boolean not null default false,unique(group_id,position));
alter table public.monthly_billing_groups enable row level security;alter table public.monthly_billing_members enable row level security;
revoke all on public.monthly_billing_groups,public.monthly_billing_members from public,anon,authenticated;
grant select on public.monthly_billing_groups,public.monthly_billing_members to authenticated;grant all on public.monthly_billing_groups,public.monthly_billing_members to service_role;
create policy monthly_groups_read on public.monthly_billing_groups for select to authenticated using(exists(select 1 from public.admin_users where auth_user_id=auth.uid()and status='active'));
create policy monthly_members_read on public.monthly_billing_members for select to authenticated using(exists(select 1 from public.admin_users where auth_user_id=auth.uid()and status='active'));
create function public.create_monthly_billing(p_actor uuid,p_group uuid,p_hash text,p_request uuid,p_updated timestamptz,p_expected bigint,p_rows jsonb,p_candidate jsonb,p_existing jsonb,p_updates jsonb)returns uuid language plpgsql security definer set search_path=''as $$
declare r public.requests;g public.monthly_billing_groups;x jsonb;s jsonb;who text;rid uuid;begin
 perform pg_advisory_xact_lock(842917,24);
 select * into r from public.requests where id=p_request for update;
 if not found or r.deleted_at is not null or r.status not in('pending','registered')then raise exception 'request not editable';end if;
 select coalesce(u.display_name,u.email)into who from public.admin_users u join public.admin_user_businesses b on b.admin_user_id=u.id join public.form_types f on f.id=b.form_type_id where u.auth_user_id=p_actor and u.status='active'and b.form_type_id=r.form_type_id and f.kintone_app_id in(10,49);
 if who is null then raise exception 'business administrator required';end if;
 select * into g from public.monthly_billing_groups where root_request_id=p_request;
 if found then if g.created_by=p_actor and g.input_hash=p_hash then return g.id;else raise exception 'already split';end if;end if;
 if r.processing_at is not null or p_updated is null or r.updated_at is distinct from p_updated then raise exception 'request changed';end if;
 if p_expected<>(select version from public.inventory_change_clock where id=1)or p_expected is null then raise exception 'inventory_stale';end if;
 if jsonb_typeof(p_rows)<>'array'or jsonb_array_length(p_rows)not between 2 and 24 then raise exception 'invalid months';end if;
 perform set_config('request.jwt.claim.sub',p_actor::text,true);
 perform public.inventory_assert_conflicts(p_candidate,p_existing);
 insert into public.monthly_billing_groups(id,root_request_id,created_by,input_hash)values(p_group,p_request,p_actor,p_hash);
 for x in select value from jsonb_array_elements(p_rows)loop
 rid:=(x->>'id')::uuid;
 if (x->>'index')::int=0 then
 if rid<>p_request then raise exception 'invalid root';end if;
 update public.requests set parsed_data=x->'parsed',raw_text=x->>'raw',approved_contents='{}',processing_at=case when jsonb_array_length(p_updates)>0 then now()else null end,processing_token=case when jsonb_array_length(p_updates)>0 then p_group else null end where id=p_request;
 else
 perform set_config('app.inventory_review_not_required','1',true);
 insert into public.requests(id,form_type_id,form_type_version,status,parsed_data,raw_text,is_structured,applicant_name,applicant_phone,applicant_email,company_staff_name_input,approved_staff_name,approved_staff_external,customer_requests,sns_promotion_requested,rental_status,requested_rental_plan_id,approved_rental_plan_id,billing_type,dsp_handover_note,allmight_delivery_arrangement,allmight_pickup_arrangement)
 values(rid,r.form_type_id,r.form_type_version,'pending',x->'parsed',x->>'raw',true,r.applicant_name,r.applicant_phone,r.applicant_email,r.company_staff_name_input,r.approved_staff_name,r.approved_staff_external,r.customer_requests,r.sns_promotion_requested,r.rental_status,r.requested_rental_plan_id,r.approved_rental_plan_id,r.billing_type,r.dsp_handover_note,'normal','normal');
 perform set_config('app.inventory_review_not_required','0',true);
 end if;
 insert into public.monthly_billing_members(request_id,group_id,position,billing_month,sales)values(rid,p_group,(x->>'index')::int,x->>'month',(x->>'sales')::numeric);
 for s in select value from jsonb_array_elements(x->'slots')loop
 insert into public.inventory_booking_edits(booking_key,patch,updated_by)values('request:'||rid::text||':'||(s->>'slot'),jsonb_build_object('from',s->>'from','to',s->>'to','screenQuantity',(s->>'screen')::int),p_actor)on conflict(booking_key)do update set patch=(public.inventory_booking_edits.patch-'item_id'-'staff'-'store'-'start'-'end'-'delivery'-'pickup')||excluded.patch,updated_by=p_actor,updated_at=now();
 insert into public.inventory_unit_assignments(group_key,item_id,unit_number,updated_by)values(p_request::text||':'||(s->>'slot'),(s->>'item')::uuid,(s->>'number')::int,p_actor)on conflict(group_key,item_id)do update set unit_number=excluded.unit_number,updated_by=p_actor,updated_at=now();
 end loop;
 insert into public.request_histories(request_id,action,actor,detail)values(rid,'edited',who,jsonb_build_object('source','monthly_billing','root_request_id',p_request,'month',x->>'month','sales',x->>'sales','original_parsed_data',case when rid=p_request then r.parsed_data else null end));
 end loop;
 insert into public.inventory_change_jobs(id,input_hash,request_id,created_by,status,updates,request_after)values(p_group,p_hash,p_request,p_actor,case when jsonb_array_length(p_updates)>0 then 'pending'else 'succeeded'end,p_updates,p_rows->0->'parsed');
 return p_group;
end;$$;
create function public.approve_monthly_billing_member(p_actor uuid,p_request uuid)returns void language plpgsql security definer set search_path=''as $$
declare root public.requests;member public.requests;begin
 select * into member from public.requests where id=p_request for update;
 select r.* into root from public.monthly_billing_members m join public.monthly_billing_groups g on g.id=m.group_id join public.requests r on r.id=g.root_request_id where m.request_id=p_request and m.position>0;
 if not found or root.status<>'registered'or root.deleted_at is not null or member.deleted_at is not null then raise exception 'root registration required';end if;
 if not exists(select 1 from public.admin_users u join public.admin_user_businesses b on b.admin_user_id=u.id where u.auth_user_id=p_actor and u.status='active'and b.form_type_id=root.form_type_id)then raise exception 'business administrator required';end if;
 if member.status='registered'then return;end if;
 if member.status not in('pending','approved','register_failed')then raise exception 'invalid status';end if;
 perform set_config('app.inventory_review_not_required','1',true);
 update public.requests set status=case when member.status='register_failed'then 'register_failed'else 'approved'end,staff_review_state='not_required',approved_staff_name=root.approved_staff_name,approved_staff_external=root.approved_staff_external,approved_rental_plan_id=root.approved_rental_plan_id,billing_type=root.billing_type where id=p_request;
 perform set_config('app.inventory_review_not_required','0',true);
end;$$;
create function public.claim_monthly_billing_step(p_actor uuid,p_group uuid,p_token uuid)returns boolean language plpgsql security definer set search_path=''as $$declare g public.monthly_billing_groups;begin
 select * into g from public.monthly_billing_groups where id=p_group for update;
 if not found or not exists(select 1 from public.requests r join public.admin_user_businesses b on b.form_type_id=r.form_type_id join public.admin_users u on u.id=b.admin_user_id where r.id=g.root_request_id and u.auth_user_id=p_actor and u.status='active')then raise exception 'business administrator required';end if;
 if g.lease_at>now()-interval '5 minutes'then return false;end if;
 update public.monthly_billing_groups set lease_token=p_token,lease_at=now()where id=p_group;return true;
end;$$;
revoke all on function public.create_monthly_billing(uuid,uuid,text,uuid,timestamptz,bigint,jsonb,jsonb,jsonb,jsonb),public.approve_monthly_billing_member(uuid,uuid),public.claim_monthly_billing_step(uuid,uuid,uuid)from public,anon,authenticated;
grant execute on function public.create_monthly_billing(uuid,uuid,text,uuid,timestamptz,bigint,jsonb,jsonb,jsonb,jsonb),public.approve_monthly_billing_member(uuid,uuid),public.claim_monthly_billing_step(uuid,uuid,uuid)to service_role;
do $patch$ declare definition text;begin
 select pg_get_functiondef(oid) into strict definition from pg_proc where pronamespace='public'::regnamespace and proname='claim_inventory_change';
 if strpos(definition,'jsonb_build_object(''updates'',j.updates)')=0 then raise exception 'claim return signature changed';end if;
 definition:=replace(definition,'jsonb_build_object(''updates'',j.updates)','jsonb_build_object(''updates'',j.updates,''request_id'',j.request_id)');execute definition;
end $patch$;
commit;
