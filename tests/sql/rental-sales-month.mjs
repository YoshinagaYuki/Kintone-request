import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
const { PGlite } = await import(process.env.PGLITE_MODULE || "@electric-sql/pglite");
const db = new PGlite();
try {
  const root = "supabase/migrations/";
  const file = (await readdir(root)).find((f) => f.endsWith("_rental_sales_month.sql"));
  await db.exec(`create role anon;create role authenticated;create role service_role;
create table requests(id uuid,parsed_data jsonb,created_at timestamptz default now(),deleted_at timestamptz);
create table inventory_extensions(id uuid);
insert into requests(parsed_data,created_at) values ('{"◯月分として請求":"1月分"}','2026-12-01');`);
  await db.exec("begin;" + (await readFile(root + file, "utf8")) + "commit;");
  assert.equal((await db.query("select sales_month from requests")).rows[0].sales_month, "2027-01");
  for (const [label, date, expected] of [
    ["9月分", "2026-09-11", "2026-09"],
    ["10月分", "2026-09-18", "2026-10"],
    ["12月分", "2026-12-01", "2026-12"],
    ["2028年1月分", "2026-12-01", "2028-01"],
    ["2027年12月分", "2027-01-02", "2027-12"],
    ["13月分", "2026-12-01", null],
  ]) {
    const r = await db.query(
      "update requests set parsed_data=jsonb_build_object('◯月分として請求',$1::text), created_at=$2 returning sales_month",
      [label, date],
    );
    assert.equal(r.rows[0].sales_month, expected);
  }
  console.log("sales_month SQL OK");
} finally {
  await db.close();
}
