import { useState } from 'react';
import { metricId } from '../model/derive';
import { dateCandidates, formatFor, kindFor, type FieldCand } from '../setup/recommend/fields';
import type { PlanDef } from '../types';
import type { ValueFlowState } from '../setup/useSetup';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { DateFieldBlock, dateFieldOf, MetricsChecklist, withDateField } from './MetricEditor';
import { criticalClass } from './rules';
import { uniqueCountFlowMetric } from './newClass';
import { removalOf } from './removeClass';
import { GOAL_FIXED, ON_CARD_MAX, type FlowMetric } from './types';
import type { FlowDraft } from './writeBack';

/** The body and footer of the class sheet: the metrics of the class as a checklist, each checked one with its plan. Every change stages the whole next draft. */
export function ClassPanel({ state, classId, onClose }: { state: ValueFlowState; classId: string; onClose: () => void }) {
  const { draft, graph, readOnly } = state;
  const { flow } = draft;
  const criticalId = criticalClass(flow, state.goal)?.id ?? null;
  const cls = flow.classes.find((c) => c.id === classId);
  const [problem, setProblem] = useState('');
  const [asking, setAsking] = useState(false);
  // the date field picked with no own-mart metric to carry it; it lives here until the next check
  const [picked, setPicked] = useState<string | null>(null);
  if (!cls) return null;

  const commit = (next: FlowDraft) => { setProblem(''); state.edit(next); };
  const setMetrics = (metrics: FlowMetric[]) => commit({ flow: { ...flow, classes: flow.classes.map((c) => (c.id === classId ? { ...c, metrics } : c)) } });
  // checking a row adds its metric, seeded from what is known for its id: the metric as saved in the loaded flow, then the legacy plan and format, then the defaults
  const add = (id: string, fresh: (dateField: string | null, room: boolean) => FlowMetric) => {
    const n = graph.nodes.find((x) => x.id === cls.entityMartId);
    if (!n || cls.metrics.some((x) => x.id === id)) return;
    const date = dateFieldOf(cls, n, state.target, picked);
    const dateField = (date.mixed ? picked ?? dateCandidates(n)[0]?.path : date.value) || null;
    const was = state.saved?.classes.find((c) => c.id === classId)?.metrics.find((m) => m.id === id);
    const room = cls.metrics.filter((x) => x.onCard).length < ON_CARD_MAX;
    // a plan read from a field that is a metric of the class is dropped, so no field is both
    const takenKeys = new Set(cls.metrics.filter((x) => x.fact.measure.fn === 'SUM').map((x) => `${x.fact.martId}\u0000${x.fact.measure.field}`));
    const m = fresh(dateField, room);
    if (m.fact.measure.fn === 'SUM') takenKeys.add(`${m.fact.martId}\u0000${m.fact.measure.field}`);
    const usable = (p: PlanDef | null | undefined): PlanDef | null => (p && !takenKeys.has(`${p.martId}\u0000${p.measure.field}`) ? p : null);
    if (was) return setMetrics([...cls.metrics, { ...was, fact: { ...was.fact, dateField }, plan: usable(was.plan), onCard: was.onCard && room }]);
    const f = state.stored?.formats[id];
    setMetrics([...cls.metrics, { ...m, plan: usable(state.stored?.plans[id]), ...(f ? { format: f.format, currency: f.currency } : {}) }]);
  };
  const check = (cand: FieldCand) => {
    const n = graph.nodes.find((x) => x.id === cls.entityMartId);
    if (!n) return;
    const k = kindFor(cand);
    add(metricId(n.id, k.measure), (dateField, room) => ({
      id: metricId(n.id, k.measure), name: cand.label, fact: { martId: n.id, measure: k.measure, dateField, kind: k.kind, alias: cand.label },
      plan: null, forecast: null, recommended: false, ...formatFor(cand.label), onCard: room,
    }));
  };
  // the class's unique count, made the way the pre-0.9.0 editor made it
  const checkUnique = () => {
    const n = graph.nodes.find((x) => x.id === cls.entityMartId);
    const uc = n && uniqueCountFlowMetric(n);
    if (uc) add(uc.id, (dateField, room) => ({ ...uc, fact: { ...uc.fact, dateField }, onCard: room }));
  };
  // an arrow end that named the metric keeps its class and loses the metric, unless another metric of the class still has that id
  const uncheck = (index: number) => {
    const gone = cls.metrics[index];
    if (!gone) return;
    // only the goal's own row is locked; a copy of its metric further down is an ordinary one
    if (gone.id === state.target && index === cls.metrics.findIndex((m) => m.id === state.target)) { setProblem(GOAL_FIXED); return; }
    const metrics = cls.metrics.filter((_, i) => i !== index);
    const stays = metrics.some((m) => m.id === gone.id);
    commit({
      flow: {
        ...flow,
        classes: flow.classes.map((c) => (c.id === classId ? { ...c, metrics } : c)),
        links: stays ? flow.links : flow.links.map((l) => ({
          ...l,
          from: l.from.classId === classId && l.from.metricId === gone.id ? { ...l.from, metricId: null } : l.from,
          to: l.to.classId === classId && l.to.metricId === gone.id ? { ...l.to, metricId: null } : l.to,
        })),
      },
    });
  };
  const entity = graph.nodes.find((x) => x.id === cls.entityMartId);
  const date = dateFieldOf(cls, entity, state.target, picked);
  const pickDate = (path: string) => {
    setPicked(path);
    const next = withDateField(cls, state.target, path);
    if (next.metrics.some((m, i) => m !== cls.metrics[i])) commit({ flow: { ...flow, classes: flow.classes.map((c) => (c.id === classId ? next : c)) } });
  };
  const setPlan = (index: number, plan: PlanDef | null) => setMetrics(cls.metrics.map((m, i) => (i === index ? { ...m, plan } : m)));

  // the dialog's words and the removal are worked out from the flow as it is when the dialog shows and when it is confirmed
  const removal = asking ? removalOf(flow, cls, criticalId) : null;
  const removeClass = () => { if (cls.id === criticalId) setProblem(GOAL_FIXED); else setAsking(true); };

  return (
    <div className="gy-sheet-form gy-vf-form">
      <div className="gy-sheet-body gy-vf-cp">
        <p role="status" className="gy-vf-problem">{problem}</p>
        <div className="gy-sched-box gy-vf-sec">
          <h4>Date field</h4>
          <DateFieldBlock cls={cls} entity={entity} state={date} readOnly={readOnly} onPick={pickDate} />
        </div>
        <div className="gy-sched-box gy-vf-sec">
          <h4>Metrics</h4>
          <MetricsChecklist cls={cls} nodes={graph.nodes} readOnly={readOnly} targetId={state.target} goal={state.goal ? { alias: state.goal.alias, plan: state.goal.plan } : null} onCheck={check} onCheckUnique={checkUnique} onUncheck={uncheck} onPlan={setPlan} />
        </div>
      </div>
      <div className="gy-sheet-footer">
        {!readOnly && <button type="button" className="gy-btn gy-vf-danger" onClick={removeClass}>Remove class</button>}
        <button type="button" className="gy-btn gy-btn-primary gy-btn-block" onClick={onClose}>{readOnly ? 'Close' : 'Done'}</button>
        {!readOnly && <p className="gy-vf-draft">Changes are kept as a draft until you save Settings</p>}
      </div>
      {removal && <ConfirmDialog title={removal.title} description={removal.text} cancelLabel="Cancel" confirmLabel={removal.confirm} onCancel={() => setAsking(false)} onConfirm={() => { setAsking(false); commit({ flow: removal.flow }); onClose(); }} />}
    </div>
  );
}
