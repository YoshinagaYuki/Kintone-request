-- Assigned businesses remain the source of notification preferences. Authorize
-- writes through the same effective scopes in the server and the guarded RPCs.
-- Scope is derived at read time, including for brands added in the future.
create or replace view rental_private.active_rental_admins
with (security_invoker=true) as
select a.id, a.role='master' and lower(btrim(a.email)) in (
  'y-yoshinaga@unity-corp.jp', 'm-furuki@unity-corp.jp', 'r.suzuki@unity-corp.jp'
) as all_businesses
from public.admin_users a where a.status='active';

create or replace view public.admin_business_access
with (security_invoker=true) as
select a.id as admin_user_id, f.id as form_type_id, f.kintone_app_id
from rental_private.active_rental_admins a cross join public.form_types f
where a.all_businesses or exists (
  select 1 from public.admin_user_businesses b
  where b.admin_user_id=a.id and b.form_type_id=f.id
);

create or replace view public.admin_category_access
with (security_invoker=true) as
select a.id as admin_user_id, c.code as category
from rental_private.active_rental_admins a cross join public.item_categories c
where c.code ~ '^custom_[a-f0-9]{32}$' and (a.all_businesses or exists (
  select 1 from public.admin_user_categories b
  where b.admin_user_id=a.id and b.category=c.code
));

revoke all on rental_private.active_rental_admins, public.admin_business_access,
  public.admin_category_access from public, anon, authenticated, service_role;
grant select on rental_private.active_rental_admins, public.admin_business_access,
  public.admin_category_access to service_role;

-- Preserve each routine's locking, business filters, audit, and existing ACLs.
-- Do not rewrite assignment/notification writers, even if more RPCs are added.
do $migration$
declare
  routine text;
  body text;
begin
  foreach routine in array array[
    'admin_staff_review_action','approve_monthly_billing_member','archive_rental_requests',
    'begin_inventory_case_cancellation','claim_inventory_change','claim_inventory_copy',
    'claim_monthly_billing_step','confirm_internal_inventory_review','create_inventory_confirmation',
    'create_inventory_copy','create_monthly_billing','edit_monthly_billing_sales',
    'edit_request_atomic','guard_approved_external_staff','manage_inventory_hold_deadline',
    'save_inventory_bundle','save_inventory_hold_workflow','save_inventory_unit_reassignments',
    'save_registered_request_edit','save_rental_kit','set_inventory_extension_flag','set_inventory_hold_links'
  ] loop
    select pg_get_functiondef(p.oid) into strict body from pg_proc p
    where p.pronamespace='public'::regnamespace and p.proname=routine;
    if strpos(body,'public.admin_user_businesses') = 0 or
       body ~* '(delete from|insert into|update) +public[.]admin_user_(businesses|categories)'
    then raise exception 'Unexpected business check in %', routine; end if;
    body := replace(body, 'public.admin_user_businesses', 'public.admin_business_access');
    body := replace(body, 'public.admin_user_categories', 'public.admin_category_access');
    -- Master status is determined by the database, never a request parameter.
    if routine='archive_rental_requests' then
      body := replace(body, 'coalesce(p_master,false) and actor.role=''master'' or ', '');
    elsif routine='manage_inventory_hold_deadline' then
      body := replace(body, 'u.role=''master'' or ', '');
    end if;
    execute body;
  end loop;
end;
$migration$;

create or replace function rental_private.can_change_inventory(p_category text)
returns boolean language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from public.admin_users a
    join public.admin_category_access c on c.admin_user_id=a.id
    where a.auth_user_id=auth.uid() and c.category=p_category
  );
$$;
revoke all on function rental_private.can_change_inventory(text) from public, anon;
notify pgrst, 'reload schema';

-- Explicit one-time promotion only for the three verified, existing logins.
-- No name matching, account creation, status changes or notification changes.
with promoted as (
  update public.admin_users a set role='master'
  from auth.users u
  where u.id=a.auth_user_id
    and u.email_confirmed_at is not null and u.deleted_at is null
    and lower(u.email)=lower(a.email)
    and lower(a.email) in ('y-yoshinaga@unity-corp.jp','m-furuki@unity-corp.jp','r.suzuki@unity-corp.jp')
    and a.status='active' and a.role='admin'
  returning a.auth_user_id
)
insert into public.admin_user_audit_logs(target_user_id, action, metadata)
select auth_user_id, 'promote_master',
  '{"before":"admin","after":"master","source":"rental_all_business_master_access"}'::jsonb
from promoted;
