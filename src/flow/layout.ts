// The flow's geometry, pure. Each step has its own scale (its metric has its own unit), so every step fills the height and a ribbon's
// two ends are measured in their own step: it can be wider at one end. Steps sit at the given x, from the plot's left edge.
import { OTHER_KEY, isBlankKey } from './keys';
import type { FlowLink, FlowNode } from './fold';

export const NODE_W = 16;
export const NODE_GAP = 14;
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
export type FlowRibbon = { pair: number; source: string; target: string; from: number; to: number; path: string; tone: Tone; w0: number; w1: number };
/** A collapsed node's ribbons onward, drawn as a square next to the node: as high as the node and as wide as it is high, at most up to the next step. */
export type FlowBand = { step: number; key: string; x: number; y: number; w: number; h: number };
export type FlowLayout = { nodes: FlowNodeBox[]; ribbons: FlowRibbon[]; bands: FlowBand[]; height: number };

const MIN_H = 360;
const PER_NODE = 40;
const MIN_PER_NODE = NODE_GAP + 4;

export const nodeId = (step: number, key: string): string => `${step}|${key}`;

const side = (k: string) => (isBlankKey(k) ? 0 : k === OTHER_KEY ? 2 : 1);
const ranked = (nodes: FlowNode[]): FlowNode[] => [...nodes].filter((n) => n.value > 0).sort((a, b) => side(a.key) - side(b.key) || b.value - a.value);

/** Nodes, ribbons and collapsed bands for the steps, each step at `xs[s]`; a band is at most as wide as the room to the next step. */
export function layoutFlow({ steps, links, collapsed, xs, height }: { steps: FlowNode[][]; links: FlowLink[][]; collapsed: ReadonlySet<string>; xs: number[]; height?: number }): FlowLayout {
  const order = steps.map(ranked);
  const maxNodes = Math.max(1, ...order.map((o) => o.length));
  const h = height === undefined ? Math.max(MIN_H, maxNodes * PER_NODE) : Math.max(height, maxNodes * MIN_PER_NODE);
  // One scale per step: its nodes and gaps fill the height.
  const scales = order.map((nodes) => {
    const sum = nodes.reduce((s, n) => s + n.value, 0);
    return sum > 0 ? Math.max(0, h - Math.max(0, nodes.length - 1) * NODE_GAP) / sum : 0;
  });
  const colors = columnColors(order.map((nodes) => nodes.map((n) => n.key).filter((k) => !isBlankKey(k) && k !== OTHER_KEY)));
  const toneOf = (key: string): Tone => (isBlankKey(key) ? { kind: 'blank' } : key === OTHER_KEY ? { kind: 'other' } : { kind: 'series', color: colors.get(key)! });

  const nodes: FlowNodeBox[] = [];
  const at = new Map<string, FlowNodeBox>();
  order.forEach((list, s) => {
    let y = 0;
    for (const n of list) {
      const box: FlowNodeBox = { step: s, key: n.key, x: xs[s] ?? 0, y, w: NODE_W, h: n.value * scales[s]!, value: n.value, tone: toneOf(n.key), collapsed: s < steps.length - 1 && collapsed.has(nodeId(s, n.key)) };
      nodes.push(box);
      at.set(nodeId(s, n.key), box);
      y += box.h + NODE_GAP;
    }
  });

  const bands: FlowBand[] = nodes.filter((n) => n.collapsed).map((n) => ({ step: n.step, key: n.key, x: n.x + NODE_W, y: n.y, w: Math.max(0, Math.min(n.h, (xs[n.step + 1] ?? n.x) - n.x - NODE_W)), h: n.h }));

  const ribbons: FlowRibbon[] = [];
  links.forEach((pair, i) => {
    const rank = (s: number, k: string) => order[s]!.findIndex((n) => n.key === k);
    const kept = pair.filter((l) => at.has(nodeId(i, l.source)) && at.has(nodeId(i + 1, l.target)) && !at.get(nodeId(i, l.source))!.collapsed);
    // Ribbons that add up to more than their node (one record under several nodes) are scaled down together to fit it.
    const fitOf = (sums: Map<string, number>, s: number) => new Map([...sums].map(([k, sum]) => { const node = at.get(nodeId(s, k))!; return [k, sum > node.h && sum > 0 ? node.h / sum : 1]; }));
    const outSum = new Map<string, number>();
    const inSum = new Map<string, number>();
    for (const l of kept) {
      outSum.set(l.source, (outSum.get(l.source) ?? 0) + l.from * scales[i]!);
      inSum.set(l.target, (inSum.get(l.target) ?? 0) + l.to * scales[i + 1]!);
    }
    const outFit = fitOf(outSum, i);
    const inFit = fitOf(inSum, i + 1);
    const bySource = [...kept].sort((a, b) => rank(i, a.source) - rank(i, b.source) || rank(i + 1, a.target) - rank(i + 1, b.target));
    const byTarget = [...kept].sort((a, b) => rank(i + 1, a.target) - rank(i + 1, b.target) || rank(i, a.source) - rank(i, b.source));
    const outAt = new Map<string, number>();
    const inAt = new Map<string, number>();
    const srcOff = new Map<FlowLink, number>();
    const tgtOff = new Map<FlowLink, number>();
    const w0Of = (l: FlowLink) => l.from * scales[i]! * outFit.get(l.source)!;
    const w1Of = (l: FlowLink) => l.to * scales[i + 1]! * inFit.get(l.target)!;
    for (const l of bySource) { const o = outAt.get(l.source) ?? 0; srcOff.set(l, o); outAt.set(l.source, o + w0Of(l)); }
    for (const l of byTarget) { const o = inAt.get(l.target) ?? 0; tgtOff.set(l, o); inAt.set(l.target, o + w1Of(l)); }
    for (const l of bySource) {
      const s = at.get(nodeId(i, l.source))!;
      const t = at.get(nodeId(i + 1, l.target))!;
      const w0 = w0Of(l);
      const w1 = w1Of(l);
      const x0 = s.x + s.w;
      const x1 = t.x;
      const y0 = s.y + srcOff.get(l)!;
      const y1 = t.y + tgtOff.get(l)!;
      const mid = (x0 + x1) / 2;
      const n = (v: number) => v.toFixed(2);
      const path = `M${n(x0)} ${n(y0)}C${n(mid)} ${n(y0)} ${n(mid)} ${n(y1)} ${n(x1)} ${n(y1)}L${n(x1)} ${n(y1 + w1)}C${n(mid)} ${n(y1 + w1)} ${n(mid)} ${n(y0 + w0)} ${n(x0)} ${n(y0 + w0)}Z`;
      ribbons.push({ pair: i, source: l.source, target: l.target, from: l.from, to: l.to, path, tone: s.tone, w0, w1 });
    }
  });
  return { nodes, ribbons, bands, height: h };
}
