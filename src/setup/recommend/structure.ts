import type { Model } from '../../types';
import type { MartNode } from '../../model/graph';
import { parseRefs } from '../../lib/refs';

export interface RatioPair { numerator: string; denominator: string; name: string }

/** Joined classes with a key metric each, where neither side already has a calculated field built on the other's key field. */
export function ratioPairs(model: Model, nodes: MartNode[]): RatioPair[] {
  const cls = new Map(model.classes.map((c) => [c.id, c]));
  const byId = new Map(model.metrics.map((m) => [m.id, m]));
  const node = new Map(nodes.map((n) => [n.id, n]));
  const references = (fromId: string, toId: string, field: string) => {
    const n = node.get(fromId);
    return (n?.detail.fields ?? []).some((f) => f.calculated && parseRefs(f.calculated.formula).some((r) => r.field === field && n!.blendable.availableSources.find((s) => s.aliasPath === r.path)?.dataMartId === toId));
  };
  const out: RatioPair[] = [];
  for (const e of model.edges) {
    const a = cls.get(e.from), b = cls.get(e.to);
    const num = a?.keyMetricId ? byId.get(a.keyMetricId) : undefined;
    const den = b?.keyMetricId ? byId.get(b.keyMetricId) : undefined;
    if (!num || !den || num.ratio || den.ratio || num.dateField === null || den.dateField === null || references(e.from, e.to, den.measure.field) || references(e.to, e.from, num.measure.field)) continue;
    out.push({ numerator: num.id, denominator: den.id, name: `${num.alias} per ${den.alias}` });
  }
  return out;
}

export interface TeamDraft { name: string; martIds: string[] }
const TEAMS: [string, RegExp][] = [
  ['Marketing', /\bads?\b|campaign|session|traffic|utm|click|impression/i],
  ['Sales', /order|deal|lead|invoice|opportunit/i],
  ['Product', /user|event|feature|install|signup/i],
];

/** Keyword groups over Data Mart titles; a Data Mart joins only the first group it matches, an empty group is dropped. */
export function teamDrafts(nodes: MartNode[]): TeamDraft[] {
  const taken = new Set<string>();
  return TEAMS.map(([name, re]) => {
    const martIds = nodes.filter((n) => !taken.has(n.id) && re.test(n.title)).map((n) => n.id);
    martIds.forEach((id) => taken.add(id));
    return { name, martIds };
  }).filter((t) => t.martIds.length > 0);
}
