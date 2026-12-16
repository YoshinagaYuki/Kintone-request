// Isolated integration test with PGLITE_MODULE pointing to PGlite's dist/index.js.
// Never opens an external database or an SMTP connection.
const { PGlite } = await import(process.env.PGLITE_MODULE || "@electric-sql/pglite");
import assert from "node:assert/strict";
import fs from "node:fs";
const db = new PGlite();
try {
  await db.exec(`
create role anon;
create role authenticated;
create role service_role bypassrls;
create table requests(id uuid primary key, form_type_id uuid,dsp_handover_note text,management_no text, status text,updated_at timestamptz default now(),deleted_at timestamptz, parsed_data jsonb,approved_contents jsonb, allmight_delivery_arrangement text,allmight_pickup_arrangement text,allmight_delivery_time text,allmight_pickup_time text,allmight_arrangement_updated_at timestamptz,inventory_parent_request_id uuid);
create table inventory_confirmation_sources(request_id uuid,source_key text);
create table inventory_hold_links(request_id uuid,hold_id uuid);
create table inventory_holds(id uuid,quantity integer,item_id uuid,batch_id uuid,parent_booking_key text,cancelled_at timestamptz);
create table inventory_sheet_entries(source_key text,item_id uuid);
create table inventory_copy_requests(id uuid primary key,child_request_id uuid,slots jsonb,state text);
create table monthly_billing_members(request_id uuid,group_id uuid,position integer);
create table inventory_booking_edits(booking_key text,patch jsonb,deleted boolean);

create table form_types(id uuid primary key,kintone_app_id integer);
create table inventory_shipment_tracking(business text,management_no text,tracking jsonb);
create table inventory_case_cancellations(source_kind text,source_id uuid);
create table inventory_extensions(parent_request_id uuid,state text);
create table inventory_local_bookings(id uuid primary key,item_id uuid,start_date date,end_date date,hidden_slots int[] default '{}',transport jsonb default '{}',unit_numbers int[] default '{}',delivery_date date,pickup_date date,cancelled_at timestamptz,booking_status text,details jsonb,store_name text,quantity int,equipment_lines jsonb,updated_at timestamptz default now(),note text);
create table inventory_local_shipping_jobs(booking_id uuid,tracking jsonb,management_no text);
create table item_name_master(id uuid primary key,category text,name text);
create table inventory_business_settings(category text,public_slug text,shipping_enabled boolean);
grant select on all tables in schema public to service_role;
insert into form_types values ('00000000-0000-0000-0000-000000000001',10),('00000000-0000-0000-0000-000000000002',49),('00000000-0000-0000-0000-000000000003',8);
insert into requests (id,form_type_id,management_no, status,parsed_data) select ('00000000-0000-0000-0000-00000000000'||n)::uuid,('00000000-0000-0000-0000-00000000000'||least(3,n))::uuid,n::text,'registered','{"配送日付":"2026-12-20","集荷日付":"2026-12-24","機器商品①":"A","_internal_rental_fee":5,"メールアドレス":"private","to":"example@test.example"}'::jsonb from generate_series(1,3) as n;
insert into inventory_confirmation_sources select id,'hold:test:0' from requests where management_no='1';
insert into inventory_business_settings values ('custom1','ryogames',true);
insert into item_name_master values ('00000000-0000-0000-0000-000000000006','custom1','ぺったんお餅つき');
insert into inventory_local_bookings (id,item_id,pickup_date,quantity,details,note,store_name,booking_status) select id,id,'2026-12-19',3,'{"pickup_address":"福岡","company":"private","slip_to":"demo@example.com"}','private','店頭','registered' from item_name_master;
insert into inventory_local_shipping_jobs select id,null,'12' from inventory_local_bookings;
insert into inventory_holds(id,quantity,item_id,batch_id) select id,2,id,id from item_name_master;
insert into inventory_holds(id,quantity,item_id,batch_id,parent_booking_key)
select gen_random_uuid(),1,id,gen_random_uuid(),'hold:'||id||':0' from item_name_master;
insert into inventory_hold_links select r.id,i.id from requests r cross join item_name_master i where r.management_no='2';
`);
  await db.exec(fs.readFileSync("supabase/migrations/20261216064928_dsp_delivery_portal.sql", "utf8"));
  const query = async (sql, args = []) => (await db.query(sql, args)).rows;
  await db.exec("set role service_role");
  await db.exec("reset role");
  await db.exec(fs.readFileSync("supabase/migrations/20261216074239_dsp_local_units.sql", "utf8"));
  await db.exec("set role service_role");
  const rows = () => query("select * from dsp_shipments order by case_key");
  const cases = await rows();
  assert.equal(cases.length, 3);
  assert(!JSON.stringify(cases).includes("private"));
  assert(!JSON.stringify(cases).includes("fee"));
  assert.equal(
    cases[0].data.items.reduce((n, i) => n + i.quantity, 0),
    3,
  );
  assert.equal(cases[1].business, "allmight");
  assert.equal(cases[2].business, "tezukuru");
  assert.equal(
    (await query("select delivery_auto or pickup_auto as active from dsp_settings"))[0].active,
    false,
  );
  await db.exec(
    "insert into dsp_messages(booking_key,message,updated_by) values ('hold:test:0','確認',gen_random_uuid())",
  );
  assert.equal((await rows())[1].message, "確認");
  const targets = await query("select * from dsp_draft_targets");
  assert.equal(targets.length, 3);
  assert.equal(new Set(targets.map((t) => t.target_key)).size, 1);
  const submitNote = async (key, before, after) =>
    query("select dsp_set_message($1,$2,$3,gen_random_uuid())", [key, before, after]);
  await submitNote(targets[0].target_key, "", "引き継ぎ");
  assert.equal((await rows())[2].message, "引き継ぎ");
  await assert.rejects(submitNote(targets[0].target_key, "", "上書き"), /dsp_stale/);
  await submitNote(cases[2].case_key, "引き継ぎ", "");
  assert.equal((await rows())[2].message, "");
  await submitNote(cases[0].case_key, "", "記入");
  assert.equal((await rows())[0].message, "記入");
  await submitNote(cases[0].case_key, "記入", "");
  const save = async (s, d, p) =>
    (
      await query("select dsp_save_tracking(access_id,version,$1,$2,$3,$4,$5) as saved from dsp_settings", [
        s.case_key,
        s.source_stamp,
        s.revision,
        d ? JSON.stringify({ carrier: "西濃", number: d }) : null,
        p ? JSON.stringify({ carrier: "佐川", number: p }) : null,
      ])
    )[0].saved;
  const cfg = (await query("select access_id,version from dsp_settings"))[0];
  await db.exec("update dsp_settings set enabled=false");
  await assert.rejects(save(cases[0], null, "0123456789"), /dsp_stale/);
  await db.exec("update dsp_settings set enabled=true,access_id=gen_random_uuid(),version=version+1");
  await assert.rejects(
    query("select dsp_save_tracking($1,version,$2,$3,$4,null,'{}') from dsp_settings", [
      cfg.access_id,
      cases[0].case_key,
      cases[0].source_stamp,
      0,
    ]),
    /dsp_stale/,
  );
  await assert.rejects(
    query("select dsp_save_tracking(access_id,$1,$2,$3,$4,null,'{}') from dsp_settings", [
      cfg.version,
      cases[0].case_key,
      cases[0].source_stamp,
      0,
    ]),
    /dsp_stale/,
  );
  const first = await save(cases[0], null, "0123456789");
  assert.deepEqual(first.claims, {});
  await assert.rejects(save(cases[0], null, "01111111"), /dsp_stale/);
  await db.exec("update dsp_settings set pickup_auto=true,delivery_auto=true,version=version+1");
  const pickup = await save(cases[2], null, "00123456789");
  assert.ok(pickup.claims.pickup && !pickup.claims.delivery);
  const delivery = await save((await rows())[2], "0572134567", null);
  assert.ok(delivery.claims.delivery && !delivery.claims.pickup);
  const both = await save((await rows())[1], "0123456789", "0123456789");
  assert.ok(both.claims.delivery && both.claims.pickup);
  assert.equal((await rows())[2].pickup.number, "00123456789");
  assert.deepEqual((await save((await rows())[2], null, "00-123456789")).claims, {});
  await save((await rows())[2], null, "9876543210");
  assert.deepEqual((await save((await rows())[2], null, "00123456789")).claims, {});
  // A restored number captured while auto mail was off must remain silent.
  await save((await rows())[0], null, "6789000");
  assert.deepEqual((await save((await rows())[0], null, "0123456789")).claims, {});
  // A later transfer takes only the selected unit out of the parent pickup.
  const beforeTransfer = (await rows())[1];
  await db.exec(`
 reset role;
 insert into inventory_copy_requests(id,child_request_id,slots,state)
  select gen_random_uuid(),id,'[{"source_key":"request:00000000-0000-0000-0000-000000000001:0","delivery_required":false},{"added":true}]','complete'
  from requests where management_no='2';
 set role service_role;
`);
  assert.equal((await rows())[1].data._dsp_handoffs.length, 1);
  await assert.rejects(save(beforeTransfer, "57433", null), /dsp_stale/);
  await db.exec(`
    reset role;
    update inventory_local_bookings set end_date='2026-12-18',unit_numbers='{1,2,3}',equipment_lines='[]',hidden_slots='{2}';
    insert into inventory_local_bookings (id,item_id,start_date,delivery_date,pickup_date,quantity,equipment_lines,transport,store_name,booking_status)
      select '00000000-0000-0000-0000-000000000008',id,'2026-12-19','2026-12-18','2027-01-10',2,
      jsonb_build_array(jsonb_build_object('item_id',id,'quantity',2,'numbers',jsonb_build_array(1,4))),
      jsonb_build_object('_hold_note','private','_copy',jsonb_build_object('parent',id,'slots',jsonb_build_array(
        jsonb_build_object('source',0,'item',id,'delivery',false),
        jsonb_build_object('source',null,'item',id,'delivery',true)
      ))),'店頭','registered' from item_name_master;
    insert into inventory_local_shipping_jobs values ('00000000-0000-0000-0000-000000000008',null,'13');
    set role service_role;
  `);
  const extended = await rows();
  assert.equal(extended[0].data._dsp_slots[0].pickup, false);
  assert.equal(extended[0].data._dsp_slots[1].pickup, true);
  assert.equal(extended[0].data._dsp_slots[2].removed, true);
  assert.equal(extended[1].data._dsp_slots[0].delivery, false);
  assert.equal(extended[1].data._dsp_slots[1].delivery, true);
  assert(!JSON.stringify(extended).includes("private"));
  await db.exec(
    "reset role;update inventory_local_bookings set cancelled_at=now() where start_date='2026-12-19';set role service_role",
  );
  assert.equal((await rows())[0].data._dsp_slots[0].pickup, true);
  await db.exec(
    "reset role;insert into inventory_case_cancellations select 'request',id from requests where management_no='1';update inventory_local_bookings set cancelled_at=now();update requests set status='pending' where management_no='2';set role service_role;",
  );
  assert.equal((await rows()).length, 0);
  await assert.rejects(save(cases[0], null, "1112"), /dsp_stale/);
  for (const role of ["anon", "authenticated"]) {
    await db.exec("reset role;set role " + role);
    for (const name of [
      "dsp_draft_targets",
      "dsp_settings",
      "dsp_tracking",
      "dsp_messages",
      "dsp_mail_log",
      "dsp_request_messages",
      "dsp_shipments",
    ])
      await assert.rejects(query("select * from " + name), /permission denied/);
    await assert.rejects(
      query("select dsp_save_tracking(null,null,null,null,null,null,null)"),
      /permission denied/,
    );
  }
  console.log(
    "PASS – isolated Postgres: 3 brands, projections, privacy, handover, cancellation, concurrency, independent mail claims & role restrictions.",
  );
} catch (e) {
  console.error(e.message, e.detail, e.where, e.position, e.stack?.slice(0, 350));
  process.exitCode = 1;
} finally {
  await db.close();
}
