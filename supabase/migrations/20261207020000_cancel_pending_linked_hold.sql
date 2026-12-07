begin;
-- The application remains pending. Only its reservation link is released.
-- Registered, processing and partially-created kintone requests stay protected.
do $migration$
declare definition text; old_guard text; new_guard text;
begin
 select pg_get_functiondef(oid) into strict definition from pg_proc where pronamespace='public'::regnamespace and proname='save_inventory_hold_workflow';
 old_guard:='if exists(select 1 from public.inventory_hold_links l join public.requests r on r.id=l.request_id where l.hold_id=rid and r.deleted_at is null and r.status<>''rejected'')then raise exception ''linked request must be withdrawn first'';end if;';
 new_guard:='perform 1 from public.requests r join public.inventory_hold_links l on l.request_id=r.id where l.hold_id=rid order by r.id for update of r;
   if exists(select 1 from public.inventory_hold_links l join public.requests r on r.id=l.request_id where l.hold_id=rid and r.deleted_at is null and r.status<>''rejected'' and (r.status<>''pending'' or r.processing_at is not null or coalesce(r.kintone_record_id,'''')<>'''' or coalesce(r.management_no,'''')<>''''))then raise exception ''linked request is registered or processing'';end if;';
 if strpos(definition,old_guard)=0 then raise exception 'hold cancellation guard changed';end if;
 execute replace(definition,old_guard,new_guard);
end $migration$;
commit;
