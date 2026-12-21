import { uniqueCountMetric } from '../model/derive';
import { hasPrimaryKey, primaryKeyPaths } from '../model/graph';
import type { Graph } from '../model/graph-load';
import type { ProjectSettingsV5 } from '../types';
import { newId } from './store';
import type { FlowClass, FlowMetric, FlowSettings } from './types';

/** The class a Data Mart defines, named after it, with its unique count as the first metric. A composite key counts distinct combinations of all its fields. */
export function newClass(flow: FlowSettings, graph: Graph, martId: string): FlowClass | null {
  const node = graph.nodes.find((n) => n.id === martId);
  if (!node) return null;
  // OWOX's Unique Count counts every key field, so the metric keeps the id built from the first one; without OWOX's list only a single key can stand in for it
  const paths = primaryKeyPaths(node.detail.fields);
  const key = node.blendable.mainUniqueCountKeyFields[0] ?? (paths.length === 1 ? paths[0] : undefined);
  const uc = key === undefined ? null : uniqueCountMetric(node.detail, { ...node.blendable, mainUniqueCountKeyFields: [key] });
  const order = Math.max(-1, ...flow.classes.filter((c) => !flow.links.some((l) => l.from.classId === c.id)).map((c) => c.order)) + 1;
  const metrics: FlowMetric[] = uc ? [{ id: uc.id, name: uc.alias, fact: { martId, measure: uc.measure, dateField: uc.dateField, kind: 'flow', alias: uc.alias }, plan: null, forecast: null, format: 'number', currency: null, onCard: true, recommended: false }] : [];
  return { id: newId('c_'), name: node.title, entityMartId: martId, order, metrics, dimensions: [] };
}

/**
 * The flow with a class on the goal Data Mart, built like a new class, when it has none. The flow itself when it has one, when there is no goal,
 * or when the goal's Data Mart has no primary key; a missing flow stays missing. `baseline` is the saved flow: the goal class it holds is
 * reused, so a staged flow and the saved one carry the same class and the difference between them stays what the admin changed.
 */
export function withGoalClass<T extends FlowSettings | null | undefined>(flow: T, goal: ProjectSettingsV5['goal'], graph: Graph, baseline?: FlowSettings | null): T | FlowSettings {
  if (!flow || !goal || flow.classes.some((c) => c.entityMartId === goal.martId)) return flow;
  const node = graph.nodes.find((n) => n.id === goal.martId);
  if (!node || !hasPrimaryKey(node.detail)) return flow;
  const cls = baseline?.classes.find((c) => c.entityMartId === goal.martId) ?? newClass(flow, graph, goal.martId);
  return cls ? { ...flow, classes: [...flow.classes, cls] } : flow;
}
