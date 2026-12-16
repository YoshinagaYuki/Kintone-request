-- Inventory-only edits must not rewrite the customer, rates, or shipping job.
begin;
alter table public.inventory_local_bookings
  add column extension_possible boolean not null default false,
  add column hidden_slots integer[] not null default '{}',
  add column last_inventory_action text;
alter table public.inventory_local_bookings
  add constraint valid_hidden_units check (
    cardinality(hidden_slots) <= quantity and (cardinality(hidden_slots)=0 or (0<=all(hidden_slots) and quantity>all(hidden_slots)))
  );

-- Preserve the existing application's approval and enqueue rules. Changing only
-- stock numbers, visibility, extension marker, or accounting does not change
-- anything sent to the carrier. Do not turn a failed/running job into a success.
create or replace function public.inventory_queue_local_shipping() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.source_application_id is not null then
  if tg_op='INSERT' or new.source_application_id is distinct from old.source_application_id then
   if not exists(select 1 from public.inventory_local_applications a join public.item_name_master i on i.id=new.item_id where a.id=new.source_application_id and a.category=i.category and a.item_id=new.item_id and a.status='pending') then raise exception 'application unavailable';end if;
   update public.inventory_local_applications set status='approved',reviewed_at=now() where id=new.source_application_id;
  end if;
 end if;
 if tg_op='UPDATE' and
  (new.item_id,new.booking_status,new.cancelled_at,new.staff_id,new.external_staff_name,new.store_name,new.quantity,
    new.start_date,new.end_date,new.delivery_date,new.pickup_date,new.details,new.note,new.source_application_id)
    is not distinct from
  (old.item_id,old.booking_status,old.cancelled_at,old.staff_id,old.external_staff_name,old.store_name,old.quantity,
    old.start_date,old.end_date,old.delivery_date,old.pickup_date,old.details,old.note,old.source_application_id)
  and (select jsonb_agg(line-'numbers' order by n) from jsonb_array_elements(new.equipment_lines) with ordinality e(line,n))
      is not distinct from (select jsonb_agg(line-'numbers' order by n) from jsonb_array_elements(old.equipment_lines) with ordinality e(line,n))
 then
    update public.inventory_local_shipping_jobs set synced_revision=new.revision
      where booking_id=new.id and status='succeeded' and synced_revision=old.revision;
    return new;
 end if;
 if exists(select 1 from public.inventory_business_settings s join public.item_name_master i on i.category=s.category where i.id=new.item_id and s.shipping_enabled)
 and (new.booking_status='registered' or exists(select 1 from public.inventory_local_shipping_jobs where booking_id=new.id)) then
  insert into public.inventory_local_shipping_jobs(booking_id) values(new.id)
   on conflict(booking_id) do update set status='queued',error=null,updated_at=now();
 end if;
 return new;
end;$$;
revoke all on function public.inventory_queue_local_shipping() from public,anon,authenticated;

-- Assignment rows have no client grants. Expose only a boolean for the
-- current actor, in a non-API schema, without bypassing the booking RLS.
create schema if not exists rental_private;
revoke all on schema rental_private from public,anon;
grant usage on schema rental_private to authenticated;
create function rental_private.can_change_inventory(p_category text) returns boolean
 language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.admin_users a
    where a.auth_user_id=auth.uid() and a.status='active' and
     (a.role='master' or exists(select 1 from public.admin_user_categories c where c.admin_user_id=a.id and c.category=p_category)));
 $$;
revoke all on function rental_private.can_change_inventory(text) from public,anon;
grant execute on function rental_private.can_change_inventory(text) to authenticated;
-- Merge multiple unit changes per booking and commit the entire swap under the
-- stock clock lock. The only columns this operation can change are enumerated.
create function public.apply_local_inventory_actions(
  p_expected bigint,p_category text,p_action text,p_changes jsonb,p_signature text
) returns void language plpgsql security invoker set search_path='' as $$
declare
  r public.inventory_local_bookings;
  change jsonb;
  op jsonb;
  slot_index int;
  line_number int;
  offset_index int;
  line jsonb;
  nums jsonb;
  new_number int;
  global_idx int;
begin
  perform pg_advisory_xact_lock(842917,24);
  if not rental_private.can_change_inventory(p_category) then
    raise exception 'active admin required';
  end if;
  if (select version from public.inventory_change_clock where id=1) is distinct from p_expected then raise exception 'inventory_stale';end if;
  if p_category is null or p_signature is null or p_action is null or p_changes is null or p_category !~ '^custom_[a-f0-9]{32}$' or p_signature !~ '^[a-f0-9]{64}$'
     or p_action not in('reassign','extension','hide','restore') or jsonb_typeof(p_changes)<>'array'
     or jsonb_array_length(p_changes) not between 1 and 50 then raise exception 'invalid_action';end if;
  for change in select entry from jsonb_array_elements(p_changes) entry order by entry->>'id' loop
    select b.* into strict r from public.inventory_local_bookings b
     join public.item_name_master i on i.id=b.item_id
     where i.category=p_category and b.id=(change->>'id')::uuid and b.revision=(change->>'revision')::int and b.cancelled_at is null for update of b;
    if p_action='extension' then
      if r.booking_status<>'registered' or jsonb_typeof(change->'possible') is distinct from 'boolean' then raise exception 'invalid_extension';end if;
      r.extension_possible=(change->>'possible')::boolean;
    elsif p_action='hide' then
      slot_index=(change->>'slot')::integer;
      if slot_index is null or slot_index<0 or slot_index>=r.quantity or slot_index=any(r.hidden_slots) then raise exception 'invalid_slot';end if;
      r.hidden_slots=array_append(r.hidden_slots,slot_index);
    elsif p_action='restore' then
      slot_index=(change->>'slot')::integer;
      if slot_index is null or not (slot_index=any(r.hidden_slots)) then raise exception 'invalid_slot';end if;
      r.hidden_slots=array_remove(r.hidden_slots,slot_index);
    end if;
    if p_action in ('reassign','restore') then
      if jsonb_typeof(change->'units') is distinct from 'array' or jsonb_array_length(change->'units') not between 1 and 50 then raise exception 'invalid_move';end if;
      if jsonb_array_length(r.equipment_lines)=0 then
        r.equipment_lines=jsonb_build_array(jsonb_build_object('item_id',r.item_id,'quantity',r.quantity,'numbers',to_jsonb(r.unit_numbers)));
      end if;
      for op in select jsonb_array_elements(change->'units') loop
        slot_index=(op->>'slot')::int;
        new_number=(op->>'number')::int;
        if slot_index is null or slot_index<0 or slot_index>=r.quantity or slot_index=any(r.hidden_slots)
           or new_number is null or new_number not between 1 and 250 then raise exception 'invalid_move';end if;
        line_number=0;
        offset_index=slot_index;
        while line_number<jsonb_array_length(r.equipment_lines) loop
          line=r.equipment_lines->line_number;
          exit when offset_index<(line->>'quantity')::int;
          offset_index=offset_index-(line->>'quantity')::int;
          line_number=line_number+1;
        end loop;
        if line_number>=jsonb_array_length(r.equipment_lines) or line->>'item_id' is distinct from op->>'item_id' then raise exception 'invalid_move';end if;
        nums=coalesce(nullif(line->'numbers','null'::jsonb),'[]'::jsonb);
        if jsonb_typeof(nums)<>'array' then raise exception 'invalid_units';end if;
        while jsonb_array_length(nums)<=offset_index loop nums=nums||'[null]'::jsonb;end loop;
        nums=jsonb_set(nums,array[offset_index::text],to_jsonb(new_number));
        r.equipment_lines=jsonb_set(r.equipment_lines,array[line_number::text,'numbers'],nums);
      end loop;
      -- Hidden machines consume no inventory. A move may reuse a hidden
      -- number, so do not retain stale duplicate assignments in the payload.
      if cardinality(r.hidden_slots)>0 then
        global_idx=0;
        for line_number in 0..jsonb_array_length(r.equipment_lines)-1 loop
          line=r.equipment_lines->line_number;
          nums=coalesce(line->'numbers','[]'::jsonb);
          for offset_index in 0..(line->>'quantity')::int-1 loop
            if global_idx=any(r.hidden_slots) and offset_index<jsonb_array_length(nums) then
              nums=jsonb_set(nums,array[offset_index::text],'null'::jsonb);
            end if;
            global_idx=global_idx+1;
          end loop;
          r.equipment_lines=jsonb_set(r.equipment_lines,array[line_number::text,'numbers'],nums);
        end loop;
      end if;
      if exists (
        select 1 from jsonb_array_elements(r.equipment_lines) eq(l)
          cross join lateral jsonb_array_elements_text(l->'numbers') units(n)
        where n is not null group by l->>'item_id',n having count(*)>1
      ) then raise exception 'duplicate_unit';end if;
      if jsonb_array_length(r.equipment_lines)=1 then
        r.unit_numbers=array(select value::integer from jsonb_array_elements_text(r.equipment_lines->0->'numbers') value);
      else r.unit_numbers='{}';end if;
    end if;
    update public.inventory_local_bookings
      set extension_possible=r.extension_possible, hidden_slots=r.hidden_slots,
          equipment_lines=r.equipment_lines, unit_numbers=r.unit_numbers,last_inventory_action=p_signature
      where id=r.id and revision=r.revision and cancelled_at is null;
    if not found then raise exception 'inventory_stale';end if;
  end loop;
end;$$;
revoke all on function public.apply_local_inventory_actions(bigint,text,text,jsonb,text) from public,anon,authenticated;
grant execute on function public.apply_local_inventory_actions(bigint,text,text,jsonb,text) to authenticated;
commit;
