import type { ForecastDef, MetricChoice, MetricFormat, PlanDef } from '../types';

export interface FlowStage { id: string; name: string }
export type FlowForecast = { kind: 'trend' } | { kind: 'mart'; def: ForecastDef } | null;
export interface FlowMetric {
  id: string; name: string; fact: MetricChoice; plan: PlanDef | null; forecast: FlowForecast;
  format: MetricFormat; currency: string | null; onCard: boolean;
}
export interface FlowClass { id: string; name: string; entityMartId: string; stageId: string; order: number; metrics: FlowMetric[] }
export interface FlowLink { id: string; from: { classId: string; metricId: string }; to: { classId: string; metricId: string }; name: string }
export interface FlowSettings { stages: FlowStage[]; classes: FlowClass[]; links: FlowLink[] }

export const DEFAULT_STAGES: readonly string[] = ['Cost', 'Reach', 'Contacts and users', 'Opportunities and customers', 'Profit'];
export const ON_CARD_MAX = 3;
