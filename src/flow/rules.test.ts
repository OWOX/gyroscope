import { excludeRule, includeRule, ruleFilter, ruleText, sameRule } from './rules';
import { BLANK_KEY } from './keys';
import type { FlowStep } from './types';

const text: FlowStep = { classId: 'O', martId: 'O', title: 'Orders', metric: { kind: 'uniqueCount' }, measure: null, metricLabel: 'Count unique', unit: 'Orders', dateField: 'date', stack: { path: 'status', label: 'Status', boolean: false }, parent: null, col: 0 };
const bool: FlowStep = { ...text, stack: { path: 'paid', label: 'Paid', boolean: true }, parent: null, col: 0 };

describe('rules', () => {
  it('includes and excludes text, booleans and the blank node', () => {
    expect(includeRule(text, 'paid', false)).toEqual({ classId: 'O', field: 'status', operator: 'eq', value: 'paid', slice: false });
    expect(excludeRule(text, 'paid', true)).toEqual({ classId: 'O', field: 'status', operator: 'neq', value: 'paid', slice: true });
    expect(includeRule(bool, 'true', false).operator).toBe('is_true');
    expect(includeRule(bool, 'false', false).operator).toBe('is_false');
    expect(excludeRule(bool, 'true', false).operator).toBe('is_false');
    expect(excludeRule(bool, 'false', false).operator).toBe('is_true');
    expect(includeRule(text, BLANK_KEY, false).operator).toBe('is_blank');
    expect(excludeRule(text, BLANK_KEY, false).operator).toBe('is_not_blank');
  });
  it('says what a rule keeps', () => {
    expect(ruleText(includeRule(text, 'paid', false), 'Orders', 'Status')).toBe('Orders · Status is paid');
    expect(ruleText(excludeRule(text, 'paid', false), 'Orders', 'Status')).toBe('Orders · Status is not paid');
    expect(ruleText(includeRule(bool, 'true', false), 'Orders', 'Paid')).toBe('Orders · Paid is true');
    expect(ruleText(excludeRule(bool, 'true', false), 'Orders', 'Paid')).toBe('Orders · Paid is false');
    expect(ruleText(includeRule(text, BLANK_KEY, false), 'Orders', 'Status')).toBe('Orders · Status is blank');
    expect(ruleText(excludeRule(text, BLANK_KEY, false), 'Orders', 'Status')).toBe('Orders · Status is not blank');
  });
  it('turns a rule into a traverse filter, pre-join for a slice', () => {
    expect(ruleFilter(includeRule(text, 'paid', true), 'orders.status', true)).toEqual({ column: 'orders.status', operator: 'eq', value: 'paid', placement: 'pre-join' });
    expect(ruleFilter(includeRule(text, BLANK_KEY, false), 'status', false)).toEqual({ column: 'status', operator: 'is_blank' });
  });
  it('compares class, field, operator and value', () => {
    expect(sameRule(includeRule(text, 'paid', false), includeRule(text, 'paid', true))).toBe(true);
    expect(sameRule(includeRule(text, 'paid', false), excludeRule(text, 'paid', false))).toBe(false);
    expect(sameRule(includeRule(text, 'paid', false), includeRule(text, 'open', false))).toBe(false);
  });
});
