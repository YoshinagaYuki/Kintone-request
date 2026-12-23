create or replace function public.save_inventory_repair(p_actor uuid,p_expected bigint,p_item uuid,p_unit int,
 p_start date,p_end date,p_note text,p_id uuid,p_cancel boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare saved uuid;
begin
 perform pg_advisory_xact_lock(842917,24);
 if not exists(select from public.inventory_change_clock where id=1 and version=p_expected)
 then raise exception 'stale_inventory'; end if;
 if not exists(select from public.admin_users a join public.item_name_master i on i.id=p_item
 where a.auth_user_id=p_actor and a.status='active' and (
 (i.category in ('allmight','tezukuru') and exists(select from public.admin_business_access b
 where b.admin_user_id=a.id and b.kintone_app_id=case i.category when 'allmight' then 10 else 49 end))
 or (i.category ~ '^custom_[a-f0-9]{32}$' and exists(select from public.admin_category_access c
 where c.admin_user_id=a.id and c.category=i.category))))
 then raise exception 'access_denied'; end if;
 if p_cancel then
  update public.inventory_repairs set cancelled_at=now(),updated_at=now(),updated_by=p_actor
  where id=p_id and item_id=p_item and unit_number=p_unit and cancelled_at is null returning id into saved;
 else
  if exists(select from public.inventory_repairs where item_id=p_item and unit_number=p_unit
   and cancelled_at is null and id is distinct from p_id
   and daterange(start_date,end_date,'[]') && daterange(p_start,p_end,'[]'))
  then raise exception 'repair_overlap'; end if;
  if p_id is null then
   insert into public.inventory_repairs(item_id,unit_number,start_date,end_date,note,created_by,updated_by)
   values(p_item,p_unit,p_start,p_end,p_note,p_actor,p_actor) returning id into saved;
  else
   update public.inventory_repairs set unit_number=p_unit,start_date=p_start,end_date=p_end,note=p_note,updated_at=now(),updated_by=p_actor
   where id=p_id and item_id=p_item and cancelled_at is null returning id into saved;
  end if;
 end if;
 if saved is null then raise exception 'stale_inventory'; end if;
 return saved;
end $$;
revoke all on function public.save_inventory_repair(uuid,bigint,uuid,int,date,date,text,uuid,boolean) from public,anon,authenticated;
grant execute on function public.save_inventory_repair(uuid,bigint,uuid,int,date,date,text,uuid,boolean) to service_role;
