CREATE OR REPLACE FUNCTION public.create_inventory_copy(p_actor uuid, p_id uuid, p_hash text, p_expected bigint, p_parent_key text, p_source_key text, p_snapshot jsonb, p_slots jsonb, p_form uuid, p_version integer, p_parsed jsonb, p_raw text, p_staff text, p_candidate jsonb, p_existing jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$declare prior public.inventory_copy_requests;s record;who text;begin
 perform pg_advisory_xact_lock(842917,24);
 select coalesce(display_name,email)into who from public.admin_users where auth_user_id=p_actor and status='active';if who is null then raise exception 'active administrator required';end if;
 select * into prior from public.inventory_copy_requests where id=p_id;if found then if prior.created_by=p_actor and prior.input_hash=p_hash then return p_id;else raise exception 'copy_mismatch';end if;end if;
 if p_expected is null or p_expected<>(select version from public.inventory_change_clock where id=1)then raise exception 'inventory_stale';end if;
 if not exists(select 1 from public.admin_users u join public.admin_user_businesses b on b.admin_user_id=u.id join public.form_types f on f.id=b.form_type_id where u.auth_user_id=p_actor and b.form_type_id=p_form and f.kintone_app_id in(10,49))then raise exception 'business administrator required';end if;
 if jsonb_array_length(p_slots)not between 1 and 5 then raise exception 'invalid equipment count';end if;
 perform public.inventory_assert_conflicts(p_candidate,p_existing);
 perform set_config('app.inventory_review_not_required','1',true);
 insert into public.requests(id,form_type_id,form_type_version,raw_text,parsed_data,status,company_staff_name_input,is_structured,allmight_delivery_arrangement,allmight_pickup_arrangement)values(p_id,p_form,p_version,p_raw,p_parsed,'pending',p_staff,true,case when p_parsed->>'_inventory_delivery_required'='true'then 'normal'else null end,case when p_parsed->>'_inventory_pickup_required'='true'then 'normal'else null end);
 perform set_config('app.inventory_review_not_required','0',true);
 
 insert into public.inventory_copy_requests(id,child_request_id,parent_key,source_key,source_snapshot,slots,created_by,input_hash)values(p_id,p_id,p_parent_key,p_source_key,p_snapshot,p_slots,p_actor,p_hash);
 if exists(select 1 from public.form_types where id=p_form and kintone_app_id=49) then update public.requests set rental_status='already_renting',requested_rental_plan_id=nullif(p_parsed->>'_inventory_rental_plan_id','')::uuid,billing_type=p_parsed->>'_inventory_billing_type' where id=p_id;end if;for s in select * from jsonb_to_recordset(p_slots)as x(slot int,item_id uuid,group_key text,unit_number int,screen_quantity int,delivery_required boolean,occupied_from text,occupied_to text)loop
 insert into public.inventory_unit_assignments(group_key,item_id,unit_number,updated_by)values(s.group_key,s.item_id,s.unit_number,p_actor)on conflict(group_key,item_id)do update set unit_number=excluded.unit_number,updated_by=p_actor,updated_at=now();
 insert into public.inventory_booking_edits(booking_key,patch,updated_by)values('request:'||p_id::text||':'||s.slot,jsonb_build_object('from',coalesce(s.occupied_from,least(coalesce(p_parsed->>'_inventory_usage_start',p_parsed->>'利用開始日'),nullif(p_parsed->>'配送日付',''))),'to',coalesce(s.occupied_to,greatest(coalesce(p_parsed->>'_inventory_usage_end',p_parsed->>'利用最終日'),p_parsed->>'集荷日付')),'deliveryRequired',coalesce(s.delivery_required,(p_parsed->>'_inventory_delivery_required')::boolean),'delivery',case when s.delivery_required=false then '' else coalesce(p_parsed->>'配送日付','') end,'pickupRequired',(p_parsed->>'_inventory_pickup_required')::boolean,'screenQuantity',s.screen_quantity),p_actor);
 end loop;
 insert into public.request_histories(request_id,action,actor,detail)values(p_id,'submitted',who,jsonb_build_object('kind','inventory_copy','source_key',p_source_key,'parent_management_no',p_snapshot->>'management_no','billing_month',p_parsed->>'◯月分として請求','copied_equipment',jsonb_array_length(p_slots)));
 return p_id;
end;$function$;

revoke all on function public.create_inventory_copy(uuid,uuid,text,bigint,text,text,jsonb,jsonb,uuid,integer,jsonb,text,text,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.create_inventory_copy(uuid,uuid,text,bigint,text,text,jsonb,jsonb,uuid,integer,jsonb,text,text,jsonb,jsonb) to service_role;
