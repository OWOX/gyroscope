import { expect, test } from 'vitest';
import { fxField, fxGraph, fxMart } from '../test/fixtures';
import { EMPTY_SETUP } from '../store/settings';
import { deriveModel } from '../model/derive';
import { nodeRead } from '../flow/queries';
import { resolveStep } from '../flow/steps';
import { newClass } from './FlowBoard';
import { applyFlow } from './writeBack';
import type { FlowSettings } from './types';

const pk = (n: string) => fxField(n, 'STRING', { isPrimaryKey: true });
const fact = fxMart('fact', [pk('month'), pk('customer_id'), fxField('revenue', 'NUMERIC'), fxField('date', 'DATE')], [], ['month', 'customer_id']);
const graph = fxGraph([fact]);
const empty: FlowSettings = { classes: [], links: [] };
const goal = { martId: 'fact', measure: { field: 'revenue', fn: 'SUM' as const }, dateField: 'date', kind: 'flow' as const, alias: 'Revenue', plan: null };

test('a class on a two-field key starts with the unique count, and it stays OWOX\'s Unique Count after a save and a rebuild', () => {
  const cls = newClass(empty, graph, 'fact')!;
  expect(cls.metrics.map((m) => m.id)).toEqual(['fact:month:COUNT_DISTINCT']);
  const flow: FlowSettings = { classes: [cls], links: [] };
  const saved = applyFlow({ ...EMPTY_SETUP, goal }, { flow });
  const d = deriveModel(saved, graph);
  if (!d.ok) throw new Error('blocked');
  const count = d.model.metrics.find((m) => m.id === 'fact:month:COUNT_DISTINCT')!;
  expect(count.isUniqueCount).toBe(true);
  expect(d.model.metrics.filter((m) => m.id === count.id)).toHaveLength(1);
  expect(d.model.classes.find((c) => c.id === 'fact')!.metricIds).toContain(count.id);
});

test('the Flow view reads that class with uniqueCount, never COUNT_DISTINCT of one key field', () => {
  const flow: FlowSettings = { classes: [newClass(empty, graph, 'fact')!], links: [] };
  const d = deriveModel(applyFlow({ ...EMPTY_SETUP, goal }, { flow }), graph);
  if (!d.ok) throw new Error('blocked');
  const step = resolveStep('fact', { metric: { kind: 'uniqueCount' } }, d.model, graph.nodes[0]!.detail, flow.classes[0])!;
  expect(step.measure).toBeNull();
  const w = { from: '2026-10-01', to: '2026-10-31' };
  expect(nodeRead(step, w, []).options).toMatchObject({ uniqueCount: [''], limit: 1 });
  const stacked = nodeRead({ ...step, stack: { path: 'x', label: 'X', boolean: false } }, w, []);
  expect(stacked.options).toMatchObject({ column: ['x'], uniqueCount: [''] });
  expect(stacked.options).not.toHaveProperty('aggregation');
  expect(stacked.value).toBe('Unique Count');
});

test('a composite key without OWOX\'s key list gets no unique count, so no metric can count one field of it', () => {
  const bare = fxGraph([fxMart('fact', [pk('month'), pk('customer_id'), fxField('date', 'DATE')])]);
  expect(newClass(empty, bare, 'fact')!.metrics).toEqual([]);
  const single = fxGraph([fxMart('one', [pk('id'), fxField('date', 'DATE')])]);
  expect(newClass(empty, single, 'one')!.metrics.map((m) => m.id)).toEqual(['one:id:COUNT_DISTINCT']);
});
