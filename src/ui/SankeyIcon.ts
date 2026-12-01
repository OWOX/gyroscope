import { createLucideIcon } from 'lucide-react';

/** A Sankey: two bars joined by two crossing ribbons, drawn like the lucide icons. */
export const SankeyIcon = createLucideIcon('sankey', [
  ['path', { d: 'M3 3v8', key: 'a' }],
  ['path', { d: 'M3 15v6', key: 'b' }],
  ['path', { d: 'M21 3v5', key: 'c' }],
  ['path', { d: 'M21 12v9', key: 'd' }],
  ['path', { d: 'M3 7c9 0 9 9 18 9', key: 'e' }],
  ['path', { d: 'M3 18c9 0 9-12 18-12', key: 'f' }],
]);
