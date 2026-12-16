begin;
create or replace view public.dsp_shipments with (security_invoker=true) as
 with local_units as materialized (
   -- Expand the equipment list by physical slot. The private transport
   -- document never leaves the database, even when it contains a hold note.
   select b.id,p.name,p.id as item_id,i.category,b.start_date,b.end_date,
     idx.slot,idx.slot=any(b.hidden_slots) as removed,
     coalesce(line->'numbers'->>u.n,case when b.equipment_lines='[]'::jsonb then b.unit_numbers[u.n+1]::text end) as unit,
     b.transport->'_copy'->>'parent' as parent_id,
     case when meta.m->>'item'=p.id::text then meta.m->>'source' end as source_slot,
     (b.delivery_date is not null and
       (meta.m->>'item' is distinct from p.id::text or meta.m->>'delivery' is distinct from 'false')) as shipping
   from public.inventory_local_bookings b
   join public.item_name_master i on i.id=b.item_id
   join public.inventory_business_settings cfg on cfg.category=i.category and cfg.public_slug='ryogames' and cfg.shipping_enabled
   join public.inventory_local_shipping_jobs j on j.booking_id=b.id and j.management_no ~ '^[0-9]{1,20}$'
   cross join lateral (
     select l as line,coalesce(sum(q) over (order by ord rows between unbounded preceding and 1 preceding),0)::int as base,q
     from jsonb_array_elements(case when jsonb_typeof(b.equipment_lines)='array' and b.equipment_lines<>'[]'::jsonb
         then b.equipment_lines else jsonb_build_array(jsonb_build_object('item_id',b.item_id,'quantity',b.quantity)) end)
        with ordinality e(l,ord)
     cross join lateral (select case when l->>'quantity' ~ '^[0-9]{1,4}$' then least(1000,(l->>'quantity')::int) else 0 end as q) q
   ) lines
   join public.item_name_master p on p.id::text=line->>'item_id' and p.category=i.category
   cross join lateral generate_series(0,lines.q-1) u(n)
   cross join lateral (select (lines.base+u.n)::int as slot) idx
   cross join lateral (select b.transport->'_copy'->'slots'->idx.slot as m) meta
   where b.booking_status='registered' and b.cancelled_at is null
    and not exists (select 1 from public.inventory_case_cancellations c where c.source_kind='local' and c.source_id=b.id)
 ), local_shipping as (
   select v.id,
     jsonb_agg(jsonb_build_object('name',v.name,'quantity',1) order by v.slot) as items,
     jsonb_object_agg(row_index::text,jsonb_build_object(
       'removed',v.removed,'delivery',v.shipping,
       'pickup',not exists(select 1 from local_units child where child.parent_id=v.id::text
         and child.category=v.category and child.source_slot=v.slot::text and child.item_id=v.item_id
         and not child.removed and not child.shipping and child.start_date=v.end_date+1 and child.unit=v.unit)
       )) as controls
   from (select *,row_number() over(partition by id order by slot)-1 as row_index from local_units) v
   group by v.id
 ), handoffs as (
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
     'items',ls.items,'_dsp_slots',ls.controls)
    ||coalesce((select jsonb_object_agg(k,v) from jsonb_each(b.details) as x(k,v)
      where k ~ '^((delivery|pickup)_(address|postal|recipient|phone|arrangement|time)|slip_(to|cc))$'),'{}'::jsonb),
   '{}'::jsonb,b.delivery_date is null,b.pickup_date is null,j.tracking
  from public.inventory_local_bookings b join public.inventory_local_shipping_jobs j on j.booking_id=b.id
  join public.item_name_master i on i.id=b.item_id
  join public.inventory_business_settings s on s.category=i.category and s.public_slug='ryogames' and s.shipping_enabled
  join local_shipping ls on ls.id=b.id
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

commit;
