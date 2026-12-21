import type { MetricDef, Model } from '../types';
import { flattenFields, type MartDetail } from '../owox/sources';
import { fieldAt, typeCategory } from '../model/aggregations';
import { cardMetricName, fieldLabel, metricName } from '../model/metricName';
import type { FlowMetric, FlowStep, FlowStepPrefs, StackField } from './types';

/** `id` is the card metric the option stands for. */
export interface MetricOption { id: string; metric: FlowMetric; label: string; hint?: string }
export interface MetricOptions { offered: MetricOption[]; others: { id: string; label: string }[] }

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
