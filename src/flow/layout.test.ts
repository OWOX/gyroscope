import { describe, expect, it } from 'vitest';
import { BLANK_KEY, OTHER_KEY } from './keys';
import { HEAD_H, NODE_GAP, NODE_W, columnColors, evenXs, layoutFlow, nodeId } from './layout';

const steps = [[{ key: 'a', value: 3 }, { key: 'b', value: 1 }], [{ key: 'x', value: 1000 }]];
const links = [[{ source: 'a', target: 'x', from: 3, to: 600 }, { source: 'b', target: 'x', from: 1, to: 400 }]];
const xs = [0, 400];
const chain = { parents: [1, null], cols: [0, 1] };

describe('layoutFlow', () => {
  it('fills the height in every step whatever its unit', () => {
    const l = layoutFlow({ steps, links, ...chain, collapsed: new Set(), xs, height: 300 });
    const span = (s: number) => { const ns = l.nodes.filter((n) => n.step === s); return ns.reduce((t, n) => t + n.h, 0) + (ns.length - 1) * NODE_GAP; };
    expect(span(0)).toBeCloseTo(300);
    expect(span(1)).toBeCloseTo(300);
  });
  it('tapers a ribbon: its start is a share of the source, its end a share of the target', () => {
    const l = layoutFlow({ steps, links, ...chain, collapsed: new Set(), xs, height: 300 });
    const a = l.nodes.find((n) => n.key === 'a')!;
    const x = l.nodes.find((n) => n.key === 'x')!;
    const r = l.ribbons.find((r) => r.source === 'a')!;
    expect(r.w0).toBeCloseTo(a.h);
    expect(r.w1).toBeCloseTo(x.h * 0.6);
  });
  it('squeezes ribbons that add up to more than their node', () => {
    const l = layoutFlow({ ...chain, steps: [[{ key: 'a', value: 2 }], [{ key: 'x', value: 2 }, { key: 'y', value: 2 }]], links: [[{ source: 'a', target: 'x', from: 2, to: 2 }, { source: 'a', target: 'y', from: 2, to: 2 }]], collapsed: new Set(), xs, height: 200 });
    const a = l.nodes.find((n) => n.key === 'a')!;
    expect(l.ribbons.reduce((t, r) => t + r.w0, 0)).toBeCloseTo(a.h);
  });
  it('ranks blank first and Other last', () => {
    const l = layoutFlow({ parents: [null], cols: [0], steps: [[{ key: OTHER_KEY, value: 9 }, { key: 'a', value: 1 }, { key: BLANK_KEY, value: 1 }]], links: [], collapsed: new Set(), xs: [0], height: 100 });
    expect(l.nodes.map((n) => n.key)).toEqual([BLANK_KEY, 'a', OTHER_KEY]);
  });
  it('draws a collapsed node as a square next to it and no ribbons from it', () => {
    const l = layoutFlow({ steps, links, ...chain, collapsed: new Set([nodeId(0, 'a')]), xs, height: 300 });
    const a = l.nodes.find((n) => n.key === 'a')!;
    expect(a.collapsed).toBe(true);
    expect(l.ribbons.some((r) => r.source === 'a')).toBe(false);
    expect(l.bands).toEqual([{ step: 0, key: 'a', x: a.x + a.w, y: a.y, w: a.h, h: a.h }]);
  });
  it('caps the square at the gap between the steps', () => {
    const l = layoutFlow({ steps, links, ...chain, collapsed: new Set([nodeId(0, 'a')]), xs: [0, 100], height: 300 });
    const a = l.nodes.find((n) => n.key === 'a')!;
    expect(a.h).toBeGreaterThan(84);
    expect(a.y).toBe(HEAD_H);
    expect(l.bands).toEqual([{ step: 0, key: 'a', x: a.x + a.w, y: a.y, w: 84, h: a.h }]);
  });
  it('ignores a collapsed node in the last step and links to nodes it does not have', () => {
    const l = layoutFlow({ steps, ...chain, links: [[...links[0]!, { source: 'zzz', target: 'x', from: 1, to: 1 }]], collapsed: new Set([nodeId(1, 'x')]), xs, height: 300 });
    expect(l.bands).toEqual([]);
    expect(l.ribbons).toHaveLength(2);
  });
  it('puts each step at its given x and keeps a collapsed node square, ribbons onward hidden', () => {
    const s = [[{ key: 'a', value: 10 }], [{ key: 'b', value: 10 }]];
    const k = [[{ source: 'a', target: 'b', from: 10, to: 10 }]];
    const l = layoutFlow({ ...chain, steps: s, links: k, collapsed: new Set([nodeId(0, 'a')]), xs: [40, 400], height: 100 });
    expect(l.nodes.map((n) => n.x)).toEqual([40, 400]);
    expect(l.ribbons).toEqual([]);
    expect(l.bands).toEqual([{ step: 0, key: 'a', x: 56, y: HEAD_H, w: 100, h: 100 }]);
  });
  it('never collapses a node of the last step', () => {
    const l = layoutFlow({ ...chain, steps: [[{ key: 'a', value: 1 }], [{ key: 'b', value: 1 }]], links: [[]], collapsed: new Set([nodeId(1, 'b')]), xs: [0, 200] });
    expect(l.nodes[1]!.collapsed).toBe(false);
  });
  it('caps a band at the room to the next step', () => {
    const l = layoutFlow({ ...chain, steps: [[{ key: 'a', value: 1 }], [{ key: 'b', value: 1 }]], links: [[]], collapsed: new Set([nodeId(0, 'a')]), xs: [0, 50], height: 400 });
    expect(l.bands[0]!.w).toBe(34);
  });
  it('tones a ribbon like its source node', () => {
    const l = layoutFlow({ steps, links, ...chain, collapsed: new Set(), xs, height: 300 });
    const a = l.nodes.find((n) => n.key === 'a')!;
    expect(l.ribbons.find((r) => r.source === 'a')!.tone).toEqual(a.tone);
  });
});

describe('layoutFlow with a tree', () => {
  const nodes = [[{ key: 'a', value: 10 }], [{ key: 'b', value: 40 }], [{ key: 'c', value: 100 }]];
  const ribbons = [[{ source: 'a', target: 'c', from: 10, to: 20 }], [{ source: 'b', target: 'c', from: 40, to: 100 }], []];
  const l = layoutFlow({ steps: nodes, links: ribbons, parents: [2, 2, null], cols: [0, 0, 1], collapsed: new Set(), xs: [0, 400], height: 300 });
  it('two classes in a column split its height', () => {
    const [a, b] = l.blocks;
    expect(a!.x).toBe(b!.x);
    expect(a!.y).toBe(HEAD_H);
    expect(b!.y).toBeGreaterThan(a!.y + a!.h);
    expect(a!.h).toBeCloseTo(b!.h);
    expect(l.nodes.find((n) => n.step === 0)!.y).toBe(a!.y);
  });
  it('each class that leads into one gets an even share of the target edge', () => {
    const c = l.nodes.find((n) => n.step === 2)!;
    const ra = l.ribbons.find((r) => r.step === 0)!;
    const rb = l.ribbons.find((r) => r.step === 1)!;
    expect(ra.parent).toBe(2);
    expect(rb.w1).toBeCloseTo(c.h / 2);
    expect(ra.w1).toBeCloseTo((c.h / 2) * 0.2);
  });
  it('shrinks a share that its ribbons overfill', () => {
    const over = layoutFlow({ steps: nodes, links: [[{ source: 'a', target: 'c', from: 10, to: 100 }, { source: 'a', target: 'c', from: 10, to: 100 }], [], []], parents: [2, 2, null], cols: [0, 0, 1], collapsed: new Set(), xs: [0, 400], height: 300 });
    const c = over.nodes.find((n) => n.step === 2)!;
    expect(over.ribbons.reduce((t, r) => t + r.w1, 0)).toBeCloseTo(c.h / 2);
  });
  it('a single cause draws as before', () => {
    const one = layoutFlow({ steps: nodes.slice(1), links: [ribbons[1]!, []], parents: [1, null], cols: [0, 1], collapsed: new Set(), xs: [0, 400], height: 300 });
    const c = one.nodes.find((n) => n.step === 1)!;
    expect(one.ribbons[0]!.w1).toBeCloseTo(c.h);
    expect(one.blocks[0]!.h).toBeCloseTo(300);
  });
  it('is as tall as its fullest column needs', () => {
    const tall = layoutFlow({ steps: [Array.from({ length: 12 }, (_, i) => ({ key: `k${i}`, value: 1 })), [{ key: 'b', value: 1 }], [{ key: 'c', value: 1 }]], links: [[], [], []], parents: [2, 2, null], cols: [0, 0, 1], collapsed: new Set(), xs: [0, 400] });
    expect(tall.height).toBe(HEAD_H + 480 + HEAD_H + 160);
  });
  it('caps a band at the room to the parent column', () => {
    const c = layoutFlow({ steps: nodes, links: ribbons, parents: [2, 2, null], cols: [0, 0, 1], collapsed: new Set([nodeId(0, 'a')]), xs: [0, 50], height: 300 });
    expect(c.bands).toHaveLength(1);
    expect(c.bands[0]!.w).toBe(34);
    expect(c.ribbons.some((r) => r.step === 0)).toBe(false);
  });
});

describe('columnColors', () => {
  it('gives palette variables, one per label across letter case, distinct within a column', () => {
    const c = columnColors([['New', 'Paid'], ['new']]);
    expect(c.get('New')).toBe(c.get('new'));
    expect(c.get('New')).not.toBe(c.get('Paid'));
    expect(c.get('Paid')).toMatch(/^var\(--gy-series-(1[0-2]|[1-9])\)$/);
  });
});

describe('evenXs', () => {
  it('shares the width evenly, the last node ending at the right edge', () => {
    expect(evenXs(3, 336)).toEqual([0, 160, 320]);
    expect(336 - NODE_W).toBe(320);
  });
  it('puts a single step at 0', () => {
    expect(evenXs(1, 500)).toEqual([0]);
  });
});
