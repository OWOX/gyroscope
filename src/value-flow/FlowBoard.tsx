import { Fragment, useEffect, useLayoutEffect, useRef, useState, type DragEvent, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { uniqueCountMetric } from '../model/derive';
import { primaryKeyPaths } from '../model/graph';
import type { Graph } from '../model/graph-load';
import { useBelow } from '../ui/anchor';
import { MartIcon } from '../ui/MartIcon';
import type { FlowWarning } from './rules';
import { entityCandidates } from './rules';
import { newId } from './store';
import { boardLayout, branchOf, causesOf, depths, leadsTo, moveLinkEnd, moveLinkStart, reorder, setLeadsTo, unplaced } from './tree';
import type { FlowClass, FlowMetric, FlowSettings } from './types';

interface Props {
  flow: FlowSettings;
  target: string | null;
  /** The Company level critical class, where every flow ends; null when no class holds the target metric. */
  criticalId: string | null;
  graph: Graph;
  warnings: FlowWarning[];
  readOnly: boolean;
  selectedId: string | null;
  martIcons: Record<string, string | null>;
  onSelect: (id: string) => void;
  onChange: (flow: FlowSettings) => void;
  /** Shown in the toolbar above the canvas. */
  children?: ReactNode;
}

/** `s*` is where the arrow starts and where its beginning handle sits, `tip*` where the arrowhead lands, and `e*` its end handle, which sits on the arrowhead `END_BACK` before the tip. */
interface Geo { id: string; from: string; to: string; name: string; d: string; mx: number; my: number; sx: number; sy: number; ex: number; ey: number; tipX: number; tipY: number }
/** The last segment of the arrows into one class: from the point they meet to the class's left edge. */
interface Stub { to: string; d: string; from: string[] }
/** Where a dragged card is over another: its upper or lower third reorders siblings, the middle leads to it. */
type Zone = 'before' | 'after' | 'into';

/** How far left of a card the arrows into it meet. */
const MEET = 16;

/** How far the centre of an arrow's end handle sits before its tip, so it covers the arrowhead and not the card. */
const END_BACK = 5;

/** How long an arrow's handles stay after the pointer leaves the arrows and handles, so it can cross a gap between them. */
const HOVER_LINGER = 200;

/** How close to the canvas's left or right edge a dragged card or arrow end makes it scroll, and how far it scrolls each frame. */
const EDGE = 48;
const STEP = 12;

/** How far the pointer must move from the handle before a grab becomes a drag, so a plain click changes nothing. */
const DRAG_FROM = 4;

/**
 * An arrow end being dragged: which arrow and end, which pointer holds it, where it is on the screen and over which card
 * (`hot`, when a drop there would change something). `dim` is the cards the end cannot go to, worked out once at the grab.
 * `from` is where the grab happened; the drag is `started` once the pointer left it by `DRAG_FROM`.
 */
interface ArrowDrag { linkId: string; end: 'start' | 'end'; pointerId: number; from: [number, number]; started: boolean; x: number; y: number; hot: string | null; dim: string[] }
/** What lies under the pointer: a card, the open canvas, or nothing that takes a drop. */
type Under = { kind: 'card'; id: string } | { kind: 'canvas' } | { kind: 'none' };
/** The flow after dropping the dragged end on class `id`, or the reason it can't. An end can only lead to a class in the tree. */
const dropResult = (flow: FlowSettings, criticalId: string | null, placed: Map<string, number>, d: Pick<ArrowDrag, 'linkId' | 'end'>, id: string) => (d.end === 'end'
  ? (placed.has(id) ? moveLinkEnd(flow, d.linkId, id, criticalId) : 'Not in the tree')
  : moveLinkStart(flow, d.linkId, id, criticalId));
const under = (x: number, y: number): Under => {
  const hit = document.elementFromPoint(x, y);
  // the whole wrapper counts, so the + button and the padding of a card are that card
  const id = hit?.closest('.gy-vf-cardwrap')?.querySelector('[data-class-id]')?.getAttribute('data-class-id');
  if (id) return { kind: 'card', id };
  if (hit?.closest('.gy-vf-addwrap, .gy-vf-picker')) return { kind: 'none' };
  return hit?.closest('.gy-vf-canvas') ? { kind: 'canvas' } : { kind: 'none' };
};

/** A grid row is half a board row, so a card spans two and a class centred between its causes sits on the line between them. */
const HALF_ROW = 'minmax(4.75rem, auto)';

/** The metric's three dots: fact, plan, forecast; hollow when unset. */
function Dots({ m }: { m: FlowMetric }) {
  return (
    <span className="gy-vf-dots">
      <i className="gy-vf-dot" aria-label="Fact set" title="Fact" />
      <i className={`gy-vf-dot${m.plan ? '' : ' gy-vf-no'}`} aria-label={m.plan ? 'Plan set' : 'Plan not set'} title="Plan" />
      <i className={`gy-vf-dot gy-vf-fc${m.forecast ? '' : ' gy-vf-no'}`} aria-label={m.forecast ? 'Forecast set' : 'Forecast not set'} title="Forecast" />
    </span>
  );
}

/** A dashed "+ Add class" card, or the small "+" on a placed card, that opens the Data Marts able to define a class. */
export function AddClass({ flow, graph, onPick, plus, icons }: { flow: FlowSettings; graph: Graph; onPick: (martId: string) => void; plus?: { label: string }; icons?: Record<string, string | null> }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const toggle = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  // after useBelow has fixed the list in place, so taking focus never scrolls the canvas
  useEffect(() => { if (open) search.current?.focus({ preventScroll: true }); else setQuery(''); }, [open]);
  const shut = () => { setOpen(false); toggle.current?.focus(); };
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open]);
  // fixed, so the canvas's scroll box never clips the list
  const style = useBelow(box, open);
  const all = open ? entityCandidates(graph, flow) : [];
  const term = query.trim().toLowerCase();
  const candidates = term ? all.filter((n) => n.title.toLowerCase().includes(term)) : all;
  const pick = (id: string) => { shut(); onPick(id); };
  // from the search field, the arrow keys step into the list and Enter takes the first match
  const searchKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); box.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus(); }
    else if (e.key === 'Enter' && candidates[0]) { e.preventDefault(); pick(candidates[0].id); }
  };
  const itemKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const to = e.key === 'ArrowDown' ? e.currentTarget.nextElementSibling : e.currentTarget.previousElementSibling;
    (to instanceof HTMLButtonElement ? to : box.current?.querySelector<HTMLElement>('.gy-vf-search'))?.focus();
  };
  return (
    <div className={plus ? 'gy-vf-addwrap gy-vf-plus' : 'gy-vf-addwrap'} ref={box} onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); shut(); } }}>
      {plus
        ? <button ref={toggle} type="button" className="gy-vf-plusbtn" aria-label={plus.label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>+</button>
        : <button ref={toggle} type="button" className="gy-vf-add" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>+ Add class</button>}
      {open && (
        <div className="gy-menu gy-vf-picker" style={style}>
          {all.length > 0 && <input ref={search} className="gy-input gy-vf-search" type="search" aria-label="Search Data Marts" placeholder="Search Data Marts" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={searchKey} />}
          {all.length === 0 && <div className="gy-vf-empty">No Data Marts left with a primary key</div>}
          {all.length > 0 && candidates.length === 0 && <div className="gy-vf-empty" role="status">No Data Marts match</div>}
          <div role="menu" aria-label="Pick a Data Mart">
            {candidates.map((n) => (
              <button key={n.id} type="button" role="menuitem" className="gy-menu-item" onClick={() => pick(n.id)} onKeyDown={itemKey}>
                <MartIcon icon={icons?.[n.id] ?? null} size={14} aria-hidden="true" />{n.title}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** The class a Data Mart defines, named after it, with its unique count as the first metric. A composite key counts distinct combinations of all its fields. */
export function newClass(flow: FlowSettings, graph: Graph, martId: string): FlowClass | null {
  const node = graph.nodes.find((n) => n.id === martId);
  if (!node) return null;
  // OWOX's Unique Count counts every key field, so the metric keeps the id built from the first one; without OWOX's list only a single key can stand in for it
  const paths = primaryKeyPaths(node.detail.fields);
  const key = node.blendable.mainUniqueCountKeyFields[0] ?? (paths.length === 1 ? paths[0] : undefined);
  const uc = key === undefined ? null : uniqueCountMetric(node.detail, { ...node.blendable, mainUniqueCountKeyFields: [key] });
  const order = Math.max(-1, ...flow.classes.filter((c) => !flow.links.some((l) => l.from.classId === c.id)).map((c) => c.order)) + 1;
  const metrics: FlowMetric[] = uc ? [{ id: uc.id, name: uc.alias, fact: { martId, measure: uc.measure, dateField: uc.dateField, kind: 'flow', alias: uc.alias }, plan: null, forecast: null, format: 'number', currency: null, onCard: true, recommended: false }] : [];
  return { id: newId('c_'), name: node.title, entityMartId: martId, order, metrics, dimensions: [] };
}

export function FlowBoard({ flow, target, criticalId, graph, warnings, readOnly, selectedId, martIcons, onSelect, onChange, children }: Props) {
  const boardRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const wraps = useRef(new Map<string, HTMLElement>());
  const [geo, setGeo] = useState<{ links: Geo[]; stubs: Stub[] }>({ links: [], stubs: [] });
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<{ id: string; zone: Zone } | null>(null);
  const [canvasOver, setCanvasOver] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [arrow, setArrow] = useState<ArrowDrag | null>(null);
  // the arrow whose handles show; it changes on entering another arrow's own curve, not on the shared stub
  const [hover, setHover] = useState<string | null>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const keepHover = () => clearTimeout(hoverTimer.current);
  const letGo = (e?: { pointerType?: string }) => {
    // a finger has no hover: the pointerleave after its pointerup must not clear it
    if (e && e.pointerType !== 'mouse') return;
 clearTimeout(hoverTimer.current); hoverTimer.current = setTimeout(() => setHover(null), HOVER_LINGER); };
  useEffect(() => () => clearTimeout(hoverTimer.current), []);
  // a touch hover lasts until the next pointerdown that lands outside the arrows and their handles
  useEffect(() => {
    if (hover === null) return;
    const away = (e: PointerEvent) => { if (!(e.target as Element | null)?.closest?.('.gy-vf-hit, .gy-vf-handle')) { clearTimeout(hoverTimer.current); setHover(null); } };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [hover]);
  const arrowRef = useRef<ArrowDrag | null>(null);
  const layout = boardLayout(flow, criticalId);
  const depth = depths(flow, criticalId);
  const loose = unplaced(flow, criticalId);
  const classIds = new Set(flow.classes.map((c) => c.id));
  // a free card is a class with no outgoing link; the classes that lead to it ride along in its count
  const trayCards = loose.filter((c) => { const to = leadsTo(flow, c.id)?.to.classId; return to === undefined || !classIds.has(to); });
  const dragging = !readOnly && dragId !== null;
  const dimmed = dragId !== null && !readOnly ? branchOf(flow, dragId, criticalId) : null;

  // arrow geometry from the measured card boxes: each arrow curves from a card's right edge to a point MEET px left of the class it leads to, and one arrowhead runs on from there
  useLayoutEffect(() => {
    const measure = () => {
      const board = boardRef.current;
      if (!board) return;
      const box = board.getBoundingClientRect();
      const links: Geo[] = [];
      const stubs = new Map<string, Stub>();
      for (const l of flow.links) {
        if (l.from.classId === criticalId || leadsTo(flow, l.from.classId)?.id !== l.id) continue;
        const fa = wraps.current.get(l.from.classId); const ta = wraps.current.get(l.to.classId);
        if (!fa || !ta) continue;
        const A = fa.getBoundingClientRect(); const B = ta.getBoundingClientRect();
        const x1 = A.right - box.left; const y1 = A.top + A.height / 2 - box.top;
        const edge = B.left - box.left - 2; const y2 = B.top + B.height / 2 - box.top; const meet = B.left - box.left - MEET;
        const mx = (x1 + meet) / 2;
        links.push({
          id: l.id, from: l.from.classId, to: l.to.classId, name: l.name, d: `M${x1} ${y1}C${mx} ${y1} ${mx} ${y2} ${meet} ${y2}`, mx, my: (y1 + y2) / 2,
          sx: x1, sy: y1, ex: edge - END_BACK, ey: y2, tipX: edge, tipY: y2,
        });
        const stub = stubs.get(l.to.classId);
        if (stub) stub.from.push(l.from.classId);
        else stubs.set(l.to.classId, { to: l.to.classId, d: `M${meet} ${y2}L${edge} ${y2}`, from: [l.from.classId] });
      }
      const next = { links, stubs: [...stubs.values()] };
      setGeo((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    if (boardRef.current) ro.observe(boardRef.current);
    wraps.current.forEach((el) => ro.observe(el));
    return () => ro.disconnect();
  });

  const warnOf = (id: string) => warnings.filter((w) => w.classId === id);
  const idOf = (c: FlowClass) => {
    const node = graph.nodes.find((n) => n.id === c.entityMartId);
    if (!node) return null;
    // OWOX's list when it has one; without it a single key shows as it always did, and a composite key that lost a part names nothing
    const own = primaryKeyPaths(node.detail.fields);
    const k = node.blendable.mainUniqueCountKeyFields.length > 0 ? node.blendable.mainUniqueCountKeyFields : own.length === 1 ? own : [];
    return { title: node.title, id: k.length > 0 ? `ID ${k.join(' + ')}` : 'no primary key' };
  };
  const apply = (result: FlowSettings | string) => {
    if (typeof result === 'string') { setProblem(result); return; }
    setProblem(null);
    if (result !== flow) onChange(result);
  };
  // an arrow end dragged by the pointer; the listeners read the latest board through this ref
  const live = useRef({ flow, criticalId, depth, apply, readOnly, track: (_x: number, _y: number) => {}, afterScroll: () => {} });
  // the pointer, as a drag sees it: where it is and which card a drop would land on
  const track = (x: number, y: number) => {
    const d = arrowRef.current;
    if (!d) return;
    const at = under(x, y);
    const { flow: f, criticalId: crit, depth: dp } = live.current;
    const hot = at.kind === 'card' && !d.dim.includes(at.id) && dropResult(f, crit, dp, d, at.id) !== f ? at.id : null;
    const next = { ...d, started: true, x, y, hot };
    arrowRef.current = next;
    setArrow(next);
  };
  // the canvas scrolls toward an edge while a drag is held within EDGE px of it, until it leaves the zone, the drag ends or the scroll runs out
  const edgeX = useRef<number | null>(null);
  const frameId = useRef(0);
  const dirOf = () => {
    const c = canvasRef.current; const x = edgeX.current;
    if (!c || x === null) return 0;
    const r = c.getBoundingClientRect();
    return x < r.left + EDGE ? -1 : x > r.right - EDGE ? 1 : 0;
  };
  const tick = () => {
    frameId.current = 0;
    const c = canvasRef.current; const dir = dirOf();
    if (!c || !dir) return;
    const before = c.scrollLeft;
    c.scrollLeft = before + dir * STEP;
    if (c.scrollLeft === before) return;
    // the cards moved under a still pointer
    live.current.afterScroll();
    frameId.current = window.requestAnimationFrame(tick);
  };
  const edge = (x: number | null) => {
    edgeX.current = x;
    if (x === null) { if (frameId.current) { window.cancelAnimationFrame(frameId.current); frameId.current = 0; } return; }
    if (!frameId.current && dirOf()) frameId.current = window.requestAnimationFrame(tick);
  };
  useEffect(() => () => edge(null), []); // eslint-disable-line react-hooks/exhaustive-deps
  live.current = { flow, criticalId, depth, apply, readOnly, track, afterScroll: () => { const d = arrowRef.current; if (d?.started) track(d.x, d.y); } };
  const endArrow = () => { arrowRef.current = null; setArrow(null); edge(null); };
  const grab = (linkId: string, end: 'start' | 'end') => (e: ReactPointerEvent<SVGElement>) => {
    if (readOnly || e.button !== 0) return;
    e.preventDefault();
    // the handle keeps the pointer, so the page under it never sees the drag
    try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch { /* a pointer that is already gone */ }
    setProblem(null);
    const dim = flow.classes.filter((c) => typeof dropResult(flow, criticalId, depth, { linkId, end }, c.id) === 'string').map((c) => c.id);
    const d: ArrowDrag = { linkId, end, pointerId: e.pointerId, from: [e.clientX, e.clientY], started: false, x: e.clientX, y: e.clientY, hot: null, dim };
    arrowRef.current = d;
    setArrow(d);
  };
  const holding = arrow !== null;
  useEffect(() => {
    if (!holding) return;
    const move = (e: PointerEvent) => {
      const d = arrowRef.current;
      if (!d || e.pointerId !== d.pointerId) return;
      // the button was let go somewhere the page never heard of
      if (e.buttons === 0) { endArrow(); return; }
      if (!d.started && Math.hypot(e.clientX - d.from[0], e.clientY - d.from[1]) < DRAG_FROM) return;
      live.current.track(e.clientX, e.clientY);
      edge(e.clientX);
    };
    const drop = (e: PointerEvent) => {
      const d = arrowRef.current;
      if (!d || e.pointerId !== d.pointerId) return;
      endArrow();
      const { flow: f, criticalId: crit, depth: dp, apply: put, readOnly: ro } = live.current;
      const link = f.links.find((l) => l.id === d.linkId);
      if (!d.started || ro || !link) return;
      const at = under(e.clientX, e.clientY);
      if (at.kind === 'none') return;
      if (at.kind === 'canvas') { put(setLeadsTo(f, link.from.classId, null, crit)); return; }
      // an end dropped on a card outside the tree changes nothing
      if (d.end === 'end' && !dp.has(at.id)) return;
      put(dropResult(f, crit, dp, d, at.id));
    };
    const cancel = (e: PointerEvent) => { if (e.pointerId === arrowRef.current?.pointerId) endArrow(); };
    const key = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); endArrow(); } };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', drop);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('blur', endArrow);
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', drop);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('blur', endArrow);
      window.removeEventListener('keydown', key, true);
    };
  }, [holding]);
  useEffect(() => { if (readOnly) endArrow(); }, [readOnly]);
  // once the pointer has left the handle: the cards the end cannot go to are dimmed, the one under the pointer lights up
  const dragged = arrow?.started ? arrow : null;
  const arrowDim = new Set(dragged?.dim);
  const arrowHot = dragged?.hot ?? null;
  const board = boardRef.current?.getBoundingClientRect();
  const moving = dragged ? geo.links.find((g) => g.id === dragged.linkId) : undefined;

  const addClass = (martId: string) => {
    const c = newClass(flow, graph, martId);
    if (c) onChange({ ...flow, classes: [...flow.classes, c] });
  };
  const addCause = (toId: string) => (martId: string) => {
    const c = newClass(flow, graph, martId);
    if (c) apply(setLeadsTo({ ...flow, classes: [...flow.classes, c] }, c.id, toId, criticalId));
  };
  const cardKey = (e: KeyboardEvent, id: string) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(id); } };

  // the class a card leads to, which also names its siblings; the critical class leads nowhere
  const parentOf = (id: string) => (id === criticalId ? null : leadsTo(flow, id)?.to.classId ?? null);
  const zoneOf = (e: DragEvent, targetId: string): Zone => {
    if (dragId === null || dragId === targetId) return 'into';
    const parent = parentOf(targetId);
    if (parent === null || parentOf(dragId) !== parent) return 'into';
    const target = e.currentTarget as HTMLElement;
    const r = (target.querySelector('[data-class-id]') ?? target).getBoundingClientRect();
    if (r.height <= 0) return 'into';
    const f = (e.clientY - r.top) / r.height;
    return f < 1 / 3 ? 'before' : f > 2 / 3 ? 'after' : 'into';
  };
  const endDrag = () => { setDragId(null); setOver(null); setCanvasOver(false); edge(null); };
  const dropOnCard = (e: DragEvent, targetId: string) => {
    e.preventDefault();
    const id = dragId ?? e.dataTransfer?.getData('text/plain') ?? null;
    const zone = zoneOf(e, targetId);
    endDrag();
    if (!id || id === targetId) return;
    if (zone === 'into') { apply(setLeadsTo(flow, id, targetId, criticalId)); return; }
    const siblings = causesOf(flow, parentOf(targetId)!, criticalId);
    const after = siblings.slice(siblings.findIndex((s) => s.id === targetId) + 1).find((s) => s.id !== id);
    apply(reorder(flow, id, zone === 'before' ? targetId : after?.id ?? null, criticalId));
  };
  // a drop that no placed card took lands here and takes the class out of the tree
  const dropOnCanvas = (e: DragEvent) => {
    e.preventDefault();
    const id = dragId ?? e.dataTransfer?.getData('text/plain') ?? null;
    endDrag();
    if (id && id !== criticalId) apply(setLeadsTo(flow, id, null, criticalId));
  };

  // a placed card takes drops on its whole wrapper (the + button and the padding included), so they never fall through to the canvas
  const wrapDrag = (id: string) => readOnly ? {} : {
    onDragOver: (e: DragEvent) => {
      if (dragId === null) return;
      e.preventDefault();
      e.stopPropagation();
      setCanvasOver(false);
      const zone = zoneOf(e, id);
      setOver((o) => (o?.id === id && o.zone === zone ? o : { id, zone }));
    },
    onDragLeave: () => setOver((o) => (o?.id === id ? null : o)),
    onDrop: (e: DragEvent) => { e.stopPropagation(); dropOnCard(e, id); },
  };

  const card = (c: FlowClass, placed: boolean, at?: { col: number; row: number }) => {
    const info = idOf(c);
    const ws = warnOf(c.id);
    const isCritical = c.id === criticalId;
    const canDrag = !readOnly && !isCritical;
    const hot = over?.id === c.id && dragId !== c.id;
    const wouldLoop = dimmed?.has(c.id) ?? false;
    const into = hot && over!.zone === 'into' && !wouldLoop && placed;
    const recDims = c.dimensions.length;
    const branch = placed ? 0 : branchOf(flow, c.id, criticalId).size - 1;
    const props = {
      'aria-label': c.name, 'data-class-id': c.id, 'data-warn': ws.length > 0 || undefined, tabIndex: 0,
      className: `gy-vf-card${placed ? '' : ' gy-vf-small'}${selectedId === c.id ? ' gy-vf-on' : ''}${ws.length > 0 ? ' gy-vf-warn' : ''}${isCritical ? ' gy-vf-critical' : ''}`,
      draggable: canDrag || undefined,
      'data-dim': (wouldLoop && dragId !== null) || arrowDim.has(c.id) || undefined,
      'data-dragging': dragId === c.id || undefined,
      'data-drop': into || arrowHot === c.id || undefined,
      'data-reorder': (hot && placed && over!.zone !== 'into') ? over!.zone : undefined,
      onClick: () => onSelect(c.id), onKeyDown: (e: KeyboardEvent) => cardKey(e, c.id),
      onDragStart: canDrag ? (e: DragEvent) => { e.dataTransfer?.setData('text/plain', c.id); if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'; setProblem(null); setDragId(c.id); } : undefined,
      onDragEnd: canDrag ? endDrag : undefined,
    };
    const body = (
      <>
        {isCritical && <div className="gy-vf-crit">Company level critical class</div>}
        <div className="gy-vf-cn">{c.name}</div>
        {placed && info && <div className="gy-vf-em"><MartIcon icon={martIcons[c.entityMartId]} size={14} aria-hidden="true" /><span>{info.title} · {info.id}</span></div>}
        {placed && c.metrics.filter((m) => m.onCard).map((m) => (
          <div key={m.id} className="gy-vf-m">
            <span className="gy-vf-mn">{target === m.id && <span className="gy-vf-star" title="Target metric">★</span>}{target === m.id ? ' ' : ''}{m.name}</span>
            {m.recommended && <span className="gy-vf-rec" role="img" title="Recommended" aria-label="Recommended">✓</span>}
            <Dots m={m} />
          </div>
        ))}
        {placed && ws.map((w, k) => <div key={k} className="gy-vf-wtxt">{w.text}</div>)}
        {placed && recDims > 0 && <div className="gy-vf-foot">{`${recDims} recommended ${recDims === 1 ? 'dimension' : 'dimensions'}`}</div>}
        {!placed && branch > 0 && <div className="gy-vf-foot">{`+${branch} ${branch === 1 ? 'cause' : 'causes'}`}</div>}
        {into && <div className="gy-vf-leads">{`Leads to ${c.name}`}</div>}
      </>
    );
    if (!placed) return <div key={c.id} className="gy-vf-cardwrap" role="listitem"><div role="button" {...props}>{body}</div></div>;
    return (
      <div
        key={c.id} className="gy-vf-cardwrap" role="none" data-placed
        {...wrapDrag(c.id)}
        style={at ? { gridColumnStart: String(at.col + 1), gridRowStart: String(Math.round(at.row * 2) + 1), gridRowEnd: 'span 2' } : undefined}
        ref={(el) => { if (el) wraps.current.set(c.id, el); else wraps.current.delete(c.id); }}
      >
        <div role="treeitem" aria-level={(depth.get(c.id) ?? 0) + 1} aria-selected={selectedId === c.id} {...props}>{body}</div>
        {!readOnly && <AddClass plus={{ label: `Add a class that leads to ${c.name}` }} flow={flow} graph={graph} icons={martIcons} onPick={addCause(c.id)} />}
      </div>
    );
  };

  const showFree = !readOnly || loose.length > 0;
  const canvasDrag = readOnly ? {} : {
    onDragOver: (e: DragEvent) => { if (dragId === null) return; e.preventDefault(); setCanvasOver(true); },
    onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setCanvasOver(false); },
    onDrop: dropOnCanvas,
  };
  return (
    <div className="gy-vf-board-wrap">
      <div className="gy-vf-bar">{children}</div>
      <p role="status" className="gy-vf-problem">{problem}</p>
      <div className="gy-vf-canvas" ref={canvasRef} data-arrowing={dragged !== null || undefined} onDragOverCapture={(e) => { if (dragId !== null && !readOnly) edge(e.clientX); }} onDragLeaveCapture={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) edge(null); }} {...canvasDrag}>
        {showFree && (
          <section className="gy-vf-loose" aria-label="Not in the tree yet" data-drop={(dragging && canvasOver && !loose.some((c) => c.id === dragId)) || undefined}>
            {trayCards.length > 0 && <div className="gy-vf-looserow" role="list" >{trayCards.map((c) => card(c, false))}</div>}
            {!readOnly && <AddClass flow={flow} graph={graph} icons={martIcons} onPick={addClass} />}
          </section>
        )}
        <div className="gy-vf-tree">
      {criticalId === null ? (
        <div className="gy-vf-slot">Star the target metric to set the Company level critical class</div>
      ) : (
        <div className="gy-vf-cols" ref={boardRef} role="tree" aria-label="Value tree" style={{ gridTemplateColumns: `repeat(${Math.max(layout.cols, 1)}, minmax(200px, 1fr))`, gridAutoRows: HALF_ROW }}>
          <svg className="gy-vf-links" aria-hidden="true" data-dragging={dragged !== null || undefined}>
            <defs>
              <marker id="gy-vf-ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" className="gy-vf-ah" /></marker>
              <marker id="gy-vf-ahs" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" className="gy-vf-ahs" /></marker>
            </defs>
            {geo.stubs.map((st) => {
              const sel = selectedId !== null && (st.to === selectedId || st.from.includes(selectedId));
              // over the stub the hovered arrow into this class stays hovered; with none, the first arrow into it is
              const overStub = () => { keepHover(); setHover((h) => (geo.links.some((g) => g.id === h && g.to === st.to) ? h : geo.links.find((g) => g.to === st.to)?.id ?? null)); };
              return (
                <Fragment key={st.to}>
                  <path data-stub-to={st.to} d={st.d} className={`gy-vf-path${sel ? ' gy-vf-sel' : ''}`} markerEnd={`url(#${sel ? 'gy-vf-ahs' : 'gy-vf-ah'})`} />
                  {!readOnly && <path data-stub-hit-to={st.to} d={st.d} className="gy-vf-hit" onPointerEnter={overStub} onPointerLeave={letGo} onPointerDown={(e) => { if (e.pointerType !== 'mouse') overStub(); }} />}
                </Fragment>
              );
            })}
            {/* the hovered arrow paints last, so its handles take the pointer over its siblings' */}
            {[...geo.links].sort((a, b) => Number(a.id === hover) - Number(b.id === hover)).map((g) => {
              const sel = selectedId !== null && (g.from === selectedId || g.to === selectedId);
              const w = g.name.length * 6.2 + 14;
              return (
                <g key={g.id} data-link-id={g.id} data-from={g.from} data-to={g.to} data-selected={sel || undefined} data-moving={dragged?.linkId === g.id || undefined} data-hover={(!readOnly && hover === g.id) || undefined}>
                  <path d={g.d} className={`gy-vf-path${sel ? ' gy-vf-sel' : ''}`} />
                  {!readOnly && <path d={g.d} className="gy-vf-hit" onPointerEnter={() => { keepHover(); setHover(g.id); }} onPointerLeave={letGo} onPointerDown={(e) => { if (e.pointerType !== 'mouse') setHover(g.id); }} />}
                  {g.name && <rect x={g.mx - w / 2} y={g.my - 10} width={w} height={20} rx={10} className="gy-vf-pill" />}
                  {g.name && <text x={g.mx} y={g.my + 4} textAnchor="middle" className="gy-vf-lbl">{g.name}</text>}
                  {!readOnly && <circle data-handle="start" cx={g.sx} cy={g.sy} r={5} className="gy-vf-handle" onPointerEnter={keepHover} onPointerLeave={letGo} onPointerDown={grab(g.id, 'start')} />}
                  {!readOnly && <circle data-handle="end" cx={g.ex} cy={g.ey} r={5} className="gy-vf-handle" onPointerEnter={keepHover} onPointerLeave={letGo} onPointerDown={grab(g.id, 'end')} />}
                </g>
              );
            })}
            {dragged && moving && board && (
              <line className="gy-vf-ghost" x1={dragged.end === 'end' ? moving.sx : moving.tipX} y1={dragged.end === 'end' ? moving.sy : moving.tipY} x2={dragged.x - board.left} y2={dragged.y - board.top} />
            )}
          </svg>
          {layout.cells.map((cell) => { const c = flow.classes.find((x) => x.id === cell.id); return c ? card(c, true, cell) : null; })}
        </div>
      )}
        </div>
      </div>
    </div>
  );
}
