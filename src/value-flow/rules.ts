import { metricId } from '../model/derive';
import { connectedKeyPaths, hasPrimaryKey, joinReachable, primaryKeyPaths, type MartNode } from '../model/graph';
import type { Graph } from '../model/graph-load';
import { allFieldPaths } from '../owox/sources';
import type { ProjectSettingsV5 } from '../types';
import { stackOptions } from '../flow/steps';
import { boardOrder, depths } from './tree';
import type { FlowClass, FlowSettings } from './types';

/** The most classes the main canvas holds besides the goal's. */
export const CORE_MAX = 7;

/** R1 + R2: a Data Mart can define a class when OWOX can count its key, or it has exactly one connected primary key field. */
export const canDefineClass = (n: MartNode): boolean => n.blendable.mainUniqueCountKeyFields.length > 0 || (primaryKeyPaths(n.detail.fields).length === 1 && connectedKeyPaths(n.detail.fields).length === 1);

/** Data Marts that can define a class and that no other class already defines. */
export function entityCandidates(graph: Graph, flow: FlowSettings, exceptClassId?: string): MartNode[] {
  const used = new Set(flow.classes.filter((c) => c.id !== exceptClassId).map((c) => c.entityMartId));
  return graph.nodes.filter((n) => canDefineClass(n) && !used.has(n.id));
}

/**
 * What the empty canvas says when no class sits on the goal's Data Mart: why, and what to do. `savedGoal` is the goal as stored; a goal that differs
 * was picked in Setup in this session and waits for Save.
 */
export function goalSlotText(goal: ProjectSettingsV5['goal'], savedGoal: ProjectSettingsV5['goal'], graph: Graph): string {
  const fallback = 'Set the critical number in Setup. Its Data Mart is the goal of the funnel.';
  if (!goal) return fallback;
  const node = graph.nodes.find((n) => n.id === goal.martId);
  if (!node) return "The Data Mart that owns the critical number can't be read.";
  if (!canDefineClass(node)) {
    // a single key that is disconnected: the Data Mart has a key, but nothing to count it by
    if (primaryKeyPaths(node.detail.fields).length === 1) return `The key of ${node.title} is disconnected, so it can't be the goal of the funnel.`;
    return hasPrimaryKey(node.detail) ? `OWOX can't count the key of ${node.title}, so it can't be the goal of the funnel.` : `${node.title} owns the critical number but has no primary key, so it can't be the goal of the funnel.`;
  }
  return savedGoal?.martId !== goal.martId ? `Save to make ${node.title} the goal of the funnel.` : fallback;
}

/** R3: the entity Data Mart first, then every Data Mart an accessible join reaches from it, at any depth. */
export function factMarts(entityMartId: string, graph: Graph): string[] {
  const node = graph.nodes.find((n) => n.id === entityMartId);
  return [entityMartId, ...(node ? [...joinReachable(entityMartId, node.blendable)] : [])];
}

export type FlowWarning = { classId: string | null; metricId?: string; text: string };

/** The class and metric whose fact is the goal; the class defined by the goal's own Data Mart wins over one that only joins it. */
export function targetRef(flow: FlowSettings, goal: ProjectSettingsV5['goal']): { cls: FlowClass; id: string } | null {
  if (!goal) return null;
  const id = metricId(goal.martId, goal.measure);
  const holders = flow.classes.filter((c) => c.metrics.some((m) => m.id === id));
  const cls = holders.find((c) => c.entityMartId === goal.martId);
  return cls ? { cls, id } : null;
}

/** The goal class: the class on the goal's own Data Mart, where every flow ends, or null with no goal or no such class. */
export function criticalClass(flow: FlowSettings, goal: ProjectSettingsV5['goal']): FlowClass | null {
  return goal ? flow.classes.find((c) => c.entityMartId === goal.martId) ?? null : null;
}

/** The classes other than the critical one that the main canvas keeps, in the order they are written, and the ones it cuts. Class ids. */
export function coreCut(flow: FlowSettings, goal: ProjectSettingsV5['goal']): { kept: string[]; cut: string[] } {
  const criticalId = criticalClass(flow, goal)?.id ?? null;
  const d = depths(flow, criticalId);
  const at = new Map(boardOrder(flow, criticalId).map((id, i) => [id, i]));
  const index = new Map(flow.classes.map((c, i) => [c.id, i]));
  // with no metric on the goal, its own class is still not a core class
  const goalClass = goal ? flow.classes.find((c) => c.entityMartId === goal.martId)?.id : undefined;
  const candidates = flow.classes.filter((c) => c.id !== criticalId && c.id !== goalClass).map((c) => c.id);
  const near = [...candidates].sort((a, b) => {
    const pa = d.has(a); const pb = d.has(b);
    if (pa !== pb) return pa ? -1 : 1;
    return pa ? d.get(a)! - d.get(b)! || at.get(a)! - at.get(b)! : index.get(a)! - index.get(b)!;
  });
  const keep = new Set(near.slice(0, CORE_MAX));
  const written = candidates.filter((id) => keep.has(id)).sort((a, b) => {
    const pa = d.has(a); const pb = d.has(b);
    if (pa !== pb) return pa ? -1 : 1;
    return pa ? d.get(b)! - d.get(a)! || at.get(a)! - at.get(b)! : index.get(a)! - index.get(b)!;
  });
  return { kept: written, cut: near.slice(CORE_MAX) };
}

/** R3, R6, R7, R8 and the main canvas's class limit. Warnings never block Save. */
export function flowWarnings(flow: FlowSettings, graph: Graph, goal: ProjectSettingsV5['goal']): FlowWarning[] {
  const out: FlowWarning[] = [];
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
  for (const cls of flow.classes) {
    if (graph.failed.has(cls.entityMartId)) { out.push({ classId: cls.id, text: `Couldn't read ${graph.inputs.marts.find((m) => m.id === cls.entityMartId)?.title ?? cls.entityMartId}` }); continue; }
    const reach = new Set(factMarts(cls.entityMartId, graph));
    for (const m of cls.metrics) {
      if (!reach.has(m.fact.martId)) { out.push({ classId: cls.id, metricId: m.id, text: `${m.name} reads from a Data Mart that isn't joined to ${cls.name}'s` }); continue; }
      const node = nodes.get(m.fact.martId);
      if (!node) continue;
      const paths = allFieldPaths(node.detail.fields);
      const gone = [m.fact.measure.field, m.fact.dateField].find((p) => p !== null && !paths.has(p));
      if (gone) out.push({ classId: cls.id, metricId: m.id, text: `${gone} isn't in ${node.title} any more` });
    }
    const entity = nodes.get(cls.entityMartId);
    if (entity) {
      const have = new Set(stackOptions(entity.detail).map((f) => f.path));
      for (const path of cls.dimensions) if (!have.has(path)) out.push({ classId: cls.id, text: `${path} isn't in ${entity.title} any more` });
    }
  }
  const critical = criticalClass(flow, goal);
  const { cut } = coreCut(flow, goal);
  if (cut.length > 0) {
    const names = cut.map((id) => flow.classes.find((c) => c.id === id)!.name).join(', ');
    out.push({ classId: null, text: critical ? `The main canvas shows the ${CORE_MAX} classes nearest ${critical.name}; not shown: ${names}` : `The main canvas shows ${CORE_MAX} classes; not shown: ${names}` });
  }
  return out;
}
