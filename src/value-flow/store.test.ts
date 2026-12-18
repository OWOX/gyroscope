import { readFlow, newId } from './store';
import type { FlowSettings } from './types';

const fact = { martId: 'orders', measure: { field: 'revenue', fn: 'SUM' as const }, dateField: 'date', kind: 'flow' as const, alias: 'Revenue' };
const metric = { id: 'orders:revenue:SUM', name: 'Revenue', fact, plan: null, forecast: { kind: 'trend' as const }, format: 'currency' as const, currency: 'USD', onCard: true };
const valid: FlowSettings = {
  stages: [{ id: 's1', name: 'Cost' }, { id: 's2', name: 'Profit' }],
  classes: [
    { id: 'c1', name: 'Spend', entityMartId: 'ads', stageId: 's1', order: 0, metrics: [metric] },
    { id: 'c2', name: 'Orders', entityMartId: 'orders', stageId: 's2', order: 0, metrics: [{ ...metric, forecast: null }] },
  ],
  links: [{ id: 'l1', from: { classId: 'c1', metricId: metric.id }, to: { classId: 'c2', metricId: metric.id }, name: 'drives' }],
};

test('a full valid flow round-trips', () => {
  expect(readFlow(valid)).toEqual(valid);
});

test('malformed items drop, valid ones stay', () => {
  const bad = {
    ...valid,
    classes: [
      ...valid.classes,
      { id: 'c3', name: 'No mart', stageId: 's1', order: 1, metrics: [] },
      { id: 'c4', name: 'Bad metric', entityMartId: 'x', stageId: 's1', order: 2, metrics: [{ ...metric, fact: { martId: 3 } }, metric] },
    ],
    links: [...valid.links, { id: 'l2', from: { classId: 'nope', metricId: 'm' }, to: { classId: 'c2', metricId: 'm' }, name: 'x' }],
  };
  const out = readFlow(bad)!;
  expect(out.classes.map((c) => c.id)).toEqual(['c1', 'c2', 'c4']);
  expect(out.classes[2]!.metrics).toHaveLength(1);
  expect(out.links.map((l) => l.id)).toEqual(['l1']);
});

test('null without a flow or with fewer than two stages', () => {
  expect(readFlow(undefined)).toBeNull();
  expect(readFlow({ ...valid, stages: [valid.stages[0]] })).toBeNull();
});

test('newId is prefixed and random', () => {
  expect(newId('cls_')).toMatch(/^cls_[0-9a-z]{8}$/);
  expect(newId('cls_')).not.toBe(newId('cls_'));
});

test('a class on an entity Data Mart an earlier class already has is dropped, with its links', () => {
  const dup = { ...valid, classes: [...valid.classes, { ...valid.classes[0]!, id: 'c3', name: 'Spend again' }], links: [...valid.links, { id: 'l2', from: { classId: 'c3', metricId: metric.id }, to: { classId: 'c2', metricId: metric.id }, name: '' }] };
  const out = readFlow(dup)!;
  expect(out.classes.map((c) => c.id)).toEqual(['c1', 'c2']);
  expect(out.links.map((l) => l.id)).toEqual(['l1']);
});
