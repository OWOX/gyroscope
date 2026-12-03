import type { Row } from './types';

export { toNumber } from '../metrics/query';

/** The key of the blank node (never a real value: it starts with a NUL). */
export const BLANK_KEY = '\u0000blank';
/** The key of the Other node. */
export const OTHER_KEY = '\u0000other';
/** The key of the one node of a step with no stacking. */
export const TOTAL_KEY = '\u0000total';

/** A returned value as a node key: null (or missing) is the blank key, anything else its text. */
export const keyOf = (v: unknown): string => (v === null || v === undefined ? BLANK_KEY : String(v));
export const isBlankKey = (k: string): boolean => k === BLANK_KEY;
/** The text a node key shows. */
export const labelOf = (k: string, title = ''): string => (k === BLANK_KEY ? '(blank)' : k === OTHER_KEY ? 'Other' : k === TOTAL_KEY ? title : k);
/** A row's value under `key`, else under `key` with every dot as an underscore (how a joined column comes back). */
export const cell = (row: Row, key: string): unknown => (key in row ? row[key] : row[key.replaceAll('.', '_')]);
