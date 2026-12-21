import { ChartColumnStacked, Funnel, FunnelX, Gauge, Layers, SquareStack, X } from 'lucide-react';
import type { Model } from '../types';
import type { MartDetail } from '../owox/sources';
import type { FlowMenuItem } from './FlowMenu';
import { OTHER_KEY, TOTAL_KEY, labelOf } from './keys';
import { excludeRule, includeRule } from './rules';
import { metricOptions, stackOptions } from './steps';
import type { FlowMetric, FlowRule, FlowStep, FlowStepPrefs } from './types';

const sameMetric = (a: FlowMetric, b: FlowMetric) => a.kind === b.kind && (a.kind !== 'metric' || a.metricId === (b as { metricId: string }).metricId);
const hintOf = (hint?: string) => (hint ? { hint } : {});

/** The step's Metric and Stack by choices; a new metric keeps the stack, a new stack keeps the metric. */
export function stepMenuItems(a: { step: FlowStep; prefs: FlowStepPrefs; model: Model; detail: MartDetail | undefined; onChange: (s: FlowStepPrefs) => void; remove?: { problem: string | null; onSelect: () => void } }): FlowMenuItem[] {
  const { step, prefs, model, detail, onChange, remove } = a;
  const { offered, others } = metricOptions(step.classId, model, detail);
  const metric: FlowMenuItem[] = [
    ...offered.map((o): FlowMenuItem => ({ kind: 'radio', label: o.label, checked: sameMetric(o.metric, prefs.metric), ...hintOf(o.hint), onSelect: () => onChange({ ...prefs, metric: o.metric }) })),
    ...others.map((o, i): FlowMenuItem => ({ kind: 'radio', label: o.label, checked: false, disabled: true, hint: 'No Sum or Count unique', ...(i === 0 && offered.length ? { separatorBefore: true } : {}), onSelect: () => {} })),
  ];
  const stack: FlowMenuItem[] = [
    { kind: 'radio', label: 'No stacking', checked: !prefs.stack, onSelect: () => { const { stack: _, ...rest } = prefs; onChange(rest); } },
    ...stackOptions(detail).map((f): FlowMenuItem => ({ kind: 'radio', label: f.label, checked: prefs.stack === f.path, ...hintOf(f.description), onSelect: () => onChange({ ...prefs, stack: f.path }) })),
  ];
  return [
    { kind: 'group', label: 'Metric', icon: Gauge, items: metric },
    { kind: 'group', label: 'Stack by', icon: ChartColumnStacked, items: stack },
    ...(remove ? [{ kind: 'action', label: 'Remove from flow', icon: X, disabled: !!remove.problem, ...hintOf(remove.problem ?? undefined), onSelect: remove.onSelect } satisfies FlowMenuItem] : []),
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
