create table public.inventory_repairs (
 id uuid primary key default gen_random_uuid(),
 item_id uuid not null references public.item_name_master(id),
 unit_number integer not null check (unit_number between 1 and 250),
 start_date date not null,
 end_date date check (end_date >= start_date),
 note text not null default '' check (length(note)<=200),
 created_by uuid not null, updated_by uuid not null,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 cancelled_at timestamptz
);
create index inventory_repairs_unit on public.inventory_repairs(item_id,unit_number) where cancelled_at is null;
alter table public.inventory_repairs enable row level security;
revoke all on public.inventory_repairs from public,anon,authenticated,service_role;
grant select on public.inventory_repairs to authenticated,service_role;
create policy repair_admin_read on public.inventory_repairs for select to authenticated
using (exists(select from public.admin_users where auth_user_id=(select auth.uid()) and status='active'));
create trigger inventory_repairs_clock after insert or update or delete on public.inventory_repairs
for each statement execute function public.inventory_touch_clock();

create function public.save_inventory_repair(p_actor uuid,p_expected bigint,p_item uuid,p_unit int,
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
   update public.inventory_repairs set start_date=p_start,end_date=p_end,note=p_note,updated_at=now(),updated_by=p_actor
   where id=p_id and item_id=p_item and unit_number=p_unit and cancelled_at is null returning id into saved;
  end if;
 end if;
 if saved is null then raise exception 'stale_inventory'; end if;
 return saved;
end $$;
revoke all on function public.save_inventory_repair(uuid,bigint,uuid,int,date,date,text,uuid,boolean) from public,anon,authenticated;
grant execute on function public.save_inventory_repair(uuid,bigint,uuid,int,date,date,text,uuid,boolean) to service_role;

-- Preserve all current calendar projections, append repairs in the same snapshot.
do $$
declare previous text:=rtrim(pg_get_viewdef('public.inventory_calendar_context'::regclass,true), E'; \n');
begin
 execute $v$create or replace view public.inventory_calendar_context with (security_invoker=true) as
 select c.*,coalesce((select jsonb_agg(to_jsonb(r) order by r.start_date,r.id)
 from (select id,item_id,unit_number,start_date,end_date,note from public.inventory_repairs
 where cancelled_at is null) r),'[]'::jsonb) as repairs from ($v$||previous||$v$) c$v$;
end $$;
notify pgrst,'reload schema';
