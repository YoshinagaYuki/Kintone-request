begin;
alter table public.inventory_local_bookings add column equipment_lines jsonb not null default '[]',add column billing_parts jsonb not null default '[]',add column transport jsonb not null default '{}',add column occupied_from date,add column occupied_to date,add column external_staff_name text;
alter table public.inventory_local_bookings add constraint local_occupied_range check((occupied_from is null or occupied_from<=least(start_date,delivery_date))and(occupied_to is null or occupied_to>=greatest(end_date,pickup_date)));
alter table public.inventory_local_bookings alter column staff_id drop not null;
alter table public.inventory_local_bookings add constraint local_staff_choice check((staff_id is not null and external_staff_name is null)or(staff_id is null and external_staff_name is not null and length(btrim(external_staff_name)) between 1 and 100));
do $$declare body text;begin select pg_get_functiondef('public.inventory_validate_local_booking()'::regprocedure) into body;body:=replace(body,'if not exists(select 1 from public.staff_members where id=new.staff_id and is_active)', 'if new.staff_id is not null and not exists(select 1 from public.staff_members where id=new.staff_id and is_active)');execute body;end;$$;
create function public.create_local_shared_hold(p_data jsonb,p_expected bigint) returns void language plpgsql set search_path='' as $$
begin
 perform pg_advisory_xact_lock(842917,24);
 if not exists(select 1 from public.admin_users where auth_user_id=auth.uid() and status='active') then raise exception 'active admin required';end if;
 if (select version from public.inventory_change_clock where id=1)<>p_expected then raise exception 'inventory changed';end if;
 insert into public.inventory_local_bookings(id,item_id,staff_id,external_staff_name,store_name,quantity,start_date,end_date,delivery_date,pickup_date,occupied_from,occupied_to,booking_status,details,note,billing_month,equipment_lines,transport,created_by)
 values((p_data->>'id')::uuid,(p_data->>'item_id')::uuid,(p_data->>'staff_id')::uuid,p_data->>'external_staff_name',p_data->>'store_name',(p_data->>'quantity')::int,(p_data->>'start_date')::date,(p_data->>'end_date')::date,(p_data->>'delivery_date')::date,(p_data->>'pickup_date')::date,(p_data->>'occupied_from')::date,(p_data->>'occupied_to')::date,p_data->>'booking_status',p_data->'details',p_data->>'note',p_data->>'billing_month',p_data->'equipment_lines',p_data->'transport',auth.uid());
end;$$;
revoke all on function public.create_local_shared_hold(jsonb,bigint) from public,anon;
grant execute on function public.create_local_shared_hold(jsonb,bigint) to authenticated;
alter table public.inventory_delivery_completions drop constraint inventory_delivery_completions_business_check;
alter table public.inventory_delivery_completions add constraint delivery_business_category foreign key(business) references public.item_categories(code);
do $$declare body text;begin
 select pg_get_functiondef('public.claim_delivery_auto_check(text,text,date,text)'::regprocedure) into body;
 body:=replace(body,$p$p_business not in ('allmight','tezukuru')$p$,$p$not exists(select 1 from public.item_categories where code=p_business)$p$);execute body;
end;$$;
create function public.save_local_shared_booking(p_data jsonb,p_revision bigint,p_expected bigint) returns void language plpgsql set search_path='' as $$
declare b public.inventory_local_bookings;
begin
 perform pg_advisory_xact_lock(842917,24);
 if not exists(select 1 from public.admin_users where auth_user_id=auth.uid() and status='active') then raise exception 'active admin required';end if;
 if (select version from public.inventory_change_clock where id=1) is distinct from p_expected then raise exception 'inventory changed';end if;
 b=jsonb_populate_record(null::public.inventory_local_bookings,p_data);
 if p_revision=0 then
 insert into public.inventory_local_bookings(id,item_id,staff_id,external_staff_name,store_name,quantity,start_date,end_date,delivery_date,pickup_date,occupied_from,occupied_to,booking_status,details,note,billing_month,equipment_lines,transport,created_by,rental_amount,delivery_fee,billing_parts,source_application_id,unit_numbers,invoice_state,paid_date)
 values(b.id,b.item_id,b.staff_id,b.external_staff_name,b.store_name,b.quantity,b.start_date,b.end_date,b.delivery_date,b.pickup_date,b.occupied_from,b.occupied_to,b.booking_status,b.details,b.note,b.billing_month,b.equipment_lines,b.transport,auth.uid(),b.rental_amount,b.delivery_fee,b.billing_parts,b.source_application_id,coalesce(b.unit_numbers,'{}'::int[]),b.invoice_state,b.paid_date);
 else
 update public.inventory_local_bookings set staff_id=b.staff_id,external_staff_name=b.external_staff_name,store_name=b.store_name,quantity=b.quantity,start_date=b.start_date,end_date=b.end_date,delivery_date=b.delivery_date,pickup_date=b.pickup_date,occupied_from=b.occupied_from,occupied_to=b.occupied_to,booking_status=b.booking_status,details=b.details,note=b.note,billing_month=b.billing_month,equipment_lines=b.equipment_lines,transport=b.transport,rental_amount=b.rental_amount,delivery_fee=b.delivery_fee,billing_parts=b.billing_parts,unit_numbers=coalesce(b.unit_numbers,'{}'::int[]),invoice_state=b.invoice_state,paid_date=b.paid_date
 where id=b.id and revision=p_revision and cancelled_at is null;
 if not found then raise exception 'booking changed';end if;
 end if;
end;$$;
revoke all on function public.save_local_shared_booking(jsonb,bigint,bigint) from public,anon;
grant execute on function public.save_local_shared_booking(jsonb,bigint,bigint) to authenticated;

commit;
