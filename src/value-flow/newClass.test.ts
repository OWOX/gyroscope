import { expect, test } from 'vitest';
import { EMPTY_SETUP } from '../store/settings';
import { fxField, fxGraph, fxMart } from '../test/fixtures';
import type { ProjectSettingsV5 } from '../types';
import { withGoalClass } from './newClass';
import type { FlowSettings } from './types';
import { applyFlow } from './writeBack';

const pk = (n: string) => fxField(n, 'STRING', { isPrimaryKey: true });
const orders = fxMart('orders', [pk('order_id'), fxField('revenue', 'NUMERIC'), fxField('refunds', 'NUMERIC'), fxField('date', 'DATE')], [], 'order_id');
const users = fxMart('users', [pk('user_id')], [], 'user_id');
const noKey = fxMart('nokey', [fxField('x', 'STRING')]);
const twoKeys = fxMart('twokeys', [pk('a'), pk('b')], [], []);
const graph = fxGraph([orders, users, noKey, twoKeys]);
const goalOf = (martId: string) => ({ martId, measure: { field: 'revenue', fn: 'SUM' as const }, dateField: 'date', kind: 'flow' as const, alias: 'Revenue', plan: null });
const settingsOf = (martId: string, over: Partial<ProjectSettingsV5> = {}): ProjectSettingsV5 => ({ ...EMPTY_SETUP, goal: goalOf(martId), ...over });
const usersClass = { id: 'u', name: 'Users', entityMartId: 'users', order: 0, metrics: [], dimensions: [] };

test('a flow with no class on the goal Data Mart gets one led by the goal metric', () => {
  const flow: FlowSettings = { classes: [usersClass], links: [] };
  const out = withGoalClass(flow, settingsOf('orders'), graph);
  expect(out.classes.map((c) => c.entityMartId)).toEqual(['users', 'orders']);
  expect(out.classes[1]).toMatchObject({ name: 'Orders', entityMartId: 'orders', dimensions: [] });
  expect(out.classes[1]!.metrics.map((m) => m.id)).toEqual(['orders:revenue:SUM']);
  expect(out.classes[1]!.metrics[0]!.name).toBe('Revenue');
  expect(out.links).toEqual([]);
});

test('a flow that has the goal class is returned as it is', () => {
  const flow: FlowSettings = { classes: [{ ...usersClass, entityMartId: 'orders' }], links: [] };
  expect(withGoalClass(flow, settingsOf('orders'), graph)).toBe(flow);
});

test('with no goal, an unknown goal Data Mart or one the picker would not offer, nothing is added', () => {
  const flow: FlowSettings = { classes: [usersClass], links: [] };
  expect(withGoalClass(flow, { ...EMPTY_SETUP, goal: null }, graph)).toBe(flow);
  expect(withGoalClass(flow, settingsOf('ghost'), graph)).toBe(flow);
  expect(withGoalClass(flow, settingsOf('nokey'), graph)).toBe(flow);
  // two key fields and no key list from OWOX: the count can't be made
  expect(withGoalClass(flow, settingsOf('twokeys'), graph)).toBe(flow);
});

test('no flow stays no flow', () => {
  expect(withGoalClass(undefined, settingsOf('orders'), graph)).toBeUndefined();
  expect(withGoalClass(null, settingsOf('orders'), graph)).toBeNull();
});

test('a baseline that holds the goal class lends it, so a staged flow and the saved one carry the same class', () => {
  const saved = withGoalClass({ classes: [], links: [] }, settingsOf('orders'), graph);
  const staged = withGoalClass({ classes: [usersClass], links: [] }, settingsOf('orders'), graph, saved);
  expect(staged.classes[1]).toBe(saved.classes[0]);
});

test('a saved flow without the goal class loses nothing on the next save of anything', () => {
  const fact = (field: string, fn: 'COUNT_DISTINCT' | 'SUM') => ({ martId: 'orders', measure: { field, fn }, dateField: 'date', kind: 'flow' as const, alias: field });
  const count = fact('order_id', 'COUNT_DISTINCT');
  const refunds = fact('refunds', 'SUM');
  const countId = 'orders:order_id:COUNT_DISTINCT';
  const stored = settingsOf('orders', {
    coreClasses: ['users'],
    classes: { orders: { keyMetricId: countId, shown: [count, refunds] }, users: { keyMetricId: null, shown: [] } },
    plans: { [countId]: { martId: 'orders', measure: { field: 'order_id', fn: 'COUNT_DISTINCT' }, dateField: 'date', shape: 'daily' } },
    formats: { 'orders:revenue:SUM': { format: 'number', currency: null }, [countId]: { format: 'number', currency: null }, 'orders:refunds:SUM': { format: 'currency', currency: 'USD' } },
    flow: { classes: [usersClass], links: [] },
  });
  const loaded = withGoalClass(stored.flow!, stored, graph);
  // what a Setup-only save runs: the saved settings with the loaded flow applied
  const out = applyFlow({ ...stored, flow: loaded }, { flow: loaded });
  expect(out.classes).toEqual(stored.classes);
  expect(out.plans).toEqual(stored.plans);
  expect(out.formats).toEqual(stored.formats);
  expect(out.goal).toEqual(stored.goal);
  expect(out.coreClasses).toEqual(stored.coreClasses);
  // the added class holds the goal metric first, then what was shown, with the stored plan and format
  const cls = loaded.classes.find((c) => c.entityMartId === 'orders')!;
  expect(cls.metrics.map((m) => m.id)).toEqual(['orders:revenue:SUM', countId, 'orders:refunds:SUM']);
  expect(cls.metrics[2]).toMatchObject({ format: 'currency', currency: 'USD' });
  expect(cls.metrics[1]!.plan).not.toBeNull();
});
