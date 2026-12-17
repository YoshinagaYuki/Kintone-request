-- Allow a calendar edit of a completed copy through the same audited boundary
-- as save_registered_request_edit. Leave the copy/source/cancellation trigger
-- in place. Never unlock drafts that have started writing to kintone.
do $migration$
declare
  body text;
  before_write constant text := 'perform set_config(''app.inventory_review_not_required'',''1'',true);';
  after_write constant text := 'perform set_config(''app.inventory_review_not_required'',''0'',true);';
begin
  select pg_get_functiondef(p.oid) into strict body
    from pg_proc p
    where p.pronamespace='public'::regnamespace and p.proname='save_inventory_bundle';
  if array_length(string_to_array(body, before_write), 1) <> 2
     or array_length(string_to_array(body, after_write), 1) <> 2
     or strpos(body, 'update public.requests set parsed_data=p_parsed') not between
          strpos(body, before_write) and strpos(body, after_write)
     or strpos(body, 'app.registered_request_edit') <> 0
     or strpos(body, 'insert into public.request_histories') = 0
  then raise exception 'Unexpected inventory bundle edit boundary'; end if;

  body := replace(body, before_write, $patch$
    -- The request is already locked, authorized and version-checked here.
    if exists (
      select 1 from public.inventory_copy_requests c where c.id=r.id and
        (c.state in ('running','complete') or coalesce((c.progress->>'recordAttempted')::boolean,false)
          or c.progress ? 'recordId')
    ) then
      if r.status is distinct from 'registered' or r.kintone_record_id is null
        or not exists (select 1 from public.inventory_copy_requests c
                       where c.id=r.id and c.child_request_id=r.id and c.state='complete')
      then raise exception 'inventory_copy_in_progress'; end if;
      perform set_config('app.registered_request_edit','1',true);
    end if;
    $patch$ || before_write);
  body := replace(body, after_write, after_write || $patch$
    perform set_config('app.registered_request_edit','0',true);
    $patch$);
  execute body;
end;
$migration$;
