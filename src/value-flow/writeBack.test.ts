import { describe, expect, test } from 'vitest';
import { deriveModel } from '../model/derive';
import { EMPTY_SETUP } from '../store/settings';
import { fxField, fxGraph, fxMart } from '../test/fixtures';
import type { ProjectSettingsV5 } from '../types';
import { proposeFlow } from './propose';
import { applyFlow, flowChanges, syncGoal, targetOf } from './writeBack';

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
  const next = applyFlow(s, { flow, target: targetOf(flow, s.goal) });
  expect(modelOf(next)).toEqual(modelOf(s));
  expect(next.coreClasses).toEqual(['users', 'leads', 'accounts']);
  expect(next.goal).toEqual(s.goal);
  expect(next.flow).toBe(flow);
});

test("applyFlow drops a removed class's mart from coreClasses and keeps unrelated classes entries", () => {
  const first = applyFlow(s, (() => { const { flow } = proposeFlow(s, graph); return { flow, target: targetOf(flow, s.goal) }; })());
  const flow = { ...first.flow!, classes: first.flow!.classes.filter((c) => c.entityMartId !== 'leads') };
  const next = applyFlow({ ...first, classes: { ...first.classes, other: { keyMetricId: null, shown: [] } }, coreClasses: [...first.coreClasses, 'stray'] }, { flow, target: targetOf(flow, first.goal) });
  expect(next.coreClasses).toEqual(['users', 'accounts']);
  expect(next.classes.leads).toEqual(first.classes.leads);
  expect(next.classes.other).toEqual({ keyMetricId: null, shown: [] });
});

test('applyFlow sets goal from target, plan included; a joined-mart metric never becomes goal', () => {
  const { flow } = proposeFlow(s, graph);
  const profit = flow.classes[0]!;
  const newPlan = { ...goal.plan, shape: 'cumulative' as const };
  const edited = { ...flow, classes: flow.classes.map((c) => (c === profit ? { ...c, metrics: [{ ...c.metrics[0]!, name: 'Net revenue', plan: newPlan }] } : c)) };
  expect(applyFlow(s, { flow: edited, target: 'orders:revenue:SUM' }).goal).toEqual({ ...goal, alias: 'Net revenue', plan: newPlan });
  // the same measure read through a join from another class: not a goal
  const joined = { ...flow, classes: flow.classes.map((c) => (c.entityMartId === 'users' ? { ...c, metrics: [...c.metrics, { ...profit.metrics[0]!, id: 'x', fact: ch('leads', 'score', 'created', 'S') }] } : c)) };
  expect(applyFlow(s, { flow: joined, target: 'x' }).goal).toEqual(s.goal);
  expect(applyFlow(s, { flow, target: null }).goal).toEqual(s.goal);
});

test('a class the admin deletes from the proposal before the first save leaves coreClasses', () => {
  const { flow } = proposeFlow(s, graph);
  const trimmed = { ...flow, classes: flow.classes.filter((c) => c.entityMartId !== 'leads') };
  expect(applyFlow(s, { flow: trimmed, target: targetOf(trimmed, s.goal) }).coreClasses).toEqual(['users', 'accounts']);
});

test('a core mart whose read failed survives an unedited first save', () => {
  const g = { ...graph, nodes: graph.nodes.filter((n) => n.id !== 'leads'), failed: new Map([['leads', 'boom']]) };
  const { flow, skipped } = proposeFlow(s, g);
  expect(skipped).toEqual([]);
  expect(flow.classes.find((c) => c.entityMartId === 'leads')?.metrics.map((m) => m.id)).toEqual(['leads:score:SUM']);
  const next = applyFlow(s, { flow, target: targetOf(flow, s.goal) });
  expect(next.coreClasses).toEqual(['users', 'leads', 'accounts']);
  expect(next.classes.leads).toEqual(s.classes.leads);
});

test('a class with 4 shown metrics survives an unedited save unchanged', () => {
  const extra = [ltv, age, ch('users', 'a3', 'signup', 'A3'), ch('users', 'a4', 'signup', 'A4')];
  const four = { ...s, classes: { ...s.classes, users: { keyMetricId: null, shown: extra } } };
  const { flow } = proposeFlow(four, graph);
  expect(applyFlow(four, { flow, target: targetOf(flow, four.goal) }).classes.users!.shown).toEqual(extra);
});

test('a joined copy of a metric never overwrites or deletes the entity class plan and format', () => {
  const { flow } = proposeFlow(s, graph);
  const usersClass = flow.classes.find((c) => c.entityMartId === 'users')!;
  const ltvMetric = usersClass.metrics.find((m) => m.id === 'users:ltv:SUM')!;
  // Leads (later in the flow) reads the same fact through a join, with no plan and the default format
  const joined = { ...ltvMetric, plan: null, format: 'number' as const, currency: null };
  const edited = { ...flow, classes: flow.classes.map((c) => (c.entityMartId === 'leads' ? { ...c, metrics: [...c.metrics, joined] } : c)) };
  const next = applyFlow(s, { flow: edited, target: targetOf(edited, s.goal) });
  expect(next.plans['users:ltv:SUM']).toEqual(pl(ltv));
  expect(next.formats['users:ltv:SUM']).toEqual({ format: 'currency', currency: 'USD' });
});

test('a class holding the target only through a join is not dropped from coreClasses', () => {
  const { flow } = proposeFlow(s, graph);
  const profit = flow.classes[0]!;
  const noTarget = { ...flow, classes: flow.classes.map((c) => (c === profit ? { ...c, metrics: [] } : c)) };
  const usersC = flow.classes.find((c) => c.entityMartId === 'users')!;
  const withJoined = { ...noTarget, classes: noTarget.classes.map((c) => (c === usersC ? { ...c, metrics: [...c.metrics, profit.metrics[0]!] } : c)) };
  const next = applyFlow(s, { flow: withJoined, target: 'orders:revenue:SUM' });
  expect(next.coreClasses).toContain('users');
  expect(next.goal).toEqual(s.goal);
});

describe('syncGoal', () => {
  const { flow } = proposeFlow(s, graph);
  const d = { flow, target: 'orders:revenue:SUM' as string | null };
  const goalOf = (over: object) => ({ ...goal, ...over });
  test('copies the goal date, plan and name into the matching metric and targets it', () => {
    const plan = { ...goal.plan, shape: 'cumulative' as const };
    const out = syncGoal({ ...d, target: null }, goalOf({ dateField: 'other', alias: 'Net', plan }));
    const m = out.flow.classes.find((c) => c.entityMartId === 'orders')!.metrics[0]!;
    expect(out.target).toBe('orders:revenue:SUM');
    expect(m).toMatchObject({ name: 'Net', plan });
    expect(m.fact.dateField).toBe('other');
    expect(applyFlow(s, out).goal).toEqual(goalOf({ dateField: 'other', alias: 'Net', plan }));
  });
  test('an aggregation change renames the target metric id in links and target', () => {
    const o = flow.classes.find((c) => c.entityMartId === 'orders')!;
    const u = flow.classes.find((c) => c.entityMartId === 'users')!;
    const link = { id: 'l1', from: { classId: u.id, metricId: 'users:ltv:SUM' }, to: { classId: o.id, metricId: 'orders:revenue:SUM' }, name: 'x' };
    const out = syncGoal({ flow: { ...flow, links: [link] }, target: 'orders:revenue:SUM' }, goalOf({ measure: { field: 'revenue', fn: 'AVG' as const } }));
    expect(out.target).toBe('orders:revenue:AVG');
    expect(out.flow.classes.find((c) => c.entityMartId === 'orders')!.metrics[0]!.id).toBe('orders:revenue:AVG');
    expect(out.flow.links[0]!.to.metricId).toBe('orders:revenue:AVG');
    expect(out.flow.links[0]!.from.metricId).toBe('users:ltv:SUM');
  });
  test('no match clears the target and applyFlow keeps the picked goal', () => {
    const picked = goalOf({ measure: { field: 'nothing', fn: 'SUM' as const } });
    const out = syncGoal(d, picked);
    expect(out.target).toBeNull();
    expect(applyFlow({ ...s, goal: picked }, out).goal).toEqual(picked);
  });
});

describe('flowChanges', () => {
  const { flow } = proposeFlow(s, graph);
  const d = (f: typeof flow, target: string | null = null) => ({ flow: f, target });
  test('no saved flow counts everything in the draft', () => {
    expect(flowChanges(null, d(flow))).toBe(flow.stages.length + flow.classes.length + flow.links.length);
  });
  test('identical flow is 0, key order is ignored', () => {
    const copy = JSON.parse(JSON.stringify(flow));
    expect(flowChanges(flow, d(copy))).toBe(0);
  });
  test('counts added, removed and changed classes, links and stages', () => {
    const [first, ...rest] = flow.classes;
    expect(flowChanges(flow, d({ ...flow, classes: rest }))).toBe(1);
    expect(flowChanges(flow, d({ ...flow, classes: [{ ...first!, name: 'X' }, ...rest] }))).toBe(1);
    expect(flowChanges(flow, d({ ...flow, classes: [...flow.classes, { ...first!, id: 'new' }] }))).toBe(1);
    expect(flowChanges(flow, d({ ...flow, stages: flow.stages.slice(1) }))).toBe(1);
    expect(flowChanges(flow, d({ ...flow, stages: [{ ...flow.stages[0]!, name: 'Z' }, ...flow.stages.slice(1)] }))).toBe(1);
  });
  test('a changed target counts as 1', () => {
    expect(flowChanges(flow, d(flow, 'a'), 'b')).toBe(1);
    expect(flowChanges(flow, d(flow, 'a'), 'a')).toBe(0);
    expect(flowChanges(flow, d(flow, 'a'))).toBe(0);
  });
});
