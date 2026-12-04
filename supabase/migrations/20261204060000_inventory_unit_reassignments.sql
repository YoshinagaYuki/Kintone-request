begin;
set local lock_timeout='5s';
create function public.save_inventory_unit_reassignments(p_actor uuid,p_operation uuid,p_hash text,p_expected bigint,p_item uuid,p_moves jsonb,p_candidate jsonb,p_existing jsonb,p_warnings jsonb)returns void
language plpgsql security definer set search_path='' as $$
declare prior public.inventory_audit_logs; m record; k text; old_rows jsonb;
begin
 perform pg_advisory_xact_lock(842917,24);
 if not exists(select 1 from public.admin_users a join public.admin_user_businesses b on b.admin_user_id=a.id join public.form_types f on f.id=b.form_type_id join public.item_name_master i on i.id=p_item where a.auth_user_id=p_actor and a.status='active' and f.kintone_app_id=case when i.category='allmight' then 10 when i.category='tezukuru' then 49 else -1 end)then raise exception 'business access required';end if;
 select * into prior from public.inventory_audit_logs where table_name='inventory_unit_reassignments' and record_id=p_operation::text and action='reassign';
 if found then if prior.actor_id=p_actor and prior.after_data->>'input_hash'=p_hash then return;else raise exception 'operation_mismatch';end if;end if;
 if p_expected is null or p_expected<>(select version from public.inventory_change_clock where id=1)then raise exception 'inventory_stale';end if;
 if jsonb_typeof(p_moves)<>'array' or jsonb_array_length(p_moves)not between 1 and 500 then raise exception 'invalid moves';end if;
 perform set_config('request.jwt.claim.sub',p_actor::text,true);
 perform public.inventory_assert_conflicts(p_candidate,p_existing);
 select coalesce(jsonb_agg(to_jsonb(a)),'[]'::jsonb)into old_rows from public.inventory_unit_assignments a where item_id=p_item and group_key in(select value->>'group' from jsonb_array_elements(p_moves));
 for m in select * from jsonb_to_recordset(p_moves)as x("group" text,number int,keys jsonb) loop
  if length(m."group")not between 1 and 199 or m.number is null or m.number not between 1 and 250 or jsonb_typeof(m.keys)<>'array' or jsonb_array_length(m.keys)not between 1 and 500 then raise exception 'invalid move';end if;
  insert into public.inventory_unit_assignments(group_key,item_id,unit_number,updated_by)values(m."group",p_item,m.number,p_actor)on conflict(group_key,item_id)do update set unit_number=excluded.unit_number,updated_by=p_actor,updated_at=now();
  for k in select jsonb_array_elements_text(m.keys) loop
   if length(k)not between 1 and 199 or k !~ '^(request|sheet|hold):' then raise exception 'invalid key';end if;
   insert into public.inventory_booking_edits(booking_key,patch,deleted,updated_by)values(k,jsonb_build_object('manualUnitOverride',true,'rotationOverride',true,'shippingOverride',jsonb_build_object('confirmed',true,'source','unit-puzzle','warnings',p_warnings)),false,p_actor)
   on conflict(booking_key)do update set patch=public.inventory_booking_edits.patch||excluded.patch,updated_by=p_actor,updated_at=now();
  end loop;
 end loop;
 insert into public.inventory_audit_logs(table_name,record_id,actor_id,action,before_data,after_data)values('inventory_unit_reassignments',p_operation::text,p_actor,'reassign',old_rows,jsonb_build_object('input_hash',p_hash,'item_id',p_item,'moves',p_moves,'warnings',p_warnings));
 insert into public.request_histories(request_id,action,actor,detail)select distinct r.id,'edited',coalesce(a.display_name,a.email),jsonb_build_object('source','inventory_unit_puzzle','operation_id',p_operation,'moves',p_moves,'warnings',p_warnings)from jsonb_array_elements(p_moves)mv cross join lateral jsonb_array_elements_text(mv->'keys')x(key)join public.requests r on x.key like 'request:'||r.id::text||':%'join public.admin_users a on a.auth_user_id=p_actor;
end;$$;
revoke all on function public.save_inventory_unit_reassignments(uuid,uuid,text,bigint,uuid,jsonb,jsonb,jsonb,jsonb)from public,anon,authenticated;
grant execute on function public.save_inventory_unit_reassignments(uuid,uuid,text,bigint,uuid,jsonb,jsonb,jsonb,jsonb)to service_role;
commit;
