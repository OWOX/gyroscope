import { readFlow, newId, titleClasses } from './store';
import type { FlowSettings } from './types';

const fact = { martId: 'orders', measure: { field: 'revenue', fn: 'SUM' as const }, dateField: 'date', kind: 'flow' as const, alias: 'Revenue' };
const metric = { id: 'orders:revenue:SUM', name: 'Revenue', fact, plan: null, forecast: { kind: 'trend' as const }, format: 'currency' as const, currency: 'USD', onCard: true, recommended: true };
const valid: FlowSettings = {
  classes: [
    { id: 'c1', name: 'Spend', entityMartId: 'ads', order: 0, metrics: [metric], dimensions: ['channel'] },
    { id: 'c2', name: 'Orders', entityMartId: 'orders', order: 0, metrics: [{ ...metric, forecast: null }], dimensions: [] },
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
      { id: 'c3', name: 'No mart', order: 1, metrics: [] },
      { id: 'c4', name: 'Bad metric', entityMartId: 'x', order: 2, metrics: [{ ...metric, fact: { martId: 3 } }, metric] },
    ],
    links: [...valid.links, { id: 'l2', from: { classId: 'nope', metricId: 'm' }, to: { classId: 'c2', metricId: 'm' }, name: 'x' }],
  };
  const out = readFlow(bad)!;
  expect(out.classes.map((c) => c.id)).toEqual(['c1', 'c2', 'c4']);
  expect(out.classes[2]!.metrics).toHaveLength(1);
  expect(out.links.map((l) => l.id)).toEqual(['l1']);
});

test('is a flow with no stages, and null only for a non-object', () => {
  expect(readFlow({ classes: [], links: [] })).toEqual({ classes: [], links: [] });
  expect(readFlow(undefined)).toBeNull();
  expect(readFlow('x')).toBeNull();
});

const legacyMetric = { ...metric, recommended: undefined };
const cls = (id: string, mart = id) => ({ id, name: id, entityMartId: mart, order: 0, metrics: [legacyMetric] });
const link = (id: string, from: string, to: string, m: string | undefined = 'm') => ({ id, from: { classId: from, metricId: m }, to: { classId: to, metricId: m }, name: '' });

test('reads a flow saved with stages as a tree', () => {
  const LEGACY = 'stage' + 'Id';
  const saved = {
    stages: [{ id: 's1', name: 'Reach' }, { id: 's2', name: 'Profit' }],
    classes: [{ ...cls('a'), [LEGACY]: 's1' }, { ...cls('b'), [LEGACY]: 's2' }, { ...cls('c'), [LEGACY]: 's2' }],
    links: [link('l1', 'a', 'b'), link('l2', 'a', 'c'), link('l3', 'b', 'b')],
  };
  const f = readFlow(saved)!;
  expect(f).not.toHaveProperty('stages');
  expect(f.classes.map((c) => c.id)).toEqual(['a', 'b', 'c']);
  expect(f.classes[0]).toMatchObject({ dimensions: [] });
  expect(f.classes[0]).not.toHaveProperty(LEGACY);
  expect(f.classes[0]!.metrics[0]).toMatchObject({ recommended: false });
  expect(f.links.map((l) => l.id)).toEqual(['l1']);
  expect(f.links[0]).toMatchObject({ from: { classId: 'a', metricId: 'm' }, to: { classId: 'b', metricId: 'm' } });
});

test('keeps a link whose metric pair is not picked', () => {
  expect(readFlow({ classes: [cls('a'), cls('b')], links: [{ id: 'l', from: { classId: 'a' }, to: { classId: 'b' }, name: '' }] })!.links[0]).toMatchObject({ from: { classId: 'a', metricId: null }, to: { classId: 'b', metricId: null } });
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

describe('titleClasses', () => {
  const titles: Record<string, string> = { ads: 'Ad spend', orders: 'Orders' };
  const titleOf = (id: string) => titles[id];

  test('a class takes its Data Mart title, and one whose Data Mart is not in the graph keeps its name', () => {
    const flow = { ...valid, classes: [...valid.classes.map((c) => (c.id === 'c1' ? { ...c, name: 'Custom' } : c)), { ...valid.classes[1]!, id: 'c9', name: 'Gone', entityMartId: 'deleted' }] };
    const out = titleClasses(flow, titleOf)!;
    expect(out.classes.map((c) => c.name)).toEqual(['Ad spend', 'Orders', 'Gone']);
    expect(out.links).toBe(flow.links);
  });

  test('returns the very same flow when every name is already right, and null for no flow', () => {
    expect(titleClasses(valid, (id) => ({ ads: 'Spend', orders: 'Orders' })[id])).toBe(valid);
    expect(titleClasses(null, titleOf)).toBeNull();
  });
});
