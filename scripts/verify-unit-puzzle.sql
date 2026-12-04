-- Run in BEGIN/ROLLBACK only; no kintone or email operations.
create temporary table unit_puzzle_verification(result text)on commit drop;
do $$declare actor uuid; item uuid; v bigint; op uuid:=gen_random_uuid(); moves jsonb; candidate jsonb; empty jsonb:='[]'; failed boolean:=false;begin
 select u.auth_user_id,i.id into actor,item from public.admin_users u join public.admin_user_businesses b on b.admin_user_id=u.id join public.form_types f on f.id=b.form_type_id join public.item_name_master i on i.category='allmight' where u.status='active' and f.kintone_app_id=10 and i.is_active limit 1;
 if actor is null then raise exception 'test admin required';end if;
 insert into public.inventory_booking_edits(booking_key,patch,deleted,updated_by)values('sheet:unit-puzzle-test-a','{"start":"2026-12-12","end":"2026-12-13"}',false,actor);
 select version into v from public.inventory_change_clock where id=1;
 moves:=jsonb_build_array(jsonb_build_object('group','unit-puzzle-test-a','number',2,'previous_number',6,'keys',jsonb_build_array('sheet:unit-puzzle-test-a')),jsonb_build_object('group','unit-puzzle-test-b','number',6,'previous_number',2,'keys',jsonb_build_array('sheet:unit-puzzle-test-b')));
 candidate:=jsonb_build_array(jsonb_build_object('item_id',item,'unit_number',2,'group_key','unit-puzzle-test-a','occupied_from','2026-12-12','occupied_to','2026-12-13'),jsonb_build_object('item_id',item,'unit_number',6,'group_key','unit-puzzle-test-b','occupied_from','2026-12-12','occupied_to','2026-12-13'));
 perform public.save_inventory_unit_reassignments(actor,op,'test-hash',v,item,moves,candidate,empty,empty);
 if(select unit_number from public.inventory_unit_assignments where group_key='unit-puzzle-test-a'and item_id=item)<>2 or(select unit_number from public.inventory_unit_assignments where group_key='unit-puzzle-test-b'and item_id=item)<>6 then raise exception 'swap failed';end if;
 if(select patch->>'start' from public.inventory_booking_edits where booking_key='sheet:unit-puzzle-test-a')<>'2026-12-12' then raise exception 'dates changed';end if;
 perform public.save_inventory_unit_reassignments(actor,op,'test-hash',v,item,moves,candidate,empty,empty);
 if(select count(*)from public.inventory_audit_logs where table_name='inventory_unit_reassignments'and record_id=op::text)<>1 then raise exception 'duplicate save';end if;
 select version into v from public.inventory_change_clock where id=1;
 begin perform public.save_inventory_unit_reassignments(actor,gen_random_uuid(),'bad',v,item,jsonb_build_array(jsonb_build_object('group','unit-puzzle-test-a','number',3,'keys',jsonb_build_array('sheet:unit-puzzle-test-a')),jsonb_build_object('group','unit-puzzle-test-b','number',0,'keys',jsonb_build_array('sheet:unit-puzzle-test-b'))),empty,empty,empty);exception when others then failed:=true;end;
 if not failed or(select unit_number from public.inventory_unit_assignments where group_key='unit-puzzle-test-a'and item_id=item)<>2 then raise exception 'partial write was not rolled back';end if;
 failed:=false;begin perform public.save_inventory_unit_reassignments(actor,gen_random_uuid(),'conflict',v,item,moves,candidate,jsonb_build_array(jsonb_build_object('item_id',item,'unit_number',2,'group_key','other-case','occupied_from','2026-12-12','occupied_to','2026-12-13')),empty);exception when others then failed:=true;end;if not failed then raise exception 'collision allowed';end if;
 failed:=false;begin perform public.save_inventory_unit_reassignments(gen_random_uuid(),gen_random_uuid(),'unauthorized',v,item,moves,empty,empty,empty);exception when others then failed:=true;end;if not failed then raise exception 'unauthorized save allowed';end if;
 if has_function_privilege('authenticated','public.save_inventory_unit_reassignments(uuid,uuid,text,bigint,uuid,jsonb,jsonb,jsonb,jsonb)','execute')or has_function_privilege('anon','public.save_inventory_unit_reassignments(uuid,uuid,text,bigint,uuid,jsonb,jsonb,jsonb,jsonb)','execute')then raise exception 'public execute permission';end if;
 insert into unit_puzzle_verification values('passed: atomic 6↔2 swap, unchanged dates, replay once, partial rollback, collision and authorization guards');
end;$$;
select * from unit_puzzle_verification;
