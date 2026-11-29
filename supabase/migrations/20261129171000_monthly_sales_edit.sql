begin;
create function public.edit_monthly_billing_sales(p_actor uuid,p_request uuid,p_expected numeric,p_sales numeric)returns void language plpgsql security definer set search_path=''as $$declare m public.monthly_billing_members;r public.requests;begin
 perform pg_advisory_xact_lock(842917,24);
 select * into m from public.monthly_billing_members where request_id=p_request for update;
 select * into r from public.requests where id=p_request for update;
 if m.request_id is null or r.status<>'registered'or r.deleted_at is not null or r.processing_at is not null then raise exception 'registered month required';end if;
 if not exists(select 1 from public.admin_users u join public.admin_user_businesses b on b.admin_user_id=u.id where u.auth_user_id=p_actor and u.status='active'and b.form_type_id=r.form_type_id)then raise exception 'business administrator required';end if;
 if p_sales is null or p_sales<>trunc(p_sales)or p_sales<0 or p_sales>999999999 or m.sales is distinct from p_expected then raise exception 'sales changed or invalid';end if;
 if exists(select 1 from public.monthly_billing_members where group_id=m.group_id and applied_at is null)or exists(select 1 from public.inventory_change_jobs where request_id=p_request and status<>'succeeded')then raise exception 'finish previous registration first';end if;
 update public.monthly_billing_members set sales=p_sales,applied_at=null where request_id=p_request;
 perform set_config('app.inventory_review_not_required','1',true);
 update public.requests set parsed_data=jsonb_set(parsed_data,'{_monthly_sales}',to_jsonb(p_sales::text),true)where id=p_request;
 perform set_config('app.inventory_review_not_required','0',true);
 insert into public.request_histories(request_id,action,actor,detail)values(p_request,'edited',p_actor::text,jsonb_build_object('source','monthly_sales_edit','before',m.sales,'after',p_sales,'kintone_sync','pending'));
end;$$;
revoke all on function public.edit_monthly_billing_sales(uuid,uuid,numeric,numeric)from public,anon,authenticated;
grant execute on function public.edit_monthly_billing_sales(uuid,uuid,numeric,numeric)to service_role;
commit;
