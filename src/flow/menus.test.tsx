import { describe, expect, it, vi } from 'vitest';
import { Funnel } from 'lucide-react';
import { details, flowOf, model } from './fixtures.test-util';
import { OTHER_KEY, TOTAL_KEY } from './keys';
import { nodeMenuItems, stepMenuItems } from './menus';
import { excludeRule, includeRule } from './rules';
import type { FlowMenuItem } from './FlowMenu';
import type { FlowStep, FlowStepPrefs } from './types';
import type { FlowClass } from '../value-flow/types';

const orders: FlowStep = { classId: 'O', martId: 'O', title: 'Orders', metric: { kind: 'uniqueCount' }, measure: null, metricLabel: 'Count', unit: 'Orders', dateField: 'date', stack: { path: 'status', label: 'Status', boolean: false }, parent: null, col: 0 };
const unstacked: FlowStep = { ...orders, stack: null, parent: null, col: 0 };
const group = (items: FlowMenuItem[], label: string) => { const g = items.find((i) => i.label === label); if (g?.kind !== 'group') throw new Error(`no group ${label}`); return g; };

describe('stepMenuItems', () => {
  const prefs: FlowStepPrefs = { metric: { kind: 'uniqueCount' } };
  const build = (onChange = vi.fn(), p = prefs) => ({ onChange, items: stepMenuItems({ step: orders, prefs: p, model, detail: details.get('O'), onChange }) });

  it('has a Metric group and a Stack by group', () => {
    const { items } = build();
    expect(items.map((i) => [i.label, i.kind])).toEqual([['Metric', 'group'], ['Stack by', 'group']]);
    expect(group(items, 'Metric').icon).toBeDefined();
  });

  it('lists the offered metrics, checking the current one', () => {
    const { items } = build();
    const metric = group(items, 'Metric').items;
    expect(metric.map((i) => i.label)).toEqual(['Revenue', 'Count']);
    expect(metric.map((i) => i.kind === 'radio' && i.checked)).toEqual([false, true]);
  });

  it('ends with Remove from funnel, dimmed with its reason', () => {
    const onSelect = vi.fn();
    const items = stepMenuItems({ step: orders, prefs, model, detail: details.get('O'), onChange: vi.fn(), remove: { problem: 'A funnel needs 2 or more classes', onSelect } });
    expect(items.at(-1)).toMatchObject({ kind: 'action', label: 'Remove from funnel', disabled: true, hint: 'A funnel needs 2 or more classes' });
    const free = stepMenuItems({ step: orders, prefs, model, detail: details.get('O'), onChange: vi.fn(), remove: { problem: null, onSelect } }).at(-1)!;
    expect(free).toMatchObject({ label: 'Remove from funnel', disabled: false });
    if (free.kind === 'action') free.onSelect();
    expect(onSelect).toHaveBeenCalled();
  });

  it('the critical class has no Remove from funnel', () => {
    expect(build().items.map((i) => i.label)).not.toContain('Remove from funnel');
  });

  it('lists No stacking, then the stack fields', () => {
    const { items } = build();
    const stack = group(items, 'Stack by').items;
    expect(stack[0]).toMatchObject({ label: 'No stacking', checked: true });
    expect(stack.map((i) => i.label)).toContain('status');
  });

  it('keeps the metric when a stack is picked, and the stack when a metric is', () => {
    const { items, onChange } = build();
    const status = group(items, 'Stack by').items.find((i) => i.label === 'status')!;
    if (status.kind === 'radio') status.onSelect();
    expect(onChange).toHaveBeenLastCalledWith({ metric: { kind: 'uniqueCount' }, stack: 'status' });
    const again = build(vi.fn(), { metric: { kind: 'uniqueCount' }, stack: 'status' });
    const sum = group(again.items, 'Metric').items.find((i) => i.label === 'Revenue')!;
    if (sum.kind === 'radio') sum.onSelect();
    expect(again.onChange).toHaveBeenLastCalledWith({ metric: { kind: 'metric', metricId: 'O:revenue:SUM' }, stack: 'status' });
    const none = group(again.items, 'Stack by').items[0]!;
    if (none.kind === 'radio') none.onSelect();
    expect(again.onChange).toHaveBeenLastCalledWith({ metric: { kind: 'uniqueCount' } });
  });

  it('dims metrics a flow cannot add up, the first after a separator', () => {
    const onChange = vi.fn();
    const items = stepMenuItems({ step: { ...orders, classId: 'C', martId: 'C' }, prefs, model, detail: details.get('C'), onChange });
    const metric = group(items, 'Metric').items;
    const dimmed = metric.filter((i) => i.kind === 'radio' && i.disabled);
    expect(dimmed.length).toBeGreaterThan(0);
    expect(dimmed[0]).toMatchObject({ hint: 'No Sum or Count unique' });
  });
});

describe('recommended first', () => {
  const countId = 'O:id:COUNT_DISTINCT';
  const fm = (id: string, name: string, martId: string, field: string, fn: string, recommended = false) => ({
    id, name, fact: { martId, measure: { field, fn }, dateField: 'date', kind: 'flow', alias: name }, plan: null, forecast: null, format: 'number', currency: null, onCard: false, recommended,
  });
  const base = flowOf(['O']).classes[0]!;
  const withClass = (over: object) => ({ ...base, ...over }) as unknown as FlowClass;
  const rich = withClass({
    dimensions: ['paid', 'gone'],
    metrics: [fm(countId, 'Orders', 'O', 'id', 'COUNT_DISTINCT'), fm('O:revenue:SUM', 'Revenue', 'O', 'revenue', 'SUM'), fm('O:status:COUNT_DISTINCT', 'Statuses', 'O', 'status', 'COUNT_DISTINCT', true), fm('O:margin:AVG', 'Rate', 'O', 'margin', 'AVG'), fm('A:spend:SUM', 'Spend', 'A', 'spend', 'SUM')],
  });
  const items = (cls: FlowClass | undefined, prefs: FlowStepPrefs = { metric: { kind: 'uniqueCount' } }) =>
    stepMenuItems({ step: orders, prefs, model, detail: details.get('O'), onChange: vi.fn(), cls, martTitle: (id) => `Mart ${id}` });
  const labels = (list: FlowMenuItem[]) => list.map((i) => i.label);
  const expand = (list: FlowMenuItem[]) => { const e = list.find((i) => i.kind === 'expand'); if (e?.kind !== 'expand') throw new Error('no expand'); return e; };

  it('Metric lists recommended first, then Show all with the rest', () => {
    const metric = group(items(rich), 'Metric').items;
    expect(labels(metric)).toEqual(['Count', 'Statuses', 'Show all']);
    expect(labels(expand(metric).items)).toEqual(['Revenue', 'Rate', 'Spend']);
    expect(expand(metric).items.map((i) => i.kind === 'radio' && !!i.disabled)).toEqual([false, true, true]);
    expect(expand(metric).items[2]).toMatchObject({ hint: 'Read from Mart A, not available in the funnel yet' });
  });

  it('Metric keeps the current choice visible when it is not recommended', () => {
    const metric = group(items(rich, { metric: { kind: 'metric', metricId: 'O:revenue:SUM' } }), 'Metric').items;
    expect(labels(metric)).toEqual(['Count', 'Statuses', 'Revenue', 'Show all']);
    expect(metric[2]).toMatchObject({ checked: true });
    expect(labels(expand(metric).items)).toEqual(['Rate', 'Spend']);
  });

  it('Metric has no Show all when the class recommends nothing', () => {
    const plain = withClass({ metrics: rich.metrics.map((m) => ({ ...m, recommended: false })) });
    const metric = group(items(plain), 'Metric').items;
    expect(labels(metric)).toEqual(['Count', 'Revenue', 'Statuses', 'Rate', 'Spend']);
    expect(metric.some((i) => i.kind === 'expand')).toBe(false);
  });

  it('Metric has no Show all when every recommended metric is gone', () => {
    const dead = withClass({ metrics: rich.metrics.map((m) => (m.recommended ? { ...m, fact: { ...m.fact, measure: { field: 'gone', fn: 'COUNT_DISTINCT' } } } : m)) });
    const metric = group(items(dead), 'Metric').items;
    expect(labels(metric)).toEqual(['Count', 'Revenue', 'Statuses', 'Rate', 'Spend']);
    expect(metric.some((i) => i.kind === 'expand')).toBe(false);
    expect(metric[2]).toMatchObject({ disabled: true, hint: "gone isn't in Mart O any more" });
  });

  it('Stack by lists recommended dimensions first, then Show all', () => {
    const stack = group(items(rich), 'Stack by').items;
    expect(labels(stack)).toEqual(['No stacking', 'paid', 'Show all']);
    expect(labels(expand(stack).items)).toEqual(['status']);
  });

  it('Stack by keeps the current field visible when it is not recommended', () => {
    const stack = group(items(rich, { metric: { kind: 'uniqueCount' }, stack: 'status' }), 'Stack by').items;
    expect(labels(stack)).toEqual(['No stacking', 'paid', 'status']);
  });

  it('Stack by has no Show all when every recommended dimension is gone', () => {
    const stack = group(items(withClass({ dimensions: ['gone'], metrics: rich.metrics })), 'Stack by').items;
    expect(labels(stack)).toEqual(['No stacking', 'status', 'paid']);
  });
});

describe('nodeMenuItems', () => {
  const run = (over: Partial<Parameters<typeof nodeMenuItems>[0]> = {}) => {
    const onRule = vi.fn(); const onCollapse = vi.fn();
    const items = nodeMenuItems({ step: orders, index: 0, critical: false, key: 'paid', joined: false, collapsed: false, onCollapse, onRule, ...over });
    return { items, onRule, onCollapse };
  };

  it('offers Collapse or Expand, not on the critical class', () => {
    expect(run().items[0]).toMatchObject({ kind: 'action', label: 'Collapse' });
    expect(run({ collapsed: true }).items[0]).toMatchObject({ label: 'Expand' });
    expect(run({ critical: true }).items.map((i) => i.label)).not.toContain('Collapse');
  });

  it('offers no Include or Exclude on Other, Total or an unstacked step', () => {
    for (const items of [run({ key: OTHER_KEY }).items, run({ key: TOTAL_KEY }).items, run({ step: unstacked }).items]) {
      expect(items.map((i) => i.label).filter((l) => /clude/.test(l))).toEqual([]);
    }
  });

  it('adds plain Include and Exclude filters when not joined', () => {
    const { items, onRule } = run();
    expect(items.map((i) => i.label)).toEqual(['Collapse', 'Include paid', 'Exclude paid']);
    const inc = items[1]!;
    if (inc.kind === 'action') inc.onSelect();
    expect(onRule).toHaveBeenLastCalledWith(includeRule(orders, 'paid', false));
    const exc = items[2]!;
    if (exc.kind === 'action') exc.onSelect();
    expect(onRule).toHaveBeenLastCalledWith(excludeRule(orders, 'paid', false));
    expect(inc).toMatchObject({ icon: Funnel });
  });

  it('offers Filter and Slice when joined', () => {
    const { items, onRule } = run({ joined: true });
    const inc = group(items, 'Include paid');
    expect(inc.items.map((i) => [i.label, i.kind === 'action' && i.hint])).toEqual([['Filter', 'Keeps only the rows that match'], ['Slice', 'Keeps every row and narrows this Data Mart before the join']]);
    const slice = inc.items[1]!;
    if (slice.kind === 'action') slice.onSelect();
    expect(onRule).toHaveBeenLastCalledWith(includeRule(orders, 'paid', true));
    const exc = group(items, 'Exclude paid').items[0]!;
    if (exc.kind === 'action') exc.onSelect();
    expect(onRule).toHaveBeenLastCalledWith(excludeRule(orders, 'paid', false));
  });
});
