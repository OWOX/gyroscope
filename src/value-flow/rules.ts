import { metricId } from '../model/derive';
import { singleKey } from '../model/core';
import { joinReachable, type MartNode } from '../model/graph';
import type { Graph } from '../model/graph-load';
import { allFieldPaths } from '../owox/sources';
import type { ProjectSettingsV5 } from '../types';
import type { FlowClass, FlowSettings } from './types';

/** The most classes the main canvas holds besides the target's. */
export const CORE_MAX = 7;

/** R1 + R2: Data Marts with exactly one primary key that no other class already defines. */
export function entityCandidates(graph: Graph, flow: FlowSettings, exceptClassId?: string): MartNode[] {
  const used = new Set(flow.classes.filter((c) => c.id !== exceptClassId).map((c) => c.entityMartId));
  return graph.nodes.filter((n) => singleKey(n.detail) && !used.has(n.id));
}

/** R3: the entity Data Mart first, then every Data Mart an accessible join reaches from it, at any depth. */
export function factMarts(entityMartId: string, graph: Graph): string[] {
  const node = graph.nodes.find((n) => n.id === entityMartId);
  return [entityMartId, ...(node ? [...joinReachable(entityMartId, node.blendable)] : [])];
}

/** Class ids by column, then position; a class whose column is gone goes last. */
export function stepClassIds(flow: FlowSettings): string[] {
  const at = (c: FlowClass) => { const i = flow.stages.findIndex((s) => s.id === c.stageId); return i < 0 ? Infinity : i; };
  return flow.classes.map((c, i) => ({ c, i })).sort((a, b) => at(a.c) - at(b.c) || a.c.order - b.c.order || a.i - b.i).map((x) => x.c.id);
}

/** R4 + R5 and duplicates: why a link can't be drawn, or null when it can. */
export function linkProblem(flow: FlowSettings, fromClassId: string, toClassId: string): string | null {
  const from = flow.classes.find((c) => c.id === fromClassId);
  const to = flow.classes.find((c) => c.id === toClassId);
  if (!from || !to) return 'Links go to the right, or down inside a column';
  const fi = flow.stages.findIndex((s) => s.id === from.stageId);
  const ti = flow.stages.findIndex((s) => s.id === to.stageId);
  const forward = fi >= 0 && ti >= 0 && (ti > fi || (ti === fi && to.order > from.order));
  if (!forward) return 'Links go to the right, or down inside a column';
  if (flow.links.some((l) => l.from.classId === fromClassId && l.to.classId === toClassId)) return 'These classes are already linked';
  const seen = new Set<string>();
  const stack = [toClassId];
  while (stack.length) {
    const cur = stack.pop()!;
    if (cur === fromClassId) return 'This link would make a loop';
    if (seen.has(cur)) continue;
    seen.add(cur);
    for (const l of flow.links) if (l.from.classId === cur) stack.push(l.to.classId);
  }
  return null;
}

/** Why a class can't sit at this column and position: a link touching it would turn backward. null when the move is fine. */
export function moveProblem(flow: FlowSettings, classId: string, stageId: string, order: number): string | null {
  const moved: FlowSettings = { ...flow, classes: flow.classes.map((c) => (c.id === classId ? { ...c, stageId, order } : c)) };
  for (const l of flow.links) {
    if (l.from.classId !== classId && l.to.classId !== classId) continue;
    const without = { ...moved, links: moved.links.filter((x) => x.id !== l.id) };
    if (linkProblem(without, l.from.classId, l.to.classId) === 'Links go to the right, or down inside a column') return 'This move would turn a link backward';
  }
  return null;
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

/** R3, R6, R7, R8 and the main canvas's class limit. Warnings never block Save. */
export function flowWarnings(flow: FlowSettings, graph: Graph, goal: ProjectSettingsV5['goal']): FlowWarning[] {
  const out: FlowWarning[] = [];
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
  if (flow.stages.length > 0 && !flow.classes.some((c) => c.stageId === flow.stages[0]!.id)) out.push({ classId: null, text: "The flow doesn't start with cost" });
  for (const cls of flow.classes) {
    if (!flow.stages.some((s) => s.id === cls.stageId)) out.push({ classId: cls.id, text: `${cls.name} is in no column` });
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
  }
  const target = targetRef(flow, goal);
  if (goal && !target) out.push({ classId: null, text: `The target metric ${goal.alias} isn't in the value flow. Star a metric or add one for it.` });
  const last = flow.stages[flow.stages.length - 1];
  if (target && last && target.cls.stageId !== last.id) out.push({ classId: target.cls.id, text: `${target.cls.name} holds the target metric, so it belongs in the last column` });
  const byId = new Map(flow.classes.map((c) => [c.id, c]));
  const core = stepClassIds(flow).filter((id) => id !== target?.cls.id);
  if (core.length > CORE_MAX) out.push({ classId: null, text: `The main canvas shows the first ${CORE_MAX} classes; not shown: ${core.slice(CORE_MAX).map((id) => byId.get(id)!.name).join(', ')}` });
  return out;
}
