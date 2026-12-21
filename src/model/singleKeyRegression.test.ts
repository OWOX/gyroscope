import { expect, test } from 'vitest';
import { fxField, fxGraph, fxMart } from '../test/fixtures';
import { EMPTY_SETUP } from '../store/settings';
import { deriveModel } from './derive';
import { hasPrimaryKey } from './graph';

// Guards the rule that a project with single-key Data Marts only derives what it derived before composite keys.
const gone = fxField('user_id', 'STRING', { isPrimaryKey: true, status: 'DISCONNECTED' });
const orders = fxMart('orders', [fxField('order_id', 'STRING', { isPrimaryKey: true }), fxField('date', 'DATE'), fxField('revenue', 'NUMERIC'), fxField('user', 'STRING')], [{ aliasPath: 'users', dataMartId: 'users' }], 'order_id');
const users = fxMart('users', [gone, fxField('signup', 'DATE')], [], []);
const goal = { martId: 'orders', measure: { field: 'order_id', fn: 'COUNT_DISTINCT' as const }, dateField: 'date', kind: 'flow' as const, alias: 'Orders', plan: null };

test('single-key Data Marts, one with a disconnected key and a goal that counts its key, derive as before', () => {
  expect(hasPrimaryKey(users.detail)).toBe(true);
  const d = deriveModel({ ...EMPTY_SETUP, goal, coreClasses: ['users'] }, fxGraph([orders, users]));
  expect(d.ok).toBe(true);
  if (!d.ok) return;
  expect(d.model.classes.map((c) => c.id).sort()).toEqual(['orders', 'users']);
  expect(d.model.metrics.some((m) => m.isUniqueCount && m.source !== 'schema')).toBe(false);
  const g = d.model.metrics.find((m) => m.id === d.model.goal.metricId)!;
  expect(g).toMatchObject({ id: 'orders:order_id:COUNT_DISTINCT', role: 'critical', alias: 'Orders', isUniqueCount: false });
});
