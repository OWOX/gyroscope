import { BLANK_KEY } from './keys';
import type { FlowRule, FlowStep } from './types';

function ruleOf(step: FlowStep, key: string, slice: boolean, include: boolean): FlowRule {
  const stack = step.stack!;
  const base = { classId: step.classId, field: stack.path, slice };
  if (key === BLANK_KEY) return { ...base, operator: include ? 'is_blank' : 'is_not_blank' };
  if (stack.boolean) return { ...base, operator: (key === 'true') === include ? 'is_true' : 'is_false' };
  return { ...base, operator: include ? 'eq' : 'neq', value: key };
}

/** Keeps only the rows of one value of the step's Stack by field. Needs `step.stack`. */
export const includeRule = (step: FlowStep, key: string, slice: boolean): FlowRule => ruleOf(step, key, slice, true);
/** Removes the rows of one value; `neq` keeps blanks, a boolean's other value drops them. Needs `step.stack`. */
export const excludeRule = (step: FlowStep, key: string, slice: boolean): FlowRule => ruleOf(step, key, slice, false);

const PHRASE: Record<FlowRule['operator'], string> = { eq: 'is', neq: 'is not', is_true: 'is true', is_false: 'is false', is_blank: 'is blank', is_not_blank: 'is not blank' };

/** "Orders · Status is paid". */
export const ruleText = (rule: FlowRule, title: string, fieldLabel: string): string =>
  `${title} · ${fieldLabel} ${PHRASE[rule.operator]}${rule.value !== undefined && (rule.operator === 'eq' || rule.operator === 'neq') ? ` ${rule.value}` : ''}`;

/** The traverse filter for a rule on `column`; `preJoin` narrows the Data Mart before the join (a Slice). */
export const ruleFilter = (rule: FlowRule, column: string, preJoin: boolean): Record<string, unknown> => ({
  column,
  operator: rule.operator,
  ...(rule.value !== undefined ? { value: rule.value } : {}),
  ...(preJoin ? { placement: 'pre-join' } : {}),
});

export const sameRule = (a: FlowRule, b: FlowRule): boolean =>
  a.classId === b.classId && a.field === b.field && a.operator === b.operator && a.value === b.value;
