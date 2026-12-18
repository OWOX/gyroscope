import { describe, expect, test } from 'vitest';
import { deriveModel, metricId, ratioMetricId, type Graph } from './derive';
import { EMPTY_SETUP } from '../store/settings';
import type { MartNode } from './graph';
import type { ProjectSettingsV5 } from '../types';

const field = (name: string, type: string, over: object = {}) => ({ name, type, isPrimaryKey: false, ...over });
const node = (id: string, fields: object[], sources: { aliasPath: string; dataMartId: string }[] = [], key?: string): MartNode => ({
  id, title: id[0]!.toUpperCase() + id.slice(1), contexts: [],
  detail: { id, title: id, fields: fields as never },
  blendable: { availableSources: sources.map((s) => ({ ...s, title: s.dataMartId, isAccessibleForReporting: true })), mainUniqueCountKeyFields: key ? [key] : [], blendedFields: [] },
});
const orders = node('orders', [
  field('order_id', 'STRING', { isPrimaryKey: true }), field('date', 'DATE'), field('revenue', 'NUMERIC'), field('user_id', 'STRING'),
  field('user_ref', 'STRING', { calculated: { formula: '{{ref path="users" field="user_id"}}' } }),
], [{ aliasPath: 'users', dataMartId: 'users' }], 'order_id');
const users = node('users', [field('user_id', 'STRING', { isPrimaryKey: true }), field('signup', 'DATE'), field('ltv', 'NUMERIC')], [], 'user_id');
const graph = (nodes: MartNode[] = [orders, users]): Graph => ({
  inputs: { projectDescription: null, contexts: [], contextsOk: true, marts: nodes.map((n) => ({ id: n.id, title: n.title, status: 'PUBLISHED', description: null, contexts: [], modifiedAt: '' })) },
  nodes, failed: new Map(),
});
const goal = { martId: 'orders', measure: { field: 'revenue', fn: 'SUM' as const }, dateField: 'date', kind: 'flow' as const, alias: 'Revenue', plan: null };
const filled: ProjectSettingsV5 = { ...EMPTY_SETUP, goal, coreClasses: ['users'], updatedAt: '2026-11-14T10:00:00.000Z', updatedBy: 'Ann' };

test('no goal blocks with NO_GOAL; a goal without a date blocks with GOAL_NO_DATE', () => {
  expect(deriveModel(EMPTY_SETUP, graph())).toMatchObject({ ok: false, blocked: { code: 'NO_GOAL' } });
  expect(deriveModel({ ...filled, goal: { ...goal, dateField: null } }, graph())).toMatchObject({ ok: false, blocked: { code: 'GOAL_NO_DATE' } });
});

test('a goal Data Mart missing from the list with no context number to use blocks with NO_ACCESSIBLE_GOAL; a gone field with GOAL_FIELD_NOT_FOUND', () => {
  expect(deriveModel(filled, graph([users]))).toMatchObject({ ok: false, blocked: { code: 'NO_ACCESSIBLE_GOAL', detail: "To use Gyroscope, you need access to a Data Mart with a critical number: the project's or a context's. Ask a project admin for access." } });
  expect(deriveModel({ ...filled, goal: { ...goal, measure: { field: 'gone', fn: 'SUM' } } }, graph())).toMatchObject({ ok: false, blocked: { code: 'GOAL_FIELD_NOT_FOUND' } });
});

test('a goal Data Mart whose schema read failed blocks with the reason, not the access message', () => {
  const g = { ...graph([users]), failed: new Map([['orders', 'boom']]) };
  g.inputs = { ...g.inputs, marts: [{ id: 'orders', title: 'Orders', status: 'PUBLISHED', description: null, contexts: [], modifiedAt: '' }] };
  const r = deriveModel(filled, g);
  expect(r).toMatchObject({ ok: false, blocked: { code: 'GOAL_NO_ACCESS', detail: "Couldn't check Orders: boom" } });
});

test('a filled project derives the goal class, the core class, the edge and the unique counts', () => {
  const r = deriveModel(filled, graph());
  if (!r.ok) throw new Error(r.blocked.code);
  const m = r.model;
  expect(m.goal).toEqual({ classId: 'orders', metricId: metricId('orders', goal.measure), goalMartId: 'orders', viaFallback: false });
  expect(m.classes.map((c) => [c.id, c.depth, c.core])).toEqual([['orders', 0, false], ['users', 1, true]]);
  expect(m.edges).toEqual([{ from: 'orders', to: 'users', fields: ['user_ref'] }]);
  expect(m.classes[0]!.keyMetricId).toBe('orders:revenue:SUM');
  expect(m.classes[1]!.keyMetricId).toBe('users:user_id:COUNT_DISTINCT');
  expect(m.builtAt).toBe('2026-11-14T10:00:00.000Z');
  expect(m.editedAt).toBeNull();
});

test('the same settings and schemas derive an equal model', () => {
  expect(deriveModel(filled, graph())).toEqual(deriveModel(filled, graph()));
});

test('a shown metric whose field is gone is left out, the rest of the model stays', () => {
  const s: ProjectSettingsV5 = { ...filled, classes: { users: { keyMetricId: null, shown: [{ martId: 'users', measure: { field: 'gone', fn: 'SUM' }, dateField: 'signup', kind: 'flow', alias: 'Gone' }, { martId: 'users', measure: { field: 'ltv', fn: 'SUM' }, dateField: 'signup', kind: 'flow', alias: 'LTV' }] } } };
  const r = deriveModel(s, graph());
  if (!r.ok) throw new Error();
  expect(r.model.classes[1]!.metricIds).toEqual(['users:user_id:COUNT_DISTINCT', 'users:ltv:SUM']);
});

test('class plans and formats apply to their metrics; a ratio lands on the numerator class', () => {
  const ratio = { id: ratioMetricId('orders:revenue:SUM', 'users:user_id:COUNT_DISTINCT'), name: 'Revenue per User', numerator: 'orders:revenue:SUM', denominator: 'users:user_id:COUNT_DISTINCT', format: 'currency' as const };
  const s: ProjectSettingsV5 = { ...filled, formats: { 'orders:revenue:SUM': { format: 'currency', currency: 'USD' } }, ratios: [ratio] };
  const r = deriveModel(s, graph());
  if (!r.ok) throw new Error();
  const byId = new Map(r.model.metrics.map((m) => [m.id, m]));
  expect(byId.get('orders:revenue:SUM')).toMatchObject({ format: 'currency', currency: 'USD', role: 'critical', source: 'project' });
  expect(byId.get(ratio.id)).toMatchObject({ martId: 'orders', alias: 'Revenue per User', ratio: { numerator: 'orders:revenue:SUM', denominator: 'users:user_id:COUNT_DISTINCT' }, format: 'currency' });
  expect(r.model.classes[0]!.metricIds).toContain(ratio.id);
});

test('a dropped ratio is never a class key: the key falls back to the unique count', () => {
  const ratio = { id: ratioMetricId('users:ltv:SUM', 'orders:gone:SUM'), name: 'R', numerator: 'users:ltv:SUM', denominator: 'orders:gone:SUM', format: 'number' as const };
  const sh = { martId: 'users', measure: { field: 'ltv', fn: 'SUM' as const }, dateField: 'signup', kind: 'flow' as const, alias: 'LTV' };
  const s: ProjectSettingsV5 = { ...filled, classes: { users: { keyMetricId: ratio.id, shown: [sh] } }, ratios: [ratio] };
  const r = deriveModel(s, graph());
  if (!r.ok) throw new Error();
  const u = r.model.classes[1]!;
  expect(u.keyMetricId).toBe('users:user_id:COUNT_DISTINCT');
  expect(u.metricIds).not.toContain(ratio.id);
});

test('a chosen keyMetricId is honoured', () => {
  const sh = { martId: 'users', measure: { field: 'ltv', fn: 'SUM' as const }, dateField: 'signup', kind: 'flow' as const, alias: 'LTV' };
  const r = deriveModel({ ...filled, classes: { users: { keyMetricId: 'users:ltv:SUM', shown: [sh] } } }, graph());
  if (!r.ok) throw new Error();
  expect(r.model.classes[1]!.keyMetricId).toBe('users:ltv:SUM');
  expect(r.model.classes[1]!.metricIds[0]).toBe('users:ltv:SUM');
});

test('GOAL_NO_DATE when the saved date field is gone from the schema', () => {
  expect(deriveModel({ ...filled, goal: { ...goal, dateField: 'gone' } }, graph())).toMatchObject({ ok: false, blocked: { code: 'GOAL_NO_DATE' } });
});

test('a shown choice of another Data Mart is ignored; a ratio of a ratio and a duplicate ratio are dropped', () => {
  const foreign = { martId: 'orders', measure: { field: 'revenue', fn: 'SUM' as const }, dateField: 'date', kind: 'flow' as const, alias: 'X' };
  const a = { id: ratioMetricId('orders:revenue:SUM', 'users:user_id:COUNT_DISTINCT'), name: 'A', numerator: 'orders:revenue:SUM', denominator: 'users:user_id:COUNT_DISTINCT', format: 'number' as const };
  const b = { id: 'ratio:b', name: 'B', numerator: a.id, denominator: 'users:user_id:COUNT_DISTINCT', format: 'number' as const };
  const r = deriveModel({ ...filled, classes: { users: { keyMetricId: null, shown: [foreign] } }, ratios: [a, a, b] }, graph());
  if (!r.ok) throw new Error();
  expect(r.model.classes[1]!.metricIds).toEqual(['users:user_id:COUNT_DISTINCT']);
  expect(r.model.classes[0]!.metricIds.filter((id) => id === a.id)).toHaveLength(1);
  expect(r.model.metrics.some((m) => m.id === b.id)).toBe(false);
});

test('inputHash changes when a field is added to a drawn Data Mart', () => {
  const wider = node('users', [field('user_id', 'STRING', { isPrimaryKey: true }), field('signup', 'DATE'), field('ltv', 'NUMERIC'), field('plan', 'STRING')], [], 'user_id');
  const h = (g: Graph) => { const r = deriveModel(filled, g); if (!r.ok) throw new Error(); return r.model.inputHash; };
  expect(h(graph([orders, wider]))).not.toBe(h(graph()));
  expect(h(graph())).toBe(h(graph()));
});

describe('a viewer without the project goal Data Mart', () => {
  const metricNode = (id: string, refs: string[]) => node(id, [
    field(`${id}_id`, 'STRING', { isPrimaryKey: true }), field('day', 'DATE'), field('amount', 'NUMERIC'),
    ...refs.map((r) => field(`ref_${r}`, 'STRING', { calculated: { formula: `{{ref path="${r}" field="x"}}` } })),
  ], refs.map((r) => ({ aliasPath: r, dataMartId: r })), `${id}_id`);
  const choice = (martId: string) => ({ martId, measure: { field: 'amount', fn: 'SUM' as const }, dateField: 'day', kind: 'flow' as const, alias: martId });
  const plan = { martId: 'p', measure: { field: 'amount', fn: 'SUM' as const }, dateField: 'day', shape: 'daily' as const };
  const near = metricNode('near', ['orders']);
  const far = metricNode('far', ['near']);
  const twin = metricNode('twin', ['orders']);
  const withContexts = (ids: string[]): ProjectSettingsV5 => ({ ...filled, coreClasses: [], contexts: Object.fromEntries(ids.map((id) => [`ctx-${id}`, { metric: choice(id), plan: id === 'near' ? plan : null }])) });
  const center = (r: ReturnType<typeof deriveModel>) => { if (!r.ok) throw new Error(r.blocked.code); return r.model; };

  test('the project goal is the center when the viewer can open it', () => {
    const m = center(deriveModel(withContexts(['users']), graph()));
    expect(m.goal.goalMartId).toBe('orders');
  });

  test('the nearest context number becomes the goal, with its plan', () => {
    const m = center(deriveModel(withContexts(['far', 'near']), graph([far, near])));
    expect(m.goal).toMatchObject({ classId: 'near', goalMartId: 'near', metricId: metricId('near', { field: 'amount', fn: 'SUM' }) });
    expect(m.metrics.find((x) => x.id === m.goal.metricId)?.plan).toEqual(plan);
    expect(m.classes.find((c) => c.id === 'far')).toBeUndefined();
  });

  test('a tie keeps the order of the contexts in the settings', () => {
    expect(center(deriveModel(withContexts(['twin', 'near']), graph([near, twin]))).goal.goalMartId).toBe('twin');
    expect(center(deriveModel(withContexts(['near', 'twin']), graph([near, twin]))).goal.goalMartId).toBe('near');
  });

  test('a context outside needleContexts counts for nothing: no goal fallback, no class contexts', () => {
    const tagged = (n: MartNode) => ({ ...n, contexts: [{ id: 'ctx-near', name: 'Near' }, { id: 'ctx-other', name: 'Other' }] });
    const g = graph([tagged(far), tagged(near)]);
    expect(center(deriveModel(withContexts(['near']), g)).goal.goalMartId).toBe('near');
    expect(deriveModel({ ...withContexts(['near']), needleContexts: ['ctx-other'] }, g)).toMatchObject({ ok: false, blocked: { code: 'NO_ACCESSIBLE_GOAL' } });
    const m = center(deriveModel({ ...filled, needleContexts: ['ctx-other'] }, graph([tagged(orders), users])));
    expect(m.classes.find((c) => c.id === 'orders')!.contexts).toEqual([{ id: 'ctx-other', name: 'Other' }]);
    expect(center(deriveModel(filled, graph([tagged(orders), users]))).classes.find((c) => c.id === 'orders')!.contexts).toHaveLength(2);
  });

  test('a number with no path to the goal ranks last', () => {
    const iso = metricNode('iso', []);
    expect(center(deriveModel(withContexts(['iso', 'far']), graph([iso, far, near]))).goal.goalMartId).toBe('far');
  });

  test('with no accessible context number it blocks; a failed goal read still says why', () => {
    expect(deriveModel(withContexts(['near']), graph([users]))).toMatchObject({ ok: false, blocked: { code: 'NO_ACCESSIBLE_GOAL' } });
    const g = { ...graph([near]), failed: new Map([['orders', 'boom']]) };
    expect(deriveModel(withContexts(['near']), g)).toMatchObject({ ok: false, blocked: { code: 'GOAL_NO_ACCESS', detail: expect.stringContaining('boom') } });
  });
});

describe('join links', () => {
  const pk = [field('id', 'STRING', { isPrimaryKey: true })];
  const withCtx = (n: MartNode, ids: string[]): MartNode => ({ ...n, contexts: ids.map((id) => ({ id, name: id })) });
  const root = node('orders', [...(orders.detail.fields as object[]).filter((f) => (f as { name: string }).name !== 'user_ref')], [
    { aliasPath: 'cust', dataMartId: 'cust' }, { aliasPath: 'cust.org', dataMartId: 'org' }, { aliasPath: 'cust.org.con', dataMartId: 'con' }, { aliasPath: 'cust.org.con.pg', dataMartId: 'pg' },
  ], 'order_id');
  const cust = node('cust', pk), org = node('org', pk), con = withCtx(node('con', pk), ['c1']), pg = withCtx(node('pg', pk), ['c2']);
  const run = (s: ProjectSettingsV5) => { const r = deriveModel(s, graph([root, cust, org, con, pg])); if (!r.ok) throw new Error(r.blocked.code); return r.model; };

  test('a core class reachable only by join is drawn, with a link from the goal and no fields', () => {
    const m = run({ ...filled, coreClasses: ['con'], needleContexts: [] });
    expect(m.classes.map((c) => [c.id, c.depth, c.core])).toEqual([['orders', 0, false], ['con', 1, true]]);
    expect(m.edges).toEqual([{ from: 'orders', to: 'con', fields: [] }]);
  });

  test('a non-core Data Mart in a counted context is drawn; one in an uncounted context is not', () => {
    const m = run({ ...filled, coreClasses: [], needleContexts: ['c1'] });
    expect(m.classes.map((c) => c.id)).toEqual(['orders', 'con']);
    expect(run({ ...filled, coreClasses: [], needleContexts: []}).classes.map((c) => c.id)).toEqual(['orders']);
  });

  test('a drawn intermediate anchors the next join link', () => {
    const m = run({ ...filled, coreClasses: ['con', 'pg'], needleContexts: [] });
    expect(m.classes.map((c) => [c.id, c.depth])).toEqual([['orders', 0], ['con', 1], ['pg', 2]]);
    expect(m.edges).toEqual([{ from: 'orders', to: 'con', fields: [] }, { from: 'con', to: 'pg', fields: [] }]);
  });

  test('a card drawn by formula anchors joins and keeps its shorter depth', () => {
    const o2 = node('orders', [...(orders.detail.fields as object[])], [{ aliasPath: 'users', dataMartId: 'users' }, { aliasPath: 'users.z', dataMartId: 'z' }], 'order_id');
    const r = deriveModel({ ...filled, coreClasses: ['z'] }, graph([o2, users, node('z', pk)]));
    if (!r.ok) throw new Error();
    expect(r.model.classes.map((c) => [c.id, c.depth])).toEqual([['orders', 0], ['users', 1], ['z', 2]]);
    expect(r.model.edges).toEqual([{ from: 'orders', to: 'users', fields: ['user_ref'] }, { from: 'users', to: 'z', fields: [] }]);
  });

  test('a formula edge keeps its fields over a join link', () => {
    const m = deriveModel({ ...filled, coreClasses: ['users'] }, graph([node('orders', orders.detail.fields as object[], [{ aliasPath: 'users', dataMartId: 'users' }], 'order_id'), users]));
    if (!m.ok) throw new Error();
    expect(m.model.edges).toEqual([{ from: 'orders', to: 'users', fields: ['user_ref'] }]);
  });
});

test('a context Data Mart related to a core class becomes a non-core class one level below it, with no new edge', () => {
  const ctx = [{ id: 'c1', name: 'C1' }];
  const geo = { ...node('geo', [field('geo_id', 'STRING', { isPrimaryKey: true })], [], 'geo_id'), contexts: ctx };
  const usersRel = { ...users, blendable: { ...users.blendable, availableSources: [{ aliasPath: 'geo', dataMartId: 'geo', title: 'geo', isAccessibleForReporting: true }] } };
  const r = deriveModel(filled, graph([orders, usersRel, geo]));
  if (!r.ok) throw new Error(r.blocked.code);
  expect(r.model.classes.map((c) => [c.id, c.depth, c.core])).toEqual([['orders', 0, false], ['users', 1, true], ['geo', 2, false]]);
  expect(r.model.classes[2]!.keyMetricId).toBe('geo:geo_id:COUNT_DISTINCT');
  expect(r.model.edges).toEqual([{ from: 'orders', to: 'users', fields: ['user_ref'] }]);
});

describe('context Data Marts related to a core class: edges and contexts', () => {
  const ctx = [{ id: 'c1', name: 'C1' }];
  const usersRel = { ...users, blendable: { ...users.blendable, availableSources: [{ aliasPath: 'geo', dataMartId: 'geo', title: 'geo', isAccessibleForReporting: true }] } };
  const geoWith = (extra: object[], contexts = ctx) => ({
    ...node('geo', [field('geo_id', 'STRING', { isPrimaryKey: true }), ...extra], [{ aliasPath: 'users', dataMartId: 'users' }], 'geo_id'), contexts,
  });

  test('a relationship-only class has no edge', () => {
    const r = deriveModel(filled, graph([orders, usersRel, geoWith([])]));
    if (!r.ok) throw new Error();
    expect(r.model.classes.map((c) => c.id)).toContain('geo');
    expect(r.model.edges.some((e) => e.from === 'geo' || e.to === 'geo')).toBe(false);
  });

  test('a new class with a calculated field referencing a class on the canvas keeps that real edge', () => {
    const geo = geoWith([field('users_n', 'NUMERIC', { calculated: { formula: 'COUNT({{ref path="users" field="user_id"}})' } })]);
    const r = deriveModel(filled, graph([orders, usersRel, geo]));
    if (!r.ok) throw new Error();
    expect(r.model.edges).toContainEqual({ from: 'geo', to: 'users', fields: ['users_n'] });
  });

  test('a mart whose only context does not count is not a class', () => {
    const s: ProjectSettingsV5 = { ...filled, needleContexts: ['other'] };
    const r = deriveModel(s, graph([orders, usersRel, geoWith([])]));
    if (!r.ok) throw new Error();
    expect(r.model.classes.map((c) => c.id)).not.toContain('geo');
  });
});
