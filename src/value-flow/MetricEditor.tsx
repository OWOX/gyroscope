import { useId, useState } from 'react';
import { allowsAggregation, fieldAt } from '../model/aggregations';
import { compositeFirstKey, joinEdges, primaryKeyPaths, type MartNode } from '../model/graph';
import { dateCandidates, kindFor, numericFields, planCandidates, type FieldCand } from '../setup/recommend/fields';
import type { AggFn, PlanDef } from '../types';
import { Select, type SelectOption } from '../ui/Select';
import { uniqueCountKey, uniqueCountKeys } from './newClass';
import { canDefineClass } from './rules';
import type { FlowClass, FlowMetric } from './types';

/** The most rows a list shows before it gets a search. */
const SEARCH_FROM = 8;
const AGG: Record<string, string> = { SUM: 'Sum', COUNT: 'Count', COUNT_DISTINCT: 'Count distinct', AVG: 'Average', MIN: 'Min', MAX: 'Max' };
const UNIQUE = 'Unique count';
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

/** The cls with `dateField` written as the fact date field of its own-mart metrics and the plan date field of every plan reading this Data Mart that followed its metric's fact date; the goal metric is Setup's. */
export function withDateField(cls: FlowClass, targetId: string | null, dateField: string): FlowClass {
  return {
    ...cls,
    metrics: cls.metrics.map((m) => {
      if (m.id === targetId) return m;
      const fact = m.fact.martId === cls.entityMartId ? { ...m.fact, dateField } : m.fact;
      // a plan moves only when it read this Data Mart and was following the metric's fact date; one with a date of its own keeps it
      const plan = m.plan && m.plan.martId === cls.entityMartId && m.plan.dateField === m.fact.dateField ? { ...m.plan, dateField } : m.plan;
      return fact === m.fact && plan === m.plan ? m : { ...m, fact, plan };
    }),
  };
}

/** The Date field block: one dropdown over the date fields of the class's own Data Mart; a Data Mart that cannot be read shows its saved value, disabled. */
export function DateFieldBlock({ cls, entity, state, readOnly, onPick }: { cls: FlowClass; entity: MartNode | undefined; state: ReturnType<typeof dateFieldOf>; readOnly: boolean; onPick: (path: string) => void }) {
  const label = `Date field of ${cls.name}`;
  if (entity && state.options.length === 0) return <p className="gy-vf-note">This Data Mart has no date field.</p>;
  if (!entity || readOnly) {
    const text = state.options.find((o) => o.value === state.value)?.label ?? state.value;
    return <input className="gy-input" disabled readOnly aria-label={label} value={state.mixed ? 'Several date fields' : text} />;
  }
  return <Select label={label} value={state.value} options={state.options} onChange={onPick} searchPlaceholder="Search fields" placeholder={state.mixed ? 'Several date fields' : undefined} />;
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

/** What a saved metric computes, in words: "Count distinct of users_id", with its Data Mart when it is not the class's own; a count of the class's key reads "Unique count by …". */
function words(m: FlowMetric, entity: MartNode | undefined, nodes: MartNode[]): string {
  const { field, fn } = m.fact.measure;
  if (!entity) return '';
  const keys = uniqueKeys(m, entity);
  if (keys) return `Unique count by ${keys.join(' + ')}`;
  const where = m.fact.martId === entity.id ? '' : ` in ${nodes.find((n) => n.id === m.fact.martId)?.title ?? m.fact.martId}`;
  return fn === null ? `Calculated metric ${field}${where}` : `${AGG[fn as AggFn] ?? fn} of ${field}${where}`;
}

/** The key fields a metric counts when it is the class's unique count, else null. Without OWOX's key list the schema's key paths stand in for a composite key. */
function uniqueKeys(m: FlowMetric, entity: MartNode): string[] | null {
  const { field, fn } = m.fact.measure;
  if (m.fact.martId !== entity.id || fn !== 'COUNT_DISTINCT') return null;
  const counted = entity.blendable.mainUniqueCountKeyFields;
  const keys = counted.length === 0 && field === compositeFirstKey(entity.detail) ? primaryKeyPaths(entity.detail.fields) : counted;
  return keys.length > 0 && keys[0] === field ? keys : null;
}

/** A metric of the list: its place in the class, the text and state of its checkbox, and what it stands for. */
interface Row { key: string; index?: number; name: string; muted: string; checked: boolean; disabled: boolean; note: string; metric?: FlowMetric; cand?: FieldCand; locked?: boolean; unique?: boolean }

interface Props {
  cls: FlowClass; nodes: MartNode[]; readOnly: boolean;
  /** The goal metric's id when this class holds it; it shows the goal's name and plan from Setup and cannot change. */
  targetId: string | null; goal: { alias: string; plan: PlanDef | null } | null;
  onCheck: (cand: FieldCand) => void; onCheckUnique: () => void; onUncheck: (index: number) => void; onPlan: (index: number, plan: PlanDef | null) => void;
}

/** The metrics of a class as a checklist of the fields of its Data Mart that OWOX can sum, and under each checked one its plan. */
export function MetricsChecklist({ cls, nodes, readOnly, targetId, goal, onCheck, onCheckUnique, onUncheck, onPlan }: Props) {
  const uid = useId();
  const [term, setTerm] = useState('');
  const entity = nodes.find((n) => n.id === cls.entityMartId);
  // the goal metric shows Setup's name and plan, whatever the flow holds
  const firstGoal = cls.metrics.findIndex((m) => m.id === targetId);
  const metrics = cls.metrics.map((m, i) => (i === firstGoal && goal ? { ...m, name: goal.alias, plan: goal.plan } : m));
  const sums = entity ? sumFields(entity) : [];
  const listed = new Set(sums.map((c) => c.path));
  const isListed = (m: FlowMetric) => m.fact.martId === cls.entityMartId && m.fact.measure.fn === 'SUM' && listed.has(m.fact.measure.field);
  // the class's unique count: offered when the Data Mart can be counted; a saved count of its key stands in this row, and a goal that is that count has its own row
  const ucKey = entity && canDefineClass(entity) ? uniqueCountKey(entity) : undefined;
  const isUc = (m: FlowMetric) => ucKey !== undefined && m.fact.martId === cls.entityMartId && m.fact.measure.fn === 'COUNT_DISTINCT' && m.fact.measure.field === ucKey;
  // a field that is the plan of a metric, or a metric of the class, is not also the other
  const planned = new Map<string, string>();
  // a plan is named by the row it belongs to: the Unique count row has its own name, whatever the saved metric is called
  const firstUc = ucKey === undefined || (firstGoal >= 0 && isUc(metrics[firstGoal]!)) ? -1 : metrics.findIndex((m, i) => i !== firstGoal && isUc(m));
  metrics.forEach((m, i) => { if (m.plan) { const k = fieldKey(m.plan.martId, m.plan.measure.field); if (!planned.has(k)) planned.set(k, i === firstUc ? UNIQUE : m.name); } });
  const taken = new Set(metrics.filter((m) => m.fact.measure.fn === 'SUM').map((m) => fieldKey(m.fact.martId, m.fact.measure.field)));

  // each metric stands in one row: the goal's first, then the field it sums (the first metric on it), else an extra row at the top
  const goalAt = firstGoal;
  const claimed = new Set<number>(goalAt >= 0 ? [goalAt] : []);
  const claimOf = new Map<string, number>();
  const goalIsUc = goalAt >= 0 && isUc(metrics[goalAt]!);
  const ucAt = ucKey === undefined || goalIsUc ? -1 : metrics.findIndex((m, i) => !claimed.has(i) && isUc(m));
  if (ucAt >= 0) claimed.add(ucAt);
  const goalField = goalAt >= 0 && isListed(metrics[goalAt]!) ? metrics[goalAt]!.fact.measure.field : null;
  for (const c of sums) {
    if (c.path === goalField) continue;
    const at = metrics.findIndex((m, i) => !claimed.has(i) && isListed(m) && m.fact.measure.field === c.path);
    if (at >= 0) { claimed.add(at); claimOf.set(c.path, at); }
  }
  const metricRow = (m: FlowMetric, i: number, over: Partial<Row>): Row => ({ key: `m${i}`, index: i, name: m.name, muted: words(m, entity, nodes), checked: true, disabled: readOnly, note: '', metric: m, ...over });
  const rows: Row[] = [];
  if (goalAt >= 0) rows.push(metricRow(metrics[goalAt]!, goalAt, { key: 'goal', disabled: true, note: GOAL_NOTE, locked: true }));
  if (ucKey !== undefined && !goalIsUc) {
    const by = `by ${uniqueCountKeys(entity!).join(' + ')}`;
    if (ucAt >= 0) rows.push(metricRow(metrics[ucAt]!, ucAt, { key: 'unique', name: UNIQUE, muted: by, unique: true }));
    else rows.push({ key: 'unique', name: UNIQUE, muted: by, checked: false, disabled: readOnly, note: '', unique: true });
  }
  metrics.forEach((m, i) => { if (!claimed.has(i)) rows.push(metricRow(m, i, {})); });
  for (const c of sums) {
    if (c.path === goalField) continue;
    const at = claimOf.get(c.path);
    if (at !== undefined) { rows.push(metricRow(metrics[at]!, at, { key: `f:${c.path}`, muted: metrics[at]!.name === c.path ? '' : c.path, cand: c })); continue; }
    const by = planned.get(fieldKey(cls.entityMartId, c.path));
    rows.push({ key: `f:${c.path}`, name: c.label, muted: c.label === c.path ? '' : c.path, checked: false, disabled: readOnly || by !== undefined, note: by !== undefined ? `Plan of ${by}` : '', cand: c });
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
  const pickPlan = (i: number, m: FlowMetric, value: string) => {
    if (!value) return onPlan(i, null);
    const [martId, path] = parseKey(value);
    const n = nodes.find((x) => x.id === martId);
    const cand = n && planFields(n).find((c) => c.path === path);
    if (!n || !cand) return;
    // a field of the same Data Mart keeps the date field; another one starts at its first date field
    onPlan(i, { martId, measure: kindFor(cand).measure, dateField: martId === m.plan?.martId ? m.plan.dateField : dateCandidates(n)[0]!.path, shape: m.plan?.shape ?? (m.fact.kind === 'level' ? 'level' : 'daily') });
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
          const m = r.metric;
          const mutedId = `${uid}-m${i}`;
          const noteId = `${uid}-n${i}`;
          const described = [r.muted && mutedId, r.note && noteId].filter(Boolean).join(' ');
          // a metric read through a join never saves a plan of its own, so it has no picker; a plan it holds stays stored
          const plannable = !!m && !!entity && m.fact.martId === cls.entityMartId;
          return (
            <li key={r.key} className="gy-vf-mi">
              <label className="gy-vf-check">
                <input type="checkbox" checked={r.checked} disabled={r.disabled} aria-label={r.name} aria-describedby={described || undefined}
                  onChange={() => (r.checked ? onUncheck(r.index!) : r.unique ? onCheckUnique() : onCheck(r.cand!))} />
                <span className="gy-vf-mn">{r.name}</span>
                {r.muted && <span id={mutedId} className="gy-vf-mm">{r.muted}</span>}
              </label>
              {r.note && <span id={noteId} className="gy-vf-mm gy-vf-mnote">{r.note}</span>}
              {r.checked && m && plannable && (r.locked || readOnly
                ? <span className="gy-vf-plan"><span className="gy-vf-fl">Plan</span><span className="gy-vf-ft">{planText(m)}</span></span>
                : <PlanPick metric={m} name={r.name} options={planOptions(m)} onChange={(v) => pickPlan(r.index!, m, v)} />)}
            </li>
          );
        })}
      </ul>
      {!entity ? <p className="gy-vf-note">This Data Mart couldn't be read.</p> : sums.length === 0 && <p className="gy-vf-note">This Data Mart has no field OWOX can sum.</p>}
    </>
  );
}

function PlanPick({ metric, name, options, onChange }: { metric: FlowMetric; name: string; options: SelectOption[]; onChange: (v: string) => void }) {
  const id = useId();
  const label = `Plan of ${name}`;
  const value = metric.plan ? fieldKey(metric.plan.martId, metric.plan.measure.field) : '';
  return (
    <div className="gy-vf-plan">
      <label className="gy-vf-fl" htmlFor={id}>Plan</label>
      <Select label={label} value={value} options={options} onChange={onChange} searchPlaceholder="Search fields" controlId={id} />
    </div>
  );
}
