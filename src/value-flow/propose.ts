import { metricId } from '../model/derive';
import { hasPrimaryKey } from '../model/graph';
import type { Graph } from '../model/graph-load';
import type { MetricChoice, ProjectSettingsV5 } from '../types';
import { newId } from './store';
import type { FlowClass, FlowMetric, FlowSettings } from './types';

/** The flow metric for a fact, with the format saved for it. */
export function flowMetricOf(s: ProjectSettingsV5, fact: MetricChoice, plan: FlowMetric['plan']): FlowMetric {
  const id = metricId(fact.martId, fact.measure);
  const f = s.formats[id];
  return { id, name: fact.alias, fact, plan, forecast: null, format: f?.format ?? 'number', currency: f?.currency ?? null, onCard: true, recommended: false };
}

/** The goal as a flow metric, or null with no goal. */
export function goalMetric(s: ProjectSettingsV5): FlowMetric | null {
  if (!s.goal) return null;
  const { plan, ...fact } = s.goal;
  return flowMetricOf(s, fact, plan);
}

/**
 * The class a saved Data Mart defines: `lead` first, then the metrics saved as shown for it, with their saved plans and formats, so that
 * `applyFlow` over it writes back what was stored. Null for a Data Mart the graph doesn't know, or, naming it in `skipped`, one with no primary key.
 * A Data Mart whose read failed can't be checked: it stays a class so an unedited save keeps it.
 */
export function savedClass(s: ProjectSettingsV5, graph: Graph, martId: string, order: number, lead: FlowMetric | null, skipped?: string[]): FlowClass | null {
  const node = graph.nodes.find((n) => n.id === martId);
  if (!node && !graph.failed.has(martId)) return null;
  const name = node?.title ?? graph.inputs.marts.find((m) => m.id === martId)?.title ?? martId;
  if (node && !hasPrimaryKey(node.detail)) { if (skipped && !skipped.includes(node.title)) skipped.push(node.title); return null; }
  const metrics = lead ? [lead] : [];
  for (const fact of s.classes[martId]?.shown ?? []) {
    if (fact.martId !== martId || metrics.some((m) => m.id === metricId(fact.martId, fact.measure))) continue;
    metrics.push(flowMetricOf(s, fact, s.plans[metricId(fact.martId, fact.measure)] ?? null));
  }
  return { id: newId('cl_'), name, entityMartId: martId, order, metrics, dimensions: [] };
}

/** The first-open flow that reproduces the saved settings; Data Marts without a primary key are skipped and named. */
export function proposeFlow(s: ProjectSettingsV5, graph: Graph): { flow: FlowSettings; skipped: string[] } {
  const skipped: string[] = [];
  const classes: FlowClass[] = [];
  const g = s.goal;
  if (g) {
    const goalClass = savedClass(s, graph, g.martId, 0, goalMetric(s), skipped);
    if (goalClass) classes.push(goalClass);
  }
  let core = 0;
  for (const id of s.coreClasses) {
    if (id === g?.martId || classes.some((c) => c.entityMartId === id)) continue;
    const c = savedClass(s, graph, id, core, null, skipped);
    if (c) { classes.push(c); core++; }
  }
  return { flow: { classes, links: [] }, skipped };
}
