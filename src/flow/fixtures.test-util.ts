import type { ClassNode, MetricDef, Model } from '../types';
import type { FlowSettings } from '../value-flow/types';
import type { Blendable, MartDetail, SchemaField } from '../owox/sources';

const f = (name: string, type: string, extra: Partial<SchemaField> = {}): SchemaField => ({ name, type, isPrimaryKey: false, ...extra });

const metric = (martId: string, field: string, fn: MetricDef['measure']['fn'], extra: Partial<MetricDef> = {}): MetricDef => ({
  id: `${martId}:${field}:${fn}`, martId, alias: field, measure: { field, fn }, kind: 'flow', dateField: 'date', role: 'critical', source: 'project',
  isUniqueCount: false, plan: null, shown: true, format: 'number', currency: null, forecast: null, ...extra,
});

const cls = (id: string, title: string, extra: Partial<ClassNode>): ClassNode => ({
  id, martId: id, title, contexts: [], depth: 1, keyMetricId: null, metricIds: [], shown: true, core: false, inbound: 0, ...extra,
});

export const KEY_METRIC_OF_ORDERS = 'O:revenue:SUM';

const ordersKey = metric('O', 'revenue', 'SUM');
const ordersUnique = metric('O', 'id', 'COUNT_DISTINCT', { id: 'O:id:COUNT_DISTINCT', alias: 'Orders', isUniqueCount: true, role: 'unique', source: 'schema' });
const sessionsUnique = metric('S', 'id', 'COUNT_DISTINCT', { id: 'S:id:COUNT_DISTINCT', alias: 'Sessions', isUniqueCount: true, role: 'unique', source: 'schema' });
const customersAvg = metric('C', 'score', 'AVG', { role: 'leading' });

/** Orders (goal, key Sum of revenue), Sessions (core, only a unique count), Customers (driver, only an AVG metric, no key). */
export const model = {
  version: 3, inputHash: 'h', builtAt: '', builtBy: '', editedAt: null, editedBy: null,
  goal: { classId: 'O', metricId: KEY_METRIC_OF_ORDERS, goalMartId: 'O', viaFallback: false },
  classes: [
    cls('O', 'Orders', { depth: 0, core: true, keyMetricId: ordersKey.id, metricIds: [ordersKey.id, ordersUnique.id] }),
    cls('S', 'Sessions', { core: true, inbound: 1, metricIds: [sessionsUnique.id] }),
    cls('C', 'Customers', { depth: 2, metricIds: [customersAvg.id] }),
  ],
  edges: [{ from: 'O', to: 'S' }],
  metrics: [ordersKey, ordersUnique, sessionsUnique, customersAvg],
} as Model;

export const details = new Map<string, MartDetail>([
  ['O', { id: 'O', title: 'Orders', fields: [
    f('id', 'STRING', { isPrimaryKey: true }), f('status', 'STRING'), f('paid', 'BOOLEAN'),
    f('revenue', 'FLOAT', { alias: 'Revenue', description: 'Gross revenue' }), f('date', 'DATE'),
    f('margin', 'FLOAT', { calculated: { formula: 'a/b', level: 'metric' } }),
  ] }],
  ['S', { id: 'S', title: 'Sessions', fields: [f('id', 'STRING', { isPrimaryKey: true }), f('source', 'STRING'), f('date', 'DATE')] }],
  ['C', { id: 'C', title: 'Customers', fields: [f('name', 'STRING'), f('score', 'FLOAT')] }],
]);

export const blendables = new Map<string, Blendable>([
  ['O', { availableSources: [{ aliasPath: 'sessions', dataMartId: 'S', title: 'Sessions', isAccessibleForReporting: true }], mainUniqueCountKeyFields: ['id'], blendedFields: ['source', 'date', 'id'].map((n) => ({ name: `sessions__${n}`, aliasPath: 'sessions', originalFieldName: n })) }],
]);

/** The same model with four more driver classes: seven in all. */
export const modelWith7 = {
  ...model,
  classes: [...model.classes, ...['x1', 'x2', 'x3', 'x4'].map((id) => cls(id, id, { depth: 3 }))],
} as Model;

const factOf = (id: string) => ({ martId: id, measure: { field: 'id', fn: 'COUNT_DISTINCT' as const }, dateField: 'date', kind: 'flow' as const, alias: id });

/** The goal that makes the class of this Data Mart the critical class of `flowOf`. */
export const goalFor = (martId: string) => ({ ...factOf(martId), plan: null });

/** A saved value flow: one class per id, each leading to the next, so the last id is the critical class and the first is the farthest from it. Each class takes its entity from the Data Mart of the same id and holds one metric on it. */
export const flowOf = (ids: string[]): FlowSettings => ({
  classes: ids.map((id, order) => ({
    id: `fc-${id}`, name: id, entityMartId: id, order, dimensions: [],
    metrics: [{ id: `${id}:id:COUNT_DISTINCT`, name: id, fact: factOf(id), plan: null, forecast: null, format: 'number', currency: null, onCard: true, recommended: false }],
  })),
  links: ids.slice(1).map((id, i) => ({ id: `fl-${i}`, from: { classId: `fc-${ids[i]}`, metricId: null }, to: { classId: `fc-${id}`, metricId: null }, name: '' })),
});
