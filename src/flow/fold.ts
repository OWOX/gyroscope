// Folds the flow's reads into nodes per step and links per step (its ribbons to its parent). The plugin only maps rows to nodes and adds up the rows that land on
// the same (source, target) once the top values, Other and (blank) are applied.
import { BLANK_KEY, OTHER_KEY, TOTAL_KEY, cell, keyOf, toNumber } from './keys';
import { LINK_LIMIT, NODE_LIMIT, TOP_N, type LinkRead, type NodeRead, type Row } from './types';

export type FlowNode = { key: string; value: number };
/** One ribbon: `from` is its value in the earlier step's metric, `to` in the later step's. */
export type FlowLink = { source: string; target: string; from: number; to: number };
export type FlowData = { steps: FlowNode[][]; links: FlowLink[][]; negative: boolean; capped: boolean; empty: boolean };

type Folded = { nodes: FlowNode[]; listed: Set<string> | null; negative: boolean; capped: boolean };

/** A step's nodes from its read: the top TOP_N values by total, the blank value on its own, Other for the rest. Zero totals are left out. */
export function foldColumn(rows: Row[], stack: string, value: string): { nodes: FlowNode[]; listed: Set<string>; negative: boolean; capped: boolean } {
  let negative = false;
  let blank = 0;
  const real: FlowNode[] = [];
  for (const row of rows) {
    const v = toNumber(cell(row, value)) ?? 0;
    if (v < 0) negative = true;
    const k = keyOf(cell(row, stack));
    if (k === BLANK_KEY) blank += v;
    else real.push({ key: k, value: v });
  }
  real.sort((a, b) => b.value - a.value);
  const top = real.slice(0, TOP_N);
  const other = real.slice(TOP_N).reduce((s, n) => s + n.value, 0);
  const nodes = [{ key: BLANK_KEY, value: blank }, ...top, { key: OTHER_KEY, value: other }].filter((n) => n.value > 0);
  return { nodes, listed: new Set(top.map((n) => n.key)), negative, capped: rows.length >= NODE_LIMIT };
}

/** The node a value belongs to in a step: blank, one of the listed values, or Other. */
export const nodeOf = (v: unknown, listed: Set<string>): string => { const k = keyOf(v); return k === BLANK_KEY ? k : listed.has(k) ? k : OTHER_KEY; };

function foldStep(read: NodeRead, rows: Row[]): Folded {
  if (read.stack) return foldColumn(rows, read.stack, read.value);
  const v = toNumber(rows[0] ? cell(rows[0], read.value) : undefined) ?? 0;
  return { nodes: v > 0 ? [{ key: TOTAL_KEY, value: v }] : [], listed: null, negative: v < 0, capped: false };
}

/**
 * `links[i]` is the read for step `i` and its parent `parents[i]`; null for the critical class and when neither is stacked: the one ribbon is the two totals.
 * `FlowData.links[i]` are step `i`'s ribbons to its parent, and `[]` for the critical class.
 */
export function foldFlow(nodes: { read: NodeRead; rows: Row[] }[], links: ({ read: LinkRead; rows: Row[] } | null)[], parents: (number | null)[]): FlowData {
  const folded = nodes.map((n) => foldStep(n.read, n.rows));
  let negative = folded.some((f) => f.negative);
  let capped = folded.some((f) => f.capped);
  const out = nodes.map((_, i): FlowLink[] => {
    const parent = parents[i] ?? null;
    if (parent === null) return [];
    const fa = folded[i]!;
    const fb = folded[parent]!;
    const link = links[i];
    if (!link) {
      const from = fa.nodes[0]?.value ?? 0;
      const to = fb.nodes[0]?.value ?? 0;
      return from > 0 && to > 0 ? [{ source: TOTAL_KEY, target: TOTAL_KEY, from, to }] : [];
    }
    if (link.rows.length >= LINK_LIMIT) capped = true;
    const { read } = link;
    const drawn = (f: Folded, k: string) => f.nodes.some((n) => n.key === k);
    const end = (f: Folded, stack: string | null, row: Row) => (stack ? nodeOf(cell(row, stack), f.listed!) : TOTAL_KEY);
    const sums = new Map<string, FlowLink>();
    for (const row of link.rows) {
      const from = toNumber(cell(row, read.from)) ?? 0;
      const to = toNumber(cell(row, read.to)) ?? 0;
      if (from < 0 || to < 0) { negative = true; continue; }
      if (from === 0 && to === 0) continue;
      const source = end(fa, read.sourceStack, row);
      const target = end(fb, read.targetStack, row);
      const id = `${source}\u0001${target}`;
      const prev = sums.get(id);
      sums.set(id, { source, target, from: (prev?.from ?? 0) + from, to: (prev?.to ?? 0) + to });
    }
    return [...sums.values()].filter((l) => drawn(fa, l.source) && drawn(fb, l.target));
  });
  return { steps: folded.map((f) => f.nodes), links: out, negative, capped, empty: folded.some((f) => f.nodes.length === 0) };
}
