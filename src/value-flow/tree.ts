import { newId } from './store';
import { GOAL_FIXED, type FlowClass, type FlowLink, type FlowSettings } from './types';

/** The class's first outgoing link, or null. */
export function leadsTo(flow: FlowSettings, classId: string): FlowLink | null {
  return flow.links.find((l) => l.from.classId === classId) ?? null;
}

function byOrder(flow: FlowSettings): FlowClass[] {
  return flow.classes.map((c, i) => ({ c, i })).sort((a, b) => a.c.order - b.c.order || a.i - b.i).map((x) => x.c);
}

/** Classes whose first outgoing link goes to classId, by `order`, then array position. When criticalId is given, the critical class's outgoing link is ignored, so it is never a cause. */
export function causesOf(flow: FlowSettings, classId: string, criticalId: string | null = null): FlowClass[] {
  return byOrder(flow).filter((c) => c.id !== criticalId && leadsTo(flow, c.id)?.to.classId === classId);
}

/** Links from the critical class outward; the critical class is 0. Only classes with a path to it. Empty when criticalId is null. */
export function depths(flow: FlowSettings, criticalId: string | null): Map<string, number> {
  const out = new Map<string, number>();
  if (criticalId === null || !flow.classes.some((c) => c.id === criticalId)) return out;
  out.set(criticalId, 0);
  let queue = [criticalId];
  while (queue.length) {
    const next: string[] = [];
    for (const id of queue) {
      for (const c of causesOf(flow, id, criticalId)) {
        if (out.has(c.id)) continue;
        out.set(c.id, out.get(id)! + 1);
        next.push(c.id);
      }
    }
    queue = next;
  }
  return out;
}

/** Classes not in `depths`, in array order. */
export function unplaced(flow: FlowSettings, criticalId: string | null): FlowClass[] {
  const placed = depths(flow, criticalId);
  return flow.classes.filter((c) => !placed.has(c.id));
}

/** Placed class ids, depth first from the critical class: a class, then each cause's whole branch in `order`. */
export function boardOrder(flow: FlowSettings, criticalId: string | null): string[] {
  const out: string[] = [];
  if (criticalId === null || !flow.classes.some((c) => c.id === criticalId)) return out;
  const seen = new Set<string>();
  const walk = (id: string) => {
    seen.add(id);
    out.push(id);
    for (const c of causesOf(flow, id, criticalId)) if (!seen.has(c.id)) walk(c.id);
  };
  walk(criticalId);
  return out;
}

/** classId and every class that leads to it, directly or through others. When criticalId is given, the critical class's outgoing link is ignored, so it is in nobody's branch but its own. */
export function branchOf(flow: FlowSettings, classId: string, criticalId: string | null = null): Set<string> {
  const seen = new Set<string>([classId]);
  const stack = [classId];
  while (stack.length) {
    for (const c of causesOf(flow, stack.pop()!, criticalId)) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      stack.push(c.id);
    }
  }
  return seen;
}

/** The flow with classId leading to toId (null: to nothing), or the reason it can't. */
export function setLeadsTo(flow: FlowSettings, classId: string, toId: string | null, criticalId: string | null): FlowSettings | string {
  if (classId === criticalId && toId !== null) return GOAL_FIXED;
  if (toId !== null && (toId === classId || branchOf(flow, classId, criticalId).has(toId))) return 'This would make a loop';
  if ((leadsTo(flow, classId)?.to.classId ?? null) === toId) return flow;
  const links = flow.links.filter((l) => l.from.classId !== classId);
  if (toId === null) return { ...flow, links };
  const order = causesOf(flow, toId, criticalId).reduce((m, c) => Math.max(m, c.order), -1) + 1;
  const link = { id: newId('l_'), from: { classId, metricId: null }, to: { classId: toId, metricId: null }, name: '' } satisfies FlowLink;
  return { ...flow, links: [...links, link], classes: flow.classes.map((c) => (c.id === classId ? { ...c, order } : c)) };
}

/** The flow with the arrow `linkId` leading to another class, keeping its name and from metric and clearing its to metric, or the reason it can't. */
export function moveLinkEnd(flow: FlowSettings, linkId: string, newToId: string, criticalId: string | null): FlowSettings | string {
  const link = flow.links.find((l) => l.id === linkId);
  if (!link || !flow.classes.some((c) => c.id === newToId)) return flow;
  const next = setLeadsTo(flow, link.from.classId, newToId, criticalId);
  if (typeof next === 'string' || next === flow) return next;
  return { ...next, links: next.links.map((l) => (l.from.classId === link.from.classId ? { ...link, to: { classId: newToId, metricId: null } } : l)) };
}

/**
 * The flow with the arrow `linkId` coming from another class. That class now leads to the arrow's target and any link it had
 * before is gone; the class the arrow came from has no link and so is free, its causes still leading to it. The link keeps its
 * name and to metric and loses its from metric. Returns the reason when the critical class would take over or it would make a loop.
 */
export function moveLinkStart(flow: FlowSettings, linkId: string, newFromId: string, criticalId: string | null): FlowSettings | string {
  const link = flow.links.find((l) => l.id === linkId);
  if (!link || link.from.classId === newFromId || !flow.classes.some((c) => c.id === newFromId)) return flow;
  if (newFromId === criticalId) return GOAL_FIXED;
  // the new class would lead to the target, so the target must not already lead to it
  if (newFromId === link.to.classId || branchOf(flow, newFromId, criticalId).has(link.to.classId)) return 'This would make a loop';
  const taken = flow.classes.find((c) => c.id === link.from.classId);
  const links = flow.links.filter((l) => l.from.classId !== newFromId && l.id !== linkId);
  const moved: FlowLink = { ...link, from: { classId: newFromId, metricId: null } };
  const at = flow.links.findIndex((l) => l.id === linkId);
  links.splice(Math.min(at, links.length), 0, moved);
  return { ...flow, links, classes: flow.classes.map((c) => (c.id === newFromId && taken ? { ...c, order: taken.order } : c)) };
}

/** classId placed before beforeId among the classes that lead to the same class (null: last). Orders renumbered 0, 1, 2. Pass criticalId so the siblings are the ones the board and the panel list. */
export function reorder(flow: FlowSettings, classId: string, beforeId: string | null, criticalId: string | null = null): FlowSettings {
  const target = leadsTo(flow, classId)?.to.classId;
  if (!target) return flow;
  const ids = causesOf(flow, target, criticalId).map((c) => c.id).filter((id) => id !== classId);
  const at = beforeId === null ? -1 : ids.indexOf(beforeId);
  ids.splice(at < 0 ? ids.length : at, 0, classId);
  return { ...flow, classes: flow.classes.map((c) => (ids.includes(c.id) ? { ...c, order: ids.indexOf(c.id) } : c)) };
}

/** Tidy positions for the board. col 0 is the leftmost column; the critical class is in col `cols - 1`. row may be fractional. */
export function boardLayout(flow: FlowSettings, criticalId: string | null): { cells: { id: string; col: number; row: number }[]; cols: number; rows: number } {
  const d = depths(flow, criticalId);
  if (criticalId === null || d.size === 0) return { cells: [], cols: 0, rows: 0 };
  const maxDepth = Math.max(...d.values());
  const rowOf = new Map<string, number>();
  const seen = new Set<string>();
  let leaves = 0;
  const walk = (id: string) => {
    seen.add(id);
    const kids = causesOf(flow, id, criticalId).filter((c) => !seen.has(c.id));
    for (const k of kids) if (!seen.has(k.id)) walk(k.id);
    const rows = kids.filter((k) => rowOf.has(k.id)).map((k) => rowOf.get(k.id)!);
    rowOf.set(id, rows.length ? (rows[0]! + rows[rows.length - 1]!) / 2 : leaves++);
  };
  walk(criticalId);
  const cells = boardOrder(flow, criticalId).map((id) => ({ id, col: maxDepth - d.get(id)!, row: rowOf.get(id)! }));
  return { cells, cols: maxDepth + 1, rows: leaves };
}

/** From the critical class outward: it, then its first cause, then that one's first cause. Stops at a leaf, at `max` classes, or when `canStep` says no. */
export function defaultPath(flow: FlowSettings, criticalId: string | null, canStep: (cls: FlowClass, toward: FlowClass | null) => boolean, max: number): string[] {
  const critical = flow.classes.find((c) => c.id === criticalId);
  if (!critical || max < 1 || !canStep(critical, null)) return [];
  const path = [critical.id];
  let current = critical;
  while (path.length < max) {
    const cause = causesOf(flow, current.id, criticalId)[0];
    if (!cause || path.includes(cause.id) || !canStep(cause, current)) break;
    path.push(cause.id);
    current = cause;
  }
  return path;
}
