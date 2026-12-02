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
