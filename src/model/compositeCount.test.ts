import { expect, test } from 'vitest';
import { fxField, fxGraph, fxMart } from '../test/fixtures';
import { EMPTY_SETUP } from '../store/settings';
import { fakeOwox } from '../owox/fake';
import { rangeFor } from '../lib/dates';
import { computeMetric } from '../metrics/compute';
import { metricOptions, resolveStep } from '../flow/steps';
import type { FlowClass } from '../value-flow/types';
import type { MetricChoice, ProjectSettingsV5 } from '../types';
import { deriveModel } from './derive';
import { connectedKeyPaths, hasPrimaryKey } from './graph';

const pk = (n: string, over: object = {}) => fxField(n, 'STRING', { isPrimaryKey: true, ...over });
const fields = [pk('month'), pk('customer_id'), fxField('revenue', 'NUMERIC'), fxField('date', 'DATE')];
const two = fxGraph([fxMart('fact', fields, [], ['month', 'customer_id'])]);
const lost = fxGraph([fxMart('fact', fields, [], [])]);
const count = (field: string): MetricChoice => ({ martId: 'fact', measure: { field, fn: 'COUNT_DISTINCT' }, dateField: 'date', kind: 'flow', alias: 'Rows' });
const goalOf = (c: MetricChoice) => ({ ...c, plan: null });
const build = (s: ProjectSettingsV5, g: typeof two) => { const d = deriveModel(s, g); if (!d.ok) throw new Error(d.blocked.detail); return d.model; };
const spec = rangeFor('last_7d', new Date('2026-10-24T10:00:00Z'));
const flowClass = (...metrics: FlowClass['metrics']): FlowClass => ({ id: 'c', name: 'Fact', entityMartId: 'fact', order: 0, metrics, dimensions: [] });
const flowMetric = (c: MetricChoice, onCard: boolean): FlowClass['metrics'][number] => ({ id: `fact:${c.measure.field}:COUNT_DISTINCT`, name: 'Rows', fact: c, plan: null, forecast: null, format: 'number', currency: null, onCard, recommended: false });

test('a starred count of a composite class is the unique count: it keeps its own name and is read through uniqueCount in both views', async () => {
  const model = build({ ...EMPTY_SETUP, goal: goalOf(count('month')) }, two);
  const goal = model.metrics.find((m) => m.id === model.goal.metricId)!;
  expect(goal).toMatchObject({ id: 'fact:month:COUNT_DISTINCT', isUniqueCount: true, alias: 'Rows', role: 'critical' });
  const seen: Record<string, unknown>[] = [];
  const owox = fakeOwox({ projectDescription: null, contexts: [], marts: [], details: {}, blendables: {}, rows: (_id, o) => { seen.push(o); return o.dateTrunc ? [{ date: '2026-10-20', 'Unique Count': 4 }] : [{ 'Unique Count': 4 }]; } });
  const r = await computeMetric({ owox, metric: goal, spec, thresholdPct: 20, withSpark: false });
  expect(r.result.error).toBeNull();
  expect(seen.length).toBeGreaterThan(0);
  for (const o of seen) { expect(o.uniqueCount).toEqual(['']); expect(o).not.toHaveProperty('aggregation'); expect(JSON.stringify(o)).not.toContain('COUNTUNIQUE'); }
  const cls = flowClass(flowMetric(count('month'), true));
  const step = resolveStep('fact', { metric: { kind: 'uniqueCount' } }, model, two.nodes[0]!.detail, cls)!;
  expect(step.metric).toEqual({ kind: 'uniqueCount' });
  expect(step.measure).toBeNull();
});

test('a shown count and a context count over the composite key are the unique count too', () => {
  const s = { ...EMPTY_SETUP, goal: goalOf({ ...count('month'), measure: { field: 'revenue', fn: 'SUM' }, alias: 'Revenue' }), classes: { fact: { keyMetricId: null, shown: [count('month')] } } };
  expect(build(s, two).metrics.find((m) => m.id === 'fact:month:COUNT_DISTINCT')).toMatchObject({ isUniqueCount: true });
});

test('a single key keeps its number: a goal count of it is the unique count', () => {
  const one = fxGraph([fxMart('fact', [pk('id'), fxField('date', 'DATE')], [], 'id')]);
  const model = build({ ...EMPTY_SETUP, goal: goalOf(count('id')) }, one);
  expect(model.metrics.find((m) => m.id === model.goal.metricId)).toMatchObject({ isUniqueCount: true });
});

test('without OWOX\'s key list, a count of the first key field of a composite key is still the unique count, so the missing count is an error and not a wrong number', async () => {
  const s = { ...EMPTY_SETUP, goal: goalOf({ ...count('month'), measure: { field: 'revenue', fn: 'SUM' }, alias: 'Revenue' }), classes: { fact: { keyMetricId: null, shown: [count('month'), count('customer_id')] } } };
  const model = build(s, lost);
  expect(model.metrics.find((m) => m.id === 'fact:month:COUNT_DISTINCT')).toMatchObject({ isUniqueCount: true });
  expect(model.metrics.find((m) => m.id === 'fact:customer_id:COUNT_DISTINCT')).toMatchObject({ isUniqueCount: false });
  const owox = fakeOwox({ projectDescription: null, contexts: [], marts: [], details: {}, blendables: {}, rows: (_id, o) => (o.dateTrunc ? [{ date: '2026-10-20', 'month | COUNTUNIQUE': 4 }] : [{ 'month | COUNTUNIQUE': 4 }]) });
  const r = await computeMetric({ owox, metric: model.metrics.find((m) => m.id === 'fact:month:COUNT_DISTINCT')!, spec, thresholdPct: 20, withSpark: false });
  expect(r.result.error).toMatch(/Unique Count/);
  expect(r.result.fact).toBeNull();
});

test('without OWOX\'s key list, the Flow view reads a stored count of the first key field as the unique count', () => {
  const model = build({ ...EMPTY_SETUP, goal: goalOf({ ...count('month'), measure: { field: 'revenue', fn: 'SUM' }, alias: 'Revenue' }) }, lost);
  const detail = lost.nodes[0]!.detail;
  const first = metricOptions('fact', model, detail, flowClass(flowMetric(count('month'), false))).offered.find((o) => o.id === 'fact:month:COUNT_DISTINCT');
  expect(first?.metric).toEqual({ kind: 'uniqueCount' });
  const other = metricOptions('fact', model, detail, flowClass(flowMetric(count('customer_id'), false))).offered.find((o) => o.id === 'fact:customer_id:COUNT_DISTINCT');
  expect(other?.metric).toEqual({ kind: 'metric', metricId: 'fact:customer_id:COUNT_DISTINCT' });
});

test('a disconnected key field is no key: hasPrimaryKey and connectedKeyPaths ignore it, a calculated one stays', () => {
  const gone = { status: 'DISCONNECTED' };
  expect(connectedKeyPaths([pk('a'), pk('b', gone)])).toEqual(['a']);
  expect(hasPrimaryKey({ id: 'x', title: 'X', fields: [pk('a', gone)] as never })).toBe(false);
  expect(hasPrimaryKey({ id: 'x', title: 'X', fields: [pk('a'), pk('b', gone)] as never })).toBe(true);
  expect(connectedKeyPaths([pk('c', { status: 'DISCONNECTED', calculated: { formula: 'x' } })])).toEqual(['c']);
});
