import { describe, expect, it, vi } from 'vitest';
import { Funnel } from 'lucide-react';
import { details, model } from './fixtures.test-util';
import { OTHER_KEY, TOTAL_KEY } from './keys';
import { nodeMenuItems, stepMenuItems } from './menus';
import { excludeRule, includeRule } from './rules';
import type { FlowMenuItem } from './FlowMenu';
import type { FlowStep, FlowStepPrefs } from './types';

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

  it('ends with Remove from flow, dimmed with its reason', () => {
    const onSelect = vi.fn();
    const items = stepMenuItems({ step: orders, prefs, model, detail: details.get('O'), onChange: vi.fn(), remove: { problem: 'A flow needs 2 or more classes', onSelect } });
    expect(items.at(-1)).toMatchObject({ kind: 'action', label: 'Remove from flow', disabled: true, hint: 'A flow needs 2 or more classes' });
    const free = stepMenuItems({ step: orders, prefs, model, detail: details.get('O'), onChange: vi.fn(), remove: { problem: null, onSelect } }).at(-1)!;
    expect(free).toMatchObject({ label: 'Remove from flow', disabled: false });
    if (free.kind === 'action') free.onSelect();
    expect(onSelect).toHaveBeenCalled();
  });

  it('the critical class has no Remove from flow', () => {
    expect(build().items.map((i) => i.label)).not.toContain('Remove from flow');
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
