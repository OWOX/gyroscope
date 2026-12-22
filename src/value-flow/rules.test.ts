import { describe, expect, test } from 'vitest';
import { fxField, fxGraph, fxMart } from '../test/fixtures';
import { canDefineClass, entityCandidates, factMarts, flowWarnings, coreCut, criticalClass, goalSlotText } from './rules';
import type { FlowClass, FlowMetric, FlowSettings } from './types';

const pk = (n: string) => fxField(n, 'STRING', { isPrimaryKey: true });
const users = fxMart('users', [pk('user_id'), fxField('ltv', 'NUMERIC'), fxField('signup', 'DATE')], [{ aliasPath: 'orders', dataMartId: 'orders' }, { aliasPath: 'orders.items', dataMartId: 'items' }, { aliasPath: 'hidden', dataMartId: 'secret', isAccessibleForReporting: false }, { aliasPath: 'hidden.deep', dataMartId: 'deep' }]);
const orders = fxMart('orders', [pk('order_id'), fxField('revenue', 'NUMERIC'), fxField('date', 'DATE')]);
const items = fxMart('items', [pk('item_id')]);
const twoKeys = fxMart('twokeys', [pk('a'), pk('b')], [], ['a', 'b']);
const noKey = fxMart('nokey', [fxField('x', 'STRING')]);
const graph = fxGraph([users, orders, items, twoKeys, noKey]);

const fact = (martId: string, field: string, dateField: string | null = 'date') => ({ martId, measure: { field, fn: 'SUM' as const }, dateField, kind: 'flow' as const, alias: field });
const metric = (martId: string, field: string, over: Partial<FlowMetric> = {}): FlowMetric => ({ id: `${martId}:${field}:SUM`, name: field, fact: fact(martId, field), plan: null, forecast: null, format: 'number', currency: null, onCard: true, recommended: false, ...over });
const cls = (id: string, entityMartId: string, order: number, metrics: FlowMetric[] = [], dimensions: string[] = []): FlowClass => ({ id, name: id.toUpperCase(), entityMartId, order, metrics, dimensions });
const flow = (classes: FlowClass[], links: FlowSettings['links'] = []): FlowSettings => ({ classes, links });
const link = (id: string, from: string, to: string) => ({ id, from: { classId: from, metricId: null }, to: { classId: to, metricId: null }, name: '' });

test('entityCandidates offers marts with any primary key, a two-field one too, and not marts without a key or used by another class', () => {
  const f = flow([cls('a', 'users', 0)]);
  expect(entityCandidates(graph, f).map((n) => n.id)).toEqual(['orders', 'items', 'twokeys']);
  expect(entityCandidates(graph, f, 'a').map((n) => n.id)).toEqual(['users', 'orders', 'items', 'twokeys']);
});

test('factMarts lists the entity mart first and follows joins transitively, skipping inaccessible ones', () => {
  expect(factMarts('users', graph)).toEqual(['users', 'orders', 'items']);
  expect(factMarts('ghost', graph)).toEqual(['ghost']);
});

const goal = { ...fact('orders', 'revenue'), plan: null };

test('criticalClass is the class on the goal Data Mart, with or without the target metric, or null', () => {
  const holds = flow([cls('a', 'users', 0), cls('t', 'orders', 0, [metric('orders', 'revenue')])]);
  expect(criticalClass(holds, goal)?.id).toBe('t');
  const bare = flow([cls('a', 'users', 0), cls('t', 'orders', 0)]);
  expect(criticalClass(bare, goal)?.id).toBe('t');
  expect(criticalClass(holds, null)).toBeNull();
  expect(criticalClass(flow([cls('a', 'users', 0)]), goal)).toBeNull();
});

test('there is no warning about a missing target metric', () => {
  const f = flow([cls('a', 'users', 0)]);
  expect(flowWarnings(f, graph, goal).map((w) => w.text).join()).not.toMatch(/target metric|Star/);
});

describe('coreCut', () => {
  const chain = flow(
    [cls('crit', 'orders', 0, [metric('orders', 'revenue')]), ...Array.from({ length: 9 }, (_, i) => cls(`c${i + 1}`, `m${i + 1}`, 0))],
    [link('l1', 'c1', 'crit'), ...Array.from({ length: 8 }, (_, i) => link(`l${i + 2}`, `c${i + 2}`, `c${i + 1}`))],
  );
  test('keeps the classes nearest the critical class and writes the farthest first', () => {
    expect(coreCut(chain, goal)).toEqual({ kept: ['c7', 'c6', 'c5', 'c4', 'c3', 'c2', 'c1'], cut: ['c8', 'c9'] });
  });
  test('classes outside the tree come after the placed ones, in array order', () => {
    const f = flow([cls('crit', 'orders', 0, [metric('orders', 'revenue')]), cls('loose', 'users', 0), cls('near', 'items', 0)], [link('l', 'near', 'crit')]);
    expect(coreCut(f, goal)).toEqual({ kept: ['near', 'loose'], cut: [] });
  });
  test('with no critical class the first seven classes in array order are kept', () => {
    const f = flow(Array.from({ length: 9 }, (_, i) => cls(`k${i}`, `m${i}`, i)));
    expect(coreCut(f, null)).toEqual({ kept: ['k0', 'k1', 'k2', 'k3', 'k4', 'k5', 'k6'], cut: ['k7', 'k8'] });
  });
});

test('flowWarnings names a missing fact field and the classes the main canvas cuts', () => {
  const f = flow([cls('a', 'users', 0, [metric('users', 'gone'), metric('orders', 'revenue'), metric('items', 'x')]), cls('t', 'orders', 1, [metric('orders', 'revenue')])]);
  const w = flowWarnings(f, graph, goal);
  expect(w).toContainEqual({ classId: 'a', metricId: 'users:gone:SUM', text: "gone isn't in Users any more" });
  expect(w.find((x) => x.metricId === 'items:x:SUM')?.text).toMatch(/isn't in Items|x isn't in Items/);
  expect(w.some((x) => x.metricId === 'orders:revenue:SUM' && x.classId === 'a')).toBe(false);
  expect(w.some((x) => x.text.includes('column') || x.text.includes('start with cost'))).toBe(false);
  const many = flow(Array.from({ length: 9 }, (_, i) => cls(`k${i}`, `m${i}`, i)));
  expect(flowWarnings(many, graph, null).find((x) => x.text.startsWith('The main canvas'))?.text).toBe('The main canvas shows 7 classes; not shown: K7, K8');
  const withCrit = flow([cls('t', 'orders', 0, [metric('orders', 'revenue')]), ...Array.from({ length: 8 }, (_, i) => cls(`k${i}`, `m${i}`, i))]);
  expect(flowWarnings(withCrit, graph, goal).find((x) => x.text.startsWith('The main canvas'))?.text).toBe('The main canvas shows the 7 classes nearest T; not shown: K7');
});

test('warns about a recommended dimension that is gone', () => {
  const f = flow([cls('users', 'users', 0, [], ['gone_field', 'user_id'])]);
  expect(flowWarnings(f, graph, null)).toContainEqual({ classId: 'users', text: "gone_field isn't in Users any more" });
});

test('flowWarnings reports a class whose Data Mart could not be read', () => {
  const g = { ...graph, failed: new Map([['users', 'boom']]) };
  expect(flowWarnings(flow([cls('a', 'users', 0)]), g, null)).toContainEqual({ classId: 'a', text: "Couldn't read Users" });
});

test('entityCandidates leaves out a Data Mart whose only key field is disconnected', () => {
  const gone = fxMart('gone', [fxField('id', 'STRING', { isPrimaryKey: true, status: 'DISCONNECTED' })]);
  expect(entityCandidates(fxGraph([orders, gone]), flow([])).map((n) => n.id)).toEqual(['orders']);
});

test('entityCandidates offers a Data Mart OWOX can count, or one connected single key, and not a composite key that lost a part', () => {
  const dis = (n: string) => fxField(n, 'STRING', { isPrimaryKey: true, status: 'DISCONNECTED' });
  const counted = fxMart('counted', [pk('a'), pk('b')], [], ['a', 'b']);
  const lostPart = fxMart('lostpart', [pk('a'), dis('b')], [], []);
  const goneKey = fxMart('gonekey', [dis('a')], [], []);
  const single = fxMart('single', [pk('a')], [], []);
  expect(entityCandidates(fxGraph([counted, lostPart, goneKey, single]), flow([])).map((n) => n.id)).toEqual(['counted', 'single']);
});

describe('goalSlotText', () => {
  const lost = fxMart('lost', [pk('a'), pk('b')], [], []);
  const g = fxGraph([orders, noKey, lost]);
  const goalOn = (martId: string) => ({ ...fact(martId, 'revenue'), plan: null });
  const SETUP = 'Set the critical number in Setup. Its Data Mart is the goal of the funnel.';
  test('without a goal it points to Setup', () => expect(goalSlotText(null, null, g)).toBe(SETUP));
  test('a Data Mart without a primary key can not be the goal', () => {
    expect(goalSlotText(goalOn('nokey'), goalOn('nokey'), g)).toBe("Nokey owns the critical number but has no primary key, so it can't be the goal of the funnel.");
  });
  test('a composite key OWOX can not count can not be the goal either', () => {
    expect(canDefineClass(lost)).toBe(false);
    expect(goalSlotText(goalOn('lost'), goalOn('lost'), g)).toBe("OWOX can't count the key of Lost, so it can't be the goal of the funnel.");
  });
  test('a single primary key that is disconnected says so', () => {
    const gone = fxMart('gone', [fxField('id', 'STRING', { isPrimaryKey: true, status: 'DISCONNECTED' })], [], []);
    const gg = fxGraph([gone]);
    expect(goalSlotText(goalOn('gone'), goalOn('gone'), gg)).toBe("The key of Gone is disconnected, so it can't be the goal of the funnel.");
  });
  test('an unknown Data Mart can not be read', () => {
    expect(goalSlotText(goalOn('ghost'), goalOn('ghost'), g)).toBe("The Data Mart that owns the critical number can't be read.");
  });
  test('a goal picked in Setup and not saved yet waits for Save', () => {
    expect(goalSlotText(goalOn('orders'), goalOn('users'), g)).toBe('Save to make Orders the goal of the funnel.');
    expect(goalSlotText(goalOn('orders'), null, g)).toBe('Save to make Orders the goal of the funnel.');
  });
  test('a saved goal on a Data Mart that can be a class falls back to Setup', () => {
    expect(goalSlotText(goalOn('orders'), goalOn('orders'), g)).toBe(SETUP);
  });
});
