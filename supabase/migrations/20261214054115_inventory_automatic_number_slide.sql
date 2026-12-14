begin;
-- Persist sibling slides and obsolete switch removal with the same clock and collision guard.
do $migration$
declare body text; marker text;
begin
 select pg_get_functiondef('public.save_inventory_operation(uuid,bigint,text,text,text,uuid,integer,jsonb,jsonb,jsonb)'::regprocedure) into body;
 body=replace(body,'declare before_edit jsonb;after_edit jsonb;begin','declare before_edit jsonb;after_edit jsonb;slide jsonb;begin');
 marker=' select jsonb_build_object(''edit'',(select to_jsonb(e)from public.inventory_booking_edits';
 if position(marker in body)=0 then raise exception 'operation definition changed';end if;
 body=replace(body,marker,$code$
 for slide in select value from jsonb_array_elements(coalesce(p_patch->'automaticUnitSlides','[]'::jsonb)) loop
  insert into public.inventory_unit_assignments(group_key,item_id,unit_number,updated_by) values(slide->>'group',(slide->>'item')::uuid,(slide->>'number')::int,p_actor)
  on conflict(group_key,item_id) do update set unit_number=excluded.unit_number,updated_by=p_actor,updated_at=now();
  insert into public.inventory_booking_edits(booking_key,patch,updated_by)values(slide->>'key',jsonb_build_object('manualUnitOverride',false,'unitSwitches','[]'::jsonb),p_actor)
  on conflict(booking_key) do update set patch=public.inventory_booking_edits.patch||excluded.patch,updated_by=p_actor,updated_at=now();
 end loop;
 select jsonb_build_object('edit',(select to_jsonb(e)from public.inventory_booking_edits$code$);
 execute body;
 select pg_get_functiondef('public.save_registered_request_edit(uuid,uuid,text,bigint,uuid,timestamp with time zone,jsonb,text,jsonb,jsonb,jsonb,jsonb,jsonb)'::regprocedure) into body;
 marker='screen int,"from" text,"to" text)loop';
 if position(marker in body)=0 then raise exception 'registered edit slot definition changed';end if;
 body=replace(body,marker,'screen int,"from" text,"to" text,"clearSwitches" boolean)loop');
 marker='jsonb_build_object(''from'',s."from",''to'',s."to",''screenQuantity'',s.screen)';
 if position(marker in body)=0 then raise exception 'registered edit patch definition changed';end if;
 body=replace(body,marker,marker||$code$||case when s."clearSwitches" then jsonb_build_object('unitSwitches','[]'::jsonb,'manualUnitOverride',false)else '{}'::jsonb end$code$);
 execute body;
end;$migration$;
commit;
