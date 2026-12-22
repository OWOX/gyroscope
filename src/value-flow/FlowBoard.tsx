import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import type { QualitySummary } from '../owox/quality';
import type { Graph } from '../model/graph-load';
import { Plus, X } from 'lucide-react';
import { useBelow } from '../ui/anchor';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { MartIcon } from '../ui/MartIcon';
import { martPage, martQualityPage } from '../owox/paths';
import { Badges, Foot, OpenLink, QualityMark } from './MartCardParts';
import { describeFacts, martFacts } from './martFacts';
import type { FlowWarning } from './rules';
import { entityCandidates } from './rules';
import { mentionedMarts } from './mentions';
import { newClass } from './newClass';
import type { PageLinker } from './pageLink';
import { removalOf } from './removeClass';
import { boardLayout, boardOrder, branchOf, causesOf, depths, leadsTo, moveLinkEnd, moveLinkStart, reorder, setLeadsTo, unplaced } from './tree';
import type { FlowClass, FlowMetric, FlowSettings } from './types';

interface Props {
  flow: FlowSettings;
  target: string | null;
  /** The goal class, where every flow ends; null when there is no goal or no class on its Data Mart. */
  criticalId: string | null;
  /** What the empty canvas says when there is no goal class. */
  emptyText?: string;
  graph: Graph;
  /** Data quality of each Data Mart, once loaded; absent or null shows the unknown shield. */
  quality?: Map<string, QualitySummary> | null;
  /** With both, a card links to its Data Mart's page in OWOX, in a new tab, and its quality shield leads to the quality page. */
  projectId?: string;
  pageLink?: PageLinker;
  warnings: FlowWarning[];
  readOnly: boolean;
  selectedId: string | null;
  martIcons: Record<string, string | null>;
  onSelect: (id: string) => void;
  onChange: (flow: FlowSettings) => void;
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
  const card = hit?.closest('.gy-vf-cardwrap')?.querySelector('[data-class-id]');
  // a suggested card is no class yet, so an arrow end can't land on it
  if (card?.hasAttribute('data-suggested')) return { kind: 'none' };
  const id = card?.getAttribute('data-class-id');
  if (id) return { kind: 'card', id };
  if (hit?.closest('.gy-vf-addwrap, .gy-vf-picker')) return { kind: 'none' };
  return hit?.closest('.gy-vf-canvas') ? { kind: 'canvas' } : { kind: 'none' };
};

/** The id prefix of a suggested card, which has no class yet. */
const SUGGEST = 'suggest:';

/** A grid row is half a board row, so a card spans two and a class centred between its causes sits on the line between them. */
const HALF_ROW = 'minmax(4.75rem, auto)';

/** The round × on a card's top right corner; it asks before removing the class. */
function RemoveButton({ name, onClick }: { name: string; onClick: () => void }) {
  return (
    <button type="button" className="gy-vf-x" aria-label={`Remove ${name}`} onClick={(e) => { e.stopPropagation(); onClick(); }} onDragStart={(e) => e.preventDefault()}>
      <X size={12} aria-hidden="true" />
    </button>
  );
}

/** A dashed "+ Add class" card, or the small "+" on a placed card, that opens the Data Marts able to define a class. */
export function AddClass({ flow, graph, onPick, plus, icons, offer = [] }: { flow: FlowSettings; graph: Graph; onPick: (martId: string) => void; plus?: { label: string }; icons?: Record<string, string | null>; offer?: string[] }) {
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
  // every Data Mart that can be a class and has none, suggested ones included, and the ones `offer` names: saved classes that are not in the tree
  const all = open ? (() => { const free = new Set(entityCandidates(graph, flow).map((n) => n.id)); return graph.nodes.filter((n) => free.has(n.id) || offer.includes(n.id)); })() : [];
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
        ? <button ref={toggle} type="button" className="gy-vf-plusbtn" aria-label={plus.label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}><Plus size={14} aria-hidden="true" /></button>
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
                {offer.includes(n.id) && <span className="gy-vf-hint-row">In the row below</span>}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function FlowBoard({ flow, target, criticalId, emptyText = 'Set the critical number in Setup. Its Data Mart is the goal of the funnel.', graph, quality, projectId, pageLink, warnings, readOnly, selectedId, martIcons, onSelect, onChange }: Props) {
  const boardRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const wraps = useRef(new Map<string, HTMLElement>());
  const [geo, setGeo] = useState<{ links: Geo[]; stubs: Stub[] }>({ links: [], stubs: [] });
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<{ id: string; zone: Zone } | null>(null);
  const [rowOver, setRowOver] = useState(false);
  // the class a Remove button asked about; the removal is worked out from the flow as it is when confirmed
  const [askId, setAskId] = useState<string | null>(null);
  const focusAfter = useRef<string | 'add' | null>(null);
  const removedId = useRef<string | null>(null);
  const canLink = !!pageLink && !!projectId;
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
  // every saved class that is not in the tree, with the classes that lead to it
  const loose = unplaced(flow, criticalId);
  // Data Marts the descriptions mention that can define a class and have none yet, in the order of the descriptions
  // the search runs over every description, so it reruns only when they change; the filter by what has no class yet is cheap
  const mentioned = useMemo(() => mentionedMarts(graph.inputs, graph.inputs.marts), [graph.inputs]);
  const classMarts = flow.classes.map((c) => c.entityMartId).join('\n');
  const suggested = useMemo(() => {
    const free = new Map(entityCandidates(graph, flow).map((n) => [n.id, n]));
    return mentioned.flatMap((id) => (free.has(id) ? [free.get(id)!] : []));
  }, [mentioned, graph.nodes, classMarts]); // eslint-disable-line react-hooks/exhaustive-deps
  // the + on a card also offers a saved class in the row: a Data Mart with exactly one, none in the tree, and not the goal's
  const goalMart = flow.classes.find((c) => c.id === criticalId)?.entityMartId;
  const offerMarts = loose.map((c) => c.entityMartId).filter((m, _, all) => all.filter((x) => x === m).length === 1 && m !== goalMart && !flow.classes.some((c) => c.entityMartId === m && !loose.includes(c)));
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
  const summaries = useMemo(() => new Map(graph.inputs.marts.map((m) => [m.id, m])), [graph.inputs]);
  const factsOf = (c: FlowClass) => { const node = graph.nodes.find((n) => n.id === c.entityMartId); // null while the summaries are not read: no quality mark; once read, a Data Mart they lack reads Unknown
    return node ? martFacts(node, summaries.get(node.id), quality ? quality.get(node.id) : null) : null; };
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
    const result = at.kind === 'card' ? dropResult(f, crit, dp, d, at.id) : f;
    const hot = at.kind === 'card' && !d.dim.includes(at.id) && typeof result !== 'string' && result !== f ? at.id : null;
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
    const dim = [...flow.classes.filter((c) => typeof dropResult(flow, criticalId, depth, { linkId, end }, c.id) === 'string').map((c) => c.id), ...suggested.map((n) => SUGGEST + n.id)];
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
    return c;
  };
  const addCause = (toId: string) => (martId: string) => {
    // a Data Mart that already has a saved class in the row leads to the card as that class; no second class for it
    const saved = loose.find((x) => x.entityMartId === martId);
    if (saved) { apply(setLeadsTo(flow, saved.id, toId, criticalId)); return; }
    const c = newClass(flow, graph, martId);
    if (c) apply(setLeadsTo({ ...flow, classes: [...flow.classes, c] }, c.id, toId, criticalId));
  };
  // a suggested card makes its Data Mart a class that is not in the tree yet, and opens it
  const adopt = (martId: string) => { const c = addClass(martId); if (c) onSelect(c.id); };
  // a pointer that went down on the open link or a mark is not the start of a drag of the card
  const fromControl = useRef(false);
  const cardKey = (e: KeyboardEvent, id: string) => { if (e.target !== e.currentTarget) return; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(id); } };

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
  const endDrag = () => { setDragId(null); setOver(null); setRowOver(false); edge(null); };
  const dropOnCard = (e: DragEvent, targetId: string) => {
    e.preventDefault();
    const id = dragId ?? e.dataTransfer?.getData('text/plain') ?? null;
    const zone = zoneOf(e, targetId);
    endDrag();
    if (!id || id === targetId) return;
    // a suggested Data Mart becomes a class at the moment it is dropped on the class it leads to
    if (id.startsWith(SUGGEST)) {
      const c = newClass(flow, graph, id.slice(SUGGEST.length));
      if (c) apply(setLeadsTo({ ...flow, classes: [...flow.classes, c] }, c.id, targetId, criticalId));
      return;
    }
    if (zone === 'into') { apply(setLeadsTo(flow, id, targetId, criticalId)); return; }
    const siblings = causesOf(flow, parentOf(targetId)!, criticalId);
    const after = siblings.slice(siblings.findIndex((s) => s.id === targetId) + 1).find((s) => s.id !== id);
    apply(reorder(flow, id, zone === 'before' ? targetId : after?.id ?? null, criticalId));
  };
  // a card of the tree dropped on the row below takes it out of the tree, and the classes that lead to it with it
  const dropOnRow = (e: DragEvent) => {
    e.preventDefault();
    const id = dragId ?? e.dataTransfer?.getData('text/plain') ?? null;
    endDrag();
    if (id && id !== criticalId && flow.classes.some((c) => c.id === id)) apply(setLeadsTo(flow, id, null, criticalId));
  };
  const outDrag = readOnly ? {} : {
    onDragOver: (e: DragEvent) => { if (dragId === null || !depth.has(dragId)) return; e.preventDefault(); setRowOver(true); },
    onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setRowOver(false); },
    onDrop: dropOnRow,
  };

  // a placed card takes drops on its whole wrapper (the + button and the padding included), so they never fall through to the canvas
  const wrapDrag = (id: string) => readOnly ? {} : {
    onDragOver: (e: DragEvent) => {
      if (dragId === null) return;
      e.preventDefault();
      e.stopPropagation();
      const zone = zoneOf(e, id);
      setOver((o) => (o?.id === id && o.zone === zone ? o : { id, zone }));
    },
    onDragLeave: () => setOver((o) => (o?.id === id ? null : o)),
    onDrop: (e: DragEvent) => { e.stopPropagation(); dropOnCard(e, id); },
  };

  const askRemove = (c: FlowClass) => setAskId(c.id);
  const asked = askId === null ? undefined : flow.classes.find((c) => c.id === askId);
  const removal = asked && removalOf(flow, asked, criticalId);
  // Remove goes on to the next card in board order, the row's cards after the tree's, or to the row's + Add class when none is left
  const confirmRemove = () => {
    if (!asked || !removal) return;
    const order = [...boardOrder(flow, criticalId), ...loose.map((c) => c.id)];
    focusAfter.current = order[order.indexOf(asked.id) + 1] ?? 'add';
    removedId.current = asked.id;
    setAskId(null);
    onChange(removal.flow);
  };
  useEffect(() => {
    // a dialog for a class that is gone has nothing left to ask
    if (askId !== null && !flow.classes.some((c) => c.id === askId)) setAskId(null);
    const to = focusAfter.current;
    if (to === null) return;
    focusAfter.current = null;
    // the removal was refused and the class is still here: no focus moves
    if (removedId.current !== null && flow.classes.some((c) => c.id === removedId.current)) return;
    const el = to === 'add' ? null : document.querySelector<HTMLElement>(`[data-class-id="${to}"]`);
    (el ?? document.querySelector<HTMLElement>('.gy-vf-row .gy-vf-add'))?.focus();
  }, [flow]);

  const card = (c: FlowClass, placed: boolean, at?: { col: number; row: number }, suggest = false) => {
    const info = factsOf(c);
    const ws = warnOf(c.id);
    const isCritical = c.id === criticalId;
    const canDrag = !readOnly && !isCritical;
    const martId = c.entityMartId;
    // a saved card can be removed from the card itself; the goal, a suggestion and a member's card cannot
    const removable = !readOnly && !suggest && !isCritical;
    const hot = over?.id === c.id && dragId !== c.id;
    const wouldLoop = dimmed?.has(c.id) ?? false;
    const into = hot && over!.zone === 'into' && !wouldLoop && placed;
    const props = {
      'aria-label': suggest ? `${c.name}, suggested` : c.name, 'data-class-id': c.id, 'data-warn': ws.length > 0 || undefined, 'data-suggested': suggest || undefined, tabIndex: suggest && readOnly ? undefined : 0,
      'aria-describedby': info ? `gy-vf-d-${c.id}` : undefined,
      // a grab that starts on a real link (not on the contexts strip or an info mark) is the link's, so it must not drag the card
      onPointerDown: (e: ReactPointerEvent) => { fromControl.current = !!(e.target as Element).closest('.gy-vf-tool, a[data-mark]'); },
      onPointerUp: () => { fromControl.current = false; },
      // only a placed card in the first canvas row has the canvas edge above it; row and suggested cards open their bubbles above
      className: `gy-vf-card${placed && at?.row === 0 ? ' gy-vf-top' : ''}${selectedId === c.id ? ' gy-vf-on' : ''}${ws.length > 0 ? ' gy-vf-warn' : ''}${suggest ? ' gy-vf-suggest' : ''}`,
      draggable: canDrag || undefined,
      'data-dim': (wouldLoop && dragId !== null) || arrowDim.has(c.id) || undefined,
      'data-dragging': dragId === c.id || undefined,
      'data-drop': into || arrowHot === c.id || undefined,
      'data-reorder': (hot && placed && over!.zone !== 'into') ? over!.zone : undefined,
      onClick: suggest ? (readOnly ? undefined : () => adopt(martId)) : () => onSelect(c.id),
      onKeyDown: suggest ? (readOnly ? undefined : (e: KeyboardEvent) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); adopt(martId); } }) : (e: KeyboardEvent) => cardKey(e, c.id),
      onDragStart: canDrag ? (e: DragEvent) => { if (fromControl.current) { fromControl.current = false; e.preventDefault(); return; } e.dataTransfer?.setData('text/plain', c.id); if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'; setProblem(null); setDragId(c.id); } : undefined,
      onDragEnd: canDrag ? () => { fromControl.current = false; endDrag(); } : undefined,
    };
    const body = (
      <>
        <div className="gy-vf-head">
          <MartIcon icon={martIcons[c.entityMartId]} size={16} aria-hidden="true" />
          <span className="gy-vf-title">{c.name}</span>
          {placed && canLink && info && <OpenLink link={pageLink!(martPage(projectId!, martId))} />}
        </div>
        {info && <Badges facts={info} />}
        {ws.map((w, k) => <div key={k} className="gy-vf-wtxt">{w.text}</div>)}
        {into && <div className="gy-vf-leads">{`Leads to ${c.name}`}</div>}
        {info && <Foot facts={info} qualityLink={canLink ? pageLink!(martQualityPage(projectId!, martId)) : undefined} slot={!placed && canLink} />}
        {info && <span id={`gy-vf-d-${c.id}`} className="gy-sr">{describeFacts(info, canLink)}</span>}
      </>
    );
    // a card that is a button holds no link: the open link and the quality link sit beside it, over the places they have in the card
    if (!placed) {
      return (
        <div key={c.id} className="gy-vf-cardwrap" role="listitem">
          <div role={suggest && readOnly ? 'group' : 'button'} {...props}>{body}</div>
          {canLink && info && <OpenLink beside link={pageLink!(martPage(projectId!, martId))} />}
          {info && canLink && <QualityMark beside facts={info} link={pageLink!(martQualityPage(projectId!, martId))} />}
          {removable && <RemoveButton name={c.name} onClick={() => askRemove(c)} />}
        </div>
      );
    }
    return (
      <div
        key={c.id} className="gy-vf-cardwrap" role="none" data-placed
        {...wrapDrag(c.id)}
        style={at ? { gridColumnStart: String(at.col + 1), gridRowStart: String(Math.round(at.row * 2) + 1), gridRowEnd: 'span 2' } : undefined}
        ref={(el) => { if (el) wraps.current.set(c.id, el); else wraps.current.delete(c.id); }}
      >
        <div role="treeitem" aria-level={(depth.get(c.id) ?? 0) + 1} aria-selected={selectedId === c.id} {...props}>{body}</div>
        {removable && <RemoveButton name={c.name} onClick={() => askRemove(c)} />}
        {!readOnly && <AddClass plus={{ label: `Add a class that leads to ${c.name}` }} flow={flow} graph={graph} icons={martIcons} offer={offerMarts} onPick={addCause(c.id)} />}
      </div>
    );
  };

  const showRow = !readOnly || loose.length > 0 || suggested.length > 0;
  return (
    <div className="gy-vf-board-wrap">
      <p role="status" className="gy-vf-problem">{problem}</p>
      <div className="gy-vf-canvas" ref={canvasRef} data-arrowing={dragged !== null || undefined} onDragOverCapture={(e) => { if (dragId !== null && !readOnly) edge(e.clientX); }} onDragLeaveCapture={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) edge(null); }}>
        <div className="gy-vf-tree">
      {criticalId === null ? (
        <div className="gy-vf-slot">{emptyText}</div>
      ) : (
        <div className="gy-vf-cols" ref={boardRef} role="tree" aria-label="Value tree" style={{ gridTemplateColumns: `repeat(${Math.max(layout.cols, 1)}, 15rem)`, gridAutoRows: HALF_ROW }}>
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
      {showRow && (
        <section className="gy-vf-row" aria-label="Not in the funnel" data-drop={(dragging && rowOver) || undefined} {...outDrag}>
          <h3 className="gy-vf-rowh">Mentioned in contexts and the project description</h3>
          <div className="gy-vf-rowcards">
            {loose.length + suggested.length > 0 && (
              <div className="gy-vf-rowlist" role="list">
                {loose.map((c) => card(c, false))}
                {suggested.map((n) => card({ id: SUGGEST + n.id, name: n.title, entityMartId: n.id, order: 0, metrics: [], dimensions: [] }, false, undefined, true))}
              </div>
            )}
            {!readOnly && <div className="gy-vf-cardwrap"><AddClass flow={flow} graph={graph} icons={martIcons} onPick={(id) => { addClass(id); }} /></div>}
          </div>
        </section>
      )}
      {removal && <ConfirmDialog title={removal.title} description={removal.text} cancelLabel="Cancel" confirmLabel={removal.confirm} onCancel={() => setAskId(null)} onConfirm={confirmRemove} />}
    </div>
  );
}
