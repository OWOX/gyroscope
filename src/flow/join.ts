import type { Blendable } from '../owox/sources';

/** `root` is the Data Mart the query reads; `joined` is blended in under `alias`. */
export interface Join { root: string; joined: string; alias: string }

/** The shortest accessible alias path by which `from` reaches `to`; ties by text order. */
export function aliasOf(from: string, to: string, blendables: ReadonlyMap<string, Blendable>): string | null {
  const paths = (blendables.get(from)?.availableSources ?? [])
    .filter((s) => s.dataMartId === to && s.isAccessibleForReporting)
    .map((s) => s.aliasPath)
    .sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0));
  return paths[0] ?? null;
}

/** How two steps join: rooted at the later one when it reaches the earlier one, else at the earlier one; null when neither does. */
export function joinOf(earlier: string, later: string, blendables: ReadonlyMap<string, Blendable>): Join | null {
  const fromLater = aliasOf(later, earlier, blendables);
  if (fromLater !== null) return { root: later, joined: earlier, alias: fromLater };
  const fromEarlier = aliasOf(earlier, later, blendables);
  if (fromEarlier !== null) return { root: earlier, joined: later, alias: fromEarlier };
  return null;
}
