import type { Edge } from '../types';
import { inboundCounts } from './core';

const e = (from: string, to: string): Edge => ({ from, to });
test('inboundCounts counts distinct referrers', () => {
  expect(inboundCounts([e('a', 'x'), e('b', 'x'), { ...e('a', 'x'), fields: ['f'] }, e('a', 'y')])).toEqual(new Map([['x', 2], ['y', 1]]));
});
