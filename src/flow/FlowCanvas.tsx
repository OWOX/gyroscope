import { createPortal } from 'react-dom';
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { MoreHorizontal, Plus, X } from 'lucide-react';
import { LINGER_MS, type MartInfo } from '../ui/Card';
import { MartIcon } from '../ui/MartIcon';
import type { ClassNode, DateWindow, Model } from '../types';
import type { Blendable, MartDetail, OwoxLike } from '../owox/sources';
import { LoadingBar } from '../ui/LoadingBar';
import { FlowChart } from './FlowChart';
import { FlowMenu, type FlowMenuItem } from './FlowMenu';
import { joinOf, type Join } from './join';
import { labelOf } from './keys';
import { HEAD_H, NODE_W, evenXs, nodeId, type FlowBlock } from './layout';
import { nodeMenuItems, stepMenuItems } from './menus';
import { addRule, removeRule, setStepPrefs, toggleCollapsed } from './prefs';
import { linkRead, nodeRead } from './queries';
import { ruleText } from './rules';
import { metricOptions, stackOptions, stepMetricId } from './steps';
import type { FlowPrefs, FlowRule, FlowStep } from './types';
import { useFlowData, type FlowPlan } from './useFlowData';
import type { addOptions } from './shown';
import type { FlowClass } from '../value-flow/types';

/** What a member does with the tree's classes: add one, remove a step, and the classes a saved choice lost. Every id is an entity Data Mart id. */
export interface FlowTreeControls {
  options: ReturnType<typeof addOptions>;
  onAdd: (id: string) => void;
  /** Why a step can't be removed, or null. */
  removeProblem: (id: string) => string | null;
  onRemove: (id: string) => void;
  /** Names of the saved classes that no longer hold. */
  dropped: string[];
  /** The class of the saved value flow whose entity is this Data Mart; its Settings metrics and dimensions fill the step menus. */
  classOf?: (martId: string) => FlowClass | undefined;
}

export interface FlowCanvasProps {
  owox: OwoxLike;
  model: Model;
  /** Resolved, left to right by column, each with its parent and column. */
  steps: FlowStep[];
  tree: FlowTreeControls;
  /** spec.factWindow ?? spec.range. */
  window: DateWindow;
  prefs: FlowPrefs;
  onPrefs: (next: FlowPrefs) => void;
  details: ReadonlyMap<string, MartDetail>;
  blendables: ReadonlyMap<string, Blendable>;
  /** Bumps on Refresh. */
  version: number;
  /** The Data Marts' icons, by class id. */
  marts?: ReadonlyMap<string, MartInfo>;
  /** Renders a class's card, with the step menu button in its head; `pick` makes the step's metric its main one. */
  card: (cls: ClassNode, menu: ReactNode, pick: FlowCardPick) => ReactNode;
}

/** What a step asks of the card it shows: the step's metric as the main one, and a click on another metric changes the step's. */
export interface FlowCardPick { keyMetric?: string; onPickMetric: (id: string) => void; canPick: (id: string) => boolean }

const ICON_BOX = 40;
const rem = (): number => (typeof document === 'undefined' ? 16 : parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);

/** The room a step's head takes while the chart is not drawn yet, below the previous head of its column. */
const PENDING_BLOCK_H = 160;

type Open = { kind: 'step'; index: number; anchor: Element } | { kind: 'node'; index: number; key: string; anchor: Element };

/** The toolbar's "+ Add class": a menu of the tree's classes that aren't shown, indented by depth; one that can't be added is dimmed with its reason. */
export function AddClassButton({ tree }: { tree: FlowTreeControls }): ReactNode {
  const [anchor, setAnchor] = useState<Element | null>(null);
  const none = tree.options.length === 0;
  const items: FlowMenuItem[] = tree.options.map((o) => ({
    kind: 'action', label: o.name, icon: Plus, indent: o.depth, disabled: !!o.problem, ...(o.problem ? { hint: o.problem } : {}), onSelect: () => tree.onAdd(o.id),
  }));
  return (
    <>
      <button
        type="button" className="gy-btn gy-flow-btn gy-flow-add" aria-haspopup="menu" aria-expanded={!!anchor} disabled={none}
        {...(none ? { title: 'Every class of the value flow is shown' } : {})}
        onClick={(e) => { const el = e.currentTarget; setAnchor((a) => (a ? null : el)); }}
      >
        + Add class
      </button>
      {/* in the body: placed in the toolbar's flex row, the menu would shift the button before it is measured */}
      {anchor && createPortal(<FlowMenu anchor={anchor} label="Add a class" items={items} onClose={() => setAnchor(null)} />, document.body)}
    </>
  );
}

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

/** The Sankey with each step's Data Mart icon above its nodes: hovering the icon shows the card, a click keeps it. The steps share the width evenly. */
export function FlowCanvas({ owox, model, steps, tree, window: range, prefs, onPrefs, details, blendables, version, marts, card }: FlowCanvasProps): ReactNode {
  const stepIds = steps.map((s) => s.classId);
  const activeRules = prefs.rules.filter((r) => stepIds.includes(r.classId));
  // `joins[i]` and `plan.links[i]` belong to step i and its parent; null for the critical class
  const joins: (Join | null)[] = steps.map((s) => (s.parent === null ? null : joinOf(s.martId, steps[s.parent]!.martId, blendables)!));
  const built: FlowPlan = (() => {
    const nodes = steps.map((s) => nodeRead(s, range, activeRules));
    try {
      return { nodes, parents: steps.map((s) => s.parent), links: steps.map((s, i) => (s.parent === null ? null : linkRead(s, steps[s.parent]!, joins[i]!, range, activeRules, blendables))) };
    } catch (e) {
      return { nodes, links: [], error: e instanceof Error ? e.message : String(e) };
    }
  })();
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
  const sameSteps = (a: FlowStep[], b: FlowStep[]) => a.length === b.length && a.every((s, i) => s.classId === b[i]!.classId && s.parent === b[i]!.parent && s.col === b[i]!.col && (s.stack?.path ?? null) === (b[i]!.stack?.path ?? null));
  const drawn = data ? { data, steps } : last.current && sameSteps(last.current.steps, steps) ? last.current : null;

  const [menu, setMenu] = useState<Open | null>(null);
  const stepsKey = JSON.stringify(steps);
  // an open menu closes when the flow changes
  useEffect(() => setMenu(null), [data, stepsKey, prefs.collapsed, prefs.rules]);

  const plot = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState<number | null>(null);
  const cols = Math.max(0, ...steps.map((s) => s.col)) + 1;
  useLayoutEffect(() => {
    const el = plot.current;
    if (!el) return;
    const measure = () => { const w = Math.round(el.getBoundingClientRect().width * 100) / 100; setWidth((p) => (p === w ? p : w)); };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const xs = useMemo(() => evenXs(cols, width ?? 0), [cols, width]);

  // the card shown from an icon: hovered or focused (hides after a linger), or kept by a click (one at a time)
  const [hovered, setHovered] = useState<string | null>(null);
  const [kept, setKept] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  // Escape puts focus back on the icon without showing the card again
  const restoring = useRef(false);
  const enter = (id: string, focus = false) => { if (focus && restoring.current) { restoring.current = false; return; } clearTimeout(timer.current); setHovered(id); };
  const leave = () => { clearTimeout(timer.current); timer.current = setTimeout(() => setHovered(null), LINGER_MS); };
  // a class that stops being a step lets go of its card
  useEffect(() => {
    setKept((k) => (k && stepIds.includes(k) ? k : null));
    setHovered((h) => (h && stepIds.includes(h) ? h : null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stepsKey]);
  // a click on an icon or a step's metric pins its card, or lets it go
  const toggleKept = (id: string) => { clearTimeout(timer.current); setHovered(null); setKept((k) => (k === id ? null : id)); };
  // a pinned card also lets go on a press outside it, its icon and its metric (a step menu is outside the head, but belongs to the card)
  useEffect(() => {
    if (!kept || menu) return;
    const away = (e: Event) => { if (!(e.target as Element | null)?.closest?.('.gy-flow-pop, .gy-flow-step, .gy-flow-label, .gy-menu, [role="menu"]')) setKept(null); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [kept, menu]);
  // the step whose metric button has focus: its label stays visible, so the focus ring does too
  const [metricFocus, setMetricFocus] = useState<string | null>(null);
  const icons = useRef(new Map<string, HTMLButtonElement>());
  const pop = useRef<HTMLDivElement>(null);
  const [blocks, setBlocks] = useState<FlowBlock[] | null>(null);
  const [place, setPlace] = useState<{ id: string; left: number; top: number; flip: boolean } | null>(null);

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
  // a step's Data Mart is the joined one in its own link and in the link of each child
  const joinedAt = (s: number): boolean => {
    const martId = steps[s]!.martId;
    return steps.some((c, i) => (i === s || c.parent === s) && !!plan.links[i] && joins[i]!.joined === martId);
  };

  const nodeItems = (index: number, key: string): FlowMenuItem[] => nodeMenuItems({
    step: steps[index]!, index, critical: steps[index]!.parent === null, key, joined: joinedAt(index),
    collapsed: collapsed.has(nodeId(index, key)),
    onCollapse: () => onPrefs(toggleCollapsed(prefs, steps[index]!.classId, key)),
    onRule: (rule) => onPrefs(addRule(prefs, rule)),
  });

  // a card whose step menu is open stays shown, as if kept
  const menuId = menu?.kind === 'step' ? steps[menu.index]?.classId ?? null : null;
  const shownId = menuId ?? hovered ?? kept;
  // icons, labels and cards are placed by column; the steps of one column differ only in their top
  const iconLeftOfCol = (c: number) => Math.min(Math.max(0, xs[c]! + NODE_W / 2 - ICON_BOX / 2), Math.max(0, (width ?? 0) - ICON_BOX));
  const iconLeft = (s: number) => iconLeftOfCol(steps[s]!.col);
  // the top of a step's head: HEAD_H above its block; before the chart is drawn, the heads of a column stack at a fixed pitch
  const chartShown = !error && !!drawn && width !== null && drawn.data.steps.some((st) => st.length > 0);
  const headTop = (s: number): number => {
    const b = chartShown && blocks?.length === steps.length ? blocks[s] : undefined;
    if (b) return b.y - HEAD_H;
    return steps.slice(0, s).filter((o) => o.col === steps[s]!.col).length * (HEAD_H + PENDING_BLOCK_H);
  };
  // before the chart is drawn the plot is as tall as its tallest column of stacked heads
  const tallest = Math.max(1, ...Array.from({ length: cols }, (_, c) => steps.filter((o) => o.col === c).length));
  const pendingH = (tallest - 1) * (HEAD_H + PENDING_BLOCK_H) + HEAD_H;
  const r = rem();
  // the card's padding + border, and its width: one decision, used by both the card and the step's label, so they agree and never change on hover
  const INSET = 0.75 * r + 2;
  const CARD_W = 22 * r;
  // the card is never wider than the plot (max-width: 100%)
  const cardW = Math.min(CARD_W, width ?? 0);
  const facesLeftOfCol = (c: number): boolean => iconLeftOfCol(c) - INSET + cardW > (width ?? 0) && iconLeftOfCol(c) + ICON_BOX + INSET - cardW >= -INSET;
  const facesLeft = (s: number): boolean => facesLeftOfCol(steps[s]!.col);
  // a label runs from its icon to the next column's icon on its side (less a margin), half each when two labels face each other
  const labelMax = (s: number): number => {
    const c = steps[s]!.col;
    const gap = 0.625 * r, margin = 0.75 * r;
    // a label stays under the shown card's head text (card less its padding, the icon, the step menu button and their gaps), so hiding it under the card never leaves the pointer outside
    const cap = Math.max(0, cardW - 2 * INSET - ICON_BOX - gap - (2 * r + gap));
    const fit = (room: number) => Math.min(cap, Math.max(0, room));
    if (facesLeftOfCol(c)) {
      const end = iconLeftOfCol(c) - gap;
      if (c === 0) return fit(end);
      const free = end - (iconLeftOfCol(c - 1) + ICON_BOX) - margin;
      return fit(facesLeftOfCol(c - 1) ? free : (free - gap) / 2);
    }
    const start = iconLeftOfCol(c) + ICON_BOX + gap;
    if (c === cols - 1) return fit((width ?? 0) - start);
    const free = iconLeftOfCol(c + 1) - start - margin;
    return fit(facesLeftOfCol(c + 1) ? (free - gap) / 2 : free);
  };
  // the card is placed so its own icon covers the step icon exactly; mirrored, icon at its right end, when it would run past the plot's right edge
  useLayoutEffect(() => {
    const el = pop.current;
    if (!el || !shownId) { setPlace(null); return; }
    const s = stepIds.indexOf(shownId);
    const box = el.getBoundingClientRect();
    const logo = el.querySelector('.gy-logo')?.getBoundingClientRect();
    const flip = facesLeft(s);
    const inset = logo ? (flip ? box.right - logo.right : logo.left - box.left) : 0;
    const top = logo ? -(logo.top - box.top) : 0;
    const at = iconLeft(s);
    const left = flip ? at + ICON_BOX - box.width + inset : at - inset;
    setPlace((p) => (p && p.id === shownId && p.left === left && p.top === top && p.flip === flip ? p : { id: shownId, left, top, flip }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownId, width, cols]);

  const pickFor = (step: FlowStep): FlowCardPick => {
    const { offered } = metricOptions(step.classId, model, details.get(step.classId), tree.classOf?.(step.martId));
    const keyMetric = stepMetricId(step.classId, model, step.metric);
    return {
      ...(keyMetric !== undefined ? { keyMetric } : {}),
      canPick: (id) => offered.some((o) => o.id === id),
      onPickMetric: (id) => {
        const o = offered.find((x) => x.id === id);
        if (o) onPrefs(setStepPrefs(prefs, step.classId, { metric: o.metric, ...(step.stack ? { stack: step.stack.path } : {}) }));
      },
    };
  };

  const menuView = ((): ReactNode => {
    if (!menu) return null;
    const step = steps[menu.index];
    if (!step) return null;
    if (menu.kind === 'step') {
      const own = { metric: step.metric, ...(step.stack ? { stack: step.stack.path } : {}) };
      const remove = step.parent === null ? undefined : { problem: tree.removeProblem(step.classId), onSelect: () => tree.onRemove(step.classId) };
      const items = stepMenuItems({ step, prefs: own, model, detail: details.get(step.classId), cls: tree.classOf?.(step.martId), martTitle: (id) => marts?.get(id)?.title ?? details.get(id)?.title ?? id, onChange: (next) => onPrefs(setStepPrefs(prefs, step.classId, next)), ...(remove ? { remove } : {}) });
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
      <div
        className="gy-flow-plot" ref={plot} data-pending={chartShown ? undefined : true}
        style={chartShown ? undefined : { paddingTop: pendingH, minHeight: `calc(${pendingH}px + 2rem)` }}
      >
        <div
          className="gy-flow-head"
          onKeyDown={(e) => {
            if (e.key !== 'Escape' || menu || !(hovered ?? kept)) return;
            const id = hovered ?? kept!;
            e.stopPropagation();
            setKept(null); setHovered(null);
            restoring.current = true;
            icons.current.get(id)?.focus();
            restoring.current = false;
          }}
        >
          {steps.map((step, i) => {
            const cls = model.classes.find((c) => c.id === step.classId);
            if (!cls) return null;
            const id = step.classId;
            const open = shownId === id;
            const button = (
              <button type="button" className="gy-row-btn" aria-label={`${step.title} step`} aria-haspopup="menu" aria-expanded={menu?.kind === 'step' && menu.index === i} onClick={openStep(i)}>
                <MoreHorizontal size={16} aria-hidden="true" />
              </button>
            );
            return (
              <Fragment key={id}>
                <button
                  type="button" className="gy-flow-step" style={{ left: iconLeft(i), top: headTop(i) }} ref={(el) => { if (el) icons.current.set(id, el); else icons.current.delete(id); }}
                  aria-label={cls.title} aria-pressed={kept === id} aria-haspopup="dialog" aria-expanded={open}
                  onPointerEnter={() => enter(id)} onPointerLeave={leave} onFocus={() => enter(id, true)} onBlur={leave}
                  onClick={() => toggleKept(id)}
                >
                  <span className="gy-flow-tile"><MartIcon icon={marts?.get(id)?.icon} size={20} aria-hidden="true" /></span>
                </button>
                <div
                  className="gy-flow-label" data-step={step.title} data-side={facesLeft(i) ? 'left' : 'right'} title={`${step.title}\n${step.metricLabel}`}
                  style={{ top: headTop(i), maxWidth: labelMax(i), ...(facesLeft(i) ? { right: Math.max(0, (width ?? 0) - iconLeft(i)) + 0.625 * r } : { left: iconLeft(i) + ICON_BOX + 0.625 * r }) }}
                  data-hidden={open && metricFocus !== id ? true : undefined}
                  onPointerEnter={() => enter(id)} onPointerLeave={leave}
                >
                  <span className="gy-card-title" aria-hidden="true">{step.title}</span>
                  <button
                    type="button" className="gy-card-metric gy-flow-metric" aria-label={`${step.title}: ${step.metricLabel}, show card`} aria-pressed={kept === id}
                    onFocus={() => setMetricFocus(id)} onBlur={() => setMetricFocus((f) => (f === id ? null : f))} onClick={() => toggleKept(id)}
                  >{step.metricLabel}</button>
                </div>
                {open && (
                  <div
                    className="gy-flow-pop" ref={pop} data-flip={facesLeft(i) ? true : undefined}
                    style={place?.id === id ? { left: place.left, top: headTop(i) + place.top } : { left: iconLeft(i), top: headTop(i) }}
                    onPointerEnter={() => enter(id)} onPointerLeave={leave} onFocus={() => clearTimeout(timer.current)} onBlur={leave}
                    onClick={(e) => { if ((e.target as Element).closest('.gy-card-metric')) toggleKept(id); }}
                  >
                    {card(cls, button, pickFor(step))}
                  </div>
                )}
              </Fragment>
            );
          })}
        </div>
        {loading && <LoadingBar progress={progress} />}
        {error && (
          <div role="alert" className="gy-flow-error">
            <p>Couldn't load the flow: {error}</p>
            <button type="button" className="gy-btn" onClick={retry}>Retry</button>
          </div>
        )}
        {chartShown && (
          <FlowChart
            data={drawn.data} steps={drawn.steps} xs={xs} width={width} collapsed={collapsed} onLayout={setBlocks}
            {...(data ? { onNode: (step: number, key: string, anchor: Element) => setMenu({ kind: 'node', index: step, key, anchor }), canOpen: (step: number, key: string) => nodeItems(step, key).length > 0 } : {})}
          />
        )}
      </div>
      {((!error && data && (note || data.capped)) || tree.dropped.length > 0) && (
        <div className="gy-flow-notes">
          {tree.dropped.length > 0 && <p className="gy-muted">Not shown any more: {tree.dropped.join(', ')}</p>}
          {!error && data && note && <p className="gy-muted">{note}</p>}
          {!error && data?.capped && <p className="gy-muted">Showing the largest 5,000 combinations; smaller flows are left out.</p>}
        </div>
      )}
      {menuView}
    </div>
  );
}
