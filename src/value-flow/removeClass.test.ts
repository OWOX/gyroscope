import { expect, test } from 'vitest';
import { removalOf } from './removeClass';
import type { FlowClass, FlowSettings } from './types';

const cls = (id: string, name: string): FlowClass => ({ id, name, entityMartId: id, order: 0, metrics: [], dimensions: [] });
const link = (from: string, to: string) => ({ id: `${from}-${to}`, from: { classId: from, metricId: null }, to: { classId: to, metricId: null }, name: '' });
const flow: FlowSettings = { classes: [cls('a', 'A'), cls('b', 'B'), cls('c', 'C')], links: [link('a', 'b'), link('b', 'c')] };

test('removing a class drops it and every link that touches it', () => {
  const r = removalOf(flow, flow.classes[1]!, 'c');
  expect(r.flow.classes.map((c) => c.id)).toEqual(['a', 'c']);
  expect(r.flow.links).toEqual([]);
});

test('says where the classes that lead to it go, or keeps the short text', () => {
  expect(removalOf(flow, flow.classes[1]!, 'c')).toMatchObject({ title: 'Remove B?', confirm: 'Remove class', text: 'The class and its links will be removed. The classes that lead to it move to the row below the canvas.' });
  expect(removalOf(flow, flow.classes[0]!, 'c').text).toBe('The class and the links that touch it will be removed.');
});

test('a class that is in the row says so: nothing moves, the classes that led to it stay in the row', () => {
  const row: FlowSettings = { classes: [cls('c', 'C'), cls('x', 'X'), cls('y', 'Y')], links: [link('y', 'x')] };
  expect(removalOf(row, row.classes[1]!, 'c')).toMatchObject({ title: 'Remove X?', text: 'X and its metrics will be removed. Classes that led to it stay in the row.' });
  const alone: FlowSettings = { classes: [cls('c', 'C'), cls('x', 'X')], links: [] };
  expect(removalOf(alone, alone.classes[1]!, 'c').text).toBe('X and its metrics will be removed.');
});
