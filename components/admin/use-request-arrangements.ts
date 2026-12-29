"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Arrangements, RequestListRow } from "@/lib/request-board";

type Snapshot = { states: Record<string, Arrangements>; stale: boolean };
const unknown: Arrangements = { delivery: "unknown", pickup: "unknown" };

export function useRequestArrangements(rows: RequestListRow[]) {
  // A live refresh can replace the rows array without changing a single shipment.
  const keys = useMemo(
    () =>
      rows
        .filter((r) => r.status === "registered" && r.management_no)
        .map((r) => r.id + ":" + r.management_no)
        .join(","),
    [rows],
  );
  const [snapshot, setSnapshot] = useState<Snapshot & { keys: string }>({
    keys: "",
    states: {},
    stale: false,
  });
  const [refreshing, setRefreshing] = useState(false);
  const run = useRef<() => void>(() => {});
  useEffect(() => {
    if (!keys) return;
    const ids = keys.split(",").map((key) => key.split(":")[0]);
    let stopped = false,
      last = 0,
      controller: AbortController | undefined;
    function update(next?: Snapshot) {
      if (stopped) return;
      setSnapshot((prev) => {
        const states: Record<string, Arrangements> = {};
        const stale = next?.stale ?? true;
        let changed = prev.stale !== stale || prev.keys !== keys;
        for (const id of ids) {
          const current = prev.keys === keys ? prev.states[id] : undefined;
          const value = next ? (next.states[id] ?? unknown) : (current ?? unknown);
          // Preserve object identity so unchanged records do not rerender.
          if (current && current.delivery === value.delivery && current.pickup === value.pickup)
            states[id] = current;
          else {
            states[id] = value;
            changed = true;
          }
        }
        return changed ? { keys, states, stale } : prev;
      });
    }
    async function read(force = false) {
      if (stopped || controller || document.hidden || (!force && Date.now() - last < 10000)) return;
      if (!navigator.onLine) {
        update();
        return;
      }
      controller = new AbortController();
      const timeout = setTimeout(() => controller?.abort(), 15000);
      if (force) setRefreshing(true);
      try {
        const response = await fetch("/api/admin/requests/arrangements", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
          body: JSON.stringify({ ids, refresh: force }),
          signal: controller.signal,
        });
        if (!response.ok) throw Error();
        const next: Snapshot = await response.json();
        if (!next.states) throw Error();
        update(next);
      } catch {
        update();
      } finally {
        clearTimeout(timeout);
        controller = undefined;
        last = Date.now();
        if (!stopped) setRefreshing(false);
      }
    }
    run.current = () => void read(true);
    const resume = () => void read();
    const online = () => void read(true);
    const timer = window.setInterval(resume, 60000);
    window.addEventListener("focus", resume);
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", online);
    void read();
    return () => {
      stopped = true;
      run.current = () => {};
      controller?.abort();
      clearInterval(timer);
      window.removeEventListener("focus", resume);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", online);
    };
  }, [keys]);
  const refresh = useCallback(() => run.current(), []);
  const current = snapshot.keys === keys;
  return {
    states: current ? snapshot.states : {},
    stale: current && snapshot.stale,
    refresh,
    refreshing: refreshing || !current,
    enabled: !!keys,
  };
}
