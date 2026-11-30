begin;
set local lock_timeout='5s';
create or replace function public.protect_inventory_copy_request()returns trigger language plpgsql security definer set search_path=''as $$begin
 if exists(select 1 from public.inventory_copy_requests where state<>'cancelled'and source_snapshot->>'source_request_id'=old.id::text)and(new.parsed_data is distinct from old.parsed_data or new.deleted_at is distinct from old.deleted_at or new.form_type_id is distinct from old.form_type_id)then raise exception '元の申請にはコピー先があります。元を変更する前にコピー先を確認してください';end if;
 -- Only the authenticated, audited registered-edit RPC may change completed copies.
 -- Running/uncertain copies, deletion and invoice identity changes stay protected.
 if current_setting('app.registered_request_edit',true)='1'
 and old.status='registered' and new.status='registered'
 and old.kintone_record_id is not null and new.kintone_record_id is not distinct from old.kintone_record_id
 and new.management_no is not distinct from old.management_no
 and new.form_type_id is not distinct from old.form_type_id
 and new.deleted_at is not distinct from old.deleted_at
 and exists(select 1 from public.inventory_copy_requests where id=old.id and state='complete')
 then return new;end if;
 if exists(select 1 from public.inventory_copy_requests where id=old.id and(state in('running','complete')or coalesce((progress->>'recordAttempted')::boolean,false)or progress?'recordId'))and(new.parsed_data is distinct from old.parsed_data or new.deleted_at is distinct from old.deleted_at or new.form_type_id is distinct from old.form_type_id)then raise exception '登録処理を開始したコピー申請は内容を変更できません。連携状態を確認してください';end if;return new;end;$$;

create or replace function public.save_registered_request_edit(p_actor uuid,p_job uuid,p_hash text,p_expected bigint,p_request uuid,p_updated timestamptz,p_parsed jsonb,p_raw text,p_values jsonb,p_slots jsonb,p_candidate jsonb,p_existing jsonb,p_updates jsonb)returns uuid language plpgsql security definer set search_path='' as $$
declare r public.requests;j public.inventory_change_jobs;s record;who text;changes jsonb;
begin
 perform pg_advisory_xact_lock(842917,24);
 select coalesce(display_name,email)into who from public.admin_users where auth_user_id=p_actor and status='active';
 if who is null then raise exception 'active administrator required';end if;
 select * into r from public.requests where id=p_request for update;
 if not found or r.deleted_at is not null or r.status<>'registered' or r.kintone_record_id is null then raise exception 'registered request required';end if;
 if not exists(select 1 from public.admin_users u join public.admin_user_businesses b on b.admin_user_id=u.id join public.form_types f on f.id=b.form_type_id where u.auth_user_id=p_actor and u.status='active' and b.form_type_id=r.form_type_id and f.kintone_app_id in(10,49))then raise exception 'business administrator required';end if;
 select * into j from public.inventory_change_jobs where id=p_job;
 if found then if j.created_by=p_actor and j.input_hash=p_hash and j.request_id=p_request then return p_job;else raise exception 'operation_mismatch';end if;end if;
 if p_updated is null or r.updated_at is distinct from p_updated or r.processing_at is not null then raise exception 'request_busy_or_changed';end if;
 if p_expected is null or p_expected<>(select version from public.inventory_change_clock where id=1)then raise exception 'inventory_stale';end if;
 if jsonb_typeof(p_slots)<>'array' or jsonb_array_length(p_slots)not between 1 and 5 then raise exception 'invalid slots';end if;
 perform set_config('request.jwt.claim.sub',p_actor::text,true);
 perform public.inventory_assert_conflicts(p_candidate,p_existing);
 select coalesce(jsonb_agg(jsonb_build_object('field',key,'before',r.parsed_data->key,'after',p_parsed->key)),'[]')into changes from(select jsonb_object_keys(coalesce(r.parsed_data,'{}'))as key union select jsonb_object_keys(p_parsed))k where coalesce(r.parsed_data->key,'null')is distinct from coalesce(p_parsed->key,'null');
 perform set_config('app.registered_request_edit','1',true);
 perform set_config('app.inventory_review_not_required','1',true);
 update public.requests set parsed_data=p_parsed,raw_text=p_raw,approved_contents='{}',
 applicant_name=p_values->>'applicant_name',applicant_phone=p_values->>'applicant_phone',applicant_email=p_values->>'applicant_email',company_staff_name_input=p_values->>'company_staff_name_input',approved_staff_name=p_values->>'company_staff_name_input',customer_requests=p_values->>'customer_requests',is_structured=(p_values->>'is_structured')::boolean,
 sns_promotion_requested=case when p_values?'sns_promotion_requested' then (p_values->>'sns_promotion_requested')::boolean else r.sns_promotion_requested end,
 rental_status=case when p_values?'rental_status' then p_values->>'rental_status' else r.rental_status end,
 requested_rental_plan_id=case when p_values?'requested_rental_plan_id' then (p_values->>'requested_rental_plan_id')::uuid else r.requested_rental_plan_id end,
 approved_rental_plan_id=case when p_values?'approved_rental_plan_id' then (p_values->>'approved_rental_plan_id')::uuid else r.approved_rental_plan_id end,
 processing_at=case when jsonb_array_length(p_updates)>0 then now() else null end,processing_token=case when jsonb_array_length(p_updates)>0 then p_job else null end where id=p_request;
 perform set_config('app.inventory_review_not_required','0',true);
 perform set_config('app.registered_request_edit','0',true);
 update public.inventory_booking_edits set deleted=true,updated_by=p_actor,updated_at=now()where booking_key like 'request:'||p_request::text||':%' and booking_key not in(select value->>'key' from jsonb_array_elements(p_slots));
 for s in select * from jsonb_to_recordset(p_slots)as x(key text,"group" text,item uuid,number int,screen int,"from" text,"to" text)loop
 if s.key not like 'request:'||p_request::text||':%'then raise exception 'invalid slot key';end if;
 insert into public.inventory_booking_edits(booking_key,patch,deleted,updated_by)values(s.key,jsonb_build_object('from',s."from",'to',s."to",'screenQuantity',s.screen),false,p_actor)on conflict(booking_key)do update set patch=(public.inventory_booking_edits.patch-'item_id'-'staff'-'store'-'start'-'end'-'delivery'-'pickup')||excluded.patch,deleted=false,updated_by=p_actor,updated_at=now();
 insert into public.inventory_unit_assignments(group_key,item_id,unit_number,updated_by)values(s."group",s.item,s.number,p_actor)on conflict(group_key,item_id)do update set unit_number=excluded.unit_number,updated_by=p_actor,updated_at=now();
 end loop;
 insert into public.inventory_change_jobs(id,input_hash,request_id,created_by,status,updates,request_after)values(p_job,p_hash,p_request,p_actor,case when jsonb_array_length(p_updates)>0 then 'pending'else 'succeeded'end,p_updates,p_parsed);
 insert into public.request_histories(request_id,action,actor,detail)values(p_request,'edited',who,jsonb_build_object('source','registered_request_edit','operation_id',p_job,'changes',changes,'raw_text_before',r.raw_text,'raw_text_after',p_raw,'values_before',jsonb_build_object('applicant_name',r.applicant_name,'applicant_phone',r.applicant_phone,'applicant_email',r.applicant_email,'company_staff_name_input',r.company_staff_name_input,'customer_requests',r.customer_requests,'rental_status',r.rental_status,'requested_rental_plan_id',r.requested_rental_plan_id),'values_after',p_values,'kintone_sync',case when jsonb_array_length(p_updates)>0 then 'pending'else 'not_required'end));
 insert into public.inventory_audit_logs(table_name,record_id,actor_id,action,after_data)values('inventory_change_jobs',p_job::text,p_actor,'registered_request_edit',jsonb_build_object('request_id',p_request,'slots',p_slots));
 return p_job;
end;$$;
revoke all on function public.save_registered_request_edit(uuid,uuid,text,bigint,uuid,timestamptz,jsonb,text,jsonb,jsonb,jsonb,jsonb,jsonb)from public,anon,authenticated;
grant execute on function public.save_registered_request_edit(uuid,uuid,text,bigint,uuid,timestamptz,jsonb,text,jsonb,jsonb,jsonb,jsonb,jsonb)to service_role;

commit;
