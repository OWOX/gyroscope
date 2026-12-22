import { useId, useState } from 'react';
import { allowsAggregation, fieldAt } from '../model/aggregations';
import { joinEdges, type MartNode } from '../model/graph';
import { dateCandidates, kindFor, numericFields, planCandidates, type FieldCand } from '../setup/recommend/fields';
import type { AggFn, PlanDef } from '../types';
import { Select, type SelectOption } from '../ui/Select';
import type { FlowClass, FlowMetric } from './types';

/** The most rows a list shows before it gets a search. */
const SEARCH_FROM = 8;
const AGG: Record<string, string> = { SUM: 'Sum', COUNT: 'Count', COUNT_DISTINCT: 'Count distinct', AVG: 'Average', MIN: 'Min', MAX: 'Max' };
const GOAL_NOTE = 'Critical number, set in Setup';

/** The date field a class's own-mart metrics share: its value, or `mixed` when they differ. Without such a metric it is `picked`, else the default a new metric gets. */
export function dateFieldOf(cls: FlowClass, entity: MartNode | undefined, targetId: string | null, picked: string | null): { value: string; mixed: boolean; options: SelectOption[] } {
  const dates = entity ? dateCandidates(entity) : [];
  const own = cls.metrics.filter((m) => m.id !== targetId && m.fact.martId === cls.entityMartId);
  const seen = new Set(own.map((m) => m.fact.dateField ?? ''));
  const mixed = seen.size > 1;
  const value = mixed ? '' : own.length > 0 ? [...seen][0]! : picked ?? dates[0]?.path ?? '';
  const options: SelectOption[] = dates.map((c) => ({ value: c.path, label: c.label, keywords: [c.path] }));
  if (value && !options.some((o) => o.value === value)) options.push({ value, label: value });
  return { value, mixed, options };
}

/** The cls with `dateField` written as the fact date field of its own-mart metrics and the plan date field of every plan reading this Data Mart; the goal metric is Setup's. */
export function withDateField(cls: FlowClass, targetId: string | null, dateField: string): FlowClass {
  return {
    ...cls,
    metrics: cls.metrics.map((m) => {
      if (m.id === targetId) return m;
      const fact = m.fact.martId === cls.entityMartId ? { ...m.fact, dateField } : m.fact;
      const plan = m.plan && m.plan.martId === cls.entityMartId ? { ...m.plan, dateField } : m.plan;
      return fact === m.fact && plan === m.plan ? m : { ...m, fact, plan };
    }),
  };
}

/** The Date field block: one dropdown over the date fields of the class's own Data Mart. */
export function DateFieldBlock({ cls, entity, state, readOnly, onPick }: { cls: FlowClass; entity: MartNode | undefined; state: ReturnType<typeof dateFieldOf>; readOnly: boolean; onPick: (path: string) => void }) {
  const id = useId();
  const label = `Date field of ${cls.name}`;
  if (state.options.length === 0) return <p className="gy-vf-note">This Data Mart has no date field.</p>;
  const text = state.options.find((o) => o.value === state.value)?.label ?? state.value;
  return (
    <div className="gy-vf-f">
      <label className="gy-vf-fl" htmlFor={id}>Date field</label>
      {readOnly
        ? <input id={id} className="gy-input" disabled aria-label={label} value={state.mixed ? 'Several date fields' : text} readOnly />
        : <Select label={label} value={state.value} options={state.options} onChange={onPick} searchPlaceholder="Search fields" placeholder={state.mixed ? 'Several date fields' : undefined} controlId={id} />}
    </div>
  );
}

/** A Data Mart field as one dropdown value: the mart and the field path together. */
const fieldKey = (martId: string, path: string) => JSON.stringify([martId, path]);
const parseKey = (key: string) => JSON.parse(key) as [string, string];

/** The fields OWOX can sum, in the Fact picker's order and with its labels: connected leaves the Fact picker offers, calculated metrics left out. */
export const sumFields = (n: MartNode): FieldCand[] =>
  numericFields([n]).filter((c) => { const f = fieldAt(n.detail, c.path); return c.type !== 'METRIC' && !!f && allowsAggregation(f, 'SUM'); });

/** Fields a plan can read: plan-like numbers first, then the summable ones, each path once. */
const planFields = (n: MartNode): FieldCand[] => {
  const seen = new Set<string>();
  return [...planCandidates([n]), ...numericFields([n])].filter((c) => {
    const f = fieldAt(n.detail, c.path);
    return c.type !== 'METRIC' && !!f && allowsAggregation(f, 'SUM') && !seen.has(c.path) && !!seen.add(c.path);
  });
};

/** What a saved metric computes, in words: "Count distinct of users_id", with its Data Mart when it is not the class's own. */
function words(m: FlowMetric, entityId: string, nodes: MartNode[]): string {
  const { field, fn } = m.fact.measure;
  const where = m.fact.martId === entityId ? '' : ` in ${nodes.find((n) => n.id === m.fact.martId)?.title ?? m.fact.martId}`;
  return fn === null ? `Calculated metric ${field}${where}` : `${AGG[fn as AggFn] ?? fn} of ${field}${where}`;
}

interface Row { id: string; name: string; muted: string; checked: boolean; disabled: boolean; note: string; metric?: FlowMetric; cand?: FieldCand; locked?: boolean }

interface Props {
  cls: FlowClass; nodes: MartNode[]; readOnly: boolean;
  /** The goal metric's id when this class holds it; it shows the goal's name and plan from Setup and cannot change. */
  targetId: string | null; goal: { alias: string; plan: PlanDef | null } | null;
  onCheck: (cand: FieldCand) => void; onUncheck: (metricId: string) => void; onPlan: (metricId: string, plan: PlanDef | null) => void;
}

/** The metrics of a class as a checklist of the fields of its Data Mart that OWOX can sum, and under each checked one its plan. */
export function MetricsChecklist({ cls, nodes, readOnly, targetId, goal, onCheck, onUncheck, onPlan }: Props) {
  const uid = useId();
  const [term, setTerm] = useState('');
  const entity = nodes.find((n) => n.id === cls.entityMartId);
  // the goal metric shows Setup's name and plan, whatever the flow holds
  const metrics = cls.metrics.map((m) => (m.id === targetId && goal ? { ...m, name: goal.alias, plan: goal.plan } : m));
  const sums = entity ? sumFields(entity) : [];
  const listed = new Set(sums.map((c) => c.path));
  const isListed = (m: FlowMetric) => m.fact.martId === cls.entityMartId && m.fact.measure.fn === 'SUM' && listed.has(m.fact.measure.field);
  const byPath = new Map(metrics.filter((m) => m.id !== targetId && isListed(m)).map((m) => [m.fact.measure.field, m]));
  // a field that is the plan of a metric, or a metric of the class, is not also the other
  const planned = new Map<string, string>();
  for (const m of metrics) if (m.plan) { const k = fieldKey(m.plan.martId, m.plan.measure.field); if (!planned.has(k)) planned.set(k, m.name); }
  const taken = new Set(metrics.filter((m) => m.fact.measure.fn === 'SUM').map((m) => fieldKey(m.fact.martId, m.fact.measure.field)));

  const rows: Row[] = [];
  const goalMetric = metrics.find((m) => m.id === targetId);
  if (goalMetric) rows.push({ id: goalMetric.id, name: goalMetric.name, muted: words(goalMetric, cls.entityMartId, nodes), checked: true, disabled: true, note: GOAL_NOTE, metric: goalMetric, locked: true });
  for (const m of metrics) if (m.id !== targetId && !isListed(m)) rows.push({ id: m.id, name: m.name, muted: words(m, cls.entityMartId, nodes), checked: true, disabled: readOnly, note: '', metric: m });
  for (const c of sums) {
    const m = byPath.get(c.path);
    if (m) { rows.push({ id: m.id, name: m.name, muted: m.name === c.path ? '' : c.path, checked: true, disabled: readOnly, note: '', metric: m, cand: c }); continue; }
    const by = planned.get(fieldKey(cls.entityMartId, c.path));
    rows.push({ id: `${cls.entityMartId}:${c.path}`, name: c.label, muted: c.label === c.path ? '' : c.path, checked: false, disabled: readOnly || by !== undefined, note: by !== undefined ? `Plan of ${by}` : '', cand: c });
  }

  // a plan reads a field of the Data Mart or of one it joins directly
  const sources = entity ? [entity, ...joinEdges(entity.id, entity.blendable).filter((e) => e.from === entity.id).flatMap((e) => nodes.find((n) => n.id === e.to) ?? [])] : [];
  const planBase: SelectOption[] = sources.filter((n) => dateCandidates(n).length > 0).flatMap((n) => planFields(n).map((c) => ({ value: fieldKey(n.id, c.path), label: c.label, group: n.title, keywords: [c.path] })));
  const planOptions = (m: FlowMetric): SelectOption[] => {
    const own = fieldKey(m.fact.martId, m.fact.measure.field);
    let opts: SelectOption[] = planBase.filter((o) => o.value !== own).map((o) => (taken.has(o.value) ? { ...o, disabled: true, hint: 'Checked as a metric' } : o));
    if (m.plan) {
      const k = fieldKey(m.plan.martId, m.plan.measure.field);
      if (!opts.some((o) => o.value === k)) opts = [...opts, { value: k, label: m.plan.measure.field, group: nodes.find((n) => n.id === m.plan!.martId)?.title ?? m.plan.martId }];
    }
    return [{ value: '', label: 'Not set' }, ...opts];
  };
  const pickPlan = (m: FlowMetric, value: string) => {
    if (!value) return onPlan(m.id, null);
    const [martId, path] = parseKey(value);
    const n = nodes.find((x) => x.id === martId);
    const cand = n && planFields(n).find((c) => c.path === path);
    if (!n || !cand) return;
    // a field of the same Data Mart keeps the date field; another one starts at its first date field
    onPlan(m.id, { martId, measure: kindFor(cand).measure, dateField: martId === m.plan?.martId ? m.plan.dateField : dateCandidates(n)[0]!.path, shape: m.plan?.shape ?? (m.fact.kind === 'level' ? 'level' : 'daily') });
  };
  const planText = (m: FlowMetric) => {
    if (!m.plan) return 'Not set';
    const n = nodes.find((x) => x.id === m.plan!.martId);
    const c = n && planFields(n).find((f) => f.path === m.plan!.measure.field);
    return `${n?.title ?? m.plan.martId} · ${c?.label ?? m.plan.measure.field}`;
  };

  const t = term.trim().toLowerCase();
  const shown = t ? rows.filter((r) => `${r.name} ${r.muted}`.toLowerCase().includes(t)) : rows;
  return (
    <>
      {rows.length > SEARCH_FROM && <input type="search" className="gy-input" aria-label="Search metrics" placeholder="Search metrics" value={term} onChange={(e) => setTerm(e.target.value)} />}
      <ul className="gy-vf-mlist">
        {shown.map((r, i) => {
          const note = `${uid}-n${i}`;
          const m = r.metric;
          return (
            <li key={r.id} className="gy-vf-mi">
              <label className="gy-vf-check">
                <input type="checkbox" checked={r.checked} disabled={r.disabled} aria-label={r.name} aria-describedby={r.note ? note : undefined}
                  onChange={() => (r.checked ? onUncheck(r.id) : onCheck(r.cand!))} />
                <span className="gy-vf-mn">{r.name}</span>
                {r.muted && <span className="gy-vf-mm">{r.muted}</span>}
              </label>
              {r.note && <span id={note} className="gy-vf-mm gy-vf-mnote">{r.note}</span>}
              {r.checked && m && (r.locked || readOnly
                ? <span className="gy-vf-plan"><span className="gy-vf-fl">Plan</span><span className="gy-vf-ft">{planText(m)}</span></span>
                : <PlanPick metric={m} options={planOptions(m)} onChange={(v) => pickPlan(m, v)} />)}
            </li>
          );
        })}
      </ul>
      {sums.length === 0 && <p className="gy-vf-note">This Data Mart has no field OWOX can sum.</p>}
    </>
  );
}

function PlanPick({ metric, options, onChange }: { metric: FlowMetric; options: SelectOption[]; onChange: (v: string) => void }) {
  const id = useId();
  const label = `Plan of ${metric.name}`;
  const value = metric.plan ? fieldKey(metric.plan.martId, metric.plan.measure.field) : '';
  return (
    <div className="gy-vf-plan">
      <label className="gy-vf-fl" htmlFor={id}>Plan</label>
      <Select label={label} value={value} options={options} onChange={onChange} searchPlaceholder="Search fields" controlId={id} />
    </div>
  );
}
