import type { CollectionsLike } from '../store/collections';
import type { Model } from '../types';
import type { MartDetail } from '../owox/sources';
import { EMPTY_FLOW, FLOW_MAX, type FlowMetric, type FlowPrefs, type FlowRule, type FlowStepPrefs, type RuleOperator } from './types';
import { metricOptions, stackOptions } from './steps';
import { sameRule } from './rules';
import type { FlowSettings } from '../value-flow/types';

export const FLOW_DOC = 'flow';
const SELECTED_MAX = 20;
const OPERATORS: readonly RuleOperator[] = ['eq', 'neq', 'is_true', 'is_false', 'is_blank', 'is_not_blank'];

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function metricOf(v: unknown): FlowMetric | null {
  if (!isRecord(v)) return null;
  if (v.kind === 'uniqueCount') return { kind: 'uniqueCount' };
  return v.kind === 'metric' && typeof v.metricId === 'string' ? { kind: 'metric', metricId: v.metricId } : null;
}

function stepOf(v: unknown): FlowStepPrefs | null {
  if (!isRecord(v)) return null;
  const metric = metricOf(v.metric);
  return metric ? { metric, ...(typeof v.stack === 'string' ? { stack: v.stack } : {}) } : null;
}

function ruleOf(v: unknown): FlowRule | null {
  if (!isRecord(v) || typeof v.classId !== 'string' || typeof v.field !== 'string' || typeof v.slice !== 'boolean') return null;
  const operator = OPERATORS.find((o) => o === v.operator);
  if (!operator) return null;
  if ((operator === 'eq' || operator === 'neq') && typeof v.value !== 'string') return null;
  return { classId: v.classId, field: v.field, operator, ...(typeof v.value === 'string' ? { value: v.value } : {}), slice: v.slice };
}

/** A saved doc (`v: 1`) checked field by field, wrong parts dropped; anything else is the empty flow. */
export function readFlowPrefs(raw: unknown): FlowPrefs {
  if (!isRecord(raw) || raw.v !== 1) return EMPTY_FLOW;
  const selected = [...new Set((Array.isArray(raw.selected) ? raw.selected : []).filter((x): x is string => typeof x === 'string'))].slice(0, SELECTED_MAX);
  const shown = Array.isArray(raw.shown) ? [...new Set(raw.shown.filter((x): x is string => typeof x === 'string'))].slice(0, FLOW_MAX) : null;
  const steps: Record<string, FlowStepPrefs> = {};
  if (isRecord(raw.steps)) for (const [id, s] of Object.entries(raw.steps)) { const step = stepOf(s); if (step) steps[id] = step; }
  const collapsed = (Array.isArray(raw.collapsed) ? raw.collapsed : [])
    .filter((c): c is { classId: string; key: string } => isRecord(c) && typeof c.classId === 'string' && typeof c.key === 'string')
    .map((c) => ({ classId: c.classId, key: c.key }));
  const rules = (Array.isArray(raw.rules) ? raw.rules : []).flatMap((r) => { const rule = ruleOf(r); return rule ? [rule] : []; });
  return { on: raw.on === true, selected, shown, steps, collapsed, rules };
}

export async function loadFlowPrefs(store: CollectionsLike): Promise<FlowPrefs> {
  try {
    return readFlowPrefs((await store.collections<unknown>('preferences').get(FLOW_DOC))?.document);
  } catch {
    return EMPTY_FLOW;
  }
}

export async function saveFlowPrefs(store: CollectionsLike, p: FlowPrefs): Promise<void> {
  await store.collections<unknown>('preferences').put(FLOW_DOC, { ...p, v: 1 });
}

/** Drops what the model or the live schema no longer has. Classes without a detail are kept. Returns `p` itself when nothing changed. */
export function cleanFlowPrefs(p: FlowPrefs, model: Model, details: ReadonlyMap<string, MartDetail>, flow?: FlowSettings | null): FlowPrefs {
  const known = new Set(model.classes.map((c) => c.id));
  const stackPaths = (id: string) => (details.has(id) ? new Set(stackOptions(details.get(id)).map((f) => f.path)) : null);
  let changed = false;

  const selected = p.selected.filter((id) => known.has(id));
  if (selected.length !== p.selected.length) changed = true;

  const steps: Record<string, FlowStepPrefs> = {};
  for (const [id, s] of Object.entries(p.steps)) {
    if (!known.has(id)) { changed = true; continue; }
    const detail = details.get(id);
    if (detail) {
      const offered = metricOptions(id, model, detail, flow?.classes.find((c) => c.entityMartId === id)).offered;
      const ok = offered.some((o) => o.metric.kind === s.metric.kind && (s.metric.kind !== 'metric' || (o.metric as { metricId: string }).metricId === s.metric.metricId));
      if (!ok) { changed = true; continue; }
      if (s.stack !== undefined && !stackPaths(id)!.has(s.stack)) { changed = true; steps[id] = { metric: s.metric }; continue; }
    }
    steps[id] = s;
  }

  const collapsed = p.collapsed.filter((c) => known.has(c.classId));
  if (collapsed.length !== p.collapsed.length) changed = true;
  const rules = p.rules.filter((r) => known.has(r.classId) && (stackPaths(r.classId)?.has(r.field) ?? true));
  if (rules.length !== p.rules.length) changed = true;

  return changed ? { ...p, selected, steps, collapsed, rules } : p;
}

export const setOn = (p: FlowPrefs, on: boolean): FlowPrefs => ({ ...p, on });

/** A new Stack by makes other nodes, so the step's collapsed nodes go. */
export function setStepPrefs(p: FlowPrefs, classId: string, s: FlowStepPrefs): FlowPrefs {
  const stackChanged = p.steps[classId]?.stack !== s.stack;
  return { ...p, steps: { ...p.steps, [classId]: s }, collapsed: stackChanged ? p.collapsed.filter((c) => c.classId !== classId) : p.collapsed };
}

export const isCollapsed = (p: FlowPrefs, classId: string, key: string): boolean => p.collapsed.some((c) => c.classId === classId && c.key === key);
export const toggleCollapsed = (p: FlowPrefs, classId: string, key: string): FlowPrefs => ({
  ...p,
  collapsed: isCollapsed(p, classId, key) ? p.collapsed.filter((c) => !(c.classId === classId && c.key === key)) : [...p.collapsed, { classId, key }],
});

const opposite: Partial<Record<RuleOperator, RuleOperator>> = { eq: 'neq', neq: 'eq', is_true: 'is_false', is_false: 'is_true', is_blank: 'is_not_blank', is_not_blank: 'is_blank' };

/** A same rule is not added twice; Include of a value replaces an Exclude of it and the other way round. */
export function addRule(p: FlowPrefs, r: FlowRule): FlowPrefs {
  if (p.rules.some((x) => sameRule(x, r))) return p;
  const flip = { ...r, operator: opposite[r.operator]! };
  return { ...p, rules: [...p.rules.filter((x) => !sameRule(x, flip)), r] };
}
export const removeRule = (p: FlowPrefs, index: number): FlowPrefs => ({ ...p, rules: p.rules.filter((_, i) => i !== index) });
