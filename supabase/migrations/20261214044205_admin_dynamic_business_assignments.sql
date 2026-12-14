begin;
create table public.admin_user_categories(
 admin_user_id uuid not null references public.admin_users(id) on delete cascade,
 category text not null references public.item_categories(code) on delete restrict,
 primary key(admin_user_id,category),
 check(category ~ '^custom_[a-f0-9]{32}$')
);
alter table public.admin_user_categories enable row level security;
revoke all on public.admin_user_categories from public,anon,authenticated;
grant all on public.admin_user_categories to service_role;
create function public.set_admin_all_business_and_notify(p_admin_user_id uuid,p_business_ids text[],p_push boolean,p_email boolean) returns void language plpgsql security definer set search_path='' as $$
declare forms uuid[];
begin
 perform 1 from public.admin_users where id=p_admin_user_id for update;
 if not found then raise exception 'admin not found';end if;
 if exists(select 1 from unnest(coalesce(p_business_ids,'{}'::text[])) x where not exists(select 1 from public.form_types where id::text=x) and not exists(select 1 from public.item_categories where code=x and code ~ '^custom_[a-f0-9]{32}$')) then raise exception 'invalid business';end if;
 select coalesce(array_agg(f.id),'{}'::uuid[]) into forms from public.form_types f where f.id::text=any(coalesce(p_business_ids,'{}'::text[]));
 perform public.set_admin_business_and_notify(p_admin_user_id,forms,p_push,p_email);
 delete from public.admin_user_categories where admin_user_id=p_admin_user_id;
 insert into public.admin_user_categories(admin_user_id,category) select distinct p_admin_user_id,c.code from public.item_categories c where c.code=any(coalesce(p_business_ids,'{}'::text[])) and c.code ~ '^custom_[a-f0-9]{32}$';
end;$$;
revoke all on function public.set_admin_all_business_and_notify(uuid,text[],boolean,boolean) from public,anon,authenticated;
grant execute on function public.set_admin_all_business_and_notify(uuid,text[],boolean,boolean) to service_role;
commit;
