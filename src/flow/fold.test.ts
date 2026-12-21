import { describe, expect, it } from 'vitest';
import { foldFlow } from './fold';
import { BLANK_KEY, OTHER_KEY, TOTAL_KEY } from './keys';
import type { LinkRead, NodeRead } from './types';

const node = (stack: string | null, value = 'Unique Count'): NodeRead => ({ martId: 'm', options: {}, value, stack });
const link = (sourceStack: string | null, targetStack: string | null, from = 'a | SUM', to = 'Unique Count'): LinkRead => ({ martId: 'm', options: {}, from, to, sourceStack, targetStack });
const total = (value: string, n: number) => ({ read: node(null, value), rows: [{ [value]: n }] });

describe('foldFlow', () => {
  it('gives each step its nodes and each pair its links with both ends', () => {
    const d = foldFlow(
      [{ read: node('status'), rows: [{ status: 'paid', 'Unique Count': 6 }, { status: null, 'Unique Count': 1 }] },
       { read: node('title', 'P'), rows: [{ title: 'Shoes', P: 40 }, { title: 'Bags', P: 10 }] }],
      [{ read: link('status', 'title', 'Unique Count', 'P'), rows: [{ status: 'paid', title: 'Shoes', 'Unique Count': 4, P: 40 }, { status: null, title: 'Bags', 'Unique Count': 1, P: 10 }] }],
      [1, null],
    );
    expect(d.steps).toEqual([[{ key: BLANK_KEY, value: 1 }, { key: 'paid', value: 6 }], [{ key: 'Shoes', value: 40 }, { key: 'Bags', value: 10 }]]);
    expect(d.links[0]).toEqual([{ source: 'paid', target: 'Shoes', from: 4, to: 40 }, { source: BLANK_KEY, target: 'Bags', from: 1, to: 10 }]);
    expect(d.empty).toBe(false);
  });
  it('folds values past the top 8 into Other on both ends', () => {
    const rows = Array.from({ length: 10 }, (_, i) => ({ status: `s${i}`, 'Unique Count': 10 - i }));
    const d = foldFlow([{ read: node('status'), rows }, total('Unique Count', 55)], [{ read: link('status', null, 'Unique Count', 'Unique Count'), rows: rows.map((r) => ({ ...r })) }], [1, null]);
    expect(d.steps[0]!.at(-1)).toEqual({ key: OTHER_KEY, value: 3 });
    expect(d.links[0]!.find((l) => l.source === OTHER_KEY)).toEqual({ source: OTHER_KEY, target: TOTAL_KEY, from: 3, to: 3 });
  });
  it('drops a negative link row and flags a negative value', () => {
    const d = foldFlow(
      [{ read: node('status'), rows: [{ status: 'paid', 'Unique Count': 6 }] }, { read: node('title', 'P'), rows: [{ title: 'Shoes', P: -5 }] }],
      [{ read: link('status', 'title', 'Unique Count', 'P'), rows: [{ status: 'paid', title: 'Shoes', 'Unique Count': 4, P: -5 }] }],
      [1, null],
    );
    expect(d.negative).toBe(true);
    expect(d.links[0]).toEqual([]);
  });
  it('leaves out a link row whose end falls on a node that is not drawn', () => {
    const d = foldFlow(
      [{ read: node('status'), rows: [{ status: 'paid', 'Unique Count': 6 }] }, { read: node('title', 'P'), rows: [{ title: 'Shoes', P: 40 }] }],
      [{ read: link('status', 'title', 'Unique Count', 'P'), rows: [{ status: 'paid', title: 'Shoes', 'Unique Count': 4, P: 40 }, { status: 'ghost', title: 'Shoes', 'Unique Count': 2, P: 5 }] }],
      [1, null],
    );
    expect(d.links[0]).toEqual([{ source: 'paid', target: 'Shoes', from: 4, to: 40 }]);
  });
  it('flags a capped read', () => {
    const rows = Array.from({ length: 500 }, (_, i) => ({ s: `v${i}`, 'Unique Count': 1 }));
    expect(foldFlow([{ read: node('s'), rows }, total('Unique Count', 1)], [null], [1, null]).capped).toBe(true);
    const lr = Array.from({ length: 5000 }, () => ({ s: 'v0', 'Unique Count': 1 }));
    expect(foldFlow([{ read: node('s'), rows: [{ s: 'v0', 'Unique Count': 1 }] }, total('Unique Count', 1)], [{ read: link('s', null, 'Unique Count', 'Unique Count'), rows: lr }], [1, null]).capped).toBe(true);
    expect(foldFlow([{ read: node('s'), rows: [{ s: 'v0', 'Unique Count': 1 }] }, total('Unique Count', 1)], [null], [1, null]).capped).toBe(false);
  });

  it('joins a stacked step to a joined, stacked step by the rows of the link read', () => {
    const data = foldFlow(
      [{ read: node('source', 'a | SUM'), rows: [{ source: 'google', 'a | SUM': 60 }, { source: null, 'a | SUM': 5 }] },
       { read: node('status'), rows: [{ status: 'paid', 'Unique Count': 40 }] }],
      [{ read: link('source', 'orders.status'), rows: [{ source: 'google', orders_status: 'paid', 'a | SUM': 50, 'Unique Count': 30 }] }],
      [1, null],
    );
    expect(data.steps[0]).toEqual([{ key: BLANK_KEY, value: 5 }, { key: 'google', value: 60 }]);
    expect(data.links[0]).toEqual([{ source: 'google', target: 'paid', from: 50, to: 30 }]);
    expect(data.empty).toBe(false);
  });
  it('draws one ribbon of the two totals when neither step is stacked', () => {
    const data = foldFlow([{ read: node(null, 'a | SUM'), rows: [{ 'a | SUM': 10 }] }, { read: node(null), rows: [{ 'Unique Count': 4 }] }], [null], [1, null]);
    expect(data.links[0]).toEqual([{ source: TOTAL_KEY, target: TOTAL_KEY, from: 10, to: 4 }]);
  });
  it('is empty when a step has no rows, and negative when a value is below 0', () => {
    expect(foldFlow([{ read: node(null), rows: [] }, { read: node(null), rows: [{ 'Unique Count': 1 }] }], [null], [1, null]).empty).toBe(true);
    expect(foldFlow([{ read: node('s'), rows: [{ s: 'x', 'Unique Count': -2 }] }, { read: node(null), rows: [{ 'Unique Count': 1 }] }], [null], [1, null]).negative).toBe(true);
  });
  it('puts values past the top 8 into Other', () => {
    const rows = Array.from({ length: 10 }, (_, i) => ({ s: `v${i}`, 'Unique Count': 100 - i }));
    const data = foldFlow([{ read: node('s'), rows }, { read: node(null), rows: [{ 'Unique Count': 1 }] }], [null], [1, null]);
    expect(data.steps[0]!.at(-1)).toEqual({ key: OTHER_KEY, value: 92 + 91 });
  });
  it('folds each step against its parent', () => {
    const d = foldFlow(
      [{ read: node('a'), rows: [{ a: 'x', 'Unique Count': 4 }] }, { read: node('b'), rows: [{ b: 'y', 'Unique Count': 5 }] }, { read: node('c'), rows: [{ c: 'z', 'Unique Count': 9 }] }],
      [{ read: link('a', 'c', 'Unique Count', 'Unique Count'), rows: [{ a: 'x', c: 'z', 'Unique Count': 4 }] }, { read: link('b', 'c', 'Unique Count', 'Unique Count'), rows: [{ b: 'y', c: 'z', 'Unique Count': 5 }] }, null],
      [2, 2, null],
    );
    expect(d.links[0]).toEqual([{ source: 'x', target: 'z', from: 4, to: 4 }]);
    expect(d.links[1]).toEqual([{ source: 'y', target: 'z', from: 5, to: 5 }]);
    expect(d.links[2]).toEqual([]);
  });
});
