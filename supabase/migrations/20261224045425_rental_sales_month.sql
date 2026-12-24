-- Rental sales are attributed to the selected service month, not the payment date.
-- Keep archived input and audit timestamps intact. Legacy month-only values
-- in the rollout cohort belong to Oct 2026–Sep 2027, except the Sep 2026 orders.
set local lock_timeout = '4s';
create function public.rental_sales_month(label text, submitted timestamptz)
returns text language plpgsql immutable strict set search_path='' as $$
declare parts text[]; y integer; m integer; d date;
begin
 parts := regexp_match(translate(btrim(label),'０１２３４５６７８９','0123456789'), '^(?:(20[0-9]{2})年)?(0?[1-9]|1[012])月分$');
 if parts is null then return null; end if;
 y := parts[1]::int;
 m := parts[2]::int;
 if y is null then
  d := (submitted at time zone 'Asia/Tokyo')::date;
  if d < date '2027-01-01' then
   y := case when m >= 10 or (m=9 and d < date '2026-10-01') then 2026 else 2027 end;
  else
   -- Old tabs submitting month-only values after rollout.
   y := extract(year from d)::int + case when m-extract(month from d) < -6 then 1 when m-extract(month from d)>6 then -1 else 0 end;
  end if;
 end if;
 return y::text || '-' || lpad(m::text,2,'0');
end $$;
alter table public.requests add column sales_month text generated always as
 (public.rental_sales_month(parsed_data->>'◯月分として請求',created_at)) stored;
create index requests_sales_month_idx on public.requests(sales_month) where deleted_at is null;

-- Keep the old RPC callable by previously deployed clients.
CREATE OR REPLACE FUNCTION public.create_inventory_extension_ym(p_id uuid, p_parent_id uuid, p_usage_end date, p_pickup_date date, p_billing_month integer, p_actor uuid, p_billing_year integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r public.requests%rowtype; e public.inventory_extensions%rowtype; d jsonb; raw text; old_end date;
begin
 if p_billing_year is null or p_billing_year not between 2000 and 2099 then raise exception 'invalid billing year'; end if;
 if not exists(select 1 from public.admin_users where auth_user_id=p_actor and status='active') then raise exception 'active administrator required'; end if;
 select * into r from public.requests where id=p_parent_id for update;
 if not found or not exists(select 1 from public.form_types where id=r.form_type_id and kintone_app_id=10) then raise exception 'allmight request required'; end if;
 select * into e from public.inventory_extensions where parent_request_id=p_parent_id;
 if found then
  if e.usage_end=p_usage_end and e.pickup_date=p_pickup_date and e.billing_month=p_billing_month and exists(select 1 from public.requests where id=e.child_request_id and sales_month=p_billing_year::text||'-'||lpad(p_billing_month::text,2,'0')) then return e.child_request_id; end if;
  raise exception 'an extension already exists; open its request';
 end if;
 if r.status<>'registered' or r.deleted_at is not null or r.processing_at is not null or r.kintone_record_id is null or r.management_no is null then raise exception 'registered and idle request required'; end if;
 if r.inventory_parent_request_id is not null and not exists(select 1 from public.inventory_extensions where child_request_id=r.id and state='complete') then raise exception 'previous extension incomplete'; end if;
 old_end := (r.parsed_data->>'利用最終日')::date;
 if old_end is null or p_usage_end is null or p_pickup_date is null or p_billing_month is null or p_usage_end<=old_end or p_pickup_date<p_usage_end or p_usage_end<date '2000-01-01' or p_pickup_date>date '2100-12-31' or p_billing_month not between 1 and 12 then raise exception 'invalid extension dates or billing month'; end if;
 d := r.parsed_data - array['配送日付','配送住所','配送郵便番号','当日受領者氏名','配送連絡先','集荷住所','集荷郵便番号','当日引渡者氏名','集荷連絡先','内）配送料'];
 d := d || jsonb_build_object('利用開始日',(old_end+1)::text,'利用最終日',p_usage_end::text,'集荷日付',p_pickup_date::text,'◯月分として請求',p_billing_year::text||'年'||p_billing_month::text||'月分');
 select string_agg(key||': '||value,E'\n' order by key) into raw from jsonb_each_text(d);
 perform set_config('app.inventory_review_not_required','1',true);
 insert into public.requests(id,form_type_id,form_type_version,raw_text,parsed_data,status,applicant_name,applicant_phone,applicant_email,company_staff_name_input,approved_staff_name,is_structured,customer_requests,approved_by,approved_at,inventory_parent_request_id)
 values(p_id,r.form_type_id,r.form_type_version,raw,d,'approved',r.applicant_name,r.applicant_phone,r.applicant_email,r.company_staff_name_input,r.approved_staff_name,true,r.customer_requests,p_actor,now(),r.id);
 perform set_config('app.inventory_review_not_required','0',true);

 insert into public.inventory_extensions(id,parent_request_id,child_request_id,usage_end,pickup_date,billing_month,created_by) values(p_id,r.id,p_id,p_usage_end,p_pickup_date,p_billing_month,p_actor);
 insert into public.request_histories(request_id,action,actor,detail) values(p_id,'submitted',p_actor::text,jsonb_build_object('kind','extension','parent_request_id',r.id)),(p_id,'approved',p_actor::text,jsonb_build_object('kind','extension','parent_management_no',r.management_no));
 return p_id;
end;
$function$;
revoke all on function public.create_inventory_extension_ym(uuid,uuid,date,date,integer,uuid,integer) from public,anon,authenticated;
grant execute on function public.create_inventory_extension_ym(uuid,uuid,date,date,integer,uuid,integer) to service_role;
