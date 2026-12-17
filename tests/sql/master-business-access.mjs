// Local PostgreSQL regression test. No production credentials, writes, or external services.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
const { PGlite } = await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const db = new PGlite();
const root = 'supabase/migrations/';
const sql = async name => readFile(root + (await readdir(root)).find(f => f.endsWith('_' + name + '.sql')), 'utf8');
const category = 'custom_' + '1'.repeat(32);
const masters = ['y-yoshinaga', 'm-furuki', 'r.suzuki'];
const logins = [...masters, 'other', 'drift', 'inactive', 'invited'];
const auth = Object.fromEntries(logins.map(k => [k, randomUUID()]));
const ids = Object.fromEntries(logins.map(k => [k, randomUUID()]));
const businesses = ['allmight','tezukuru',category];
const holds = businesses.map(() => randomUUID());
const exec = async s => db.exec(s);
const query = async s => (await db.query(s)).rows;
try {
  await exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema rental_private; create schema auth;
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,deleted_at timestamptz);
    create table admin_users(id uuid primary key,auth_user_id uuid,role text,status text,email text);
    create table admin_user_audit_logs(target_user_id uuid,action text,metadata jsonb);
    create table admin_user_businesses(admin_user_id uuid,form_type_id uuid);
    create table admin_user_categories(admin_user_id uuid,category text);
    create table form_types(id uuid,kintone_app_id int);
    create table item_categories(code text);
    create table inventory_change_clock(id int,version bigint);
    create table inventory_holds(id uuid,item_id uuid,cancelled_at timestamptz,booking_status text,management_no text);
    create table inventory_local_bookings(id uuid,item_id uuid,cancelled_at timestamptz,booking_status text);
    create table inventory_local_shipping_jobs(booking_id uuid,management_no text,lease_until timestamptz);
    create table item_name_master(id uuid,category text);
    create table inventory_audit_logs(table_name text,record_id text,actor_id uuid,action text,before_data jsonb,after_data jsonb);
    ${(await sql('hold_deadlines')).split('alter table')[0].replace('begin;', '')}
    grant select on all tables in schema public to service_role;
    insert into form_types values(gen_random_uuid(),10),(gen_random_uuid(),49);
    insert into item_categories values ('allmight'),('tezukuru'),('${category}');
    insert into inventory_change_clock values(1,9);
  `);
  for (const name of logins) {
    const role = ['y-yoshinaga','m-furuki','drift','inactive'].includes(name) ? 'master' : 'admin';
    const status = name === 'inactive' ? 'disabled' : name === 'invited' ? 'invited' : 'active';
    const email = name + '@unity-corp.jp';
    await exec(`insert into auth.users values ('${auth[name]}','${email}',now(),null);
      insert into admin_users values ('${ids[name]}','${auth[name]}','${role}','${status}','${email}')`);
  }
  await exec(`
    insert into admin_user_businesses select '${ids.other}', id from form_types where kintone_app_id=10;
    insert into admin_user_businesses select '${ids.inactive}', id from form_types;
    insert into admin_user_categories values ('${ids['r.suzuki']}','${category}'), ('${ids.invited}','${category}');
  `);
  for (const [i,b] of businesses.entries()) {
    const h=holds[i];
    await exec(`insert into item_name_master values ('${h}','${b}');
      insert into ${i===2?'inventory_local_bookings':'inventory_holds'}(id,item_id,booking_status) values ('${h}','${h}','hold')`);
  }
  const membership = () => query(`select admin_user_id,form_type_id::text as business from admin_user_businesses
      union all select admin_user_id,category from admin_user_categories order by 1,2`);
  const before = await membership();
  const migration = await sql('rental_all_business_master_access');
  // This fixture implements the actual deadline RPC. Other RPCs use the same scope substitution.
  await exec(await sql('custom_hold_master_access'));
  await exec(migration.replace(/foreach routine in array array\[[\s\S]*?\] loop/, "foreach routine in array array['manage_inventory_hold_deadline'] loop"));
  assert.deepEqual(await membership(), before);
  assert.deepEqual(await query('select target_user_id from admin_user_audit_logs'), [{target_user_id:auth['r.suzuki']}]);
  const action = (who, i) => `select manage_inventory_hold_deadline('${auth[who]}',9,'case-${i}','${businesses[i]}',
          array['${i===2?'local':'hold'}:${holds[i]}:0'],'checking',null,'hold')`;
  for (const role of ['anon','authenticated']) {
    await exec('set role ' + role);
    for (const view of ['admin_business_access','admin_category_access']) {
      await assert.rejects(exec('select * from ' + view), /permission denied/);
    }
    await assert.rejects(exec(action('r.suzuki',0)), /permission denied/);
    await exec('reset role');
  }
  await exec('set role service_role');
  for (const who of logins) {
    const forms=await query(`select kintone_app_id as app from admin_business_access where admin_user_id='${ids[who]}' order by app`);
    const cats=await query(`select category from admin_category_access where admin_user_id='${ids[who]}'`);
    assert.deepEqual(forms.map(r=>r.app), masters.includes(who)?[10,49]:who==='other'?[10]:[],who);
    assert.deepEqual(cats.map(r=>r.category), masters.includes(who)?[category]:[],who);
    for (const i of [0,1,2]) {
      if (masters.includes(who) || (who==='other' && i===0)) await exec(action(who,i));
      else await assert.rejects(exec(action(who,i)), /business permission required|active administrator required/);
    }
  }
  await exec("reset role; insert into item_categories values ('custom_" + '2'.repeat(32) + "')");
  assert.deepEqual(await query('select count(*)::int n from admin_category_access'),[{n:6}]);
  for (const who of logins) {
    await exec(`select set_config('request.jwt.claim.sub','${auth[who]}',false)`);
    assert.equal((await query(`select rental_private.can_change_inventory('${category}') as ok`))[0].ok, masters.includes(who));
  }
  console.log('PASS master + partial grants, three calendars, new brand, unassigned, disabled, invite, role drift, notifications, audit and RLS');
} finally {
  await db.close();
}
