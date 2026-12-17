-- One consistent snapshot of the small calendar lookups. Large booking,
-- hold and edit tables stay paginated. No cache or privilege elevation.
create view public.inventory_calendar_context with (security_invoker = true) as
select
  coalesce((select jsonb_agg(to_jsonb(s) order by s.item_id)
    from (select item_id, total_count, reserve_count from public.inventory_stock) s), '[]'::jsonb) as stocks,
  coalesce((select jsonb_agg(to_jsonb(p) order by p.effective_date, p.item_id)
    from (select item_id, effective_date, total_count, reserve_count from public.inventory_stock_schedule) p), '[]'::jsonb) as plans,
  coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) order by s.sort_order, s.id)
    from public.staff_members s where s.is_active), '[]'::jsonb) as staff,
  coalesce((select jsonb_agg(to_jsonb(d) order by d.case_key)
    from (select case_key, category, source_keys, deadline_date, review_state, revision, updated_at
      from public.inventory_hold_deadlines) d), '[]'::jsonb) as deadlines,
  coalesce((select jsonb_agg(to_jsonb(e) order by e.child_request_id, e.parent_request_id)
    from (select parent_request_id, child_request_id, state from public.inventory_extensions) e), '[]'::jsonb) as extensions,
  coalesce((select jsonb_agg(to_jsonb(j) order by j.id)
    from (select id, request_id, status, error, created_at from public.inventory_change_jobs
      where status <> 'succeeded') j), '[]'::jsonb) as jobs,
  coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'child_request_id', c.child_request_id,
    'parent_key', c.parent_key, 'state', c.state, 'slots', c.slots) order by c.created_at, c.id)
    from public.inventory_copy_requests c where c.state <> 'cancelled'), '[]'::jsonb) as copies,
  coalesce((select jsonb_agg(to_jsonb(s) order by s.source_key)
    from (select source_key, request_id from public.inventory_confirmation_sources) s), '[]'::jsonb) as confirmations,
  coalesce((select jsonb_agg(to_jsonb(f) order by f.business, f.management_no)
    from (select business, management_no, possible from public.inventory_extension_flags
      where possible) f), '[]'::jsonb) as extension_flags,
  coalesce((select jsonb_agg(jsonb_build_object('request_id', m.request_id, 'position', m.position,
      'root_request_id', g.root_request_id) order by m.request_id)
    from public.monthly_billing_members m
    left join public.monthly_billing_groups g on g.id = m.group_id), '[]'::jsonb) as monthly_members
where current_user in ('service_role', 'postgres') or exists (
  select 1 from public.admin_users a where a.auth_user_id = (select auth.uid()) and a.status = 'active'
);

revoke all on public.inventory_calendar_context from public, anon, authenticated, service_role;
grant select on public.inventory_calendar_context to authenticated, service_role;
notify pgrst, 'reload schema';
