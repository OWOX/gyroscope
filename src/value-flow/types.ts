import type { ForecastDef, MetricChoice, MetricFormat, PlanDef } from '../types';

export type FlowForecast = { kind: 'trend' } | { kind: 'mart'; def: ForecastDef } | null;
export interface FlowMetric {
  id: string; name: string; fact: MetricChoice; plan: PlanDef | null; forecast: FlowForecast;
  format: MetricFormat; currency: string | null; onCard: boolean; recommended: boolean;
}
export interface FlowClass { id: string; name: string; entityMartId: string; order: number; metrics: FlowMetric[]; dimensions: string[] }
export interface FlowLink { id: string; from: { classId: string; metricId: string | null }; to: { classId: string; metricId: string | null }; name: string }
export interface FlowSettings { classes: FlowClass[]; links: FlowLink[] }

export const ON_CARD_MAX = 3;

/** Why the goal class can't be removed, moved or made to lead anywhere on the Funnel tab. */
export const GOAL_FIXED = 'This is the goal. Change the critical number in Setup.';
