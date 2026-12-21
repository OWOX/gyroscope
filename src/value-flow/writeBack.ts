import type { ProjectSettingsV5 } from '../types';
import { coreCut, criticalClass, targetRef } from './rules';
import type { FlowMetric, FlowSettings } from './types';


export interface FlowDraft { flow: FlowSettings }

/** The flow metric whose fact is the goal (same Data Mart and measure), or null. */
export const targetOf = (flow: FlowSettings, goal: ProjectSettingsV5['goal']): string | null => targetRef(flow, goal)?.id ?? null;

const canon = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : 1))) : x));

/**
 * The flow with its target metric (see `targetRef`) taking the goal's date field and plan, and its name unless `keepName`.
 * Setup's goal is the one source of those; the flow only holds the rest. Returns the same object when nothing differs.
 */
export function overlayGoal(flow: FlowSettings, goal: ProjectSettingsV5['goal'], keepName = false): FlowSettings {
  const t = targetRef(flow, goal);
  if (!t || !goal) return flow;
  const take = (m: FlowMetric): FlowMetric => ({ ...m, name: keepName ? m.name : goal.alias, plan: goal.plan, fact: { ...m.fact, dateField: goal.dateField } });
  const cur = t.cls.metrics.find((m) => m.id === t.id)!;
  if (take(cur).name === cur.name && cur.fact.dateField === goal.dateField && canon(cur.plan) === canon(goal.plan)) return flow;
  const classes = flow.classes.map((c) => (c === t.cls ? { ...c, metrics: c.metrics.map((m) => (m.id === t.id ? take(m) : m)) } : c));
  return { ...flow, classes };
}

/** The settings with the flow saved and the legacy keys the main canvas reads brought in line; see the spec's "Write-back to the legacy keys". */
export function applyFlow(s: ProjectSettingsV5, d: FlowDraft): ProjectSettingsV5 {
  // the goal is Setup's: the flow's target metric takes its date field, plan and name, and the goal itself is never written
  // every flow ends at the critical class, so a link out of it is dropped before saving
  const critical = criticalClass(d.flow, s.goal);
  const outOfCritical = critical ? d.flow.links.some((l) => l.from.classId === critical.id) : false;
  const flow = overlayGoal(outOfCritical ? { ...d.flow, links: d.flow.links.filter((l) => l.from.classId !== critical!.id) } : d.flow, s.goal);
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
    // a metric read through a join never writes: its copy on the entity class owns the plan and format
    for (const m of cls.metrics) {
      if (m.fact.martId !== cls.entityMartId) continue;
      if (m.plan) plans[m.id] = m.plan; else delete plans[m.id];
      formats[m.id] = { format: m.format, currency: m.currency };
    }
  }
  const byId = new Map(flow.classes.map((c) => [c.id, c]));
  // the flow is the source of truth: a saved core id that is not a flow class is dropped
  const coreClasses = coreCut(flow, s.goal).kept.map((id) => byId.get(id)!.entityMartId);
  return { ...s, flow, classes, plans, formats, coreClasses };
}

const diffById = <T extends { id: string }>(a: T[], b: T[]): number => {
  const before = new Map(a.map((x) => [x.id, canon(x)]));
  const after = new Map(b.map((x) => [x.id, canon(x)]));
  let n = 0;
  for (const [id, c] of after) if (before.get(id) !== c) n++;
  for (const id of before.keys()) if (!after.has(id)) n++;
  return n;
};

/** How many classes and links the draft adds, removes or changes against the saved flow; every item counts when nothing is saved. */
export function flowChanges(saved: FlowSettings | null, draft: FlowDraft | null): number {
  if (!draft) return 0;
  const base: FlowSettings = saved ?? { classes: [], links: [] };
  return diffById(base.classes, draft.flow.classes) + diffById(base.links, draft.flow.links);
}
