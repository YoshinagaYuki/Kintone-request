-- The board shares the archive, admin and business visibility rules with the index.
-- Sort keys live in Postgres so pending requests cannot disappear behind a page boundary.
create view public.rental_request_board with (security_invoker=true) as
select i.id, i.brand, i.category, i.status, i.staff_review_state, i.management_no,
       i.created_at, i.form_type_name, i.applicant_name, i.applicant_email,
       coalesce(nullif(btrim(i.store_name),''),r.parsed_data->>'取次店名') as store_name,
       i.staff_name, i.search_text,
       case when i.status='pending' then 0
            when i.status in ('registered','approved') then 1 else 2 end as board_priority,
       case when i.status in ('registered','approved') and btrim(i.management_no) ~ '^[0-9]{1,20}$'
            then btrim(i.management_no)::numeric end as board_number,
       case when r.id is not null then
         -- Return only the product and date fields. Do not ship the form body, contacts or notes.
         (select jsonb_object_agg(k,v)
            from jsonb_each(coalesce(r.parsed_data,'{}'::jsonb) || coalesce(r.approved_contents,'{}'::jsonb)) kv(k,v)
           where k in ('利用開始日','利用最終日','配送日付','集荷日付','レンタルプラン',
                       '_inventory_usage_start','_inventory_usage_end','_inventory_kit_names','_inventory_rental_items')
              or k ~ '^(機器商品[①②③④⑤]|(コンテンツ|数量)([1-9]|10))$')
       else
         jsonb_build_object(
           'start',coalesce(b.start_date::text,a.payload->>'start_date'),
           'end',coalesce(b.end_date::text,a.payload->>'end_date'),
           'items',(
             select jsonb_agg(jsonb_build_object('name',m.name,'quantity',entry->'quantity') order by n)
               from jsonb_array_elements(
                 case when jsonb_typeof(lines.items)='array' and lines.items<>'[]'::jsonb then lines.items
                 else jsonb_build_array(jsonb_build_object(
                   'item_id',coalesce(b.item_id,a.item_id),
                   'quantity',coalesce(b.quantity::text,a.payload->>'quantity','1')
                 )) end
               ) with ordinality as line(entry,n)
               join public.item_name_master m on m.id::text=entry->>'item_id' and m.category=i.category
           )
         )
       end as summary
  from public.rental_request_index i
  left join public.requests r on i.id=r.id::text
  left join public.inventory_local_applications a on i.id='application-'||a.id
  left join public.inventory_local_bookings b on i.id='local-'||b.id
  cross join lateral (select coalesce(b.equipment_lines,a.payload->'equipment_lines') as items) lines
 where i.deleted_at is null;

revoke all on public.rental_request_board from public, anon, authenticated;
grant select on public.rental_request_board to authenticated, service_role;

-- Private companion projection. Reuse the DSP's slot/handoff logic without moving
-- postal addresses, recipients, phone numbers, notes or tracking URLs into the board.
create view public.rental_request_dispatch with (security_invoker=true) as
select s.case_key, s.management_no, s.business, s.no_delivery, s.no_pickup,
       coalesce(t.source='rental',false) as rental_owned,
       coalesce((select jsonb_object_agg(k,v) from jsonb_each(s.data) kv(k,v)
                  where k in ('_dsp_slots','_dsp_handoffs','_monthly_index','items','delivery_date','pickup_date',
                              '配送日付','集荷日付','利用最終日','レンタルプラン','_inventory_usage_end',
                              '_inventory_slot_deliveries','_inventory_delivery_required','_inventory_pickup_required',
                              '_inventory_kit_names','_inventory_rental_items')
                     or k ~ '^(機器商品[①②③④⑤]|(コンテンツ|数量)([1-9]|10))$'),'{}'::jsonb) as data,
       case when s.delivery is not null then jsonb_build_object('number',s.delivery->>'number') end as delivery,
       case when s.pickup is not null then jsonb_build_object('number',s.pickup->>'number') end as pickup,
       case when s.cached is not null then jsonb_build_object(
         'found',s.cached->'found','ambiguous',s.cached->'ambiguous',
         'delivery',jsonb_build_object('number',s.cached#>>'{delivery,number}'),
         'pickup',jsonb_build_object('number',s.cached#>>'{pickup,number}')) end as cached
  from public.dsp_shipments s
  left join public.inventory_shipment_tracking t on t.business=s.business and t.management_no=s.management_no;

revoke all on public.rental_request_dispatch from public,anon,authenticated;
grant select on public.rental_request_dispatch to service_role;
