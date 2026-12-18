import { describe, expect, test } from 'vitest';
import { fxField, fxGraph, fxMart } from '../test/fixtures';
import { entityCandidates, factMarts, flowWarnings, linkProblem, moveProblem, stepClassIds } from './rules';
import type { FlowClass, FlowMetric, FlowSettings } from './types';

const pk = (n: string) => fxField(n, 'STRING', { isPrimaryKey: true });
const users = fxMart('users', [pk('user_id'), fxField('ltv', 'NUMERIC'), fxField('signup', 'DATE')], [{ aliasPath: 'orders', dataMartId: 'orders' }, { aliasPath: 'orders.items', dataMartId: 'items' }, { aliasPath: 'hidden', dataMartId: 'secret', isAccessibleForReporting: false }, { aliasPath: 'hidden.deep', dataMartId: 'deep' }]);
const orders = fxMart('orders', [pk('order_id'), fxField('revenue', 'NUMERIC'), fxField('date', 'DATE')]);
const items = fxMart('items', [pk('item_id')]);
const twoKeys = fxMart('twokeys', [pk('a'), pk('b')]);
const noKey = fxMart('nokey', [fxField('x', 'STRING')]);
const graph = fxGraph([users, orders, items, twoKeys, noKey]);

const fact = (martId: string, field: string, dateField: string | null = 'date') => ({ martId, measure: { field, fn: 'SUM' as const }, dateField, kind: 'flow' as const, alias: field });
const metric = (martId: string, field: string, over: Partial<FlowMetric> = {}): FlowMetric => ({ id: `${martId}:${field}:SUM`, name: field, fact: fact(martId, field), plan: null, forecast: null, format: 'number', currency: null, onCard: true, ...over });
const cls = (id: string, entityMartId: string, stageId: string, order: number, metrics: FlowMetric[] = []): FlowClass => ({ id, name: id.toUpperCase(), entityMartId, stageId, order, metrics });
const flow = (classes: FlowClass[], links: FlowSettings['links'] = []): FlowSettings => ({ stages: [{ id: 's1', name: 'Cost' }, { id: 's2', name: 'Mid' }, { id: 's3', name: 'Profit' }], classes, links });
const link = (id: string, from: string, to: string) => ({ id, from: { classId: from, metricId: 'm' }, to: { classId: to, metricId: 'm' }, name: '' });

test('entityCandidates excludes marts without exactly one key and marts used by another class', () => {
  const f = flow([cls('a', 'users', 's1', 0)]);
  expect(entityCandidates(graph, f).map((n) => n.id)).toEqual(['orders', 'items']);
  expect(entityCandidates(graph, f, 'a').map((n) => n.id)).toEqual(['users', 'orders', 'items']);
});

test('factMarts lists the entity mart first and follows joins transitively, skipping inaccessible ones', () => {
  expect(factMarts('users', graph)).toEqual(['users', 'orders', 'items']);
  expect(factMarts('ghost', graph)).toEqual(['ghost']);
});

describe('linkProblem', () => {
  const f = flow([cls('a', 'users', 's1', 0), cls('b', 'orders', 's2', 0), cls('c', 'items', 's2', 1)], [link('l1', 'a', 'b')]);
  test('refuses right-to-left, upward in the same column, duplicates and loops; allows same-column downward', () => {
    expect(linkProblem(f, 'b', 'a')).toBe('Links go to the right, or down inside a column');
    expect(linkProblem(f, 'c', 'b')).toBe('Links go to the right, or down inside a column');
    expect(linkProblem(f, 'a', 'a')).toBe('Links go to the right, or down inside a column');
    expect(linkProblem(f, 'a', 'b')).toBe('These classes are already linked');
    const looped = flow(f.classes, [link('l1', 'b', 'a')]);
    expect(linkProblem(looped, 'a', 'b')).toBe('This link would make a loop');
    expect(linkProblem(f, 'b', 'c')).toBeNull();
    expect(linkProblem(f, 'a', 'c')).toBeNull();
  });
});

test('stepClassIds sorts by column, then position; classes in no column come last', () => {
  const f = flow([cls('z', 'x', 'gone', 0), cls('c', 'items', 's2', 1), cls('b', 'orders', 's2', 0), cls('a', 'users', 's1', 5)]);
  expect(stepClassIds(f)).toEqual(['a', 'b', 'c', 'z']);
});

test('flowWarnings names a missing fact field, a target outside the last stage, an empty first stage, and an 8th class', () => {
  const goal = { ...fact('orders', 'revenue'), plan: null };
  const f = flow([cls('a', 'users', 's2', 0, [metric('users', 'gone'), metric('orders', 'revenue'), metric('items', 'x')]), cls('t', 'orders', 's2', 1, [metric('orders', 'revenue')])]);
  const w = flowWarnings(f, graph, goal);
  expect(w).toContainEqual({ classId: null, text: "The flow doesn't start with cost" });
  expect(w).toContainEqual({ classId: 'a', metricId: 'users:gone:SUM', text: "gone isn't in Users any more" });
  expect(w.find((x) => x.metricId === 'items:x:SUM')?.text).toMatch(/isn't in Items|x isn't in Items/);
  expect(w).toContainEqual({ classId: 't', text: 'T holds the target metric, so it belongs in the last column' });
  expect(w.some((x) => x.metricId === 'orders:revenue:SUM' && x.classId === 'a')).toBe(false);
  const many = flow(Array.from({ length: 9 }, (_, i) => cls(`k${i}`, `m${i}`, i === 0 ? 's1' : 's2', i)));
  expect(flowWarnings(many, graph, null).find((x) => x.text.startsWith('The main canvas'))?.text).toBe('The main canvas shows the first 7 classes; not shown: K7, K8');
  expect(flowWarnings(flow([cls('q', 'users', 'gone', 0)]), graph, null).map((x) => x.text)).toContain('Q is in no column');
});

test('flowWarnings reports a class whose Data Mart could not be read', () => {
  const g = { ...graph, failed: new Map([['users', 'boom']]) };
  expect(flowWarnings(flow([cls('a', 'users', 's1', 0)]), g, null)).toContainEqual({ classId: 'a', text: "Couldn't read Users" });
});

describe('moveProblem', () => {
  const f = flow([cls('a', 'users', 's1', 0), cls('b', 'orders', 's2', 0), cls('c', 'items', 's2', 1)], [link('l1', 'a', 'b'), link('l2', 'b', 'c')]);
  test('refuses a move that turns a link backward and allows one that keeps it forward', () => {
    expect(moveProblem(f, 'b', 's1', 1)).toBeNull();
    expect(moveProblem(f, 'b', 's3', 0)).toBe('This move would turn a link backward');
    expect(moveProblem(f, 'a', 's3', 0)).toBe('This move would turn a link backward');
    expect(moveProblem(f, 'c', 's2', 0)).toBe('This move would turn a link backward');
    expect(moveProblem(f, 'c', 's3', 0)).toBeNull();
  });
});

test('flowWarnings says so when the goal has no metric in the flow, and not when it has', () => {
  const goal = { ...fact('orders', 'revenue'), alias: 'Net revenue', plan: null };
  const none = flow([cls('t', 'orders', 's2', 0, [metric('orders', 'other')])]);
  expect(flowWarnings(none, graph, goal)).toContainEqual({ classId: null, text: "The target metric Net revenue isn't in the value flow. Star a metric or add one for it." });
  expect(flowWarnings(none, graph, null).some((x) => x.text.includes('target metric'))).toBe(false);
  const has = flow([cls('t', 'orders', 's2', 0, [metric('orders', 'revenue')])]);
  expect(flowWarnings(has, graph, goal).some((x) => x.text.includes("isn't in the value flow"))).toBe(false);
});
