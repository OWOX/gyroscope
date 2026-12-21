// The flow's geometry, pure. Each step has its own scale (its metric has its own unit), so every step fills its block and a ribbon's
// two ends are measured in their own step: it can be wider at one end. Steps sit in columns at the given x, from the plot's left edge;
// a column's steps (blocks) split its height, and each step's ribbons go to its parent step.
import { OTHER_KEY, isBlankKey } from './keys';
import type { FlowLink, FlowNode } from './fold';

export const NODE_W = 16;
export const NODE_GAP = 14;
/** Room above each class block for its icon and metric button: the icon's 40px and the 16px gap that used to separate the heads from the plot. */
export const HEAD_H = 56;
/** The x of each of n steps, shared evenly over the width: the first at 0, the last ending at the right edge; a single step sits at 0. */
export const evenXs = (n: number, width: number): number[] => Array.from({ length: n }, (_, s) => (n < 2 ? 0 : (s * (width - NODE_W)) / (n - 1)));
export type Tone = { kind: 'series'; color: string } | { kind: 'blank' } | { kind: 'other' };

const LABEL_COLORS = 12;
const slotColor = (slot: number): string => `var(--gy-series-${slot + 1})`;

/** Labels that differ only in letter case are one label to the palette. */
const fold = (text: string): string => text.toLowerCase();

/** Turns every hash slot by this much, so 'OWOX Data Marts' lands on blue (slot 0) rather than green. */
const ROTATION = 11;

/** The slot a label hashes to: FNV-1a over the UTF-16 code units of its lower-case text, turned by ROTATION, mod the palette size. The same text hashes to the same slot on every chart. */
function labelSlot(text: string): number {
  const t = fold(text);
  let h = 0x811c9dc5;
  for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 0x01000193) >>> 0;
  return (h + ROTATION) % LABEL_COLORS;
}

/**
 * The colours of several lists (a Sankey's columns), each in rank order. A label has one slot over all the lists, whatever its letter case,
 * so a value in several columns has one colour. Labels that share a column get different slots while the palette lasts. A label starts at its
 * hash slot and probes forward past the slots held by other labels it shares a column with, in any column. Another column's values do not
 * push it off its hash slot, except a value that appears in both. Two labels that never share a column may share a colour. When its
 * neighbours already hold all twelve slots, a label keeps its hash slot. The map is keyed by raw key, so case variants share the colour.
 */
export function columnColors(columns: string[][]): Map<string, string> {
  const columnsOf = new Map<string, number[]>();
  columns.forEach((keys, c) => {
    for (const key of keys) {
      const f = fold(key);
      const list = columnsOf.get(f) ?? [];
      if (list.at(-1) !== c) list.push(c);
      columnsOf.set(f, list);
    }
  });
  const members = columns.map((keys) => [...new Set(keys.map(fold))]);
  const slots = new Map<string, number>();
  for (const keys of columns) {
    for (const key of keys) {
      const f = fold(key);
      if (slots.has(f)) continue;
      const forbidden = new Set<number>();
      for (const c of columnsOf.get(f)!) {
        for (const other of members[c]!) {
          const slot = other === f ? undefined : slots.get(other);
          if (slot !== undefined) forbidden.add(slot);
        }
      }
      let slot = labelSlot(key);
      if (forbidden.size < LABEL_COLORS) while (forbidden.has(slot)) slot = (slot + 1) % LABEL_COLORS;
      slots.set(f, slot);
    }
  }
  const out = new Map<string, string>();
  for (const keys of columns) for (const key of keys) out.set(key, slotColor(slots.get(fold(key))!));
  return out;
}

export type FlowNodeBox = { step: number; key: string; x: number; y: number; w: number; h: number; value: number; tone: Tone; collapsed: boolean };
/** A step's ribbons go to its `parent`: `from` is its value in the step's metric, `to` in the parent's. */
export type FlowRibbon = { step: number; parent: number; source: string; target: string; from: number; to: number; path: string; tone: Tone; w0: number; w1: number };
/** A collapsed node's ribbons onward, drawn as a square next to the node: as high as the node and as wide as it is high, at most up to its parent's column. */
export type FlowBand = { step: number; key: string; x: number; y: number; w: number; h: number };
/** A step's block: `y` is the top of its nodes, `HEAD_H` below the top of the room its icon and label take. */
export type FlowBlock = { step: number; x: number; y: number; h: number };
export type FlowLayout = { nodes: FlowNodeBox[]; ribbons: FlowRibbon[]; bands: FlowBand[]; blocks: FlowBlock[]; height: number };

const MIN_H = 360;
const BLOCK_MIN_H = 160;
const PER_NODE = 40;
const MIN_PER_NODE = NODE_GAP + 4;

export const nodeId = (step: number, key: string): string => `${step}|${key}`;

const side = (k: string) => (isBlankKey(k) ? 0 : k === OTHER_KEY ? 2 : 1);
const ranked = (nodes: FlowNode[]): FlowNode[] => [...nodes].filter((n) => n.value > 0).sort((a, b) => side(a.key) - side(b.key) || b.value - a.value);

/**
 * Nodes, ribbons and collapsed bands for the steps; step `s` sits in column `cols[s]`, at `xs[cols[s]]`, and its ribbons go to step `parents[s]` (null: none).
 * Steps arrive sorted by column, then top to bottom; a column's blocks split its height evenly, each with `HEAD_H` above it.
 */
export function layoutFlow({ steps, links, parents, cols, collapsed, xs, height }: {
  steps: FlowNode[][]; links: FlowLink[][]; parents: (number | null)[]; cols: number[]; collapsed: ReadonlySet<string>; xs: number[]; height?: number;
}): FlowLayout {
  const order = steps.map(ranked);
  const colCount = Math.max(0, ...cols) + 1;
  const inCol = Array.from({ length: colCount }, (_, c) => order.flatMap((_, s) => (cols[s] === c ? [s] : [])));
  // The room a column's blocks need: the head and at least BLOCK_MIN_H (or one slot per node) each.
  const need = (floor: (n: number) => number) => Math.max(0, ...inCol.map((list) => list.reduce((t, s) => t + HEAD_H + floor(order[s]!.length), 0)));
  const total = height === undefined
    ? Math.max(HEAD_H + MIN_H, need((n) => Math.max(BLOCK_MIN_H, n * PER_NODE)))
    : Math.max(height + HEAD_H, need((n) => Math.max(1, n) * MIN_PER_NODE));
  const colX = (s: number) => xs[cols[s]!] ?? 0;

  const blocks: FlowBlock[] = [];
  inCol.forEach((list) => {
    const bh = list.length ? Math.max(0, (total - list.length * HEAD_H) / list.length) : 0;
    list.forEach((s, j) => { blocks[s] = { step: s, x: colX(s), y: j * (HEAD_H + bh) + HEAD_H, h: bh }; });
  });
  // One scale per step: its nodes and gaps fill its block.
  const scales = order.map((nodes, s) => {
    const sum = nodes.reduce((t, n) => t + n.value, 0);
    return sum > 0 ? Math.max(0, blocks[s]!.h - Math.max(0, nodes.length - 1) * NODE_GAP) / sum : 0;
  });
  const colors = columnColors(order.map((nodes) => nodes.map((n) => n.key).filter((k) => !isBlankKey(k) && k !== OTHER_KEY)));
  const toneOf = (key: string): Tone => (isBlankKey(key) ? { kind: 'blank' } : key === OTHER_KEY ? { kind: 'other' } : { kind: 'series', color: colors.get(key)! });

  const nodes: FlowNodeBox[] = [];
  const at = new Map<string, FlowNodeBox>();
  order.forEach((list, s) => {
    let y = blocks[s]!.y;
    for (const n of list) {
      const box: FlowNodeBox = { step: s, key: n.key, x: colX(s), y, w: NODE_W, h: n.value * scales[s]!, value: n.value, tone: toneOf(n.key), collapsed: (parents[s] ?? null) !== null && collapsed.has(nodeId(s, n.key)) };
      nodes.push(box);
      at.set(nodeId(s, n.key), box);
      y += box.h + NODE_GAP;
    }
  });

  const bands: FlowBand[] = nodes.filter((n) => n.collapsed).map((n) => ({ step: n.step, key: n.key, x: n.x + NODE_W, y: n.y, w: Math.max(0, Math.min(n.h, colX(parents[n.step]!) - n.x - NODE_W)), h: n.h }));

  const ribbons: FlowRibbon[] = [];
  order.forEach((_, i) => {
    const p = parents[i] ?? null;
    if (p === null) return;
    // A parent's children share each of its nodes: child j of k owns the band from j / k to (j + 1) / k of the node's height.
    const siblings = parents.flatMap((q, s) => (q === p ? [s] : []));
    const k = siblings.length;
    const j = siblings.indexOf(i);
    const rank = (s: number, key: string) => order[s]!.findIndex((n) => n.key === key);
    const kept = (links[i] ?? []).filter((l) => at.has(nodeId(i, l.source)) && at.has(nodeId(p, l.target)) && !at.get(nodeId(i, l.source))!.collapsed);
    // Ribbons that add up to more than their node (one record under several nodes) are scaled down together to fit it, or its band of the parent's node.
    const fitOf = (sums: Map<string, number>, s: number, share: number) => new Map([...sums].map(([key, sum]) => { const room = at.get(nodeId(s, key))!.h * share; return [key, sum > room && sum > 0 ? room / sum : 1]; }));
    const outSum = new Map<string, number>();
    const inSum = new Map<string, number>();
    for (const l of kept) {
      outSum.set(l.source, (outSum.get(l.source) ?? 0) + l.from * scales[i]!);
      inSum.set(l.target, (inSum.get(l.target) ?? 0) + (l.to * scales[p]!) / k);
    }
    const outFit = fitOf(outSum, i, 1);
    const inFit = fitOf(inSum, p, 1 / k);
    const bySource = [...kept].sort((a, b) => rank(i, a.source) - rank(i, b.source) || rank(p, a.target) - rank(p, b.target));
    const byTarget = [...kept].sort((a, b) => rank(p, a.target) - rank(p, b.target) || rank(i, a.source) - rank(i, b.source));
    const outAt = new Map<string, number>();
    const inAt = new Map<string, number>();
    const srcOff = new Map<FlowLink, number>();
    const tgtOff = new Map<FlowLink, number>();
    const w0Of = (l: FlowLink) => l.from * scales[i]! * outFit.get(l.source)!;
    const w1Of = (l: FlowLink) => ((l.to * scales[p]!) / k) * inFit.get(l.target)!;
    for (const l of bySource) { const o = outAt.get(l.source) ?? 0; srcOff.set(l, o); outAt.set(l.source, o + w0Of(l)); }
    for (const l of byTarget) { const o = inAt.get(l.target) ?? 0; tgtOff.set(l, o); inAt.set(l.target, o + w1Of(l)); }
    for (const l of bySource) {
      const s = at.get(nodeId(i, l.source))!;
      const t = at.get(nodeId(p, l.target))!;
      const w0 = w0Of(l);
      const w1 = w1Of(l);
      const x0 = s.x + s.w;
      const x1 = t.x;
      const y0 = s.y + srcOff.get(l)!;
      const y1 = t.y + (t.h * j) / k + tgtOff.get(l)!;
      const mid = (x0 + x1) / 2;
      const n = (v: number) => v.toFixed(2);
      const path = `M${n(x0)} ${n(y0)}C${n(mid)} ${n(y0)} ${n(mid)} ${n(y1)} ${n(x1)} ${n(y1)}L${n(x1)} ${n(y1 + w1)}C${n(mid)} ${n(y1 + w1)} ${n(mid)} ${n(y0 + w0)} ${n(x0)} ${n(y0 + w0)}Z`;
      ribbons.push({ step: i, parent: p, source: l.source, target: l.target, from: l.from, to: l.to, path, tone: s.tone, w0, w1 });
    }
  });
  return { nodes, ribbons, bands, blocks, height: total };
}
