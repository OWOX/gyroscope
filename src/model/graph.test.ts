import { describe, expect, test } from 'vitest';
import { buildEdges, classDepths, hasPrimaryKey, joinDepths, joinEdges, joinReachable, relatedToCore, type MartNode } from './graph';

const field = (name: string, formula?: string, pk = false) => ({ name, type: 'FLOAT', isPrimaryKey: pk, ...(formula ? { calculated: { formula } } : {}) });
const src = (aliasPath: string, dataMartId: string, ok = true) => ({ aliasPath, dataMartId, title: dataMartId, isAccessibleForReporting: ok });
const node = (id: string, fields: ReturnType<typeof field>[], sources: ReturnType<typeof src>[] = []): MartNode => ({
  id, title: id.toUpperCase(), contexts: [], detail: { id, title: id.toUpperCase(), fields }, blendable: { availableSources: sources, mainUniqueCountKeyFields: [], blendedFields: [] },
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

const bl = (sources: ReturnType<typeof src>[]) => ({ availableSources: sources, mainUniqueCountKeyFields: [], blendedFields: [] });

test('join edges link each source to its parent, deduplicated; an inaccessible source hides its subtree', () => {
  const b = bl([src('c', 'customer'), src('c.o', 'org'), src('c.o.k', 'contact'), src('p', 'page'), src('p.o', 'org'), src('c.o2', 'org'), src('x', 'hidden', false), src('x.y', 'under'), src('self', 'root')]);
  expect(joinEdges('root', b)).toEqual([
    { from: 'root', to: 'customer' }, { from: 'customer', to: 'org' }, { from: 'org', to: 'contact' }, { from: 'root', to: 'page' }, { from: 'page', to: 'org' },
  ]);
  expect([...joinReachable('root', b)].sort()).toEqual(['contact', 'customer', 'org', 'page']);
});

test('join depths pass through undrawn Data Marts and hang a drawn one off its nearest drawn ancestor', () => {
  const edges = [{ from: 'rev', to: 'cust' }, { from: 'cust', to: 'org' }, { from: 'org', to: 'contact' }, { from: 'contact', to: 'user' }];
  const r = joinDepths('rev', edges, (id) => id === 'contact' || id === 'user');
  expect([...r.depths]).toEqual([['rev', 0], ['contact', 1], ['user', 2]]);
  expect(r.links).toEqual([{ from: 'rev', to: 'contact' }, { from: 'contact', to: 'user' }]);
});

test('join depths terminate on a cycle', () => {
  const r = joinDepths('a', [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }, { from: 'c', to: 'a' }, { from: 'c', to: 'b' }], () => true);
  expect([...r.depths]).toEqual([['a', 0], ['b', 1], ['c', 2]]);
  expect(r.links).toEqual([{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }]);
});

test('join reachable skips an orphan subtree whose parent path is missing', () => {
  expect([...joinReachable('root', bl([src('a', 'a'), src('x.y', 'orphan')]))]).toEqual(['a']);
});

test('join depths take the shortest depth: a free hop through undrawn Data Marts beats a longer formula path', () => {
  const edges = [{ from: 'o', to: 'u' }, { from: 'u', to: 'c' }, { from: 'o', to: 'cust' }, { from: 'cust', to: 'org' }, { from: 'org', to: 'c' }];
  const r = joinDepths('o', edges, (id) => id === 'u' || id === 'c');
  expect([...r.depths].sort()).toEqual([['c', 1], ['o', 0], ['u', 1]]);
  expect(r.links).toContainEqual({ from: 'o', to: 'c' });
  expect(r.links).not.toContainEqual({ from: 'u', to: 'c' });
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
