// Run locally with PGLITE_MODULE pointing to a disposable PGlite installation.
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
const { PGlite } = await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const db = new PGlite();
const root = 'supabase/migrations/';
const files = await readdir(root);
const sql = async name => readFile(root + files.find(f => f.endsWith('_' + name + '.sql')), 'utf8');
async function definition(migration, name) {
  const src = await sql(migration);
  const start = src.search(new RegExp('create (or replace )?function public[.]' + name + '[(]', 'i'));
  const end = src.indexOf('$$;', src.indexOf('$$', start) + 2);
  assert.ok(start >= 0 && end > start, name);
  return src.slice(start, end + 3);
}
try {
  await db.exec(`
    create table admin_users (id uuid, auth_user_id uuid, status text, display_name text, email text);
    create table form_types (id uuid, kintone_app_id int);
    create table admin_user_businesses (admin_user_id uuid, form_type_id uuid);
    create table item_name_master (id uuid, category text, is_active boolean, inventory_role text);
    create table requests (id uuid, form_type_id uuid, management_no text, kintone_record_id text,
      status text, parsed_data jsonb, raw_text text, approved_contents jsonb, approved_staff_name text,
      approved_staff_external boolean, updated_at timestamptz, processing_at timestamptz, processing_token uuid, deleted_at timestamptz);
    create table inventory_copy_requests (id uuid, child_request_id uuid, state text, source_snapshot jsonb, progress jsonb);
    create table inventory_change_clock (id int, version bigint);
    create table inventory_change_jobs (id uuid primary key, input_hash text, request_id uuid, created_by uuid, status text, updates jsonb, request_after jsonb);
    create table inventory_booking_edits (booking_key text primary key, patch jsonb, deleted boolean, updated_by uuid, updated_at timestamptz);
    create table inventory_unit_assignments (group_key text, item_id uuid, unit_number int, updated_by uuid, updated_at timestamptz, primary key(group_key, item_id));
    create table inventory_audit_logs (table_name text, record_id text, actor_id uuid, action text, before_data jsonb, after_data jsonb);
    create table request_histories (request_id uuid, action text, actor text, detail jsonb);
    insert into inventory_change_clock values (1, 8);
  `);
  // Replay the two business types, the registered-copy trigger and the review exemption.
  await db.exec((await definition('inventory_edit_bundles', 'save_inventory_bundle'))
    .replace('kintone_app_id=10', 'kintone_app_id in(10,49)'));
  await db.exec(await definition('inventory_manual_operations', 'inventory_assert_conflicts'));
  await db.exec((await definition('inventory_manual_operations', 'save_inventory_operation'))
    .replace("category='allmight'", "(category='allmight' or (category='tezukuru' and inventory_role='rental_kit'))"));
  await db.exec(await sql('inventory_bundle_review_exempt'));
  await db.exec(await definition('registered_copy_edit', 'protect_inventory_copy_request'));
  await db.exec('create trigger protect_copy before update on requests for each row execute function protect_inventory_copy_request()');
  await db.exec(`
    insert into admin_users values(gen_random_uuid(),gen_random_uuid(),'active','Admin','admin@example.org');
    insert into form_types values(gen_random_uuid(),10),(gen_random_uuid(),49);
    insert into admin_user_businesses select a.id,f.id from admin_users a cross join form_types f;
    insert into item_name_master values(gen_random_uuid(),'allmight',true,null),(gen_random_uuid(),'tezukuru',true,'rental_kit');
    insert into requests(id,form_type_id,management_no,kintone_record_id,status,parsed_data,updated_at)
      select gen_random_uuid(),id,kintone_app_id::text,'77','registered',
      '{"利用開始日":"2027-01-04","利用最終日":"2027-01-31","_inventory_delivery_required":false,"機器代":100000}',now() from form_types;
    insert into inventory_copy_requests select id,id,'complete','{}','{"recordAttempted":true,"recordId":"77"}' from requests;
    create function simulate_save(app int, job uuid, expected int default 8) returns uuid language sql as $$
      select save_inventory_bundle(a.auth_user_id,job,'input',expected,'request:'||r.id||':0',r.id||':0',i.id,9,
        '{"staff":"Admin","from":"2027-01-04","to":"2027-02-01"}','[]','[]','[]',r.id,r.updated_at,
        r.parsed_data||'{"集荷日":"2027-02-01"}'::jsonb,'','{}','[]','[{"id":"77"}]')
      from admin_users a cross join requests r join form_types f on f.id=r.form_type_id
      join item_name_master i on i.category=case when app=10 then 'allmight' else 'tezukuru' end
      where f.kintone_app_id=app
    $$;
  `);
  const save = 'select simulate_save(10,gen_random_uuid())';
  const direct = `update requests set parsed_data='{}'`;
  const reject = (statement, message) => assert.rejects(db.exec(statement), message);
  await reject(save, /登録処理を開始したコピー申請/);
  await db.exec(await sql('inventory_completed_copy_bundle_edit'));
  await reject(direct, /登録処理を開始したコピー申請/);
  await reject('select simulate_save(10,gen_random_uuid(),7)', /inventory_stale/);
  for (const state of ['running','failed']) {
    await db.exec(`update inventory_copy_requests set state='${state}'`);
    await reject(save, /inventory_copy_in_progress/);
  }
  await db.exec("update inventory_copy_requests set state='complete',source_snapshot=jsonb_build_object('source_request_id',id)");
  await reject(save, /元の申請にはコピー先/);
  await db.exec("update inventory_copy_requests set source_snapshot='{}'; update admin_users set status='disabled'");
  await reject(save, /active administrator required/);
  await db.exec("update admin_users set status='active';delete from admin_user_businesses");
  await reject(save, /business administrator required/);
  await db.exec("insert into admin_user_businesses select a.id,f.id from admin_users a cross join form_types f");
  await db.exec(`
    begin;
    select simulate_save(10,'11111111-1111-4111-8111-111111111111');
    select simulate_save(10,'11111111-1111-4111-8111-111111111111');
    select simulate_save(49,gen_random_uuid());
  `);
  const result = await db.query(`select
    current_setting('app.registered_request_edit',true) as flag,
    (select count(*)::int from requests where parsed_data->>'集荷日'='2027-02-01' and parsed_data->>'機器代'='100000'
      and parsed_data->>'_inventory_delivery_required'='false' and kintone_record_id='77' and management_no in ('10','49')) as saved,
    (select count(*)::int from inventory_change_jobs where status='pending') as jobs,
    (select count(*)::int from request_histories where detail->>'source'='inventory') as histories,
    (select count(*)::int from inventory_unit_assignments where unit_number=9) as units`);
  assert.deepEqual(result.rows[0], {flag:'0',saved:2,jobs:2,histories:2,units:2});
  await db.exec('commit');
  await reject(direct, /登録処理を開始したコピー申請/);
  await reject('update requests set deleted_at=now()', /登録処理を開始したコピー申請/);
  console.log('PASS calendar copy save, same invoice, no delivery, two business types, retry, audit, guards');
} finally {
  await db.close();
}
