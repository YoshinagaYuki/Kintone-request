// Isolated PostgreSQL test of the calendar projection, grants and invoker RLS.
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
const { PGlite } = await import(process.env.PGLITE_MODULE || "@electric-sql/pglite");
const db = new PGlite();
const root = "supabase/migrations/";
const migration = (await readdir(root)).find((f) => f.endsWith("_inventory_calendar_context.sql"));
const rows = async (sql) => (await db.query(sql)).rows;
try {
  await db.exec(`
    create role authenticated;
    create role service_role bypassrls;
    create role anon;
    create schema auth;
    create function auth.uid() returns text language sql stable as
      $$ select current_setting('app.user_id', true) $$;
    grant usage on schema auth to authenticated, service_role;
    create table admin_users (auth_user_id text, status text);
    create table inventory_stock (item_id int, total_count int, reserve_count int);
    create table inventory_stock_schedule (like inventory_stock, effective_date date);
    create table staff_members (id int, name text, is_active boolean, sort_order int);
    create table inventory_hold_deadlines(case_key text, category text, source_keys text[], deadline_date date, review_state text, revision int, updated_at timestamptz);
    create table inventory_extensions(parent_request_id int, child_request_id int, state text);
    create table inventory_change_jobs(id int, request_id int, status text, error text, created_at timestamptz, private_data text);
    create table inventory_copy_requests(id int, child_request_id int, parent_key text, state text, slots jsonb, created_at timestamptz);
    create table inventory_confirmation_sources(source_key text, request_id int);
    create table inventory_extension_flags(business text, management_no text, possible boolean);
    create table monthly_billing_groups(id int, root_request_id int);
    create table monthly_billing_members(request_id int, position int, group_id int);
    grant select on all tables in schema public to authenticated, service_role;
    insert into admin_users values ('working','active'),('inactive','inactive');
    insert into inventory_stock values (1,4,1),(2,9,2);
    alter table inventory_stock enable row level security;
    create policy stock_scope on inventory_stock for select to authenticated using (item_id=1);
    insert into inventory_stock_schedule select 1, i, 1, date '2026-01-01' + i from generate_series(1,1010) i;
    insert into staff_members values (2,'A',true,1),(3,'B',false,2),(1,'C',true,1);
    insert into inventory_change_jobs(id,status,private_data) values (1,'failed','secret'),(2,'succeeded','secret');
    insert into inventory_copy_requests(id,state,slots) values (1,'complete','[]'),(2,'cancelled','[]');
    insert into inventory_extension_flags values ('a','12',true),('b','12',false);
    insert into monthly_billing_groups values (5,13);
    insert into monthly_billing_members values (10,1,5);
  `);
  await db.exec(await readFile(root + migration, "utf8"));
  const sql = "select * from public.inventory_calendar_context";
  await db.exec("set role anon");
  await assert.rejects(rows(sql), /permission denied/);
  await db.exec("reset role; set role authenticated");
  for (const account of ["unknown", "inactive"]) {
    await db.exec("select set_config('app.user_id','" + account + "',false)");
    assert.deepEqual(await rows(sql), []);
  }
  await db.exec("select set_config('app.user_id','working',false)");
  const [result] = await rows(sql);
  assert.deepEqual(
    result.stocks.map((s) => s.item_id),
    [1],
  );
  assert.equal(result.plans.length, 1010);
  assert.equal(result.plans[1009].total_count, 1010);
  assert.deepEqual(
    result.staff.map((s) => s.id),
    [1, 2],
  );
  assert.deepEqual(
    result.jobs.map((j) => j.id),
    [1],
  );
  assert.ok(!("private_data" in result.jobs[0]));
  assert.deepEqual(
    result.copies.map((c) => c.id),
    [1],
  );
  assert.deepEqual(
    result.extension_flags.map((e) => e.business),
    ["a"],
  );
  assert.deepEqual(result.deadlines, []);
  assert.deepEqual(result.monthly_members, [{ request_id: 10, position: 1, root_request_id: 13 }]);
  await db.exec("reset role; set role service_role");
  assert.equal((await rows(sql))[0].stocks.length, 2);
  console.log("Calendar reads passed (RLS, active admins, server, projection, 1010 rows).");
} finally {
  await db.close();
}
