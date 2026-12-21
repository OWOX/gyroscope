import { describe, expect, it } from 'vitest';
import { linkRead, nodeRead, uniqueKeyOf } from './queries';
import type { Blendable } from '../owox/sources';
import type { FlowStep } from './types';

const w = { from: '2026-10-01', to: '2026-10-31' };
const sessions: FlowStep = { classId: 'S', martId: 'S', title: 'Sessions', metric: { kind: 'uniqueCount' }, measure: null, metricLabel: 'Count unique', unit: 'Sessions', dateField: 'date', stack: { path: 'source', label: 'Source', boolean: false }, parent: null, col: 0 };
const orders: FlowStep = { classId: 'O', martId: 'O', title: 'Orders', metric: { kind: 'metric', metricId: 'O:revenue:SUM' }, measure: { field: 'revenue', fn: 'SUM' }, metricLabel: 'Sum of Revenue', unit: 'Revenue', dateField: 'date', stack: { path: 'status', label: 'Status', boolean: false }, parent: null, col: 0 };
const bf = (aliasPath: string, ...names: string[]) => names.map((n) => ({ name: `${aliasPath}__${n}`, aliasPath, originalFieldName: n }));
const blend = (fields: ReturnType<typeof bf>): Blendable => ({ availableSources: [], mainUniqueCountKeyFields: ['id'], blendedFields: fields });
const bl = new Map<string, Blendable>([
  ['O', blend(bf('sessions', 'source', 'date'))],
  ['S', blend(bf('orders', 'status', 'revenue', 'date'))],
]);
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
    const r = linkRead(sessions, orders, { root: 'O', joined: 'S', alias: 'sessions' }, w, [slice], bl)!;
    expect(r.martId).toBe('O');
    expect(r.options).toEqual({
      column: ['sessions__source', 'status', 'revenue'],
      aggregation: [{ column: 'revenue', function: 'SUM' }],
      uniqueCount: ['sessions'],
      sort: [{ column: 'revenue', direction: 'desc' }],
      limit: 5000,
      filter: [
        { column: 'sessions__date', operator: 'gte', value: '2026-10-01' }, { column: 'sessions__date', operator: 'lt', value: '2026-11-01' },
        ...range,
        { column: 'sessions__source', operator: 'neq', value: 'bing', placement: 'pre-join' },
      ],
    });
    expect([r.from, r.to, r.sourceStack, r.targetStack]).toEqual(['sessions__unique_count', 'revenue | SUM', 'sessions__source', 'status']);
  });
  it('keeps a plain filter on the joined side unplaced, and a slice on the root side unplaced', () => {
    const filterJoined = { classId: 'S', field: 'source', operator: 'eq' as const, value: 'google', slice: false };
    const sliceRoot = { classId: 'O', field: 'status', operator: 'eq' as const, value: 'paid', slice: true };
    const r = linkRead(sessions, orders, { root: 'O', joined: 'S', alias: 'sessions' }, w, [filterJoined, sliceRoot], bl)!;
    const filter = r.options.filter as Record<string, unknown>[];
    expect(filter).toContainEqual({ column: 'sessions__source', operator: 'eq', value: 'google' });
    expect(filter).toContainEqual({ column: 'status', operator: 'eq', value: 'paid' });
    expect(filter.some((f) => 'placement' in f)).toBe(false);
  });
  it('names a joined Sum by its blended key', () => {
    const r = linkRead(orders, sessions, { root: 'S', joined: 'O', alias: 'orders' }, w, [], bl)!;
    expect(r.from).toBe('orders__revenue | SUM');
    expect(r.options.sort).toEqual([{ column: 'Unique Count', direction: 'desc' }]);
    expect(r.options.uniqueCount).toEqual(['']);
    expect(r.options.column).toEqual(['orders__status', 'source', 'orders__revenue']);
  });
  it('reads no link when neither step is stacked', () => {
    expect(linkRead({ ...sessions, stack: null }, { ...orders, stack: null }, { root: 'O', joined: 'S', alias: 'sessions' }, w, [], bl)).toBeNull();
  });
  describe('joined columns use the blended field names', () => {
    const contact: FlowStep = { classId: 'C', martId: 'C', title: 'Contact', metric: { kind: 'uniqueCount' }, measure: null, metricLabel: 'Count unique', unit: 'Contacts', dateField: 'lastInCommunicationDateTime', stack: { path: 'acquisitionTouchpoint', label: 'Touchpoint', boolean: false }, parent: null, col: 0 };
    const user: FlowStep = { classId: 'U', martId: 'U', title: 'User', metric: { kind: 'uniqueCount' }, measure: null, metricLabel: 'Count unique', unit: 'Users', dateField: null, stack: { path: 'status', label: 'Status', boolean: false }, parent: null, col: 0 };
    const join = { root: 'U', joined: 'C', alias: 'contact_entity' };
    const maps = new Map<string, Blendable>([['U', blend(bf('contact_entity', 'acquisitionTouchpoint', 'lastInCommunicationDateTime'))]]);
    it('joined stack, measure and date columns use the blended field names', () => {
      const r = linkRead(contact, user, join, w, [], maps)!;
      expect(r.options.column).toEqual(['contact_entity__acquisitionTouchpoint', 'status']);
      expect(r.options.filter).toEqual([
        { column: 'contact_entity__lastInCommunicationDateTime', operator: 'gte', value: '2026-10-01' },
        { column: 'contact_entity__lastInCommunicationDateTime', operator: 'lt', value: '2026-11-01' },
      ]);
      expect(r.sourceStack).toBe('contact_entity__acquisitionTouchpoint');
      const m = { ...contact, measure: { field: 'lastInCommunicationDateTime', fn: 'MAX' as const } };
      const r2 = linkRead(m, user, join, w, [], maps)!;
      expect(r2.options.aggregation).toEqual([{ column: 'contact_entity__lastInCommunicationDateTime', function: 'MAX' }]);
      expect(r2.from).toBe('contact_entity__lastInCommunicationDateTime | MAX');
    });
    it('a nested joined field uses the looked-up hashed name', () => {
      const nested = new Map<string, Blendable>([['U', blend([{ name: 'contact_entity__address_city_a1b2c3', aliasPath: 'contact_entity', originalFieldName: 'address.city' }])]]);
      const r = linkRead({ ...contact, stack: { path: 'address.city', label: 'City', boolean: false }, dateField: null }, user, join, w, [], nested)!;
      expect(r.sourceStack).toBe('contact_entity__address_city_a1b2c3');
    });
    it('a slice rule on the joined step uses the blended name and pre-join placement', () => {
      const slice = { classId: 'C', field: 'acquisitionTouchpoint', operator: 'eq' as const, value: 'ads', slice: true };
      const plain = { ...slice, slice: false };
      const f1 = linkRead(contact, user, join, w, [slice], maps)!.options.filter as Record<string, unknown>[];
      expect(f1).toContainEqual({ column: 'contact_entity__acquisitionTouchpoint', operator: 'eq', value: 'ads', placement: 'pre-join' });
      const f2 = linkRead(contact, user, join, w, [plain], maps)!.options.filter as Record<string, unknown>[];
      expect(f2).toContainEqual({ column: 'contact_entity__acquisitionTouchpoint', operator: 'eq', value: 'ads' });
    });
    it('a joined field missing from the blended fields gives the readable error and sends no read', () => {
      const missing = new Map<string, Blendable>([['U', blend(bf('contact_entity', 'lastInCommunicationDateTime'))]]);
      expect(() => linkRead(contact, user, join, w, [], missing)).toThrow("Contact: acquisitionTouchpoint isn't available through the join from User. Include it in the join settings in OWOX.");
    });
  });
});
