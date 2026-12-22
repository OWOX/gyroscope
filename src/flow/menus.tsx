import { ChartColumnStacked, Funnel, FunnelX, Gauge, Layers, SquareStack, X } from 'lucide-react';
import type { Model } from '../types';
import type { MartDetail } from '../owox/sources';
import type { FlowMenuItem } from './FlowMenu';
import { OTHER_KEY, TOTAL_KEY, labelOf } from './keys';
import { excludeRule, includeRule } from './rules';
import { metricOptions, recommendedStacks, stackOptions, type MetricOption } from './steps';
import type { FlowClass } from '../value-flow/types';
import type { FlowMetric, FlowRule, FlowStep, FlowStepPrefs, StackField } from './types';

const sameMetric = (a: FlowMetric, b: FlowMetric) => a.kind === b.kind && (a.kind !== 'metric' || a.metricId === (b as { metricId: string }).metricId);
const hintOf = (hint?: string) => (hint ? { hint } : {});

/** The step's Metric and Stack by choices; a new metric keeps the stack, a new stack keeps the metric. With a class that recommends something, the recommended come first and the rest open under "Show all". */
export function stepMenuItems(a: { step: FlowStep; prefs: FlowStepPrefs; model: Model; detail: MartDetail | undefined; onChange: (s: FlowStepPrefs) => void; cls?: FlowClass; martTitle?: (id: string) => string; remove?: { problem: string | null; onSelect: () => void } }): FlowMenuItem[] {
  const { step, prefs, model, detail, onChange, cls, martTitle, remove } = a;
  const { offered, others } = metricOptions(step.classId, model, detail, cls, martTitle);
  const metricItem = (o: MetricOption): FlowMenuItem => ({ kind: 'radio', label: o.label, checked: sameMetric(o.metric, prefs.metric), ...hintOf(o.hint), onSelect: () => onChange({ ...prefs, metric: o.metric }) });
  const otherItems = (lead: boolean): FlowMenuItem[] => others.map((o, i): FlowMenuItem => ({ kind: 'radio', label: o.label, checked: false, disabled: true, hint: o.hint, ...(i === 0 && lead ? { separatorBefore: true } : {}), onSelect: () => {} }));
  const hasRecommended = offered.some((o) => o.recommended && o.metric.kind !== 'uniqueCount');
  const front = hasRecommended ? [...offered.filter((o) => o.recommended), ...offered.filter((o) => !o.recommended && sameMetric(o.metric, prefs.metric))] : offered;
  const rest = hasRecommended ? offered.filter((o) => !front.includes(o)) : [];
  const more: FlowMenuItem[] = hasRecommended ? [...rest.map(metricItem), ...otherItems(rest.length > 0)] : [];
  const metric: FlowMenuItem[] = hasRecommended
    ? [...front.map(metricItem), ...(more.length ? [{ kind: 'expand', label: 'Show all', items: more } satisfies FlowMenuItem] : [])]
    : [...offered.map(metricItem), ...otherItems(offered.length > 0)];

  const fields = stackOptions(detail);
  const recommended = recommendedStacks(detail, cls);
  const stackItem = (f: StackField): FlowMenuItem => ({ kind: 'radio', label: f.label, checked: prefs.stack === f.path, ...hintOf(f.description), onSelect: () => onChange({ ...prefs, stack: f.path }) });
  const noStacking: FlowMenuItem = { kind: 'radio', label: 'No stacking', checked: !prefs.stack, onSelect: () => { const { stack: _, ...rest2 } = prefs; onChange(rest2); } };
  const stack: FlowMenuItem[] = (() => {
    if (recommended.length === 0) return [noStacking, ...fields.map(stackItem)];
    const rec = new Set(recommended.map((f) => f.path));
    const ordered = [...recommended, ...fields.filter((f) => !rec.has(f.path) && f.path === prefs.stack)];
    const left = fields.filter((f) => !ordered.some((o) => o.path === f.path));
    return [noStacking, ...ordered.map(stackItem), ...(left.length ? [{ kind: 'expand', label: 'Show all', items: left.map(stackItem) } satisfies FlowMenuItem] : [])];
  })();
  return [
    { kind: 'group', label: 'Metric', icon: Gauge, items: metric },
    { kind: 'group', label: 'Stack by', icon: ChartColumnStacked, items: stack },
    ...(remove ? [{ kind: 'action', label: 'Remove from funnel', icon: X, disabled: !!remove.problem, ...hintOf(remove.problem ?? undefined), onSelect: remove.onSelect } satisfies FlowMenuItem] : []),
  ];
}

const FILTER_HINT = 'Keeps only the rows that match';
const SLICE_HINT = 'Keeps every row and narrows this Data Mart before the join';

/** A node's Collapse or Expand (not for the critical class, whose ribbons go nowhere), and Include and Exclude for a stacked value. */
export function nodeMenuItems(a: { step: FlowStep; index: number; critical: boolean; key: string; joined: boolean; collapsed: boolean; onCollapse: () => void; onRule: (r: FlowRule) => void }): FlowMenuItem[] {
  const { step, critical, key, joined, collapsed, onCollapse, onRule } = a;
  const items: FlowMenuItem[] = [];
  if (!critical) items.push({ kind: 'action', label: collapsed ? 'Expand' : 'Collapse', icon: SquareStack, onSelect: onCollapse });
  if (step.stack && key !== OTHER_KEY && key !== TOTAL_KEY) {
    const name = labelOf(key);
    const rule = (label: string, icon: typeof Funnel, make: (slice: boolean) => FlowRule): FlowMenuItem => (joined
      ? { kind: 'group', label, icon, items: [
        { kind: 'action', label: 'Filter', icon: Funnel, hint: FILTER_HINT, onSelect: () => onRule(make(false)) },
        { kind: 'action', label: 'Slice', icon: Layers, hint: SLICE_HINT, onSelect: () => onRule(make(true)) },
      ] }
      : { kind: 'action', label, icon, onSelect: () => onRule(make(false)) });
    items.push(rule(`Include ${name}`, Funnel, (slice) => includeRule(step, key, slice)));
    items.push(rule(`Exclude ${name}`, FunnelX, (slice) => excludeRule(step, key, slice)));
  }
  return items;
}
