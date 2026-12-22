import type { Edge } from '../types';
import { parseRefs } from '../lib/refs';
import type { Blendable, MartDetail, SchemaField } from '../owox/sources';

export interface MartNode {
  id: string; title: string;
  contexts: { id: string; name: string; icon?: string | null }[];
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

/**
 * The primary key paths OWOX can still read. A DISCONNECTED field is gone from the source, and so is everything under it;
 * a calculated field is never returned by the warehouse, so its status says nothing about it and it stays.
 */
export function connectedKeyPaths(fields: SchemaField[], prefix = ''): string[] {
  return fields.flatMap((f) => {
    if (f.status === 'DISCONNECTED' && !f.calculated) return [];
    const path = prefix ? `${prefix}.${f.name}` : f.name;
    return [...(f.isPrimaryKey ? [path] : []), ...connectedKeyPaths(f.fields ?? [], path)];
  });
}

export const hasPrimaryKey = (detail: MartDetail): boolean => primaryKeyPaths(detail.fields).length > 0;

/** The first key path of a composite key (more than one primary key path, a disconnected one included), else null. A count of it must never run as COUNT_DISTINCT of that one field. */
export const compositeFirstKey = (detail: MartDetail): string | null => {
  const paths = primaryKeyPaths(detail.fields);
  return paths.length > 1 ? paths[0]! : null;
};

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

/** Shortest depths over join edges (0-1 BFS): a drawn Data Mart costs a step and hangs off its nearest drawn ancestor (the root counts as drawn), an undrawn one is walked through free. */
export function joinDepths(rootId: string, edges: Edge[], drawn: (id: string) => boolean): { depths: Map<string, number>; links: Edge[] } {
  const isDrawn = (id: string) => id === rootId || drawn(id);
  const best = new Map([[rootId, 0]]);
  const settled = new Map<string, { d: number; anchor: string }>();
  const deque: { id: string; d: number; anchor: string }[] = [{ id: rootId, d: 0, anchor: rootId }];
  while (deque.length) {
    const cur = deque.shift()!;
    if (settled.has(cur.id)) continue;
    settled.set(cur.id, { d: cur.d, anchor: cur.anchor });
    const here = isDrawn(cur.id) ? cur.id : cur.anchor;
    for (const e of edges) {
      if (e.from !== cur.id || settled.has(e.to)) continue;
      const step = isDrawn(e.to) ? 1 : 0;
      const d = cur.d + step;
      if (d >= (best.get(e.to) ?? Infinity)) continue;
      best.set(e.to, d);
      const entry = { id: e.to, d, anchor: here };
      if (step === 0) deque.unshift(entry); else deque.push(entry);
    }
  }
  const depths = new Map<string, number>();
  const links: Edge[] = [];
  for (const [id, v] of settled) {
    if (!isDrawn(id)) continue;
    depths.set(id, v.d);
    if (id !== rootId) links.push({ from: v.anchor, to: id });
  }
  return { depths, links };
}

/**
 * Data Marts that can be classes, sit in a context that counts, and have a direct, reportable OWOX relationship (either way) with a core class already in `depths`.
 * Each gets a depth: the nearest related core class's + 1. The relationship itself draws no line; one of their calculated fields still can. Marts already in `depths` are left out.
 */
export function relatedToCore(
  nodes: MartNode[], core: ReadonlySet<string>, depths: ReadonlyMap<string, number>,
  visible: ReadonlySet<string>, counts: (contextId: string) => boolean,
): Map<string, number> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const found = new Map<string, number>();
  for (const n of nodes) {
    if (depths.has(n.id) || !visible.has(n.id) || !hasPrimaryKey(n.detail) || !n.contexts.some((x) => counts(x.id))) continue;
    let best = Infinity;
    for (const c of core) {
      const d = depths.get(c);
      if (d === undefined) continue;
      const direct = (src: Blendable['availableSources'], id: string) => src.some((x) => x.dataMartId === id && x.isAccessibleForReporting && !x.aliasPath.includes('.'));
      const related = direct(n.blendable.availableSources, c) || direct(byId.get(c)?.blendable.availableSources ?? [], n.id);
      if (related && d + 1 < best) best = d + 1;
    }
    if (best !== Infinity) found.set(n.id, best);
  }
  return found;
}
