begin;
create table public.inventory_local_mail(
 application_id uuid not null references public.inventory_local_applications(id),
 kind text not null check(kind in('application','approval')),
 status text not null default 'queued' check(status in('queued','sending','sent','failed')),
 updated_at timestamptz not null default now(),
 primary key(application_id,kind)
);
alter table public.inventory_local_mail enable row level security;
revoke all on public.inventory_local_mail from public,anon,authenticated;
grant select on public.inventory_local_mail to authenticated;
grant all on public.inventory_local_mail to service_role;
create policy local_mail_read on public.inventory_local_mail for select to authenticated using(exists(select 1 from public.admin_users where auth_user_id=(select auth.uid()) and status='active'));
create trigger local_applications_clock after insert or update or delete on public.inventory_local_applications for each statement execute function public.inventory_touch_clock();
create trigger local_shipping_jobs_clock after insert or update or delete on public.inventory_local_shipping_jobs for each statement execute function public.inventory_touch_clock();
create trigger local_mail_clock after insert or update or delete on public.inventory_local_mail for each statement execute function public.inventory_touch_clock();
commit;
