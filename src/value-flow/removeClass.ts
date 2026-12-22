import { causesOf, depths } from './tree';
import type { FlowClass, FlowSettings } from './types';

/** What removing a class asks and does: the dialog's words, and the flow without the class and the links that touch it. Shared by the sheet and the card's × button. */
export function removalOf(flow: FlowSettings, cls: FlowClass, criticalId: string | null): { title: string; text: string; confirm: string; flow: FlowSettings } {
  return {
    title: `Remove ${cls.name}?`,
    text: !depths(flow, criticalId).has(cls.id) ? `${cls.name} and its metrics will be removed.${flow.links.some((l) => l.to.classId === cls.id) ? ' Classes that led to it stay in the row.' : ''}` : causesOf(flow, cls.id, criticalId).length > 0 ? 'The class and its links will be removed. The classes that lead to it move to the row below the canvas.' : 'The class and the links that touch it will be removed.',
    confirm: 'Remove class',
    flow: { ...flow, classes: flow.classes.filter((c) => c.id !== cls.id), links: flow.links.filter((l) => l.from.classId !== cls.id && l.to.classId !== cls.id) },
  };
}
