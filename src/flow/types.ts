import type { Measure } from '../types';

export const FLOW_MIN = 2;
export const FLOW_MAX = 8;
/** The largest values a step lists; the rest are Other. */
export const TOP_N = 8;
/** Rows a node read returns at most (largest first). */
export const NODE_LIMIT = 500;
/** Rows a link read returns at most (largest first). */
export const LINK_LIMIT = 5000;

export type FlowMetric = { kind: 'uniqueCount' } | { kind: 'metric'; metricId: string };
export interface FlowStepPrefs { metric: FlowMetric; stack?: string }
export type RuleOperator = 'eq' | 'neq' | 'is_true' | 'is_false' | 'is_blank' | 'is_not_blank';
export interface FlowRule { classId: string; field: string; operator: RuleOperator; value?: string; slice: boolean }
export interface FlowPrefs {
  on: boolean;
  /** Class ids, in selection order. */
  selected: string[];
  /** Entity Data Mart ids of the classes the member shows; null: the member hasn't chosen, and the default applies. */
  shown: string[] | null;
  steps: Record<string, FlowStepPrefs>;
  collapsed: { classId: string; key: string }[];
  rules: FlowRule[];
}
export const EMPTY_FLOW: FlowPrefs = { on: false, selected: [], shown: null, steps: {}, collapsed: [], rules: [] };

/** A Stack by field: its path in the Data Mart, its name as OWOX shows it, whether it is a boolean, its description. */
export interface StackField { path: string; label: string; boolean: boolean; description?: string }

/** One step resolved against the model and the live schema. */
export interface FlowStep {
  classId: string;
  martId: string;
  /** The class title: what a node of a step with no stacking is called, and what Count unique counts. */
  title: string;
  metric: FlowMetric;
  /** null for Count unique. */
  measure: Measure | null;
  /** "Count unique", "Sum of Revenue", "Count unique of Email". */
  metricLabel: string;
  /** What a value counts, after the number: "Orders", "Revenue", "unique Email". */
  unit: string;
  dateField: string | null;
  stack: StackField | null;
  /** Index in the steps array of the step this step's ribbons go to; null for the critical class. */
  parent: number | null;
  /** 0 is the leftmost column. */
  col: number;
}

/** A read on one step's own Data Mart. `value` and `stack` are the row keys of its number and its group. */
export interface NodeRead { martId: string; options: Record<string, unknown>; value: string; stack: string | null }
/** A read for the ribbons between a step and its parent: `from` and `to` are the row keys of the step's and its parent's numbers. */
export interface LinkRead { martId: string; options: Record<string, unknown>; from: string; to: string; sourceStack: string | null; targetStack: string | null }

export type Row = Record<string, unknown>;
