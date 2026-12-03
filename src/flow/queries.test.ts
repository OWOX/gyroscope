import { describe, expect, it } from 'vitest';
import { linkRead, nodeRead, uniqueKeyOf } from './queries';
import type { FlowStep } from './types';

const w = { from: '2026-10-01', to: '2026-10-31' };
const sessions: FlowStep = { classId: 'S', martId: 'S', title: 'Sessions', metric: { kind: 'uniqueCount' }, measure: null, metricLabel: 'Count unique', unit: 'Sessions', dateField: 'date', stack: { path: 'source', label: 'Source', boolean: false } };
const orders: FlowStep = { classId: 'O', martId: 'O', title: 'Orders', metric: { kind: 'metric', metricId: 'O:revenue:SUM' }, measure: { field: 'revenue', fn: 'SUM' }, metricLabel: 'Sum of Revenue', unit: 'Revenue', dateField: 'date', stack: { path: 'status', label: 'Status', boolean: false } };
const range = [{ column: 'date', operator: 'gte', value: '2026-10-01' }, { column: 'date', operator: 'lt', value: '2026-11-01' }];

describe('flow reads', () => {
  it('names the unique key', () => {
    expect(uniqueKeyOf('')).toBe('Unique Count');
    expect(uniqueKeyOf('a.b')).toBe('a_b__unique_count');
  });
  it('reads a stacked Count unique', () => {
    expect(nodeRead(sessions, w, [])).toEqual({ martId: 'S', value: 'Unique Count', stack: 'source', options: { column: ['source'], uniqueCount: [''], sort: [{ column: 'Unique Count', direction: 'desc' }], limit: 500, filter: range } });
  });
  it('reads a stacked Sum', () => {
    expect(nodeRead(orders, w, []).options).toEqual({ column: ['status', 'revenue'], aggregation: [{ column: 'revenue', function: 'SUM' }], sort: [{ column: 'revenue', direction: 'desc' }], limit: 500, filter: range });
  });
  it('reads an unstacked Count unique as one total, with no filter when undated', () => {
    expect(nodeRead({ ...sessions, stack: null, dateField: null }, w, []).options).toEqual({ uniqueCount: [''], limit: 1, filter: null });
  });
  it('reads an unstacked Sum as one total', () => {
    expect(nodeRead({ ...orders, stack: null }, w, [])).toEqual({ martId: 'O', value: 'revenue | SUM', stack: null, options: { column: ['revenue'], aggregation: [{ column: 'revenue', function: 'SUM' }], limit: 1, filter: range } });
  });
  it('reads a step with no date field over all time, with its own rules only', () => {
    const rule = { classId: 'O', field: 'status', operator: 'eq' as const, value: 'paid', slice: true };
    const other = { ...rule, classId: 'S' };
    expect(nodeRead({ ...orders, dateField: null }, w, [rule, other]).options.filter).toEqual([{ column: 'status', operator: 'eq', value: 'paid' }]);
  });
  it('joins Sessions into Orders: blended names, both metrics, slices pre-join', () => {
    const slice = { classId: 'S', field: 'source', operator: 'neq' as const, value: 'bing', slice: true };
    const r = linkRead(sessions, orders, { root: 'O', joined: 'S', alias: 'sessions' }, w, [slice])!;
    expect(r.martId).toBe('O');
    expect(r.options).toEqual({
      column: ['sessions.source', 'status', 'revenue'],
      aggregation: [{ column: 'revenue', function: 'SUM' }],
      uniqueCount: ['sessions'],
      sort: [{ column: 'revenue', direction: 'desc' }],
      limit: 5000,
      filter: [
        { column: 'sessions.date', operator: 'gte', value: '2026-10-01' }, { column: 'sessions.date', operator: 'lt', value: '2026-11-01' },
        ...range,
        { column: 'sessions.source', operator: 'neq', value: 'bing', placement: 'pre-join' },
      ],
    });
    expect([r.from, r.to, r.sourceStack, r.targetStack]).toEqual(['sessions__unique_count', 'revenue | SUM', 'sessions.source', 'status']);
  });
  it('keeps a plain filter on the joined side unplaced, and a slice on the root side unplaced', () => {
    const filterJoined = { classId: 'S', field: 'source', operator: 'eq' as const, value: 'google', slice: false };
    const sliceRoot = { classId: 'O', field: 'status', operator: 'eq' as const, value: 'paid', slice: true };
    const r = linkRead(sessions, orders, { root: 'O', joined: 'S', alias: 'sessions' }, w, [filterJoined, sliceRoot])!;
    const filter = r.options.filter as Record<string, unknown>[];
    expect(filter).toContainEqual({ column: 'sessions.source', operator: 'eq', value: 'google' });
    expect(filter).toContainEqual({ column: 'status', operator: 'eq', value: 'paid' });
    expect(filter.some((f) => 'placement' in f)).toBe(false);
  });
  it('names a joined Sum by its blended key', () => {
    const r = linkRead(orders, sessions, { root: 'S', joined: 'O', alias: 'orders' }, w, [])!;
    expect(r.from).toBe('orders_revenue | SUM');
    expect(r.options.sort).toEqual([{ column: 'Unique Count', direction: 'desc' }]);
    expect(r.options.uniqueCount).toEqual(['']);
    expect(r.options.column).toEqual(['orders.status', 'source', 'orders.revenue']);
  });
  it('reads no link when neither step is stacked', () => {
    expect(linkRead({ ...sessions, stack: null }, { ...orders, stack: null }, { root: 'O', joined: 'S', alias: 'sessions' }, w, [])).toBeNull();
  });
});
