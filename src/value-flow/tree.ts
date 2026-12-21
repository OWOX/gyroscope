import { newId } from './store';
import type { FlowClass, FlowLink, FlowSettings } from './types';

export function leadsTo(flow: FlowSettings, classId: string): FlowLink | null {
  return flow.links.find((l) => l.from.classId === classId) ?? null;
}

function byOrder(flow: FlowSettings): FlowClass[] {
  return flow.classes.map((c, i) => ({ c, i })).sort((a, b) => a.c.order - b.c.order || a.i - b.i).map((x) => x.c);
}

export function causesOf(flow: FlowSettings, classId: string): FlowClass[] {
  return byOrder(flow).filter((c) => leadsTo(flow, c.id)?.to.classId === classId);
}

export function depths(flow: FlowSettings, criticalId: string | null): Map<string, number> {
  const out = new Map<string, number>();
  if (criticalId === null || !flow.classes.some((c) => c.id === criticalId)) return out;
  out.set(criticalId, 0);
  let queue = [criticalId];
  while (queue.length) {
    const next: string[] = [];
    for (const id of queue) {
      for (const c of causesOf(flow, id)) {
        if (out.has(c.id)) continue;
        out.set(c.id, out.get(id)! + 1);
        next.push(c.id);
      }
    }
    queue = next;
  }
  return out;
}

export function unplaced(flow: FlowSettings, criticalId: string | null): FlowClass[] {
  const placed = depths(flow, criticalId);
  return flow.classes.filter((c) => !placed.has(c.id));
}

export function boardOrder(flow: FlowSettings, criticalId: string | null): string[] {
  const out: string[] = [];
  if (criticalId === null || !flow.classes.some((c) => c.id === criticalId)) return out;
  const seen = new Set<string>();
  const walk = (id: string) => {
    seen.add(id);
    out.push(id);
    for (const c of causesOf(flow, id)) if (!seen.has(c.id)) walk(c.id);
  };
  walk(criticalId);
  return out;
}

export function branchOf(flow: FlowSettings, classId: string): Set<string> {
  const seen = new Set<string>([classId]);
  const stack = [classId];
  while (stack.length) {
    for (const c of causesOf(flow, stack.pop()!)) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      stack.push(c.id);
    }
  }
  return seen;
}

export function setLeadsTo(flow: FlowSettings, classId: string, toId: string | null, criticalId: string | null): FlowSettings | string {
  if (classId === criticalId && toId !== null) return 'Holds the target metric';
  if (toId !== null && (toId === classId || branchOf(flow, classId).has(toId))) return 'This would make a loop';
  if ((leadsTo(flow, classId)?.to.classId ?? null) === toId) return flow;
  const links = flow.links.filter((l) => l.from.classId !== classId);
  if (toId === null) return { ...flow, links };
  const order = causesOf(flow, toId).reduce((m, c) => Math.max(m, c.order), -1) + 1;
  // Task 2's type makes metricId nullable and removes this cast.
  const link = { id: newId('l_'), from: { classId, metricId: null }, to: { classId: toId, metricId: null }, name: '' } as unknown as FlowLink;
  return { ...flow, links: [...links, link], classes: flow.classes.map((c) => (c.id === classId ? { ...c, order } : c)) };
}

export function reorder(flow: FlowSettings, classId: string, beforeId: string | null): FlowSettings {
  const target = leadsTo(flow, classId)?.to.classId;
  if (!target) return flow;
  const ids = causesOf(flow, target).map((c) => c.id).filter((id) => id !== classId);
  const at = beforeId === null ? -1 : ids.indexOf(beforeId);
  ids.splice(at < 0 ? ids.length : at, 0, classId);
  return { ...flow, classes: flow.classes.map((c) => (ids.includes(c.id) ? { ...c, order: ids.indexOf(c.id) } : c)) };
}

export function boardLayout(flow: FlowSettings, criticalId: string | null): { cells: { id: string; col: number; row: number }[]; cols: number; rows: number } {
  const d = depths(flow, criticalId);
  if (criticalId === null || d.size === 0) return { cells: [], cols: 0, rows: 0 };
  const maxDepth = Math.max(...d.values());
  const rowOf = new Map<string, number>();
  const seen = new Set<string>();
  let leaves = 0;
  const walk = (id: string) => {
    seen.add(id);
    const kids = causesOf(flow, id).filter((c) => !seen.has(c.id));
    for (const k of kids) if (!seen.has(k.id)) walk(k.id);
    const rows = kids.filter((k) => rowOf.has(k.id)).map((k) => rowOf.get(k.id)!);
    rowOf.set(id, rows.length ? (rows[0]! + rows[rows.length - 1]!) / 2 : leaves++);
  };
  walk(criticalId);
  const cells = boardOrder(flow, criticalId).map((id) => ({ id, col: maxDepth - d.get(id)!, row: rowOf.get(id)! }));
  return { cells, cols: maxDepth + 1, rows: leaves };
}

export function defaultPath(flow: FlowSettings, criticalId: string | null, canStep: (cls: FlowClass, toward: FlowClass | null) => boolean, max: number): string[] {
  const critical = flow.classes.find((c) => c.id === criticalId);
  if (!critical || max < 1 || !canStep(critical, null)) return [];
  const path = [critical.id];
  let current = critical;
  while (path.length < max) {
    const cause = causesOf(flow, current.id)[0];
    if (!cause || path.includes(cause.id) || !canStep(cause, current)) break;
    path.push(cause.id);
    current = cause;
  }
  return path;
}
