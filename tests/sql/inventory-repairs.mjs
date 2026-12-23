import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
const { PGlite } = await import(process.env.PGLITE_MODULE || "@electric-sql/pglite");
const db = new PGlite();
const root = "supabase/migrations/";
const file = (await readdir(root)).find((f) => f.endsWith("_inventory_repairs.sql"));
const item = "'11111111-1111-4111-8111-111111111111'";
const actor = "'22222222-2222-4222-8222-222222222222'";
try {
  await db.exec(`
create role authenticated;create role anon;create role service_role bypassrls;
create schema auth;create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
create table admin_users(id uuid,auth_user_id uuid,status text);
create table admin_business_access(admin_user_id uuid,kintone_app_id int);
create table admin_category_access(admin_user_id uuid,category text);
create table item_name_master(id uuid primary key,category text);
create table inventory_change_clock(id int, version bigint);
insert into inventory_change_clock values(1,1);
create function inventory_touch_clock() returns trigger language plpgsql as $$begin update public.inventory_change_clock set version=version+1;return new;end$$;
insert into admin_users values(${actor},${actor},'active');
insert into item_name_master values(${item},'allmight');
create view inventory_calendar_context with (security_invoker=true) as select 1 as stock;
`);
  await db.exec(await readFile(root + file, "utf8"));
  const change = (await readdir(root)).find((f) => f.endsWith("_inventory_repair_reassignment.sql"));
  await db.exec(await readFile(root + change, "utf8"));
  const save = (v, id = "null", cancel = false, unit = 1) =>
    db.query(
      `select save_inventory_repair(${actor},${v},${item},${unit},'2027-01-04',null,'test',${id},${cancel}) as id`,
    );
  await assert.rejects(save(1), /access_denied/);
  await db.exec(`insert into admin_business_access values(${actor},10); set role authenticated`);
  await assert.rejects(save(1), /permission denied/);
  await db.exec("reset role;set role service_role");
  const id = (await save(1)).rows[0].id;
  await assert.rejects(save(1), /stale_inventory/);
  await assert.rejects(save(2), /repair_overlap/);
  await save(2, "'" + id + "'", false, 14);
  await db.exec("reset role");
  const view = async () => (await db.query("select * from inventory_calendar_context")).rows[0];
  assert.equal((await view()).repairs[0].id, id);
  assert.equal((await view()).repairs[0].unit_number, 14);
  const other = (await save(3)).rows[0].id;
  await assert.rejects(save(4, `'${id}'`), /repair_overlap/);
  await assert.rejects(save(4, `'${id}'`, true, 1), /stale_inventory/);
  await save(4, `'${id}'`, true, 14);
  assert.deepEqual(
    (await view()).repairs.map((r) => r.id),
    [other],
  );
  await save(5, `'${other}'`, true);
  assert.deepEqual(await view(), { stock: 1, repairs: [] });
  console.log("repair SQL OK");
} finally {
  await db.close();
}
