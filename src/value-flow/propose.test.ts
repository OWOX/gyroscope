import { expect, test } from 'vitest';
import { fxField, fxGraph, fxMart } from '../test/fixtures';
import { EMPTY_SETUP } from '../store/settings';
import type { ProjectSettingsV5 } from '../types';
import { proposeFlow } from './propose';

const pk = (n: string) => fxField(n, 'STRING', { isPrimaryKey: true });
const orders = fxMart('orders', [pk('order_id'), fxField('revenue', 'NUMERIC'), fxField('date', 'DATE')]);
const users = fxMart('users', [pk('user_id'), fxField('ltv', 'NUMERIC'), fxField('signup', 'DATE')]);
const leads = fxMart('leads', [fxField('lead_id', 'STRING')]);
const monthly = fxMart('monthly', [pk('month'), pk('customer_id'), fxField('date', 'DATE')]);
const graph = fxGraph([orders, users, leads, monthly]);
const ltv = { martId: 'users', measure: { field: 'ltv', fn: 'SUM' as const }, dateField: 'signup', kind: 'flow' as const, alias: 'LTV' };
const goal = { martId: 'orders', measure: { field: 'revenue', fn: 'SUM' as const }, dateField: 'date', kind: 'flow' as const, alias: 'Revenue', plan: null };
const plan = { martId: 'users', measure: ltv.measure, dateField: 'signup', shape: 'daily' as const };
const s: ProjectSettingsV5 = { ...EMPTY_SETUP, goal, coreClasses: ['users', 'leads'], classes: { users: { keyMetricId: null, shown: [ltv] } }, plans: { 'users:ltv:SUM': plan }, formats: { 'users:ltv:SUM': { format: 'currency', currency: 'USD' } } };

test('proposeFlow puts the goal class first and the core classes after it, with their shown metrics, plans and formats; skips a core mart without a primary key and names it', () => {
  const { flow, skipped } = proposeFlow(s, graph);
  expect(flow).not.toHaveProperty('stages');
  expect(flow.links).toEqual([]);
  expect(flow.classes.map((c) => [c.entityMartId, c.order, c.dimensions])).toEqual([['orders', 0, []], ['users', 0, []]]);
  expect(flow.classes[0]!.metrics.map((m) => m.id)).toEqual(['orders:revenue:SUM']);
  expect(flow.classes[1]!.metrics).toMatchObject([{ id: 'users:ltv:SUM', plan, format: 'currency', currency: 'USD', onCard: true, recommended: false }]);
  expect(skipped).toEqual(['Leads']);
});

test('a core class on a two-field key is kept, not skipped', () => {
  const { flow, skipped } = proposeFlow({ ...s, coreClasses: ['monthly'] }, graph);
  expect(flow.classes.map((c) => c.entityMartId)).toEqual(['orders', 'monthly']);
  expect(skipped).toEqual([]);
});

test('a goal mart without a primary key gets no class and is named', () => {
  const { flow, skipped } = proposeFlow({ ...s, goal: { ...goal, martId: 'leads' } }, graph);
  expect(flow.classes.map((c) => c.entityMartId)).toEqual(['users']);
  expect(skipped).toEqual(['Leads']);
});
