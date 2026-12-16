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
  await assert.rejects(archive("local-" + registered), /permission denied/);
  await exec("reset role;set role service_role");
  await assert.rejects(archive("application-" + pending, native, false, true), /request_unavailable/);
  assert.equal((await visible()).length, 4);
  await exec(`insert into admin_user_categories values('${staff}','custom')`);
  await archive("application-" + pending + "," + "local-" + registered, native);
  assert.equal((await visible()).length, 1);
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
  await exec("reset role;set role anon");
  await assert.rejects(visible(), /permission denied/);
  console.log(
    "PASS – unified request list, per-brand authorization, atomic mixed archive, safe restore, review concurrency, RLS",
  );
} finally {
  await db.close();
}
