import type { ProjectSettingsV5 } from '../types';
import { CORE_MAX, stepClassIds, targetRef } from './rules';
import { ON_CARD_MAX, type FlowSettings } from './types';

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
      shown: onCard.filter((m) => m.fact.martId === cls.entityMartId).slice(0, ON_CARD_MAX).map((m) => m.fact),
    };
    for (const m of cls.metrics) {
      if (m.plan) plans[m.id] = m.plan; else delete plans[m.id];
      formats[m.id] = { format: m.format, currency: m.currency };
    }
  }
  const inFlow = new Set(flow.classes.map((c) => c.entityMartId));
  const removed = new Set((s.flow?.classes ?? []).map((c) => c.entityMartId).filter((id) => !inFlow.has(id)));
  const byId = new Map(flow.classes.map((c) => [c.id, c]));
  const fromFlow = stepClassIds(flow).filter((id) => id !== targetClass?.id).map((id) => byId.get(id)!.entityMartId).slice(0, CORE_MAX);
  const coreClasses = [...fromFlow, ...s.coreClasses.filter((id) => !inFlow.has(id) && !removed.has(id))];
  let goal = s.goal;
  const tm = targetClass?.metrics.find((m) => m.id === d.target);
  if (targetClass && tm && tm.fact.martId === targetClass.entityMartId && tm.fact.dateField) goal = { ...tm.fact, alias: tm.name, plan: tm.plan };
  return { ...s, flow, classes, plans, formats, coreClasses, goal };
}
