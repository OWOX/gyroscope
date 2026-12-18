import { expect, test } from 'vitest';
import { deriveModel } from '../model/derive';
import { EMPTY_SETUP } from '../store/settings';
import { fxField, fxGraph, fxMart } from '../test/fixtures';
import type { ProjectSettingsV5 } from '../types';
import { proposeFlow } from './propose';
import { applyFlow, targetOf } from './writeBack';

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
  expect(next.coreClasses).toEqual(['users', 'accounts', 'stray']);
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
