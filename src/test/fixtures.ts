import type { Model } from '../types';

export const model: Model = {
  version: 3, inputHash: 'h', builtAt: 'b1', builtBy: 'u', editedAt: null, editedBy: null,
  goal: { classId: 'a', metricId: null, goalMartId: 'a', viaFallback: false },
  classes: [{ id: 'a', martId: 'a', title: 'A', contexts: [], depth: 0, keyMetricId: null, metricIds: [], shown: true, core: false, inbound: 0 }],
  edges: [], metrics: [],
};

/** Seeds the shared model doc without the conflict check. */
export const seedShared = (store: { collections<T>(name: string): { put(id: string, doc: T): Promise<unknown> } }, m: Model) => store.collections<Model>('ontology_project').put('current', m);

/** A schema field for a fixture Data Mart. */
export const fxField = (name: string, type: string, over: object = {}) => ({ name, type, isPrimaryKey: false, ...over });
/** A fixture Data Mart; `sources` are the joins OWOX offers from it (aliasPath → Data Mart id). */
export const fxMart = (id: string, fields: object[], sources: { aliasPath: string; dataMartId: string; isAccessibleForReporting?: boolean }[] = [], key?: string | string[]): import('../model/graph').MartNode => ({
  id, title: id[0]!.toUpperCase() + id.slice(1), contexts: [],
  detail: { id, title: id, fields: fields as never },
  blendable: { availableSources: sources.map((s) => ({ isAccessibleForReporting: true, ...s, title: s.dataMartId })), mainUniqueCountKeyFields: key === undefined ? [] : [key].flat(), blendedFields: [] },
});
/** A graph over the given fixture Data Marts. */
export const fxGraph = (nodes: import('../model/graph').MartNode[]): import('../model/graph-load').Graph => ({
  inputs: { projectDescription: null, contexts: [], contextsOk: true, marts: nodes.map((n) => ({ id: n.id, title: n.title, status: 'PUBLISHED', description: null, contexts: [], modifiedAt: '' })) },
  nodes, failed: new Map(),
});
