import { describe, expect, test } from 'vitest';
import { buildEdges, classDepths, hasPrimaryKey, relatedToCore, type MartNode } from './graph';

const field = (name: string, formula?: string, pk = false) => ({ name, type: 'FLOAT', isPrimaryKey: pk, ...(formula ? { calculated: { formula } } : {}) });
const src = (aliasPath: string, dataMartId: string, ok = true) => ({ aliasPath, dataMartId, title: dataMartId, isAccessibleForReporting: ok });
const node = (id: string, fields: ReturnType<typeof field>[], sources: ReturnType<typeof src>[] = []): MartNode => ({
  id, title: id.toUpperCase(), contexts: [], detail: { id, title: id.toUpperCase(), fields }, blendable: { availableSources: sources, mainUniqueCountKeyFields: [] },
});

const nodes = [
  node('orders', [field('id', undefined, true), field('rev', `SUM({{ref field="amount"}})`), field('ltv', `AVG({{ ref path='customers' field='ltv' }})`)], [src('customers', 'customers')]),
  node('customers', [field('id', undefined, true), field('x', `SUM({{ref path="secret.pages" field="views"}})`)], [src('secret', 'secret'), src('secret.pages', 'pages')]),
  node('pages', [field('id', undefined, true)]),
];

test('edges come from calculated refs with a path; hidden hops break them', () => {
  const visible = new Set(['orders', 'customers', 'pages']);
  expect(buildEdges(nodes, visible)).toEqual([{ from: 'orders', to: 'customers', refFields: ['ltv'], fields: ['ltv'] }]);
});

test('depths follow edges and skip marts without a primary key', () => {
  const edges = [{ from: 'm', to: 'a' }, { from: 'a', to: 'b' }, { from: 'm', to: 'nopk' }, { from: 'nopk', to: 'c' }];
  expect([...classDepths('m', edges, new Set(['a', 'b', 'c']))]).toEqual([['m', 0], ['a', 1], ['b', 2]]);
});

test('hasPrimaryKey looks at nested fields too', () => {
  expect(hasPrimaryKey({ id: 'x', title: 'X', fields: [{ name: 'r', type: 'RECORD', isPrimaryKey: false, fields: [{ name: 'k', type: 'STRING', isPrimaryKey: true }] }] })).toBe(true);
  expect(hasPrimaryKey({ id: 'x', title: 'X', fields: [] })).toBe(false);
});

test('a Data Mart with a primary key and no date field has a primary key, so it can be a class', () => {
  expect(hasPrimaryKey({ id: 'x', title: 'X', fields: [{ name: 'id', type: 'STRING', isPrimaryKey: true }] })).toBe(true);
});

describe('relatedToCore', () => {
  const mk = (id: string, o: { ctx?: boolean; pk?: boolean; src?: string[] } = {}): MartNode => ({
    ...node(id, [field('id', undefined, o.pk ?? true)], (o.src ?? []).map((t) => src(t, t))),
    contexts: o.ctx === false ? [] : [{ id: 'c1', name: 'C1' }],
  });
  const counts = (c: string) => c === 'c1';
  const all = (ns: MartNode[]) => new Set(ns.map((n) => n.id));
  const run = (ns: MartNode[], depths: [string, number][] = [['goal', 0], ['core', 1]], visible = all(ns)) =>
    [...relatedToCore(ns, new Set(['core', 'core2']), new Map(depths), visible, counts)];

  test('related through the core mart\'s availableSources', () => {
    expect(run([mk('core', { src: ['x'] }), mk('x')])).toEqual([['x', 2]]);
  });
  test('related through its own availableSources', () => {
    expect(run([mk('core'), mk('x', { src: ['core'] })])).toEqual([['x', 2]]);
  });
  test('a nested join path or a source not accessible for reporting does not count', () => {
    const nested = mk('core');
    nested.blendable.availableSources = [{ ...src('sessions.x', 'x') }];
    expect(run([nested, mk('x')])).toEqual([]);
    const closed = mk('core');
    closed.blendable.availableSources = [src('x', 'x', false)];
    expect(run([closed, mk('x')])).toEqual([]);
    const own = mk('x');
    own.blendable.availableSources = [src('a.core', 'core')];
    expect(run([mk('core'), own])).toEqual([]);
    const own2 = mk('x');
    own2.blendable.availableSources = [src('core', 'core', false)];
    expect(run([mk('core'), own2])).toEqual([]);
  });
  test('not in a counted context, no primary key, or not visible: out', () => {
    expect(run([mk('core', { src: ['x'] }), mk('x', { ctx: false })])).toEqual([]);
    expect(run([mk('core', { src: ['x'] }), mk('x', { pk: false })])).toEqual([]);
    const ns = [mk('core', { src: ['x'] }), mk('x')];
    expect(run(ns, undefined, new Set(['core']))).toEqual([]);
  });
  test('related only to a non-core class: out', () => {
    expect(run([mk('core'), mk('other', { src: ['y'] }), mk('y')], [['goal', 0], ['core', 1], ['y', 1]])).toEqual([]);
  });
  test('already in depths keeps its depth', () => {
    expect(run([mk('core', { src: ['x'] }), mk('x')], [['goal', 0], ['core', 1], ['x', 1]])).toEqual([]);
  });
  test('depth is the smallest related core depth + 1', () => {
    const ns = [mk('core', { src: ['x'] }), mk('core2', { src: ['x'] }), mk('x')];
    expect(run(ns, [['goal', 0], ['core', 3], ['core2', 1]])).toEqual([['x', 2]]);
  });
});
