// PGlite only. Never connects to the application database.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { PGlite } = await import(process.env.PGLITE_MODULE || "@electric-sql/pglite");
const db = new PGlite();
const native = "00000000-0000-0000-0000-000000000001",
  staff = "00000000-0000-0000-0000-000000000002",
  pending = "00000000-0000-0000-0000-000000000003",
  registered = "00000000-0000-0000-0000-000000000004",
  brand = "00000000-0000-0000-0000-000000000005";
const exec = (sql) => db.exec(sql);
const rows = async (sql) => (await db.query(sql)).rows;
const archive = (locals, ids = "", restore = false, master = false) =>
  exec(`select archive_rental_requests('{${ids}}','{${locals}}','${staff}',${master},${restore})`);
try {
  await exec(`
 create role anon;
 create role authenticated;
 create role service_role bypassrls;
 create schema auth;
 create function auth.uid() returns uuid language sql as $$ select '${staff}'::uuid $$;
 create function auth.role() returns text language sql as $$ select current_user::text $$;
 create table admin_users (id uuid,auth_user_id uuid,status text,role text,email text);
 create table admin_user_categories(admin_user_id uuid,category text);
 create table admin_user_businesses(admin_user_id uuid,form_type_id uuid);
 create table requests(id uuid primary key,form_type_id uuid,status text,staff_review_state text,management_no text,created_at timestamptz,applicant_name text,applicant_email text,parsed_data jsonb,approved_staff_name text,company_staff_name_input text,raw_text text,deleted_at timestamptz,deleted_by uuid);
 create table form_types(id uuid, kintone_app_id int,slug text,name text);
 create table item_categories(code text primary key,name text);
 create table inventory_business_settings(category text,public_slug text);
 create table inventory_local_applications(id uuid primary key,category text,status text,payload jsonb,created_at timestamptz);
 create table inventory_local_bookings(id uuid primary key,item_id uuid,source_application_id uuid,booking_status text,store_name text,external_staff_name text,staff_id uuid,details jsonb,created_at timestamptz,cancelled_at timestamptz);
 create table inventory_local_shipping_jobs(booking_id uuid,management_no text);
 create table item_name_master(id uuid,category text);
 create table staff_members(id uuid,name text);
 create function soft_delete_requests_bulk(ids uuid[],allowed uuid[],actor text,deleted uuid,editor text)
 returns jsonb language plpgsql as $$begin
 update public.requests set deleted_at=now() where id=any(ids) and form_type_id=any(allowed) and deleted_at is null;
 if not found then raise exception 'missing';end if;
 return '{"ok":true}'::jsonb;end;$$;
 create function save_local_shared_booking(jsonb,int,bigint) returns void language plpgsql as $$begin update public.inventory_local_applications set status='approved' where id=($1->>'id')::uuid;end;$$;
 insert into admin_users values ('${staff}','${staff}','active','admin','test@example.org');
 insert into admin_user_businesses values ('${staff}','${brand}');
 insert into form_types values ('${brand}',10,null,'オールマイト'),('${native}',49,null,'てずくーる');
 insert into requests (id,form_type_id,status,parsed_data) values('${native}','${brand}','registered','{"イベントブース名":"模擬店舗"}'),('${brand}','${native}','pending','{}');
 insert into item_categories values ('custom','ЯyoGame''S');
 insert into inventory_business_settings values('custom','ryogames');
 insert into item_name_master values('${brand}','custom');
 insert into inventory_local_applications values ('${pending}','custom','pending','{"store_name":"仮店舗","details":{"applicant_name":"受付者"}}',now()), ('${registered}','custom','approved','{}',now());
 insert into inventory_local_bookings (id,item_id,source_application_id,booking_status,store_name) values ('${registered}','${brand}','${registered}','registered','店舗'),('${native}','${brand}',null,'hold','仮押さえ');
 insert into inventory_local_shipping_jobs values('${registered}','123');
 grant all on all tables in schema public to service_role;
 grant select on all tables in schema public to authenticated;
 grant update(status) on inventory_local_applications to authenticated;
 grant usage on schema auth to authenticated,service_role;
 `);
  await exec(
    readFileSync(
      new URL("../../supabase/migrations/20261216071628_rental_request_index.sql", import.meta.url),
      "utf8",
    ),
  );
  await exec(`
    create table dsp_shipments(case_key text,management_no text,business text,no_delivery boolean,no_pickup boolean,
      data jsonb,delivery jsonb,pickup jsonb,cached jsonb);
    create table inventory_shipment_tracking(business text,management_no text,source text);
    insert into dsp_shipments values('request:test','9','allmight',false,false,
      '{"配送住所":"非公開","機器商品①":"商品","to":"非公開"}',null,'{"number":"","url":"非公開"}',
      '{"found":true,"pickup":{"number":"123","url":"非公開"}}');
    insert into inventory_shipment_tracking values('allmight','9','rental');
    grant select on dsp_shipments,inventory_shipment_tracking to service_role;
    alter table requests add column approved_contents jsonb;
    alter table inventory_local_bookings add column start_date date, add column end_date date,
      add column equipment_lines jsonb, add column quantity int;
    alter table inventory_local_applications add column item_id uuid;
    alter table item_name_master add column name text;
    update item_name_master set name='レンタルA';
    update inventory_local_applications set item_id='${brand}',payload=payload||'{"start_date":"2027-01-01","end_date":"2027-01-02","quantity":3}';
    update inventory_local_bookings set start_date='2026-12-31',end_date='2027-01-01',
      equipment_lines='[{"item_id":"${brand}","quantity":2,"numbers":[5,6]}]';
    update requests set management_no='9', parsed_data=parsed_data||'{"機器商品①":"旧商品","配送住所":"非公開"}',
      approved_contents='{"機器商品①":"承認済み商品"}' where id='${native}';
  `);
  await exec(
    readFileSync(
      new URL("../../supabase/migrations/20261229010910_rental_request_board.sql", import.meta.url),
      "utf8",
    ),
  );
  const board = () =>
    rows(
      "select id,management_no,summary from rental_request_board order by board_priority,board_number desc nulls last,created_at desc,id",
    );
  const visible = () =>
    rows("select id,brand,status from rental_request_index where deleted_at is null order by id");
  await exec("set role authenticated");
  assert.deepEqual(
    (await visible()).map((r) => r.brand),
    ["allmight", "tezukuru", "ryogames", "ryogames"],
  );
  assert.equal(
    (await rows("select id from rental_request_index where search_text ilike '%仮店舗%'"))[0].id,
    "application-" + pending,
  );
  await assert.rejects(rows("select * from rental_request_dispatch"), /permission denied/);
  const initial = await board();
  assert.deepEqual(
    initial.map((r) => r.management_no),
    [null, null, "123", "9"],
  );
  assert.deepEqual(initial.find((r) => r.id === native).summary, { "機器商品①": "承認済み商品" });
  assert.deepEqual(initial.find((r) => r.id === "local-" + registered).summary, {
    start: "2026-12-31",
    end: "2027-01-01",
    items: [{ name: "レンタルA", quantity: 2 }],
  });
  assert.deepEqual(initial.find((r) => r.id === "application-" + pending).summary.items, [
    { name: "レンタルA", quantity: "3" },
  ]);
  // The oldest pending request is still on page one; numbers sort numerically across page two.
  await exec(`reset role;begin;
    insert into requests (id,form_type_id,status,management_no,created_at)
      select gen_random_uuid(),'${brand}','registered',n::text,now() from generate_series(1000,1100) n;
    insert into requests (id,form_type_id,status,management_no,created_at)
      values(gen_random_uuid(),'${brand}','approved','99999999999999999999',now()),
            (gen_random_uuid(),'${brand}','approved','not-issued',now());
    set role authenticated;`);
  const sorted = (await board()).map((r) => r.management_no);
  assert.deepEqual(sorted.slice(0, 4), [null, null, "99999999999999999999", "1100"]);
  assert.deepEqual(sorted.slice(99), ["1004", "1003", "1002", "1001", "1000", "123", "9", "not-issued"]);
  await exec("rollback;set role authenticated");
  await assert.rejects(archive("local-" + registered), /permission denied/);
  await exec("reset role;set role service_role");
  const dispatch = (await rows("select * from rental_request_dispatch"))[0];
  assert.equal(dispatch.rental_owned, true);
  assert.equal(dispatch.delivery, null);
  assert.equal(dispatch.pickup.number, "");
  assert.equal(dispatch.cached.pickup.number, "123");
  assert.equal(JSON.stringify(dispatch).includes("非公開"), false);
  await assert.rejects(archive("application-" + pending, native, false, true), /request_unavailable/);
  assert.equal((await visible()).length, 4);
  await exec(`insert into admin_user_categories values('${staff}','custom')`);
  await archive("application-" + pending + "," + "local-" + registered, native);
  assert.equal((await visible()).length, 1);
  assert.equal((await board()).length, 1);
  assert.equal((await rows("select * from inventory_local_shipping_jobs")).length, 1);
  await assert.rejects(
    exec(`update public.inventory_local_applications set status='approved' where id='${pending}'`),
    /application_archived/,
  );
  await archive("application-" + pending, "", true);
  await archive("local-" + registered, "", true);
  assert.equal((await visible()).length, 3);
  await assert.rejects(archive("application-" + pending, "", true), /request_changed/);
  await exec("reset role;set role authenticated");
  const approve = (version) =>
    exec(
      `select register_local_review('{"id":"${pending}","source_application_id":"${pending}","booking_status":"registered"}',1,${version})`,
    );
  await assert.rejects(approve(2), /review_changed/);
  await approve(1);
  await assert.rejects(approve(1), /review_changed/);
  await exec("reset role;update admin_users set status='disabled';set role authenticated");
  assert.equal((await visible()).length, 0);
  assert.equal((await board()).length, 0);
  await exec("reset role;set role anon");
  await assert.rejects(visible(), /permission denied/);
  await assert.rejects(board(), /permission denied/);
  console.log(
    "PASS – unified request list, per-brand authorization, atomic mixed archive, safe restore, review concurrency, RLS",
  );
} finally {
  await db.close();
}
