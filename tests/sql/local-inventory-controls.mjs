// In-memory database. These tests make no outbound requests.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const { PGlite } = await import(process.env.PGLITE_MODULE || "@electric-sql/pglite");
const db = new PGlite();
const uid = "11111111-1111-4111-8111-111111111111";
const a = "22222222-2222-4222-8222-222222222222",
  b = "33333333-3333-4333-8333-333333333333";
const product = "44444444-4444-4444-8444-444444444444",
  category = "custom_" + "a".repeat(32);
const exec = (sql) => db.exec(sql);
const one = async (sql) => (await db.query(sql)).rows[0];
const load = (id = a) =>
  one(
    `select b.*,j.status as job,j.synced_revision from inventory_local_bookings b left join inventory_local_shipping_jobs j on j.booking_id=b.id where b.id='${id}'`,
  );
const version = async () => Number((await one("select version from inventory_change_clock")).version);
const save = async (action, changes, v) =>
  db.query("select apply_local_inventory_actions($1,$2,$3,$4,$5)", [
    v ?? (await version()),
    category,
    action,
    JSON.stringify(changes),
    "a".repeat(64),
  ]);
const move = (id, number, revision = 1, slot = 0) => ({
  id,
  revision,
  units: [{ slot, number, item_id: product }],
});
try {
  await exec(`
create role anon;create role authenticated;create role service_role bypassrls;
create schema auth;
create function auth.uid() returns uuid language sql as $$ select '${uid}'::uuid $$;
create table admin_users (id uuid,auth_user_id uuid,status text,role text);
create table admin_user_categories(admin_user_id uuid,category text);
create table inventory_change_clock (id int primary key,version bigint);
create table inventory_local_applications(id uuid primary key,category text,status text,item_id uuid,reviewed_at timestamptz);
create table inventory_local_bookings(id uuid primary key,item_id uuid,source_application_id uuid,booking_status text,store_name text,external_staff_name text,staff_id uuid,details jsonb,created_at timestamptz,cancelled_at timestamptz,quantity int,equipment_lines jsonb,unit_numbers int[],delivery_date date,pickup_date date,start_date date,end_date date,revision int,note text,delivery_fee int,rental_amount int);
create table inventory_local_shipping_jobs(booking_id uuid primary key,management_no text,status text default 'queued',synced_revision int,error text,updated_at timestamptz);
create table inventory_business_settings(category text,shipping_enabled boolean);
create table item_name_master(id uuid primary key,category text);
insert into admin_users values('${uid}','${uid}','active','admin');
insert into inventory_change_clock values(1,21);
insert into inventory_business_settings values('${category}',true);
insert into item_name_master values('${product}','${category}');
insert into inventory_local_bookings(id,item_id,booking_status,store_name,quantity,equipment_lines,unit_numbers,revision,delivery_fee,rental_amount)
 values('${a}','${product}','registered','会場A',2,'[{"quantity":2,"numbers":[1,3],"item_id":"${product}"}]','{1,3}',1,2300,10000),
 ('${b}','${product}','registered','会場B',1,'[{"quantity":1,"numbers":[2],"item_id":"${product}"}]','{2}',1,1100,12000);
insert into inventory_local_shipping_jobs(booking_id,management_no,status,synced_revision) values('${a}','120','succeeded',1),('${b}','121','failed',0);
create function bump_revision() returns trigger language plpgsql security definer set search_path='' as $$ begin new.revision=old.revision+1;update public.inventory_change_clock set version=version+1;return new;end;$$;
create trigger revision before update on inventory_local_bookings for each row execute function bump_revision();
grant usage on schema auth to authenticated;
grant select on inventory_local_bookings,item_name_master,inventory_change_clock,inventory_local_shipping_jobs to authenticated;
grant update on inventory_local_bookings,item_name_master to authenticated;
`);
  await exec(
    readFileSync(
      new URL("../../supabase/migrations/20261216074231_local_inventory_controls.sql", import.meta.url),
      "utf8",
    ),
  );
  await exec(
    "create trigger local_shipping_enqueue after insert or update on inventory_local_bookings for each row execute function inventory_queue_local_shipping();set role authenticated",
  );
  await assert.rejects(save("hide", [{ id: a, revision: 1, slot: 0 }]), /active admin required/);
  await exec(
    `reset role;insert into admin_user_categories values('${uid}','${category}');set role authenticated`,
  );
  await assert.rejects(save("reassign", [move(a, 2), move(b, 1, 9)]), /no rows/);
  assert.deepEqual((await load()).unit_numbers, [1, 3]);
  await assert.rejects(save("reassign", [move(a, 3)]), /duplicate_unit/);
  await save("reassign", [move(a, 2), move(b, 1)]);
  const after = await load();
  assert.deepEqual(after.unit_numbers, [2, 3]);
  assert.deepEqual(after.equipment_lines[0].numbers, [2, 3]);
  assert.deepEqual((await load(b)).unit_numbers, [1]);
  assert.equal(after.synced_revision, 2);
  assert.equal(after.job, "succeeded");
  assert.equal((await load(b)).job, "failed");
  assert.equal(after.rental_amount, 10000);
  assert.equal(after.delivery_fee, 2300);
  assert.equal(after.store_name, "会場A");
  await assert.rejects(save("extension", [{ id: a, possible: true, revision: 2 }], 21), /inventory_stale/);
  await save("extension", [{ id: a, possible: true, revision: 2 }]);
  assert.equal((await load()).extension_possible, true);
  await save("hide", [{ id: a, revision: 3, slot: 1 }]);
  const hidden = await load();
  assert.deepEqual(hidden.hidden_slots, [1]);
  assert.equal(hidden.cancelled_at, null);
  assert.equal(hidden.job, "succeeded");
  await save("restore", [{ ...move(a, 4, 4, 1), slot: 1 }]);
  const restored = await load();
  assert.deepEqual(restored.hidden_slots, []);
  assert.deepEqual(restored.unit_numbers, [2, 4]);
  assert.equal(restored.job, "succeeded");
  await exec(`update inventory_local_bookings set pickup_date='2027-01-05' where id='${a}'`);
  assert.equal((await load()).job, "queued");
  await exec("reset role;set role anon");
  await assert.rejects(save("reassign", [move(a, 2)], 21), /permission denied/);
  console.log(
    "PASS – local unit swaps, atomic rollback, authorization, revision, stock-only changes and shipping queue",
  );
} finally {
  await db.close();
}
