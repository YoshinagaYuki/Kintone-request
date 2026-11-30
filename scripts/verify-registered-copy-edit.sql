-- Execute only in a transaction that ends in ROLLBACK. Never calls kintone or sends mail.
create temporary table registered_copy_edit_verification(result text) on commit drop;
do $$
declare r public.requests; actor uuid; v bigint; job uuid:=gen_random_uuid(); parsed jsonb; slots jsonb; vals jsonb; updates jsonb; msg text;
begin
 select q.* into r from public.requests q join public.inventory_copy_requests c on c.id=q.id
 where q.status='registered' and q.kintone_record_id is not null and q.processing_at is null and q.deleted_at is null and c.state='complete'
 and not exists(select 1 from public.inventory_copy_requests c2 where c2.state<>'cancelled' and c2.source_snapshot->>'source_request_id'=q.id::text)
 order by q.created_at desc limit 1;
 if r.id is null then raise exception 'verification requires a completed registered copy';end if;
 select u.auth_user_id into actor from public.admin_users u join public.admin_user_businesses b on b.admin_user_id=u.id where u.status='active' and b.form_type_id=r.form_type_id limit 1;
 parsed:=r.parsed_data||jsonb_build_object('_registered_edit_verification','rollback-only');
 select jsonb_agg(jsonb_build_object('key','request:'||r.id||':'||(n-1),'group',s->>'group_key','item',s->>'item_id','number',s->'unit_number','screen',coalesce(s->'screen_quantity','0'),'from',coalesce(r.parsed_data->>'利用開始日','2026-11-30'),'to',coalesce(r.parsed_data->>'利用最終日','2026-12-28')))into slots from public.inventory_copy_requests c cross join lateral jsonb_array_elements(c.slots)with ordinality x(s,n)where c.id=r.id;
 vals:=jsonb_build_object('applicant_name',r.applicant_name,'applicant_phone',r.applicant_phone,'applicant_email',r.applicant_email,'company_staff_name_input',r.company_staff_name_input,'customer_requests',r.customer_requests,'is_structured',r.is_structured);
 updates:=jsonb_build_array(jsonb_build_object('app',10,'id',r.kintone_record_id,'before','{}'::jsonb,'after','{}'::jsonb));
 -- Ordinary direct writes remain blocked.
 begin update public.requests set parsed_data=parsed where id=r.id;raise exception 'unguarded direct write unexpectedly allowed';exception when others then if sqlerrm not like '登録処理を開始したコピー申請%'then raise;end if;end;
 -- Even the audited flag cannot unlock a still-running copy.
 begin
  update public.inventory_copy_requests set state='running' where id=r.id;
  perform set_config('app.registered_request_edit','1',true);
  update public.requests set parsed_data=parsed where id=r.id;
  raise exception 'running copy unexpectedly editable';
 exception when others then if sqlerrm not like '登録処理を開始したコピー申請%'then raise;end if;end;
 -- Actual audited RPC succeeds, queues the same invoice and records history atomically.
 select version into v from public.inventory_change_clock where id=1;
 perform public.save_registered_request_edit(actor,job,'rollback-verification',v,r.id,r.updated_at,parsed,r.raw_text,vals,slots,'[]','[]',updates);
 if not exists(select 1 from public.requests q where q.id=r.id and q.status='registered' and q.management_no is not distinct from r.management_no and q.kintone_record_id=r.kintone_record_id and q.parsed_data=parsed and q.processing_token=job and q.parsed_data->>'利用開始日' is not distinct from r.parsed_data->>'利用開始日' and q.parsed_data->>'利用最終日' is not distinct from r.parsed_data->>'利用最終日')then raise exception 'invoice identity or dates changed';end if;
 if not exists(select 1 from public.inventory_change_jobs where id=job and request_id=r.id and status='pending')then raise exception 'missing same-invoice sync job';end if;
 if not exists(select 1 from public.request_histories where request_id=r.id and detail->>'operation_id'=job::text and detail->>'source'='registered_request_edit')then raise exception 'missing edit history';end if;
 if current_setting('app.registered_request_edit',true)='1'then raise exception 'edit flag was not reset';end if;
 -- Retry returns the same job instead of duplicating a save.
 perform public.save_registered_request_edit(actor,job,'rollback-verification',v,r.id,r.updated_at,parsed,r.raw_text,vals,slots,'[]','[]',updates);
 if (select count(*)from public.request_histories where request_id=r.id and detail->>'operation_id'=job::text)<>1 then raise exception 'duplicate history';end if;
 -- Completed copies are still protected against direct writes and deletion after RPC.
 begin update public.requests set parsed_data=parsed||'{"extra":true}'::jsonb where id=r.id;raise exception 'flag leaked';exception when others then if sqlerrm not like '登録処理を開始したコピー申請%'then raise;end if;end;
 begin perform set_config('app.registered_request_edit','1',true);update public.requests set deleted_at=now()where id=r.id;raise exception 'copy deletion unexpectedly allowed';exception when others then if sqlerrm not like '登録処理を開始したコピー申請%'then raise;end if;end;
 insert into registered_copy_edit_verification values('passed: audited save, same invoice/dates, sync job, history, idempotent retry; direct writes, running copies and deletion remain protected');
end;$$;
select * from registered_copy_edit_verification;
