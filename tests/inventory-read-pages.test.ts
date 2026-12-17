import test from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { readCalendarContext } from "../lib/inventory/calendar-context";
import { readInventoryRows } from "../lib/inventory/read-pages";
import { readInventorySnapshot } from "../lib/inventory/snapshot";

function clock(versions: (number | null)[]) {
  return {
    from(table: string) {
      assert.equal(table, "inventory_change_clock");
      return {
        select() {
          return this;
        },
        eq() {
          return this;
        },
        abortSignal(signal: AbortSignal) {
          assert.equal(signal.aborted, false);
          return this;
        },
        async single() {
          return { data: { version: versions.shift() }, error: null };
        },
      };
    },
  } as unknown as SupabaseClient;
}

test("a concurrent write discards the mixed snapshot and reads a fresh one", async () => {
  const attempts = new Set<AbortSignal>();
  const result = await readInventorySnapshot(clock([15, 16, 16, 16]), async (signal) => {
    assert.ok(!attempts.has(signal));
    attempts.add(signal);
    return attempts.size === 1 ? ["mixed"] : ["correct"];
  });
  assert.equal(attempts.size, 2);
  assert.deepEqual(result, { version: 16, value: ["correct"] });
});
test("continuous changes are bounded and a missing version never passes", async () => {
  let reads = 0;
  const read = async () => ++reads;
  await assert.rejects(readInventorySnapshot(clock([1, 2, 2, 3, 3, 4]), read), /他の更新/);
  assert.equal(reads, 3);
  await assert.rejects(readInventorySnapshot(clock([null]), read), /更新状況/);
  assert.equal(reads, 3);
});
test("a failed read cancels siblings without replay", async () => {
  const signals: AbortSignal[] = [];
  await assert.rejects(
    readInventorySnapshot(clock([0, 0]), async (signal) => {
      signals.push(signal);
      throw Error("test interruption");
    }),
    /test interruption/,
  );
  assert.equal(signals.length, 1);
  assert.equal(signals[0].aborted, true);
});

for (const count of [0, 999, 1000, 1001, 2000, 2532]) {
  test("stable inventory pages keep every row exactly once at " + count, async () => {
    const data = Array.from({ length: count }, (_, id) => ({ id }));
    let calls = 0;
    const result = await readInventoryRows<{ id: number }>(() => ({
      abortSignal() {
        return this;
      },
      range: async (start, end) => {
        assert.equal(start, calls++ * 1000);
        assert.equal(end, start + 999);
        return { data: data.slice(start, end + 1), error: null };
      },
    }));
    assert.equal(calls, Math.floor(count / 1000) + 1);
    assert.equal(result.error, null);
    assert.deepEqual(result.data, data);
  });
}
test("a missing page discards the entire set before any stock calculation", async () => {
  for (const error of [null, new Error("timeout")]) {
    const result = await readInventoryRows<number>(() => ({
      abortSignal() {
        return this;
      },
      range: async (start) =>
        start ? { data: null, error } : { data: Array.from({ length: 1000 }, (_, i) => i), error: null },
    }));
    assert.deepEqual(result, { data: null, error: true });
  }
});
test("stock and schedule are read together and a partial snapshot fails closed", async () => {
  for (const data of [null, { stocks: [] }, { stocks: [], plans: null }, { stocks: [], plans: [] }]) {
    const db = {
      from(name: string) {
        assert.equal(name, "inventory_calendar_context");
        return {
          select(keys: string) {
            assert.equal(keys, "stocks,plans");
            return {
              abortSignal() {
                return this;
              },
              single: async () => ({ data, error: null }),
            };
          },
        };
      },
    } as unknown as SupabaseClient;
    const result = await readCalendarContext(db, ["stocks", "plans"]);
    if (data?.plans) assert.deepEqual(result.data, data);
    else assert.deepEqual(result, { data: null, error: true });
  }
});
