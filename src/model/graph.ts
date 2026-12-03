import type { Edge } from '../types';
import { parseRefs } from '../lib/refs';
import type { Blendable, MartDetail, SchemaField } from '../owox/sources';

export interface MartNode {
  id: string; title: string;
  contexts: { id: string; name: string }[];
  detail: MartDetail;
  blendable: Blendable;
}
export interface RefEdge extends Edge { refFields: string[]; fields: string[] }

/** Every primary key path, hidden ones too: a unique-count key is often hidden for reporting. */
export function primaryKeyPaths(fields: SchemaField[], prefix = ''): string[] {
  return fields.flatMap((f) => {
    const path = prefix ? `${prefix}.${f.name}` : f.name;
    return [...(f.isPrimaryKey ? [path] : []), ...primaryKeyPaths(f.fields ?? [], path)];
  });
}

export const hasPrimaryKey = (detail: MartDetail): boolean => primaryKeyPaths(detail.fields).length > 0;

function resolveTarget(path: string, b: Blendable, visible: ReadonlySet<string>, allowHiddenTarget?: string): string | null {
  const segs = path.split('.');
  let target: string | null = null;
  for (let i = 1; i <= segs.length; i++) {
    const prefix = segs.slice(0, i).join('.');
    const s = b.availableSources.find((x) => x.aliasPath === prefix);
    if (!s || !s.isAccessibleForReporting) return null;
    const last = i === segs.length;
    if (!visible.has(s.dataMartId) && !(last && s.dataMartId === allowHiddenTarget)) return null;
    target = s.dataMartId;
  }
  return target;
}

export function buildEdges(nodes: MartNode[], visible: ReadonlySet<string>, allowHiddenTarget?: string): RefEdge[] {
  const byKey = new Map<string, RefEdge>();
  for (const n of nodes) {
    for (const f of n.detail.fields) {
      if (!f.calculated) continue;
      for (const ref of parseRefs(f.calculated.formula)) {
        if (!ref.path) continue;
        const to = resolveTarget(ref.path, n.blendable, visible, allowHiddenTarget);
        if (!to || to === n.id) continue;
        const key = `${n.id}\u0000${to}`;
        const e = byKey.get(key) ?? { from: n.id, to, refFields: [], fields: [] };
        if (!e.refFields.includes(ref.field)) e.refFields.push(ref.field);
        if (!e.fields.includes(f.name)) e.fields.push(f.name);
        byKey.set(key, e);
      }
    }
  }
  return [...byKey.values()].sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
}

/** Depths from the main class, walking only through Data Marts that can be classes; the main class is always in. */
export function classDepths(mainId: string, edges: Edge[], classable: ReadonlySet<string>): Map<string, number> {
  const depth = new Map([[mainId, 0]]);
  const queue = [mainId];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const e of edges) {
      if (e.from !== cur || depth.has(e.to) || !classable.has(e.to)) continue;
      depth.set(e.to, depth.get(cur)! + 1);
      queue.push(e.to);
    }
  }
  return depth;
}

/** Parent → child edges of the join tree under `rootId`: one per source, deduplicated, no self-loops; an inaccessible source and everything under it is skipped. */
export function joinEdges(rootId: string, b: Blendable): Edge[] {
  const bad = new Set(b.availableSources.filter((s) => !s.isAccessibleForReporting).map((s) => s.aliasPath));
  const byPath = new Map(b.availableSources.map((s) => [s.aliasPath, s]));
  const seen = new Set<string>();
  const out: Edge[] = [];
  for (const s of b.availableSources) {
    const segs = s.aliasPath.split('.');
    if (segs.some((_, i) => bad.has(segs.slice(0, i + 1).join('.')))) continue;
    const from = segs.length === 1 ? rootId : byPath.get(segs.slice(0, -1).join('.'))?.dataMartId;
    if (from === undefined || from === s.dataMartId) continue;
    const key = `${from}\u0000${s.dataMartId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ from, to: s.dataMartId });
  }
  return out;
}

/** Every Data Mart reachable from `rootId` through joins, any depth, the root excluded. */
export function joinReachable(rootId: string, b: Blendable): Set<string> {
  const ids = new Set(joinDepths(rootId, joinEdges(rootId, b), () => true).depths.keys());
  ids.delete(rootId);
  return ids;
}

/** BFS depths over join edges, each Data Mart once; a drawn one hangs off its nearest drawn ancestor (the root counts as drawn), an undrawn one is walked through. */
export function joinDepths(rootId: string, edges: Edge[], drawn: (id: string) => boolean): { depths: Map<string, number>; links: Edge[] } {
  const depths = new Map([[rootId, 0]]);
  const links: Edge[] = [];
  const visited = new Set([rootId]);
  const queue: { id: string; anchor: string }[] = [{ id: rootId, anchor: rootId }];
  while (queue.length) {
    const { id, anchor } = queue.shift()!;
    for (const e of edges) {
      if (e.from !== id || visited.has(e.to)) continue;
      visited.add(e.to);
      if (drawn(e.to)) {
        depths.set(e.to, depths.get(anchor)! + 1);
        links.push({ from: anchor, to: e.to });
        queue.push({ id: e.to, anchor: e.to });
      } else queue.push({ id: e.to, anchor });
    }
  }
  return { depths, links };
}
