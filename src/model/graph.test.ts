import { buildEdges, classDepths, hasPrimaryKey, joinDepths, joinEdges, joinReachable, type MartNode } from './graph';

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

const bl = (sources: ReturnType<typeof src>[]) => ({ availableSources: sources, mainUniqueCountKeyFields: [] });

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
