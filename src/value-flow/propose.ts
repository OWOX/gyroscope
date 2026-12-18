import { metricId } from '../model/derive';
import { singleKey } from '../model/core';
import type { Graph } from '../model/graph-load';
import type { MetricChoice, ProjectSettingsV5 } from '../types';
import { newId } from './store';
import { DEFAULT_STAGES, type FlowClass, type FlowMetric, type FlowSettings } from './types';

/** The first-open flow that reproduces the saved settings; Data Marts without a single primary key are skipped and named. */
export function proposeFlow(s: ProjectSettingsV5, graph: Graph): { flow: FlowSettings; skipped: string[] } {
  const stages = DEFAULT_STAGES.map((name) => ({ id: newId('st_'), name }));
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
  const skipped: string[] = [];
  const metricOf = (fact: MetricChoice, plan: FlowMetric['plan']): FlowMetric => {
    const id = metricId(fact.martId, fact.measure);
    const f = s.formats[id];
    return { id, name: fact.alias, fact, plan, forecast: null, format: f?.format ?? 'number', currency: f?.currency ?? null, onCard: true };
  };
  const classFor = (martId: string, stageId: string, order: number, lead: FlowMetric | null): FlowClass | null => {
    const node = nodes.get(martId);
    // a Data Mart whose read failed can't be checked: it stays a class so an unedited save keeps it
    if (!node && !graph.failed.has(martId)) return null;
    const name = node?.title ?? graph.inputs.marts.find((m) => m.id === martId)?.title ?? martId;
    if (node && !singleKey(node.detail)) { if (!skipped.includes(node.title)) skipped.push(node.title); return null; }
    const metrics = lead ? [lead] : [];
    for (const fact of s.classes[martId]?.shown ?? []) {
      if (fact.martId !== martId || metrics.some((m) => m.id === metricId(fact.martId, fact.measure))) continue;
      metrics.push(metricOf(fact, s.plans[metricId(fact.martId, fact.measure)] ?? null));
    }
    return { id: newId('cl_'), name, entityMartId: martId, stageId, order, metrics };
  };
  const classes: FlowClass[] = [];
  const g = s.goal;
  if (g) {
    const { plan, ...fact } = g;
    const goalClass = classFor(g.martId, stages[stages.length - 1]!.id, 0, metricOf(fact, plan));
    if (goalClass) classes.push(goalClass);
  }
  for (const id of s.coreClasses) {
    if (id === g?.martId || classes.some((c) => c.entityMartId === id)) continue;
    const c = classFor(id, stages[2]!.id, classes.filter((x) => x.stageId === stages[2]!.id).length, null);
    if (c) classes.push(c);
  }
  return { flow: { stages, classes, links: [] }, skipped };
}
