import type { ProjectSettingsV5 } from '../types';
import { CORE_MAX, stepClassIds, targetRef } from './rules';
import type { FlowSettings } from './types';


export interface FlowDraft { flow: FlowSettings; target: string | null }

/** The flow metric whose fact is the goal (same Data Mart and measure), or null. */
export const targetOf = (flow: FlowSettings, goal: ProjectSettingsV5['goal']): string | null => targetRef(flow, goal)?.id ?? null;

/** The settings with the flow saved and the legacy keys the main canvas reads brought in line; see the spec's "Write-back to the legacy keys". */
export function applyFlow(s: ProjectSettingsV5, d: FlowDraft): ProjectSettingsV5 {
  const { flow } = d;
  const holders = d.target ? flow.classes.filter((c) => c.metrics.some((m) => m.id === d.target)) : [];
  const targetClass = holders.find((c) => c.entityMartId === c.metrics.find((m) => m.id === d.target)!.fact.martId) ?? holders[0];
  const classes = { ...s.classes };
  const plans = { ...s.plans };
  const formats = { ...s.formats };
  for (const cls of flow.classes) {
    const onCard = cls.metrics.filter((m) => m.onCard);
    const previous = s.flow?.classes.find((c) => c.entityMartId === cls.entityMartId)?.metrics.map((m) => m.id) ?? [];
    const existing = s.classes[cls.entityMartId]?.keyMetricId ?? null;
    // a key the flow never owned (a unique count, a ratio) stays; one the flow dropped moves to the first card metric
    // no saved key stays null so deriveModel keeps picking its default (the unique count)
    const keep = existing === null || (cls.metrics.some((m) => m.id === existing) || !previous.includes(existing));
    classes[cls.entityMartId] = {
      keyMetricId: keep ? existing : onCard[0]?.id ?? null,
      shown: onCard.filter((m) => m.fact.martId === cls.entityMartId).map((m) => m.fact),
    };
    for (const m of cls.metrics) {
      if (m.plan) plans[m.id] = m.plan; else delete plans[m.id];
      formats[m.id] = { format: m.format, currency: m.currency };
    }
  }
  const byId = new Map(flow.classes.map((c) => [c.id, c]));
  // the flow is the source of truth: a saved core id that is not a flow class is dropped
  const coreClasses = stepClassIds(flow).filter((id) => id !== targetClass?.id).map((id) => byId.get(id)!.entityMartId).slice(0, CORE_MAX);
  let goal = s.goal;
  const tm = targetClass?.metrics.find((m) => m.id === d.target);
  if (targetClass && tm && tm.fact.martId === targetClass.entityMartId && tm.fact.dateField) goal = { ...tm.fact, alias: tm.name, plan: tm.plan };
  return { ...s, flow, classes, plans, formats, coreClasses, goal };
}

const canon = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : 1))) : x));

const diffById = <T extends { id: string }>(a: T[], b: T[]): number => {
  const before = new Map(a.map((x) => [x.id, canon(x)]));
  const after = new Map(b.map((x) => [x.id, canon(x)]));
  let n = 0;
  for (const [id, c] of after) if (before.get(id) !== c) n++;
  for (const id of before.keys()) if (!after.has(id)) n++;
  return n;
};

/**
 * How many stages, classes and links the draft adds, removes or changes against the saved flow; every item counts when nothing is saved.
 * A target differing from `savedTarget` counts 1; leave `savedTarget` out to skip that check.
 */
export function flowChanges(saved: FlowSettings | null, draft: FlowDraft | null, savedTarget?: string | null): number {
  if (!draft) return 0;
  const base: FlowSettings = saved ?? { stages: [], classes: [], links: [] };
  const n = diffById(base.stages, draft.flow.stages) + diffById(base.classes, draft.flow.classes) + diffById(base.links, draft.flow.links);
  return n + (savedTarget !== undefined && saved && draft.target !== savedTarget ? 1 : 0);
}
