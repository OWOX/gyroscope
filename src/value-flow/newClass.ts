import { metricId, uniqueCountMetric } from '../model/derive';
import { primaryKeyPaths } from '../model/graph';
import type { Graph } from '../model/graph-load';
import type { ProjectSettingsV5 } from '../types';
import { goalMetric, savedClass } from './propose';
import { canDefineClass } from './rules';
import { newId } from './store';
import type { FlowClass, FlowMetric, FlowSettings } from './types';

/** The order a new class takes among the classes that lead nowhere. */
const nextOrder = (flow: FlowSettings): number => Math.max(-1, ...flow.classes.filter((c) => !flow.links.some((l) => l.from.classId === c.id)).map((c) => c.order)) + 1;

/** The class a Data Mart defines, named after it, with its unique count as the first metric. A composite key counts distinct combinations of all its fields. */
export function newClass(flow: FlowSettings, graph: Graph, martId: string): FlowClass | null {
  const node = graph.nodes.find((n) => n.id === martId);
  if (!node) return null;
  // OWOX's Unique Count counts every key field, so the metric keeps the id built from the first one; without OWOX's list only a single key can stand in for it
  const paths = primaryKeyPaths(node.detail.fields);
  const key = node.blendable.mainUniqueCountKeyFields[0] ?? (paths.length === 1 ? paths[0] : undefined);
  const uc = key === undefined ? null : uniqueCountMetric(node.detail, { ...node.blendable, mainUniqueCountKeyFields: [key] });
  const order = nextOrder(flow);
  const metrics: FlowMetric[] = uc ? [{ id: uc.id, name: uc.alias, fact: { martId, measure: uc.measure, dateField: uc.dateField, kind: 'flow', alias: uc.alias }, plan: null, forecast: null, format: 'number', currency: null, onCard: true, recommended: false }] : [];
  return { id: newId('c_'), name: node.title, entityMartId: martId, order, metrics, dimensions: [] };
}

/**
 * The flow with a class on the goal Data Mart when it has none, built from the saved settings the way the first-open proposal builds it: the goal
 * metric first, then what was saved as shown for that Data Mart, with the saved plans and formats. Applying the result writes back what is stored.
 * The goal metric shows on the card only when it was among the shown ones, so a save never adds it to them.
 * The flow itself when it has the class, when there is no goal, or when the goal's Data Mart is not one the picker offers; a missing flow stays missing.
 * `baseline` is the saved flow: the goal class it holds is reused, so a staged flow and the saved one carry the same class.
 */
export function withGoalClass<T extends FlowSettings | null | undefined>(flow: T, settings: ProjectSettingsV5, graph: Graph, baseline?: FlowSettings | null): T | FlowSettings {
  const goal = settings.goal;
  if (!flow || !goal || flow.classes.some((c) => c.entityMartId === goal.martId)) return flow;
  const node = graph.nodes.find((n) => n.id === goal.martId);
  if (!node || !canDefineClass(node)) return flow;
  const lead = goalMetric(settings);
  const shown = settings.classes[goal.martId]?.shown ?? [];
  const onCard = shown.some((f) => metricId(f.martId, f.measure) === lead?.id);
  const cls = baseline?.classes.find((c) => c.entityMartId === goal.martId) ?? savedClass(settings, graph, goal.martId, nextOrder(flow), lead && { ...lead, onCard });
  return cls ? { ...flow, classes: [...flow.classes, cls] } : flow;
}
