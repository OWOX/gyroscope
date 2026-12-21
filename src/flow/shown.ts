import type { Model, ProjectSettingsV5 } from '../types';
import type { Blendable, MartDetail } from '../owox/sources';
import { criticalClass } from '../value-flow/rules';
import { boardOrder, causesOf, defaultPath, depths, leadsTo } from '../value-flow/tree';
import type { FlowClass, FlowSettings } from '../value-flow/types';
import { joinOf } from './join';
import { defaultMetric } from './steps';
import { FLOW_MAX, FLOW_MIN } from './types';

/** What the shown classes are checked against. Every id in and out of this file is an entity Data Mart id, the model's class id. */
export interface ShownCtx {
  flow: FlowSettings;
  goal: ProjectSettingsV5['goal'];
  model: Model;
  visibleIds: ReadonlySet<string> | null;
  details: ReadonlyMap<string, MartDetail> | undefined;
  blendables: ReadonlyMap<string, Blendable> | undefined;
}
export interface Arranged { ids: string[]; parent: (number | null)[]; col: number[] }

/** A pair of shown classes with no relationship: `a` is the one farther from the critical class, `b` its nearest shown class. */
interface Gap { a: FlowClass; b: FlowClass }

/** The tree read once: the critical class, each class's depth and board position, and the lookups by Data Mart. */
function treeOf(ctx: ShownCtx) {
  const critical = criticalClass(ctx.flow, ctx.goal);
  const criticalId = critical?.id ?? null;
  const depth = depths(ctx.flow, criticalId);
  const board = boardOrder(ctx.flow, criticalId);
  const at = new Map(board.map((id, i) => [id, i]));
  const byMart = new Map(ctx.flow.classes.map((c) => [c.entityMartId, c]));
  const byId = new Map(ctx.flow.classes.map((c) => [c.id, c]));
  return { critical, criticalId, depth, board, at, byMart, byId };
}
type Tree = ReturnType<typeof treeOf>;

/** Why a class can't be a step, or null. Checks run in a fixed order. */
function stepProblem(cls: FlowClass, ctx: ShownCtx, t: Tree): string | null {
  const mart = cls.entityMartId;
  if (!t.depth.has(cls.id)) return `${cls.name} isn't in the tree`;
  if (!ctx.model.classes.some((c) => c.id === mart)) return `${cls.name} isn't on the canvas`;
  if ((ctx.visibleIds && !ctx.visibleIds.has(mart)) || (ctx.details && !ctx.details.has(mart))) return `You don't have access to ${cls.name}`;
  if (ctx.details && defaultMetric(mart, ctx.model, ctx.details.get(mart), cls) === null) return `${cls.name} has no metric a funnel can add up`;
  return null;
}

/** The first class on `cls`'s way to the critical class that is in `shown`. */
function nearestShown(cls: FlowClass, shown: ReadonlySet<string>, ctx: ShownCtx, t: Tree): FlowClass | null {
  const seen = new Set<string>([cls.id]);
  let next = cls.id === t.criticalId ? null : leadsTo(ctx.flow, cls.id);
  while (next) {
    const to = t.byId.get(next.to.classId);
    if (!to || seen.has(to.id)) return null;
    if (shown.has(to.id)) return to;
    seen.add(to.id);
    next = to.id === t.criticalId ? null : leadsTo(ctx.flow, to.id);
  }
  return null;
}

/** The first shown class, in board order, that can't join its nearest shown class. Nothing fails while the relationships are unread. */
function firstGap(shownMarts: readonly string[], ctx: ShownCtx, t: Tree): Gap | null {
  if (!ctx.blendables) return null;
  const classes = shownMarts.flatMap((m) => { const c = t.byMart.get(m); return c && t.depth.has(c.id) ? [c] : []; });
  const set = new Set(classes.map((c) => c.id));
  if (t.criticalId) set.add(t.criticalId);
  for (const c of [...classes].sort((x, y) => t.at.get(x.id)! - t.at.get(y.id)!)) {
    if (c.id === t.criticalId) continue;
    const b = nearestShown(c, set, ctx, t);
    if (b && !joinOf(c.entityMartId, b.entityMartId, ctx.blendables)) return { a: c, b };
  }
  return null;
}

/** The classes strictly between `a` and `b` on the tree path, from `a` toward `b`. */
function between(a: FlowClass, b: FlowClass, ctx: ShownCtx, t: Tree): FlowClass[] {
  const out: FlowClass[] = [];
  const seen = new Set<string>([a.id]);
  let next = leadsTo(ctx.flow, a.id);
  while (next && next.to.classId !== b.id) {
    const c = t.byId.get(next.to.classId);
    if (!c || seen.has(c.id)) break;
    seen.add(c.id);
    out.push(c);
    next = leadsTo(ctx.flow, c.id);
  }
  return out;
}

const noRelationship = (g: Gap) => `${g.a.name} and ${g.b.name} have no relationship`;

/** The shown classes sorted by column (the count of shown classes on the way to the critical class, critical rightmost), then board order. */
export function arrange(shown: string[], ctx: ShownCtx): Arranged {
  const t = treeOf(ctx);
  const classes = shown.flatMap((m) => { const c = t.byMart.get(m); return c && t.depth.has(c.id) ? [c] : []; });
  const set = new Set(classes.map((c) => c.id));
  if (t.criticalId) set.add(t.criticalId);
  const parentOf = new Map<string, FlowClass | null>(classes.map((c) => [c.id, c.id === t.criticalId ? null : nearestShown(c, set, ctx, t)]));
  const hops = (c: FlowClass): number => { let n = 0; for (let p = parentOf.get(c.id); p; p = parentOf.get(p.id)) n++; return n; };
  const far = Math.max(0, ...classes.map(hops));
  const sorted = classes.map((c) => ({ c, col: far - hops(c) })).sort((x, y) => x.col - y.col || t.at.get(x.c.id)! - t.at.get(y.c.id)!);
  const index = new Map(sorted.map((s, i) => [s.c.id, i]));
  return {
    ids: sorted.map((s) => s.c.entityMartId),
    parent: sorted.map((s) => { const p = parentOf.get(s.c.id); return p ? index.get(p.id) ?? null : null; }),
    col: sorted.map((s) => s.col),
  };
}

/** The default path's Data Marts (see the spec, "Which classes are shown"); [] when there is no critical class or it can't be a step. */
export function defaultShown(ctx: ShownCtx): string[] {
  const t = treeOf(ctx);
  const joins = (cls: FlowClass, toward: FlowClass) => !ctx.blendables || joinOf(cls.entityMartId, toward.entityMartId, ctx.blendables) !== null;
  const canStep = (cls: FlowClass, toward: FlowClass | null) => stepProblem(cls, ctx, t) === null && (toward === null || joins(cls, toward));
  return defaultPath(ctx.flow, t.criticalId, canStep, FLOW_MAX).map((id) => t.byId.get(id)!.entityMartId);
}

/** The member's list checked against the tree: the critical class is always in it; a class that fails a check is dropped and named. Fewer than 2 left: the default. */
export function resolveShown(saved: string[] | null, ctx: ShownCtx): { ids: string[]; dropped: string[] } {
  if (saved === null) return { ids: defaultShown(ctx), dropped: [] };
  const t = treeOf(ctx);
  if (!t.critical) return { ids: [], dropped: [] };
  const ids = [t.critical.entityMartId];
  const dropped: string[] = [];
  for (const mart of saved) {
    const cls = t.byMart.get(mart);
    if (!cls) {
      const known = ctx.model.classes.find((c) => c.martId === mart);
      if (known) dropped.push(known.title);
      continue;
    }
    if (ids.includes(mart)) continue;
    if (stepProblem(cls, ctx, t) !== null) { dropped.push(cls.name); continue; }
    if (ids.length < FLOW_MAX) ids.push(mart);
  }
  for (let gap = firstGap(ids, ctx, t); gap; gap = firstGap(ids, ctx, t)) {
    ids.splice(ids.indexOf(gap.a.entityMartId), 1);
    dropped.push(gap.a.name);
  }
  return { ids: ids.length < FLOW_MIN ? defaultShown(ctx) : ids, dropped };
}

/** Why a class can't be added to `shown`, or null. */
export function addProblem(shown: string[], id: string, ctx: ShownCtx): string | null {
  if (shown.length >= FLOW_MAX) return `A funnel takes up to ${FLOW_MAX} classes`;
  const t = treeOf(ctx);
  const cls = t.byMart.get(id);
  if (!cls) return `You don't have access to ${id}`;
  const own = stepProblem(cls, ctx, t);
  if (own) return own;
  const gap = firstGap([...shown, id], ctx, t);
  if (!gap) return null;
  const fix = between(gap.a, gap.b, ctx, t).find((c) => shown.length + 1 < FLOW_MAX && !shown.includes(c.entityMartId) && stepProblem(c, ctx, t) === null && firstGap([...shown, id, c.entityMartId], ctx, t) === null);
  return fix ? `${noRelationship(gap)}. Show ${fix.name} to connect them` : `${noRelationship(gap)}, so the funnel can't join them`;
}

/** Why a class can't be removed from `shown`, or null. */
export function removeProblem(shown: string[], id: string, ctx: ShownCtx): string | null {
  if (shown.length <= FLOW_MIN) return `A funnel needs ${FLOW_MIN} or more classes`;
  const gap = firstGap(shown.filter((x) => x !== id), ctx, treeOf(ctx));
  return gap ? `${noRelationship(gap)}, so the funnel can't join them` : null;
}

/** The tree's classes that aren't shown, in board order, for the Add menu. */
export function addOptions(shown: string[], ctx: ShownCtx): { id: string; name: string; depth: number; problem: string | null }[] {
  const t = treeOf(ctx);
  return t.board.flatMap((classId) => {
    const c = t.byId.get(classId)!;
    return shown.includes(c.entityMartId) ? [] : [{ id: c.entityMartId, name: c.name, depth: t.depth.get(c.id)!, problem: addProblem(shown, c.entityMartId, ctx) }];
  });
}

/** Why the Flow button is off, or null. */
export function flowBlocker(a: { range: boolean; ctx: ShownCtx | null }): string | null {
  if (!a.range) return 'Pick a date range to see a funnel';
  if (!a.ctx) return "An admin hasn't set up the funnel yet";
  const { ctx } = a;
  const t = treeOf(ctx);
  if (!t.critical) return 'The funnel has no goal yet. An admin sets the critical number in Setup.';
  const own = stepProblem(t.critical, ctx, t);
  if (own) return own;
  const causes = causesOf(ctx.flow, t.critical.id, t.critical.id);
  const first = causes[0];
  if (!first) return `Nothing leads to ${t.critical.name} yet`;
  if (defaultShown(ctx).length >= FLOW_MIN) return null;
  return stepProblem(first, ctx, t) ?? `${first.name} and ${t.critical.name} have no relationship, so the funnel can't join them`;
}
