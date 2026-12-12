begin;
alter table public.inventory_local_bookings add column unit_numbers integer[] not null default '{}';
create function public.local_unit_numbers_valid(numbers integer[]) returns boolean language sql immutable set search_path='' as $$
 select not exists(select 1 from unnest(numbers) n where n<1 or n>250) and (select count(n)=count(distinct n) from unnest(numbers) n);
$$;
revoke all on function public.local_unit_numbers_valid(integer[]) from public,anon;
grant execute on function public.local_unit_numbers_valid(integer[]) to authenticated,service_role;
alter table public.inventory_local_bookings add constraint local_unit_numbers_valid check(cardinality(unit_numbers)<=quantity and public.local_unit_numbers_valid(unit_numbers));
commit;
