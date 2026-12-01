import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { MoreHorizontal, X } from 'lucide-react';
import type { ClassNode, DateWindow, Model } from '../types';
import type { Blendable, MartDetail, OwoxLike } from '../owox/sources';
import { LoadingBar } from '../ui/LoadingBar';
import { FlowChart } from './FlowChart';
import { FlowMenu, type FlowMenuItem } from './FlowMenu';
import { joinOf, type Join } from './join';
import { labelOf } from './keys';
import { NODE_W, nodeId } from './layout';
import { nodeMenuItems, stepMenuItems } from './menus';
import { addRule, removeRule, setStepPrefs, toggleCollapsed } from './prefs';
import { linkRead, nodeRead } from './queries';
import { ruleText } from './rules';
import { stackOptions } from './steps';
import type { FlowPrefs, FlowRule, FlowStep } from './types';
import { useFlowData, type FlowPlan } from './useFlowData';

export interface FlowCanvasProps {
  owox: OwoxLike;
  model: Model;
  /** Resolved, in step order. */
  steps: FlowStep[];
  /** spec.factWindow ?? spec.range. */
  window: DateWindow;
  prefs: FlowPrefs;
  onPrefs: (next: FlowPrefs) => void;
  details: ReadonlyMap<string, MartDetail>;
  blendables: ReadonlyMap<string, Blendable>;
  /** Bumps on Refresh. */
  version: number;
  /** Renders a class's card, with the step menu button in its head. */
  card: (cls: ClassNode, menu: ReactNode) => ReactNode;
}

type Open = { kind: 'step'; index: number; anchor: Element } | { kind: 'node'; index: number; key: string; anchor: Element };
type Geometry = { xs: number[]; width: number };

/** One chip per rule, in the toolbar; a rule on a class that is not a step is dimmed and not applied. */
export function RuleChips({ rules, steps, model, details, onRemove }: {
  rules: FlowRule[]; steps: FlowStep[]; model: Model; details: ReadonlyMap<string, MartDetail> | undefined; onRemove: (index: number) => void;
}): ReactNode {
  return (
    <>
      {rules.map((rule, i) => {
        const title = model.classes.find((c) => c.id === rule.classId)?.title ?? rule.classId;
        const field = stackOptions(details?.get(rule.classId)).find((f) => f.path === rule.field)?.label ?? rule.field;
        const text = ruleText(rule, title, field);
        const live = steps.some((s) => s.classId === rule.classId);
        return (
          <span key={`${i}|${text}|${rule.slice}`} className="gy-chip gy-rule" data-dimmed={live ? undefined : true}>
            <span>{text}</span>
            {rule.slice && <span className="gy-rule-tag">slice</span>}
            <button type="button" className="gy-rule-x" aria-label={`Remove ${text}`} onClick={() => onRemove(i)}><X size={12} aria-hidden="true" /></button>
          </span>
        );
      })}
    </>
  );
}

/** The selected cards in a row, the Sankey under them (both scroll sideways together when the steps do not fit): the cards are the step headers, and each node sits under its card. */
export function FlowCanvas({ owox, model, steps, window: range, prefs, onPrefs, details, blendables, version, card }: FlowCanvasProps): ReactNode {
  const stepIds = steps.map((s) => s.classId);
  const activeRules = prefs.rules.filter((r) => stepIds.includes(r.classId));
  const joins: Join[] = steps.slice(1).map((s, i) => joinOf(steps[i]!.martId, s.martId, blendables)!);
  const built: FlowPlan = {
    nodes: steps.map((s) => nodeRead(s, range, activeRules)),
    links: steps.slice(1).map((s, i) => linkRead(steps[i]!, s, joins[i]!, range, activeRules)),
  };
  // the same reads keep their identity, so useFlowData's fold does not run again on every render
  const planKey = JSON.stringify(built);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const plan = useMemo(() => built, [planKey]);
  const { data, loading, error, progress, retry } = useFlowData(owox, plan, version);

  // the last drawn flow stays under the loading bar while new reads run; it keeps the steps it was folded from
  const last = useRef<{ data: NonNullable<typeof data>; steps: FlowStep[] } | null>(null);
  if (data) last.current = { data, steps };
  else if (error) last.current = null;
  // a stale flow is shown only for the same cards with the same stacks; its nodes are inert, as they belong to other steps' values
  const sameSteps = (a: FlowStep[], b: FlowStep[]) => a.length === b.length && a.every((s, i) => s.classId === b[i]!.classId && (s.stack?.path ?? null) === (b[i]!.stack?.path ?? null));
  const drawn = data ? { data, steps } : last.current && sameSteps(last.current.steps, steps) ? last.current : null;

  const [menu, setMenu] = useState<Open | null>(null);
  const stepsKey = JSON.stringify(steps);
  // an open menu closes when the flow changes
  useEffect(() => setMenu(null), [data, stepsKey, prefs.collapsed, prefs.rules]);

  const plot = useRef<HTMLDivElement>(null);
  const slots = useRef<(HTMLDivElement | null)[]>([]);
  const [geo, setGeo] = useState<Geometry | null>(null);
  const n = steps.length;
  useLayoutEffect(() => {
    const el = plot.current;
    if (!el) return;
    const measure = () => {
      const base = el.getBoundingClientRect();
      const xs = Array.from({ length: n }, (_, s) => {
        const slot = slots.current[s];
        const r = (slot?.querySelector('.gy-card') ?? slot)?.getBoundingClientRect();
        return r ? Math.round((r.left - base.left + r.width / 2 - NODE_W / 2) * 100) / 100 : 0;
      });
      const width = Math.round(base.width * 100) / 100;
      setGeo((g) => (g && g.width === width && g.xs.join(',') === xs.join(',') ? g : { xs, width }));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    for (const s of slots.current.slice(0, n)) if (s) { ro.observe(s); const card = s.querySelector('.gy-card'); if (card) ro.observe(card); }
    return () => ro.disconnect();
  }, [n]);

  const collapsed = useMemo(
    () => new Set(prefs.collapsed.flatMap((c) => { const i = stepIds.indexOf(c.classId); return i >= 0 ? [nodeId(i, c.key)] : []; })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [prefs.collapsed, stepsKey],
  );

  const close = () => setMenu(null);
  const openStep = (index: number) => (e: { currentTarget: Element }) => {
    const anchor = e.currentTarget;
    setMenu((m) => (m?.kind === 'step' && m.index === index ? null : { kind: 'step', index, anchor }));
  };
  const joinedAt = (s: number): boolean => {
    const martId = steps[s]!.martId;
    return (s > 0 && !!plan.links[s - 1] && joins[s - 1]!.joined === martId) || (s < steps.length - 1 && !!plan.links[s] && joins[s]!.joined === martId);
  };

  const nodeItems = (index: number, key: string): FlowMenuItem[] => nodeMenuItems({
    step: steps[index]!, index, last: index === steps.length - 1, key, joined: joinedAt(index),
    collapsed: collapsed.has(nodeId(index, key)),
    onCollapse: () => onPrefs(toggleCollapsed(prefs, steps[index]!.classId, key)),
    onRule: (rule) => onPrefs(addRule(prefs, rule)),
  });

  const menuView = ((): ReactNode => {
    if (!menu) return null;
    const step = steps[menu.index];
    if (!step) return null;
    if (menu.kind === 'step') {
      const own = { metric: step.metric, ...(step.stack ? { stack: step.stack.path } : {}) };
      const items = stepMenuItems({ step, prefs: own, model, detail: details.get(step.classId), onChange: (next) => onPrefs(setStepPrefs(prefs, step.classId, next)) });
      return <FlowMenu anchor={menu.anchor} label={`${step.title} step`} items={items} onClose={close} />;
    }
    const items = nodeItems(menu.index, menu.key);
    if (items.length === 0) return null;
    return <FlowMenu anchor={menu.anchor} label={labelOf(menu.key, step.title)} items={items} onClose={close} />;
  })();

  const note = data
    ? data.negative ? 'A flow needs values of 0 or more; a step has negative values.'
      : data.empty ? 'A step has no positive values to draw.'
        : plan.links.some((l) => l !== null) ? "One record can sit under more than one node, so a step's values and its ribbons can add up to more than its total." : null
    : null;

  return (
    <div className="gy-flow-canvas">
      <div className="gy-flow-scroll">
      <div className="gy-flow-body">
      <div className="gy-flow-cards" style={{ gridTemplateColumns: `repeat(${n}, minmax(22rem, 1fr))` }}>
        {steps.map((step, i) => {
          const cls = model.classes.find((c) => c.id === step.classId);
          if (!cls) return null;
          const button = (
            <button type="button" className="gy-row-btn" aria-label={`${step.title} step`} aria-haspopup="menu" aria-expanded={menu?.kind === 'step' && menu.index === i} onClick={openStep(i)}>
              <MoreHorizontal size={16} aria-hidden="true" />
            </button>
          );
          return <div key={step.classId} className="gy-flow-slot" ref={(el) => { slots.current[i] = el; }}>{card(cls, button)}</div>;
        })}
      </div>
      <div className="gy-flow-plot" ref={plot}>
        {loading && <LoadingBar progress={progress} />}
        {error && (
          <div role="alert" className="gy-flow-error">
            <p>Couldn't load the flow: {error}</p>
            <button type="button" className="gy-btn" onClick={retry}>Retry</button>
          </div>
        )}
        {!error && drawn && geo && drawn.data.steps.some((s) => s.length > 0) && (
          <FlowChart
            data={drawn.data} steps={drawn.steps} xs={geo.xs} width={geo.width} collapsed={collapsed}
            {...(data ? { onNode: (step: number, key: string, anchor: Element) => setMenu({ kind: 'node', index: step, key, anchor }), canOpen: (step: number, key: string) => nodeItems(step, key).length > 0 } : {})}
          />
        )}
      </div>
      </div>
      </div>
      {!error && data && (note || data.capped) && (
        <div className="gy-flow-notes">
          {note && <p className="gy-muted">{note}</p>}
          {data.capped && <p className="gy-muted">Showing the largest 5,000 combinations; smaller flows are left out.</p>}
        </div>
      )}
      {menuView}
    </div>
  );
}
