-- The DSP portal is accessed through the server only. Never expose base tables,
-- customer email addresses or an access secret to an unauthenticated Data API role.
create table public.dsp_settings(
 singleton boolean primary key default true check (singleton),
 access_id uuid not null default gen_random_uuid(),
 enabled boolean not null default true,
 version integer not null default 1,
 delivery_auto boolean not null default false,
 pickup_auto boolean not null default false,
 delivery_subject text check (length(delivery_subject) between 1 and 180),
 pickup_subject text check (length(pickup_subject) between 1 and 180),
 delivery_body text check (length(delivery_body) between 1 and 5000),
 pickup_body text check (length(pickup_body) between 1 and 5000),
 updated_at timestamptz not null default now(),
 updated_by uuid
);
insert into public.dsp_settings(singleton) values(true);

-- Only explicitly shared text belongs here. A private inventory memo must never
-- be used as a fallback, even on old bookings or when a hold becomes a request.
create table public.dsp_messages(
 booking_key text primary key check(length(booking_key) between 1 and 250),
 message text not null check(length(message)<=2000),
 updated_at timestamptz not null default now(),
 updated_by uuid not null
);
create table public.dsp_tracking(
 case_key text primary key,
 business text not null check(business in ('allmight','tezukuru','ryogames')),
 management_no text not null check(management_no ~ '^[0-9]{1,20}$'),
 delivery jsonb check(jsonb_typeof(delivery)='object'),
 pickup jsonb check(jsonb_typeof(pickup)='object'),
 revision integer not null default 0,
 updated_at timestamptz not null default now()
);
create index dsp_tracking_number on public.dsp_tracking(business,management_no);
create table public.dsp_mail_log(
 id uuid primary key default gen_random_uuid(),
 case_key text not null references public.dsp_tracking(case_key),
 management_no text not null,
 kind text not null check(kind in ('delivery','pickup')),
 number_key text not null,
 state text not null check(state in ('sending','sent','failed','missing_address','off')),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(case_key,kind,number_key)
);
create index dsp_mail_log_recent on public.dsp_mail_log(created_at desc);
alter table public.dsp_settings enable row level security;
alter table public.dsp_messages enable row level security;
alter table public.dsp_tracking enable row level security;
alter table public.dsp_mail_log enable row level security;
revoke all on public.dsp_settings,public.dsp_messages,public.dsp_tracking,public.dsp_mail_log from public,anon,authenticated;
grant select,update on public.dsp_settings to service_role;
grant select,insert,update on public.dsp_messages,public.dsp_tracking,public.dsp_mail_log to service_role;

-- Multiple units and items added to an existing hold share a single handover.
-- Keep the key stable after confirmation, even when the source is archived.
create view public.dsp_draft_targets with (security_invoker=true) as
 with recursive entries as (
   select 'hold:'||h.id||':'||slot as booking_key,'batch:'||coalesce(h.batch_id,h.id) as group_key,
     h.parent_booking_key as parent_key, i.category, h.cancelled_at is null as active
   from public.inventory_holds h join public.item_name_master i on i.id=h.item_id
   cross join lateral generate_series(0,h.quantity-1) as slot
   union all
   select 'sheet:'||e.source_key,'sheet:'||e.source_key,null,i.category,true
   from public.inventory_sheet_entries e join public.item_name_master i on i.id=e.item_id
 ), parents as (
   select distinct on (e.group_key) e.group_key,p.group_key as parent
   from entries e join entries p on p.booking_key=e.parent_key and p.category=e.category
   where e.group_key<>p.group_key order by e.group_key,p.group_key
 ), tree as (
   select e.booking_key,e.category,e.active,e.group_key as target_key,array[e.group_key] as visited
   from entries e
   union all
   select t.booking_key,t.category,t.active,p.parent,t.visited||p.parent
   from tree t join parents p on p.group_key=t.target_key
   where not (p.parent=any(t.visited))
 )
 select distinct on (booking_key) booking_key,category,active,target_key
 from tree order by booking_key,cardinality(visited) desc;
revoke all on public.dsp_draft_targets from public,anon,authenticated;
grant select on public.dsp_draft_targets to service_role;

-- Inherit the draft when the calendar hold is confirmed. An explicit empty
-- string on a request means the operator removed its previous handover.
create view public.dsp_request_messages with (security_invoker=true) as
 with links as (
  select request_id,source_key from public.inventory_confirmation_sources
  union
  select l.request_id,'hold:'||l.hold_id||':'||slot
  from public.inventory_hold_links l join public.inventory_holds h on h.id=l.hold_id
  cross join lateral generate_series(0,h.quantity-1) as slot
 ), drafts as (
  select l.request_id,string_agg(distinct d.message,E'\n' order by d.message) as message
  from links l left join public.dsp_draft_targets t on t.booking_key=l.source_key
  join public.dsp_messages d on d.booking_key=coalesce(t.target_key,l.source_key)
  where d.message<>'' group by l.request_id
 )
 select r.id as request_id,coalesce(override.message,r.dsp_handover_note,d.message,'') as message
 from public.requests r left join drafts d on d.request_id=r.id
 left join public.dsp_messages override on override.booking_key='request:'||r.id
 where r.deleted_at is null;

-- A stale editor must never silently replace another operator's message.
create function public.dsp_set_message(p_key text,p_expected text,p_message text,p_actor uuid)
returns void language plpgsql security invoker set search_path='' as $$
declare
 previous text;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_key,117));
 if p_key like 'request:%' then
   select n.message into previous from public.dsp_request_messages n
   join public.requests r on r.id=n.request_id
   where n.request_id=split_part(p_key,':',2)::uuid and r.status='registered';
   if not found then raise exception 'dsp_stale'; end if;
 else
   select message into previous from public.dsp_messages where booking_key=p_key;
 end if;
 if coalesce(previous,'') is distinct from p_expected then raise exception 'dsp_stale'; end if;
 insert into public.dsp_messages(booking_key,message,updated_by) values(p_key,p_message,p_actor)
 on conflict(booking_key) do update set message=excluded.message,updated_by=excluded.updated_by,updated_at=now();
end;$$;
revoke all on function public.dsp_set_message(text,text,text,uuid) from public,anon,authenticated;
grant execute on function public.dsp_set_message(text,text,text,uuid) to service_role;

-- Private projection for the server. Restrict the source to issued, live cases
-- from exactly the three registered businesses. No applicant or invoice fallback.
create view public.dsp_shipments with (security_invoker=true) as
 with handoffs as (
   -- A continuous extension can keep just one of several units on site.
   -- Only the still-active child controls that slot's return pickup.
   select split_part(line->>'source_key',':',2) as parent,
     jsonb_agg(jsonb_build_object(
       'slot',split_part(line->>'source_key',':',3)::int,
       'start',coalesce(nullif(child.parsed_data->>'_inventory_usage_start',''),child.parsed_data->>'利用開始日'),
       'delivery',child.parsed_data->>'配送日付'
     ) order by c.id,idx) as transfers
   from public.inventory_copy_requests c
   join public.requests child on child.id=c.child_request_id and child.deleted_at is null and child.status='registered'
   cross join lateral jsonb_array_elements(c.slots) with ordinality as slots(line,idx)
   left join public.inventory_booking_edits e on e.booking_key='request:'||child.id||':'||(idx-1)
   where c.state='complete' and line->>'source_key' ~ '^request:[0-9a-f-]{36}:[0-9]{1,4}$'
    and line->>'added' is distinct from 'true' and line->>'continuity' is distinct from 'false'
    and not coalesce(e.deleted,false)
    and (e.patch->>'item_id' is null or e.patch->>'item_id'=line->>'item_id')
    and not exists(select 1 from public.inventory_case_cancellations cc where cc.source_kind='request' and cc.source_id=child.id)
    and coalesce(child.parsed_data->'_inventory_slot_deliveries'->(idx-1)::int->>'required',
      line->>'delivery_required',e.patch->>'deliveryRequired',child.parsed_data->>'_inventory_delivery_required',
      case when coalesce(child.parsed_data->>'配送日付','')='' then 'false' else 'true' end)='false'
   group by 1
 ), controls as (
   select split_part(booking_key,':',2) as request_id,
     jsonb_object_agg(split_part(booking_key,':',3),jsonb_strip_nulls(jsonb_build_object(
       'removed',deleted,'delivery',patch->'deliveryRequired','pickup',patch->'pickupRequired',
       'deliveryDate',patch->'delivery','pickupDate',patch->'pickup'
     ))) as slots
   from public.inventory_booking_edits
   where booking_key ~ '^request:[0-9a-f-]{36}:[0-9]{1,4}$'
   group by 1
 ), sources as (
  select 'request:'||r.id as case_key,
    case when f.kintone_app_id=10 then 'allmight' else 'tezukuru' end as business,
    r.management_no, n.message, r.updated_at as changed_at,
    coalesce((
      select jsonb_object_agg(k,v) from jsonb_each(coalesce(r.parsed_data,'{}'::jsonb)||coalesce(r.approved_contents,'{}'::jsonb)) as x(k,v)
      where k in ('イベントブース名','イベントブース','配送日付','配送郵便番号','配送住所','当日受領者氏名','配送連絡先',
       '集荷日付','集荷郵便番号','集荷住所','当日引渡者氏名','集荷連絡先','to','cc','レンタルプラン',
       '_inventory_rental_items','_inventory_kit_names','_inventory_transport','_inventory_slot_deliveries',
       '_inventory_delivery_required','_inventory_pickup_required','_inventory_usage_end','利用最終日')
       or k ~ '^(機器商品[①②③④⑤]|(コンテンツ|数量)([1-9]|10))$'
    ),'{}'::jsonb) || jsonb_build_object('_dsp_slots',ctrl.slots,'_dsp_handoffs',h.transfers,'_monthly_index',member.position) as data,
    jsonb_build_object('allmight_delivery_arrangement',r.allmight_delivery_arrangement,
      'allmight_pickup_arrangement',r.allmight_pickup_arrangement,'allmight_delivery_time',r.allmight_delivery_time,
      'allmight_pickup_time',r.allmight_pickup_time,'allmight_arrangement_updated_at',r.allmight_arrangement_updated_at) as arrangement,
    (r.inventory_parent_request_id is not null) as no_delivery,
    exists(select 1 from public.inventory_extensions e where e.parent_request_id=r.id and e.state='complete') as no_pickup,
    t.tracking as cached
  from public.requests r
  join public.form_types f on f.id=r.form_type_id and f.kintone_app_id in (10,49)
  join public.dsp_request_messages n on n.request_id=r.id
  left join handoffs h on h.parent=r.id::text
  left join controls ctrl on ctrl.request_id=r.id::text
  left join public.monthly_billing_members member on member.request_id=r.id
  left join public.inventory_shipment_tracking t on t.business=case when f.kintone_app_id=10 then 'allmight' else 'tezukuru' end
     and t.management_no=r.management_no
  where r.deleted_at is null and r.status='registered' and r.management_no ~ '^[0-9]{1,20}$'
  and not exists (select 1 from public.inventory_case_cancellations c where c.source_kind='request' and c.source_id=r.id)
  union all
  select 'local:'||b.id,'ryogames'::text,j.management_no,coalesce(m.message,''),b.updated_at,
   jsonb_build_object('store',b.store_name,'delivery_date',b.delivery_date,'pickup_date',b.pickup_date,
     'items',(select jsonb_agg(jsonb_build_object('name',p.name,'quantity',line->'quantity') order by idx)
       from jsonb_array_elements(case when jsonb_typeof(b.equipment_lines)='array' and b.equipment_lines<>'[]'::jsonb
         then b.equipment_lines else jsonb_build_array(jsonb_build_object('item_id',b.item_id,'quantity',b.quantity)) end)
         with ordinality as equipment(line,idx)
       join public.item_name_master p on p.id::text=line->>'item_id' and p.category=i.category))
    ||coalesce((select jsonb_object_agg(k,v) from jsonb_each(b.details) as x(k,v)
      where k ~ '^((delivery|pickup)_(address|postal|recipient|phone|arrangement|time)|slip_(to|cc))$'),'{}'::jsonb),
   '{}'::jsonb,b.delivery_date is null,b.pickup_date is null,j.tracking
  from public.inventory_local_bookings b join public.inventory_local_shipping_jobs j on j.booking_id=b.id
  join public.item_name_master i on i.id=b.item_id
  join public.inventory_business_settings s on s.category=i.category and s.public_slug='ryogames' and s.shipping_enabled
  left join public.dsp_messages m on m.booking_key='local:'||b.id
  where b.booking_status='registered' and b.cancelled_at is null and j.management_no ~ '^[0-9]{1,20}$'
    and not exists (select 1 from public.inventory_case_cancellations c where c.source_kind='local' and c.source_id=b.id)
 )
 select s.*,coalesce(t.revision,0) as revision,t.delivery,t.pickup,t.updated_at as tracked_at,
   md5(to_jsonb(s)::text) as source_stamp
 from sources s left join public.dsp_tracking t on t.case_key=s.case_key and t.management_no=s.management_no
   and t.business=s.business;
revoke all on public.dsp_request_messages,public.dsp_shipments from public,anon,authenticated;
grant select on public.dsp_request_messages,public.dsp_shipments to service_role;

-- One atomic save and send claim. Null direction = untouched. A missing first
-- leg never prevents the return leg from being recorded and notified.
create function public.dsp_save_tracking(p_access_id uuid,p_settings_version integer,p_case_key text,
 p_source_stamp text,p_revision integer,p_delivery jsonb,p_pickup jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 cfg public.dsp_settings;
 shipment public.dsp_shipments;
 saved public.dsp_tracking;
 leg text; patch jsonb; previous jsonb; num text; previous_num text;
 send_enabled boolean; event_id uuid; claims jsonb:='{}';
begin
 select * into cfg from public.dsp_settings where singleton and enabled and access_id=p_access_id for share;
 if not found or cfg.version is distinct from p_settings_version then raise exception 'dsp_stale'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_case_key,117));
 select * into shipment from public.dsp_shipments where case_key=p_case_key;
 if not found or shipment.source_stamp is distinct from p_source_stamp or shipment.revision is distinct from p_revision
 then raise exception 'dsp_stale'; end if;
 if p_delivery is null and p_pickup is null then raise exception 'dsp_invalid'; end if;
 insert into public.dsp_tracking as t(case_key,business,management_no,delivery,pickup,revision)
 values(p_case_key,shipment.business,shipment.management_no,p_delivery,p_pickup,1)
 on conflict(case_key) do update set
   delivery=coalesce(excluded.delivery,t.delivery),pickup=coalesce(excluded.pickup,t.pickup),
   revision=t.revision+1,updated_at=now()
 where t.revision=p_revision and t.business=excluded.business and t.management_no=excluded.management_no
 returning * into saved;
 if not found then raise exception 'dsp_stale'; end if;
 foreach leg in array array['delivery','pickup'] loop
   patch:=case when leg='delivery' then p_delivery else p_pickup end;
   if patch is null then continue;end if;
   previous:=coalesce(case when leg='delivery' then shipment.delivery else shipment.pickup end,shipment.cached->leg);
   num:=upper(regexp_replace(coalesce(patch->>'number',''),'[[:space:]-]','','g'));
   previous_num:=upper(regexp_replace(coalesce(previous->>'number',''),'[[:space:]-]','','g'));
   -- Never send an old warehouse number after it was cleared and restored.
   if num='' or num=previous_num or num=upper(regexp_replace(
     coalesce(shipment.cached->leg->>'number',''),'[[:space:]-]','','g'))
   then continue;end if;
   send_enabled:=case when leg='delivery' then cfg.delivery_auto else cfg.pickup_auto end;
   event_id:=null;
   insert into public.dsp_mail_log(case_key,management_no,kind,number_key,state)
   values(p_case_key,shipment.management_no,leg,num,case when send_enabled then 'sending' else 'off' end)
   on conflict(case_key,kind,number_key) do nothing returning id into event_id;
   if event_id is not null and send_enabled then
     claims:=claims||jsonb_build_object(leg,event_id);
   end if;
 end loop;
 return jsonb_build_object('revision',saved.revision,'claims',claims);
end;$$;
revoke all on function public.dsp_save_tracking(uuid,integer,text,text,integer,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.dsp_save_tracking(uuid,integer,text,text,integer,jsonb,jsonb) to service_role;
