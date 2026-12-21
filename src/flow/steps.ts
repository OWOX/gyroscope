import type { MetricDef, Model, ProjectSettingsV5 } from '../types';
import { flattenFields, type Blendable, type MartDetail } from '../owox/sources';
import { fieldAt, typeCategory } from '../model/aggregations';
import { cardMetricName, fieldLabel, metricName } from '../model/metricName';
import { joinOf } from './join';
import { criticalClass } from '../value-flow/rules';
import { defaultPath } from '../value-flow/tree';
import type { FlowSettings } from '../value-flow/types';
import { FLOW_MAX, FLOW_MIN, type FlowMetric, type FlowStep, type FlowStepPrefs, type StackField } from './types';

/** `id` is the card metric the option stands for. */
export interface MetricOption { id: string; metric: FlowMetric; label: string; hint?: string }
export interface MetricOptions { offered: MetricOption[]; others: { id: string; label: string }[] }

/** Interim until the flow view reads the tree: the default path's entity Data Marts that are classes on the canvas, left to right. */
export function stepOrder(model: Model, flow: FlowSettings | null, goal: ProjectSettingsV5['goal']): string[] {
  if (!flow) return [];
  const byId = new Map(flow.classes.map((c) => [c.id, c]));
  const known = new Set(model.classes.map((c) => c.id));
  const path = defaultPath(flow, criticalClass(flow, goal)?.id ?? null, () => true, FLOW_MAX);
  return path.flatMap((id) => { const m = byId.get(id)?.entityMartId; return m && known.has(m) ? [m] : []; }).reverse();
}

const metricsOf = (classId: string, model: Model): MetricDef[] => {
  const byId = new Map(model.metrics.map((m) => [m.id, m]));
  const cls = model.classes.find((c) => c.id === classId);
  return (cls?.metricIds ?? []).flatMap((id) => byId.get(id) ?? []);
};

const uniqueCountOf = (classId: string, model: Model): MetricDef | undefined =>
  metricsOf(classId, model).find((m) => m.isUniqueCount);

/** The card metric a step metric stands for. */
export function stepMetricId(classId: string, model: Model, metric: FlowMetric): string | undefined {
  return metric.kind === 'metric' ? metric.metricId : uniqueCountOf(classId, model)?.id;
}

/** What a step can add up, from the card's own metrics in card order: its Count, and the Sum and Count unique ones; the rest are listed dimmed. Named as the card names them. */
export function metricOptions(classId: string, model: Model, detail: MartDetail | undefined): MetricOptions {
  const offered: MetricOption[] = [];
  const others: { id: string; label: string }[] = [];
  for (const m of metricsOf(classId, model)) {
    const label = cardMetricName(m, detail);
    const hint = (!m.isUniqueCount && detail && fieldAt(detail, m.measure.field)?.description) || m.description || undefined;
    if (m.isUniqueCount) offered.push({ id: m.id, metric: { kind: 'uniqueCount' }, label, ...(hint ? { hint } : {}) });
    else if (!m.ratio && (m.measure.fn === 'SUM' || m.measure.fn === 'COUNT_DISTINCT')) offered.push({ id: m.id, metric: { kind: 'metric', metricId: m.id }, label, ...(hint ? { hint } : {}) });
    else others.push({ id: m.id, label });
  }
  return { offered, others };
}

const sameMetric = (a: FlowMetric, b: FlowMetric) => a.kind === b.kind && (a.kind !== 'metric' || a.metricId === (b as { metricId: string }).metricId);

/** The card's key metric when it is offered, else the first offered metric in card order, else null. */
export function defaultMetric(classId: string, model: Model, detail: MartDetail | undefined): FlowMetric | null {
  const { offered } = metricOptions(classId, model, detail);
  const key = model.classes.find((c) => c.id === classId)?.keyMetricId;
  return (offered.find((o) => o.id === key) ?? offered[0])?.metric ?? null;
}

/** Text and boolean fields a step can stack by: no keys, no metric-level calculated fields. */
export function stackOptions(detail: MartDetail | undefined): StackField[] {
  if (!detail) return [];
  return flattenFields(detail.fields).flatMap(({ path, field }) => {
    const cat = typeCategory(field.type);
    if ((cat !== 'string' && cat !== 'boolean') || field.isPrimaryKey) return [];
    if (field.calculated && field.calculated.level !== 'column') return [];
    return [{ path, label: fieldLabel(field.alias, path), boolean: cat === 'boolean', ...(field.description ? { description: field.description } : {}) }];
  });
}

/** One step against the model and the live schema; null when it has no metric a flow can add up. */
export function resolveStep(classId: string, prefs: FlowStepPrefs | undefined, model: Model, detail: MartDetail | undefined): FlowStep | null {
  const cls = model.classes.find((c) => c.id === classId);
  if (!cls) return null;
  const { offered } = metricOptions(classId, model, detail);
  const fallback = defaultMetric(classId, model, detail);
  const chosen = (prefs && offered.find((o) => sameMetric(o.metric, prefs.metric))) || offered.find((o) => fallback && sameMetric(o.metric, fallback));
  if (!chosen) return null;
  const metric = chosen.metric;
  const def = metric.kind === 'metric' ? model.metrics.find((m) => m.id === metric.metricId) : undefined;
  if (metric.kind === 'metric' && !def) return null;
  const keyMetric = model.metrics.find((m) => m.id === cls.keyMetricId);
  const dateField = def ? def.dateField : (uniqueCountOf(classId, model)?.dateField ?? keyMetric?.dateField ?? null);
  const name = def ? metricName(def, detail) : '';
  const unit = !def ? cls.title : def.measure.fn === 'SUM' ? name : `unique ${name}`;
  const stack = prefs?.stack ? stackOptions(detail).find((f) => f.path === prefs.stack) ?? null : null;
  return { classId, martId: cls.martId, title: cls.title, metric, measure: def ? def.measure : null, metricLabel: chosen.label, unit, dateField, stack, parent: null, col: 0 };
}

/** The default path: each step leads to the next, one column each, and the last is the critical class. */
export const asChain = (steps: FlowStep[]): FlowStep[] => steps.map((s, i) => ({ ...s, parent: i + 1 < steps.length ? i + 1 : null, col: i }));

/** Why the Flow button is off, or null. Checks run in a fixed order and the first failure wins. */
export function flowBlocker(a: {
  range: boolean; flow: FlowSettings | null; goal: ProjectSettingsV5['goal']; model: Model; visibleIds: ReadonlySet<string> | null;
  details: ReadonlyMap<string, MartDetail> | undefined; blendables: ReadonlyMap<string, Blendable> | undefined;
}): string | null {
  if (!a.range) return 'Pick a date range to see a flow';
  if (!a.flow) return "An admin hasn't set up the value flow yet";
  const ids = stepOrder(a.model, a.flow, a.goal);
  if (ids.length < FLOW_MIN) return `The value flow needs ${FLOW_MIN} or more classes on the canvas`;
  if (ids.length > FLOW_MAX) return `A flow takes up to ${FLOW_MAX} classes`;
  const title = (id: string) => a.model.classes.find((c) => c.id === id)?.title ?? id;
  const hidden = ids.find((id) => a.visibleIds && !a.visibleIds.has(id));
  if (hidden !== undefined) return `You don't have access to ${title(hidden)}`;
  if (a.details) {
    const unread = ids.find((id) => !a.details!.has(id));
    if (unread !== undefined) return `You don't have access to ${title(unread)}`;
    const bare = ids.find((id) => defaultMetric(id, a.model, a.details!.get(id)) === null);
    if (bare !== undefined) return `${title(bare)} has no metric a flow can add up`;
  }
  if (a.blendables) {
    for (let i = 1; i < ids.length; i++) {
      const [x, y] = [ids[i - 1]!, ids[i]!];
      if (!joinOf(x, y, a.blendables)) return `${title(x)} and ${title(y)} have no relationship, so the flow can't join them`;
    }
  }
  return null;
}
