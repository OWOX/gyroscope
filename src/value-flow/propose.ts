import { metricId } from '../model/derive';
import { hasPrimaryKey } from '../model/graph';
import type { Graph } from '../model/graph-load';
import type { MetricChoice, ProjectSettingsV5 } from '../types';
import { newId } from './store';
import type { FlowClass, FlowMetric, FlowSettings } from './types';

/** The first-open flow that reproduces the saved settings; Data Marts without a primary key are skipped and named. */
export function proposeFlow(s: ProjectSettingsV5, graph: Graph): { flow: FlowSettings; skipped: string[] } {
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]));
  const skipped: string[] = [];
  const metricOf = (fact: MetricChoice, plan: FlowMetric['plan']): FlowMetric => {
    const id = metricId(fact.martId, fact.measure);
    const f = s.formats[id];
    return { id, name: fact.alias, fact, plan, forecast: null, format: f?.format ?? 'number', currency: f?.currency ?? null, onCard: true, recommended: false };
  };
  const classFor = (martId: string, order: number, lead: FlowMetric | null): FlowClass | null => {
    const node = nodes.get(martId);
    // a Data Mart whose read failed can't be checked: it stays a class so an unedited save keeps it
    if (!node && !graph.failed.has(martId)) return null;
    const name = node?.title ?? graph.inputs.marts.find((m) => m.id === martId)?.title ?? martId;
    if (node && !hasPrimaryKey(node.detail)) { if (!skipped.includes(node.title)) skipped.push(node.title); return null; }
    const metrics = lead ? [lead] : [];
    for (const fact of s.classes[martId]?.shown ?? []) {
      if (fact.martId !== martId || metrics.some((m) => m.id === metricId(fact.martId, fact.measure))) continue;
      metrics.push(metricOf(fact, s.plans[metricId(fact.martId, fact.measure)] ?? null));
    }
    return { id: newId('cl_'), name, entityMartId: martId, order, metrics, dimensions: [] };
  };
  const classes: FlowClass[] = [];
  const g = s.goal;
  if (g) {
    const { plan, ...fact } = g;
    const goalClass = classFor(g.martId, 0, metricOf(fact, plan));
    if (goalClass) classes.push(goalClass);
  }
  let core = 0;
  for (const id of s.coreClasses) {
    if (id === g?.martId || classes.some((c) => c.entityMartId === id)) continue;
    const c = classFor(id, core, null);
    if (c) { classes.push(c); core++; }
  }
  return { flow: { classes, links: [] }, skipped };
}
