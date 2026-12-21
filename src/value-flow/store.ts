import { metricId } from '../model/derive';
import { choiceOf, measureOf, planOf } from '../store/settings';
import type { ForecastDef, MetricFormat } from '../types';
import type { FlowClass, FlowForecast, FlowLink, FlowMetric, FlowSettings } from './types';

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : null);
const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const FORMATS: MetricFormat[] = ['number', 'percent', 'currency'];

const forecastDefOf = (v: unknown): ForecastDef | null => {
  const f = obj(v); const measure = measureOf(f?.measure);
  return f && str(f.martId) && measure && str(f.dateField) ? { martId: f.martId, measure, dateField: f.dateField } : null;
};
const forecastOf = (v: unknown): FlowForecast => {
  const f = obj(v);
  if (f?.kind === 'trend') return { kind: 'trend' };
  if (f?.kind === 'mart') { const def = forecastDefOf(f.def); return def ? { kind: 'mart', def } : null; }
  return null;
};

const metricOf = (v: unknown): FlowMetric | null => {
  const m = obj(v); const fact = choiceOf(m?.fact);
  if (!m || !fact) return null;
  return {
    id: metricId(fact.martId, fact.measure), name: str(m.name) ? m.name : fact.alias, fact, plan: planOf(m.plan), forecast: forecastOf(m.forecast),
    format: FORMATS.includes(m.format as MetricFormat) ? (m.format as MetricFormat) : 'number',
    currency: str(m.currency) ? m.currency : null, onCard: m.onCard === true, recommended: m.recommended === true,
  };
};
const classOf = (v: unknown): FlowClass | null => {
  const c = obj(v);
  if (!c || !str(c.id) || !str(c.name) || !str(c.entityMartId)) return null;
  return {
    id: c.id, name: c.name, entityMartId: c.entityMartId, order: typeof c.order === 'number' && Number.isFinite(c.order) ? c.order : 0,
    metrics: list(c.metrics).map(metricOf).filter((m): m is FlowMetric => !!m),
    dimensions: list(c.dimensions).filter((d): d is string => typeof d === 'string'),
  };
};
const endOf = (v: unknown): FlowLink['from'] | null => { const e = obj(v); return e && str(e.classId) ? { classId: e.classId, metricId: str(e.metricId) ? e.metricId : null } : null; };

/** The stored flow, read as a tree: no stages, one outgoing link per class. null only when `raw` isn't an object; malformed items drop, valid ones stay. */
export function readFlow(raw: unknown): FlowSettings | null {
  const r = obj(raw);
  if (!r) return null;
  const seen = new Set<string>();
  // one class per entity Data Mart: a later class on the same one is dropped
  const classes = list(r.classes).map(classOf).filter((c): c is FlowClass => !!c && !seen.has(c.entityMartId) && !!seen.add(c.entityMartId));
  const ids = new Set(classes.map((c) => c.id));
  const leading = new Set<string>();
  const links = list(r.links).flatMap((l): FlowLink[] => {
    const x = obj(l); const from = endOf(x?.from); const to = endOf(x?.to);
    if (!x || !str(x.id) || !from || !to || !ids.has(from.classId) || !ids.has(to.classId) || from.classId === to.classId || leading.has(from.classId)) return [];
    leading.add(from.classId);
    return [{ id: x.id, from, to, name: typeof x.name === 'string' ? x.name : '' }];
  });
  return { classes, links };
}

/** A stable random id: the prefix plus 8 base36 chars. */
export function newId(prefix: string): string {
  let s = '';
  while (s.length < 8) s += Math.random().toString(36).slice(2);
  return prefix + s.slice(0, 8);
}

/** The flow with each class named after its entity Data Mart's current title. A class whose Data Mart `titleOf` doesn't know keeps its stored name. Returns `flow` itself when no name changes. */
export function titleClasses<T extends FlowSettings | null | undefined>(flow: T, titleOf: (martId: string) => string | undefined): T | FlowSettings {
  if (!flow) return flow;
  const classes = flow.classes.map((c) => { const t = titleOf(c.entityMartId); return t && t !== c.name ? { ...c, name: t } : c; });
  return classes.some((c, i) => c !== flow.classes[i]) ? { ...flow, classes } : flow;
}
