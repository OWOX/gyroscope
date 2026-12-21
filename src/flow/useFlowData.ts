import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { describeError } from '../lib/errors';
import { runPool } from '../lib/pool';
import { readRows } from '../metrics/query';
import type { OwoxLike } from '../owox/sources';
import { foldFlow, type FlowData } from './fold';
import type { LinkRead, NodeRead, Row } from './types';

/**
 * `links[i]` is the read for step `i` and its parent; null for the critical class and when neither is stacked. `parents` defaults to a chain: each step to the next.
 * `error` is a step that cannot be read at all: nothing is sent and it shows as the flow's error.
 */
export interface FlowPlan { nodes: NodeRead[]; links: (LinkRead | null)[]; parents?: (number | null)[]; error?: string }
export interface FlowRead { data: FlowData | null; loading: boolean; error: string | null; progress: { done: number; total: number } | null; retry: () => void }

const POOL = 4;
const keyOf = (r: { martId: string; options: Record<string, unknown> }) => `${r.martId}\u0000${JSON.stringify(r.options)}`;

/** `version` bumps on Refresh: every read runs again. A null plan reads nothing. */
export function useFlowData(owox: OwoxLike, plan: FlowPlan | null, version: number): FlowRead {
  const rows = useRef(new Map<string, Row[]>());
  const failures = useRef(new Map<string, string>());
  const running = useRef(new Set<string>());
  const seen = useRef(version);
  const mounted = useRef(true);
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const [retries, setRetries] = useState(0);

  if (seen.current !== version) {
    seen.current = version;
    rows.current.clear();
    failures.current.clear();
    running.current.clear();
  }

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const reads = useMemo(() => (plan && !plan.error ? [...plan.nodes, ...plan.links.filter((l): l is LinkRead => l !== null)] : []), [plan]);

  useEffect(() => {
    const todo = new Map<string, { martId: string; options: Record<string, unknown> }>();
    for (const r of reads) {
      const k = keyOf(r);
      if (!rows.current.has(k) && !failures.current.has(k) && !running.current.has(k)) todo.set(k, r);
    }
    if (todo.size === 0) return;
    const gen = seen.current;
    for (const k of todo.keys()) running.current.add(k);
    void runPool([...todo].map(([k, r]) => async () => {
      try {
        const got = await readRows(owox, r.martId, r.options);
        if (seen.current === gen) rows.current.set(k, got);
      } catch (e) {
        if (seen.current === gen) failures.current.set(k, describeError(e));
      } finally {
        if (seen.current === gen) running.current.delete(k);
        if (mounted.current) bump();
      }
    }), POOL);
  }, [owox, reads, version, retries]);

  const retry = useCallback(() => {
    failures.current.clear();
    setRetries((n) => n + 1);
  }, []);

  const keys = [...new Set(reads.map(keyOf))];
  const done = keys.filter((k) => rows.current.has(k)).length;
  const failed = keys.find((k) => failures.current.has(k));
  const loading = keys.some((k) => !rows.current.has(k) && !failures.current.has(k));
  const ready = plan !== null && !plan.error && done === keys.length;
  const data = useMemo(
    () => (ready
      ? foldFlow(
        plan.nodes.map((read) => ({ read, rows: rows.current.get(keyOf(read))! })),
        plan.nodes.map((_, i) => { const read = plan.links[i]; return read ? { read, rows: rows.current.get(keyOf(read))! } : null; }),
        plan.parents ?? plan.nodes.map((_, i) => (i + 1 < plan.nodes.length ? i + 1 : null)),
      )
      : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [plan, ready],
  );
  return { data, loading, error: plan?.error ?? (failed ? failures.current.get(failed)! : null), progress: loading ? { done, total: keys.length } : null, retry };
}
