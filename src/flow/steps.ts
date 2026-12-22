import type { MetricChoice, MetricDef, Model } from '../types';
import type { FlowClass } from '../value-flow/types';
import { compositeFirstKey } from '../model/graph';
import { flattenFields, type MartDetail } from '../owox/sources';
import { fieldAt, typeCategory } from '../model/aggregations';
import { cardMetricName, fieldLabel, metricName } from '../model/metricName';
import type { FlowMetric, FlowStep, FlowStepPrefs, StackField } from './types';

/** `id` is the card metric the option stands for, or the Settings metric when it is not on the card. `fact` is set for a metric that is not on the card. */
export interface MetricOption { id: string; metric: FlowMetric; label: string; hint?: string; recommended: boolean; fact?: MetricChoice }
export interface MetricOptions { offered: MetricOption[]; others: { id: string; label: string; hint: string }[] }

const NOT_ADDABLE = 'No Sum or Count unique';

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

const withHint = (hint: string | undefined | false) => (hint ? { hint } : {});

/** What a step can add up. Without `cls`, the card's own metrics in card order: its Count, and the Sum and Count unique ones, the rest dimmed, named as the card names them. With `cls`, the card's Count and then every metric of the class from Settings, in Settings order. */
export function metricOptions(classId: string, model: Model, detail: MartDetail | undefined, cls?: FlowClass, martTitle?: (id: string) => string): MetricOptions {
  const offered: MetricOption[] = [];
  const others: MetricOptions['others'] = [];
  if (!cls) {
    for (const m of metricsOf(classId, model)) {
      const label = cardMetricName(m, detail);
      const hint = (!m.isUniqueCount && detail && fieldAt(detail, m.measure.field)?.description) || m.description || undefined;
      if (m.isUniqueCount) offered.push({ id: m.id, metric: { kind: 'uniqueCount' }, label, recommended: false, ...withHint(hint) });
      else if (!m.ratio && (m.measure.fn === 'SUM' || m.measure.fn === 'COUNT_DISTINCT')) offered.push({ id: m.id, metric: { kind: 'metric', metricId: m.id }, label, recommended: false, ...withHint(hint) });
      else others.push({ id: m.id, label, hint: NOT_ADDABLE });
    }
    return { offered, others };
  }
  const count = uniqueCountOf(classId, model);
  if (count) {
    const hint = count.description || undefined;
    offered.push({ id: count.id, metric: { kind: 'uniqueCount' }, label: cardMetricName(count, detail), recommended: true, ...withHint(hint) });
  }
  for (const fm of cls.metrics) {
    if (count && fm.id === count.id) continue;
    const onCard = model.metrics.find((m) => m.id === fm.id);
    const label = onCard ? cardMetricName(onCard, detail) : fm.name;
    if (fm.fact.martId !== cls.entityMartId) { others.push({ id: fm.id, label, hint: `Read from ${martTitle?.(fm.fact.martId) ?? fm.fact.martId}, not available in the funnel yet` }); continue; }
    const fn = fm.fact.measure.fn;
    // without OWOX's key list the card has no Count, but a count of a composite key's first field is still not a count of that one field
    if (detail && fm.fact.martId === cls.entityMartId && fn === 'COUNT_DISTINCT' && fm.fact.measure.field === compositeFirstKey(detail)) {
      offered.push({ id: fm.id, metric: { kind: 'uniqueCount' }, label: fm.name, recommended: fm.recommended });
      continue;
    }
    if (onCard?.ratio || (fn !== 'SUM' && fn !== 'COUNT_DISTINCT')) { others.push({ id: fm.id, label, hint: NOT_ADDABLE }); continue; }
    const field = detail ? fieldAt(detail, fm.fact.measure.field) : undefined;
    const gone = detail ? [fm.fact.measure.field, fm.fact.dateField].find((p) => p !== null && !fieldAt(detail, p)) : undefined;
    if (gone) { others.push({ id: fm.id, label, hint: `${gone} isn't in ${martTitle?.(cls.entityMartId) ?? detail?.title ?? cls.entityMartId} any more` }); continue; }
    const hint = onCard ? (field?.description || onCard.description || undefined) : field?.description;
    offered.push({ id: fm.id, metric: { kind: 'metric', metricId: fm.id }, label, recommended: fm.recommended, ...withHint(hint), ...(onCard ? {} : { fact: fm.fact }) });
  }
  return { offered, others };
}

const sameMetric = (a: FlowMetric, b: FlowMetric) => a.kind === b.kind && (a.kind !== 'metric' || a.metricId === (b as { metricId: string }).metricId);

/** With a flow class, the first recommended metric that is not the Count; else the card's key metric when it is offered, else the first offered metric, else null. */
export function defaultMetric(classId: string, model: Model, detail: MartDetail | undefined, cls?: FlowClass): FlowMetric | null {
  const { offered } = metricOptions(classId, model, detail, cls);
  if (cls) {
    const rec = offered.find((o) => o.recommended && o.metric.kind !== 'uniqueCount');
    if (rec) return rec.metric;
  }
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

/** The class's recommended dimensions that the Data Mart still has, in the admin's order. */
export function recommendedStacks(detail: MartDetail | undefined, cls: FlowClass | undefined): StackField[] {
  if (!cls) return [];
  const all = stackOptions(detail);
  return cls.dimensions.flatMap((path) => all.find((f) => f.path === path) ?? []);
}

/** One step against the model and the live schema; null when it has no metric a funnel can add up. `parent` and `col` are set by the caller. */
export function resolveStep(classId: string, prefs: FlowStepPrefs | undefined, model: Model, detail: MartDetail | undefined, flowClass?: FlowClass): FlowStep | null {
  const cls = model.classes.find((c) => c.id === classId);
  if (!cls) return null;
  const { offered } = metricOptions(classId, model, detail, flowClass);
  const fallback = defaultMetric(classId, model, detail, flowClass);
  const chosen = (prefs && offered.find((o) => sameMetric(o.metric, prefs.metric))) || offered.find((o) => fallback && sameMetric(o.metric, fallback));
  if (!chosen) return null;
  const metric = chosen.metric;
  const def = metric.kind === 'metric' ? model.metrics.find((m) => m.id === metric.metricId) : undefined;
  if (metric.kind === 'metric' && !def && !chosen.fact) return null;
  const keyMetric = model.metrics.find((m) => m.id === cls.keyMetricId);
  const measure = def ? def.measure : (chosen.fact?.measure ?? null);
  const dateField = def ? def.dateField : chosen.fact ? chosen.fact.dateField : (uniqueCountOf(classId, model)?.dateField ?? keyMetric?.dateField ?? null);
  const name = def ? metricName(def, detail) : chosen.label;
  const unit = !measure ? cls.title : measure.fn === 'SUM' ? name : `unique ${name}`;
  const stack = prefs?.stack ? stackOptions(detail).find((f) => f.path === prefs.stack) ?? null : null;
  return { classId, martId: cls.martId, title: cls.title, metric, measure, metricLabel: chosen.label, unit, dateField, stack, parent: null, col: 0 };
}
