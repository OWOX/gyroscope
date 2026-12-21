import { describe, expect, test } from 'vitest';
import { deriveModel } from '../model/derive';
import { EMPTY_SETUP } from '../store/settings';
import { fxField, fxGraph, fxMart } from '../test/fixtures';
import type { ProjectSettingsV5 } from '../types';
import { proposeFlow } from './propose';
import { criticalClass } from './rules';
import { applyFlow, flowChanges, targetOf } from './writeBack';

const pk = (n: string) => fxField(n, 'STRING', { isPrimaryKey: true });
const ref = (name: string, path: string, f: string) => fxField(name, 'STRING', { calculated: { formula: `{{ref path="${path}" field="${f}"}}` } });
const orders = fxMart('orders', [pk('order_id'), fxField('revenue', 'NUMERIC'), fxField('date', 'DATE'), ref('u', 'users', 'user_id'), ref('l', 'leads', 'lead_id'), ref('a', 'accounts', 'acc_id')],
  [{ aliasPath: 'users', dataMartId: 'users' }, { aliasPath: 'leads', dataMartId: 'leads' }, { aliasPath: 'accounts', dataMartId: 'accounts' }], 'order_id');
const users = fxMart('users', [pk('user_id'), fxField('signup', 'DATE'), fxField('ltv', 'NUMERIC'), fxField('age', 'NUMERIC')], [], 'user_id');
const leads = fxMart('leads', [pk('lead_id'), fxField('created', 'DATE'), fxField('score', 'NUMERIC')], [], 'lead_id');
const accounts = fxMart('accounts', [pk('acc_id'), fxField('opened', 'DATE'), fxField('mrr', 'NUMERIC')], [], 'acc_id');
const graph = fxGraph([orders, users, leads, accounts]);
const ch = (martId: string, field: string, dateField: string, alias: string) => ({ martId, measure: { field, fn: 'SUM' as const }, dateField, kind: 'flow' as const, alias });
const goal = { ...ch('orders', 'revenue', 'date', 'Revenue'), plan: { martId: 'orders', measure: { field: 'revenue', fn: 'SUM' as const }, dateField: 'date', shape: 'daily' as const } };
const ltv = ch('users', 'ltv', 'signup', 'LTV');
const age = ch('users', 'age', 'signup', 'Age');
const score = ch('leads', 'score', 'created', 'Score');
const mrr = ch('accounts', 'mrr', 'opened', 'MRR');
const pl = (c: typeof ltv) => ({ martId: c.martId, measure: c.measure, dateField: c.dateField, shape: 'cumulative' as const });
const s: ProjectSettingsV5 = {
  ...EMPTY_SETUP, goal, coreClasses: ['users', 'leads', 'accounts'],
  classes: { users: { keyMetricId: 'users:age:SUM', shown: [ltv, age] }, leads: { keyMetricId: null, shown: [score] }, accounts: { keyMetricId: null, shown: [mrr] } },
  plans: { 'users:ltv:SUM': pl(ltv), 'leads:score:SUM': pl(score) },
  formats: { 'users:ltv:SUM': { format: 'currency', currency: 'USD' }, 'accounts:mrr:SUM': { format: 'percent', currency: null } },
  updatedAt: '2026-11-14T10:00:00.000Z', updatedBy: 'Ann',
};
const modelOf = (x: ProjectSettingsV5) => {
  const r = deriveModel(x, graph);
  if (!r.ok) throw new Error(r.blocked.code);
  const { inputHash, builtAt, builtBy, ...rest } = r.model;
  return rest;
};

test('applyFlow(s, proposeFlow(s)) leaves deriveModel goal, classes, edges and metrics unchanged', () => {
  const { flow, skipped } = proposeFlow(s, graph);
  expect(skipped).toEqual([]);
  const next = applyFlow(s, { flow });
  expect(modelOf(next)).toEqual(modelOf(s));
  expect(next.coreClasses).toEqual(['users', 'leads', 'accounts']);
  expect(next.goal).toEqual(s.goal);
  expect(next.flow).toBe(flow);
});

test("applyFlow drops a removed class's mart from coreClasses and keeps unrelated classes entries", () => {
  const first = applyFlow(s, { flow: proposeFlow(s, graph).flow });
  const flow = { ...first.flow!, classes: first.flow!.classes.filter((c) => c.entityMartId !== 'leads') };
  const next = applyFlow({ ...first, classes: { ...first.classes, other: { keyMetricId: null, shown: [] } }, coreClasses: [...first.coreClasses, 'stray'] }, { flow });
  expect(next.coreClasses).toEqual(['users', 'accounts']);
  expect(next.classes.leads).toEqual(first.classes.leads);
  expect(next.classes.other).toEqual({ keyMetricId: null, shown: [] });
});

test('applyFlow never changes goal', () => {
  const { flow } = proposeFlow(s, graph);
  const profit = flow.classes[0]!;
  const edited = { ...flow, classes: flow.classes.map((c) => (c === profit ? { ...c, metrics: [{ ...c.metrics[0]!, name: 'Net revenue', plan: { ...goal.plan, shape: 'cumulative' as const } }] } : c)) };
  expect(applyFlow(s, { flow: edited }).goal).toBe(s.goal);
  expect(applyFlow({ ...s, goal: null }, { flow: edited }).goal).toBeNull();
});

test('applyFlow overlays the target metric from goal (date, plan, name)', () => {
  const { flow } = proposeFlow(s, graph);
  const plan = { ...goal.plan, shape: 'cumulative' as const };
  const picked = { ...goal, dateField: 'other', alias: 'Net', plan };
  const next = applyFlow({ ...s, goal: picked }, { flow });
  const m = next.flow!.classes.find((c) => c.entityMartId === 'orders')!.metrics.find((x) => x.id === 'orders:revenue:SUM')!;
  expect(m).toMatchObject({ name: 'Net', plan });
  expect(m.fact.dateField).toBe('other');
  expect(next.plans['orders:revenue:SUM']).toEqual(plan);
  expect(next.goal).toBe(picked);
  // the draft flow is not mutated
  expect(flow.classes.find((c) => c.entityMartId === 'orders')!.metrics[0]!.name).not.toBe('Net');
});

test('a class the admin deletes from the proposal before the first save leaves coreClasses', () => {
  const { flow } = proposeFlow(s, graph);
  const trimmed = { ...flow, classes: flow.classes.filter((c) => c.entityMartId !== 'leads') };
  expect(applyFlow(s, { flow: trimmed }).coreClasses).toEqual(['users', 'accounts']);
});

test('a core mart whose read failed survives an unedited first save', () => {
  const g = { ...graph, nodes: graph.nodes.filter((n) => n.id !== 'leads'), failed: new Map([['leads', 'boom']]) };
  const { flow, skipped } = proposeFlow(s, g);
  expect(skipped).toEqual([]);
  expect(flow.classes.find((c) => c.entityMartId === 'leads')?.metrics.map((m) => m.id)).toEqual(['leads:score:SUM']);
  const next = applyFlow(s, { flow });
  expect(next.coreClasses).toEqual(['users', 'leads', 'accounts']);
  expect(next.classes.leads).toEqual(s.classes.leads);
});

test('a class with 4 shown metrics survives an unedited save unchanged', () => {
  const extra = [ltv, age, ch('users', 'a3', 'signup', 'A3'), ch('users', 'a4', 'signup', 'A4')];
  const four = { ...s, classes: { ...s.classes, users: { keyMetricId: null, shown: extra } } };
  const { flow } = proposeFlow(four, graph);
  expect(applyFlow(four, { flow }).classes.users!.shown).toEqual(extra);
});

test('a joined copy of a metric never overwrites or deletes the entity class plan and format', () => {
  const { flow } = proposeFlow(s, graph);
  const usersClass = flow.classes.find((c) => c.entityMartId === 'users')!;
  const ltvMetric = usersClass.metrics.find((m) => m.id === 'users:ltv:SUM')!;
  // Leads (later in the flow) reads the same fact through a join, with no plan and the default format
  const joined = { ...ltvMetric, plan: null, format: 'number' as const, currency: null };
  const edited = { ...flow, classes: flow.classes.map((c) => (c.entityMartId === 'leads' ? { ...c, metrics: [...c.metrics, joined] } : c)) };
  const next = applyFlow(s, { flow: edited });
  expect(next.plans['users:ltv:SUM']).toEqual(pl(ltv));
  expect(next.formats['users:ltv:SUM']).toEqual({ format: 'currency', currency: 'USD' });
});

test('a class holding the target only through a join is not dropped from coreClasses', () => {
  const { flow } = proposeFlow(s, graph);
  const profit = flow.classes[0]!;
  const noTarget = { ...flow, classes: flow.classes.map((c) => (c === profit ? { ...c, metrics: [] } : c)) };
  const usersC = flow.classes.find((c) => c.entityMartId === 'users')!;
  const withJoined = { ...noTarget, classes: noTarget.classes.map((c) => (c === usersC ? { ...c, metrics: [...c.metrics, profit.metrics[0]!] } : c)) };
  const next = applyFlow(s, { flow: withJoined });
  expect(next.coreClasses).toContain('users');
  expect(next.goal).toEqual(s.goal);
});

describe('flowChanges', () => {
  const { flow } = proposeFlow(s, graph);
  const d = (f: typeof flow) => ({ flow: f });
  test('no saved flow counts everything in the draft', () => {
    expect(flowChanges(null, d(flow))).toBe(flow.classes.length + flow.links.length);
  });
  test('identical flow is 0, key order is ignored', () => {
    const copy = JSON.parse(JSON.stringify(flow));
    expect(flowChanges(flow, d(copy))).toBe(0);
  });
  test('counts added, removed and changed classes and links', () => {
    const [first, ...rest] = flow.classes;
    expect(flowChanges(flow, d({ ...flow, classes: rest }))).toBe(1);
    expect(flowChanges(flow, d({ ...flow, classes: [{ ...first!, name: 'X' }, ...rest] }))).toBe(1);
    expect(flowChanges(flow, d({ ...flow, classes: [...flow.classes, { ...first!, id: 'new' }] }))).toBe(1);
    const l = { id: 'l', from: { classId: rest[0]!.id, metricId: null }, to: { classId: first!.id, metricId: null }, name: '' };
    expect(flowChanges(flow, d({ ...flow, links: [l] }))).toBe(1);
    expect(flowChanges({ ...flow, links: [l] }, d({ ...flow, links: [{ ...l, name: 'x' }] }))).toBe(1);
  });
});

test('with no metric on the goal, the goal class is still not a core class', () => {
  const { flow } = proposeFlow(s, graph);
  const noGoal = { ...flow, classes: flow.classes.map((c) => (c.entityMartId === 'orders' ? { ...c, metrics: [] } : c)) };
  expect(applyFlow(s, { flow: noGoal }).coreClasses).not.toContain('orders');
});

test('never saves a link out of the critical class', () => {
  const { flow } = proposeFlow(s, graph);
  const [crit, other] = flow.classes;
  const withCriticalLink = { ...flow, links: [{ id: 'l1', from: { classId: crit!.id, metricId: null }, to: { classId: other!.id, metricId: null }, name: '' }, { id: 'l2', from: { classId: other!.id, metricId: null }, to: { classId: crit!.id, metricId: null }, name: '' }] };
  expect(applyFlow(s, { flow: withCriticalLink }).flow!.links.map((l) => l.id)).toEqual(['l2']);
});

test('the core classes are written farthest from the critical class first', () => {
  const { flow } = proposeFlow(s, graph);
  const [crit, u, l, a] = flow.classes;
  const lk = (id: string, from: string, to: string) => ({ id, from: { classId: from, metricId: null }, to: { classId: to, metricId: null }, name: '' });
  const chained = { ...flow, links: [lk('a', u!.id, crit!.id), lk('b', l!.id, u!.id), lk('c', a!.id, l!.id)] };
  expect(applyFlow(s, { flow: chained }).coreClasses).toEqual(['accounts', 'leads', 'users']);
});

describe('a flow saved before the goal was a Data Mart', () => {
  // the expected values were taken from applyFlow on commit 8db69b2, where the critical class was the class holding the target metric
  const ch2 = (martId: string, field: string, dateField: string, alias: string) => ({ martId, measure: { field, fn: 'SUM' as const }, dateField, kind: 'flow' as const, alias });
  const metric = (f: ReturnType<typeof ch2>) => ({ id: `${f.martId}:${f.measure.field}:SUM`, name: f.alias, fact: f, plan: null, forecast: null, format: 'number' as const, currency: null, onCard: true, recommended: false });
  const rev = ch2('orders', 'revenue', 'date', 'Revenue');
  const ltv2 = ch2('users', 'ltv', 'signup', 'LTV');
  const saved: ProjectSettingsV5 = { ...EMPTY_SETUP, goal: { ...rev, plan: null }, coreClasses: ['users', 'leads'], classes: { users: { keyMetricId: null, shown: [ltv2] } }, updatedAt: 'x', updatedBy: 'y' };
  const flow = {
    classes: [
      { id: 'c0', name: 'orders', entityMartId: 'orders', order: 0, metrics: [metric(rev)], dimensions: [] },
      { id: 'c1', name: 'users', entityMartId: 'users', order: 0, metrics: [metric(ltv2)], dimensions: [] },
      { id: 'c2', name: 'leads', entityMartId: 'leads', order: 0, metrics: [], dimensions: [] },
    ],
    links: [
      { id: 'l1', from: { classId: 'c1', metricId: null }, to: { classId: 'c0', metricId: null }, name: '' },
      { id: 'l2', from: { classId: 'c2', metricId: null }, to: { classId: 'c1', metricId: null }, name: '' },
    ],
  };
  test('the critical class is the same class and the legacy keys are the same', () => {
    expect(criticalClass(flow, saved.goal)?.id).toBe('c0');
    const out = applyFlow(saved, { flow });
    expect(out.classes).toEqual({
      users: { keyMetricId: null, shown: [ltv2] },
      orders: { keyMetricId: null, shown: [rev] },
      leads: { keyMetricId: null, shown: [] },
    });
    expect(out.plans).toEqual({});
    expect(out.formats).toEqual({ 'orders:revenue:SUM': { format: 'number', currency: null }, 'users:ltv:SUM': { format: 'number', currency: null } });
    expect(out.coreClasses).toEqual(['leads', 'users']);
  });

  test('a goal class with no metric is the critical class too, and a link out of it is dropped on save', () => {
    const bare = { ...flow, classes: flow.classes.map((c) => (c.id === 'c0' ? { ...c, metrics: [] } : c)), links: [...flow.links, { id: 'l3', from: { classId: 'c0', metricId: null }, to: { classId: 'c2', metricId: null }, name: '' }] };
    expect(criticalClass(bare, saved.goal)?.id).toBe('c0');
    expect(applyFlow(saved, { flow: bare }).flow!.links.map((l) => l.id)).toEqual(['l1', 'l2']);
  });
});
