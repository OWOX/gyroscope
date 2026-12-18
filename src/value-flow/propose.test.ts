import { expect, test } from 'vitest';
import { fxField, fxGraph, fxMart } from '../test/fixtures';
import { EMPTY_SETUP } from '../store/settings';
import type { ProjectSettingsV5 } from '../types';
import { proposeFlow } from './propose';

const pk = (n: string) => fxField(n, 'STRING', { isPrimaryKey: true });
const orders = fxMart('orders', [pk('order_id'), fxField('revenue', 'NUMERIC'), fxField('date', 'DATE')]);
const users = fxMart('users', [pk('user_id'), fxField('ltv', 'NUMERIC'), fxField('signup', 'DATE')]);
const leads = fxMart('leads', [fxField('lead_id', 'STRING')]);
const graph = fxGraph([orders, users, leads]);
const ltv = { martId: 'users', measure: { field: 'ltv', fn: 'SUM' as const }, dateField: 'signup', kind: 'flow' as const, alias: 'LTV' };
const goal = { martId: 'orders', measure: { field: 'revenue', fn: 'SUM' as const }, dateField: 'date', kind: 'flow' as const, alias: 'Revenue', plan: null };
const plan = { martId: 'users', measure: ltv.measure, dateField: 'signup', shape: 'daily' as const };
const s: ProjectSettingsV5 = { ...EMPTY_SETUP, goal, coreClasses: ['users', 'leads'], classes: { users: { keyMetricId: null, shown: [ltv] } }, plans: { 'users:ltv:SUM': plan }, formats: { 'users:ltv:SUM': { format: 'currency', currency: 'USD' } } };

test('proposeFlow puts the goal mart in Profit and core classes in the middle stage with their shown metrics, plans and formats; skips a core mart without a single key and names it', () => {
  const { flow, skipped } = proposeFlow(s, graph);
  expect(flow.stages.map((x) => x.name)).toEqual(['Cost', 'Reach', 'Contacts and users', 'Opportunities and customers', 'Profit']);
  expect(flow.links).toEqual([]);
  expect(flow.classes.map((c) => [c.entityMartId, c.stageId])).toEqual([['orders', flow.stages[4]!.id], ['users', flow.stages[2]!.id]]);
  expect(flow.classes[0]!.metrics.map((m) => m.id)).toEqual(['orders:revenue:SUM']);
  expect(flow.classes[1]!.metrics).toMatchObject([{ id: 'users:ltv:SUM', plan, format: 'currency', currency: 'USD', onCard: true }]);
  expect(skipped).toEqual(['Leads']);
});

test('a goal mart without a single key gets no Profit class and is named', () => {
  const { flow, skipped } = proposeFlow({ ...s, goal: { ...goal, martId: 'leads' } }, graph);
  expect(flow.classes.map((c) => c.entityMartId)).toEqual(['users']);
  expect(skipped).toEqual(['Leads']);
});
