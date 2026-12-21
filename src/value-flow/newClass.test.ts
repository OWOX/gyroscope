import { expect, test } from 'vitest';
import { fxField, fxGraph, fxMart } from '../test/fixtures';
import { withGoalClass } from './newClass';
import type { FlowSettings } from './types';

const pk = (n: string) => fxField(n, 'STRING', { isPrimaryKey: true });
const orders = fxMart('orders', [pk('order_id'), fxField('revenue', 'NUMERIC'), fxField('date', 'DATE')], [], 'order_id');
const users = fxMart('users', [pk('user_id')], [], 'user_id');
const noKey = fxMart('nokey', [fxField('x', 'STRING')]);
const graph = fxGraph([orders, users, noKey]);
const goal = (martId: string) => ({ martId, measure: { field: 'revenue', fn: 'SUM' as const }, dateField: 'date', kind: 'flow' as const, alias: 'Revenue', plan: null });
const usersClass = { id: 'u', name: 'Users', entityMartId: 'users', order: 0, metrics: [], dimensions: [] };

test('a flow with no class on the goal Data Mart gets one, built like a new class', () => {
  const flow: FlowSettings = { classes: [usersClass], links: [] };
  const out = withGoalClass(flow, goal('orders'), graph);
  expect(out.classes.map((c) => c.entityMartId)).toEqual(['users', 'orders']);
  expect(out.classes[1]).toMatchObject({ name: 'Orders', entityMartId: 'orders', dimensions: [] });
  expect(out.classes[1]!.metrics.map((m) => m.id)).toEqual(['orders:order_id:COUNT_DISTINCT']);
  expect(out.links).toEqual([]);
});

test('a flow that has the goal class is returned as it is', () => {
  const flow: FlowSettings = { classes: [{ ...usersClass, entityMartId: 'orders' }], links: [] };
  expect(withGoalClass(flow, goal('orders'), graph)).toBe(flow);
});

test('with no goal, an unknown goal Data Mart or one that cannot be a class, nothing is added', () => {
  const flow: FlowSettings = { classes: [usersClass], links: [] };
  expect(withGoalClass(flow, null, graph)).toBe(flow);
  expect(withGoalClass(flow, goal('ghost'), graph)).toBe(flow);
  expect(withGoalClass(flow, goal('nokey'), graph)).toBe(flow);
});

test('no flow stays no flow', () => {
  expect(withGoalClass(undefined, goal('orders'), graph)).toBeUndefined();
  expect(withGoalClass(null, goal('orders'), graph)).toBeNull();
});

test('a baseline that holds the goal class lends it, so a staged flow and the saved one carry the same class', () => {
  const saved = withGoalClass({ classes: [], links: [] }, goal('orders'), graph);
  const staged = withGoalClass({ classes: [usersClass], links: [] }, goal('orders'), graph, saved);
  expect(staged.classes[1]).toBe(saved.classes[0]);
});
