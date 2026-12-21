import type { Edge } from '../types';

/** Distinct Data Marts whose calculated fields reference each target. */
export function inboundCounts(edges: Edge[]): Map<string, number> {
  const from = new Map<string, Set<string>>();
  for (const e of edges) from.set(e.to, (from.get(e.to) ?? new Set()).add(e.from));
  return new Map([...from].map(([to, s]) => [to, s.size]));
}
