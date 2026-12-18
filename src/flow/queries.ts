import type { DateWindow } from '../types';
import { dateFilter, UNIQUE_KEY, valueKey } from '../metrics/query';
import type { Blendable } from '../owox/sources';
import type { Join } from './join';
import { ruleFilter } from './rules';
import { LINK_LIMIT, NODE_LIMIT, type FlowRule, type FlowStep, type LinkRead, type NodeRead } from './types';

/** The row key of a Count unique over `alias` ('' is the root). */
export const uniqueKeyOf = (alias: string): string => (alias === '' ? UNIQUE_KEY : `${alias.replace(/\./g, '_')}__unique_count`);

/** One step's read on its own Data Mart: its date range and its rules, grouped by its stack. */
export function nodeRead(step: FlowStep, w: DateWindow, rules: FlowRule[]): NodeRead {
  const filter = [
    ...(step.dateField ? dateFilter(step.dateField, w) : []),
    ...rules.filter((r) => r.classId === step.classId).map((r) => ruleFilter(r, r.field, false)),
  ];
  const stack = step.stack?.path ?? null;
  const m = step.measure;
  const f = filter.length ? filter : null;
  if (!m) {
    return {
      martId: step.martId,
      value: UNIQUE_KEY,
      stack,
      options: stack
        ? { column: [stack], uniqueCount: [''], sort: [{ column: UNIQUE_KEY, direction: 'desc' }], limit: NODE_LIMIT, filter: f }
        : { uniqueCount: [''], limit: 1, filter: f },
    };
  }
  const aggregation = [{ column: m.field, function: m.fn }];
  return {
    martId: step.martId,
    value: valueKey(m),
    stack,
    options: stack
      ? { column: [stack, m.field], aggregation, sort: [{ column: m.field, direction: 'desc' }], limit: NODE_LIMIT, filter: f }
      : { column: [m.field], aggregation, limit: 1, filter: f },
  };
}

/**
 * The read for the ribbons between two neighbouring steps, rooted at `join.root`; null when neither step is stacked.
 * A joined field is named by the root's blended field (the API knows no other name); throws when it has none.
 */
export function linkRead(a: FlowStep, b: FlowStep, join: Join, w: DateWindow, rules: FlowRule[], blendables: ReadonlyMap<string, Blendable>): LinkRead | null {
  if (!a.stack && !b.stack) return null;
  const blended = blendables.get(join.root)?.blendedFields ?? [];
  const rootTitle = [a, b].find((s) => s.martId === join.root)?.title ?? join.root;
  const side = (s: FlowStep) => {
    const joined = s.martId === join.joined;
    const col = (path: string) => {
      if (!joined) return path;
      const hit = blended.find((f) => f.aliasPath === join.alias && f.originalFieldName === path);
      if (!hit) throw new Error(`${s.title}: ${path} isn't available through the join from ${rootTitle}. Include it in the join settings in OWOX.`);
      return hit.name;
    };
    return { s, joined, col, alias: joined ? join.alias : '' };
  };
  const sides = [side(a), side(b)];
  const stackOf = (x: ReturnType<typeof side>) => (x.s.stack ? x.col(x.s.stack.path) : null);
  const fieldOf = (x: ReturnType<typeof side>) => (x.s.measure ? x.col(x.s.measure.field) : null);
  const keyOf = (x: ReturnType<typeof side>) => (x.s.measure ? valueKey({ field: fieldOf(x)!, fn: x.s.measure.fn }) : uniqueKeyOf(x.alias));

  const column = [...sides.map(stackOf), ...sides.map(fieldOf)].filter((c): c is string => c !== null);
  const aggregation = sides.filter((x) => x.s.measure).map((x) => ({ column: fieldOf(x)!, function: x.s.measure!.fn }));
  const uniqueCount = [...new Set(sides.filter((x) => !x.s.measure).map((x) => x.alias))];
  const later = sides[1]!;
  const filter = [
    ...sides.flatMap((x) => (x.s.dateField ? dateFilter(x.col(x.s.dateField), w) : [])),
    ...rules.flatMap((r) => {
      const x = sides.find((y) => y.s.classId === r.classId);
      return x ? [ruleFilter(r, x.joined && r.slice ? r.field : x.col(r.field), x.joined && r.slice)] : [];
    }),
  ];
  return {
    martId: join.root,
    options: {
      column,
      ...(aggregation.length ? { aggregation } : {}),
      ...(uniqueCount.length ? { uniqueCount } : {}),
      sort: [{ column: later.s.measure ? fieldOf(later)! : uniqueKeyOf(later.alias), direction: 'desc' }],
      limit: LINK_LIMIT,
      filter: filter.length ? filter : null,
    },
    from: keyOf(sides[0]!),
    to: keyOf(later),
    sourceStack: stackOf(sides[0]!),
    targetStack: stackOf(later),
  };
}
