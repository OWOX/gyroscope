import type { Inputs } from '../owox/sources';

/** The shortest title that counts as a mention; shorter ones match too much running text. */
const MIN_TITLE = 3;
const word = /[\p{L}\p{N}_]/u;
const LINK = /\/data-marts\/([^/?#\s)\]"'<>]+)/g;

/** Where each Data Mart is mentioned in one text: its first position, by a link to it or by its exact title. */
function inText(text: string, marts: { id: string; title: string }[]): Map<string, number> {
  const at = new Map<string, number>();
  const note = (id: string, pos: number) => { if (!at.has(id) || pos < at.get(id)!) at.set(id, pos); };
  const known = new Set(marts.map((m) => m.id));
  for (const m of text.matchAll(LINK)) {
    let id: string;
    try { id = decodeURIComponent(m[1]!); } catch { id = m[1]!; }
    if (known.has(id)) note(id, m.index!);
  }
  // every whole-phrase occurrence of every title, then those inside the occurrence of a longer title go
  const hits: { id: string; from: number; to: number }[] = [];
  for (const { id, title } of marts) {
    if (title.length < MIN_TITLE) continue;
    for (let from = text.indexOf(title); from >= 0; from = text.indexOf(title, from + 1)) {
      const to = from + title.length;
      const joinedBefore = word.test(title[0]!) && from > 0 && word.test(text[from - 1]!);
      const joinedAfter = word.test(title[title.length - 1]!) && to < text.length && word.test(text[to]!);
      if (!joinedBefore && !joinedAfter) hits.push({ id, from, to });
    }
  }
  for (const h of hits) {
    if (!hits.some((o) => o.id !== h.id && o.to - o.from > h.to - h.from && o.from <= h.from && o.to >= h.to)) note(h.id, h.from);
  }
  return at;
}

/**
 * The ids of the Data Marts the project description and the contexts' descriptions mention, by a link (`/data-marts/<id>`) or by their exact title.
 * Project description first, then the contexts in their order, each text by first position; every Data Mart once.
 */
export function mentionedMarts(inputs: Pick<Inputs, 'projectDescription' | 'contexts'>, marts: { id: string; title: string }[]): string[] {
  const out: string[] = [];
  for (const text of [inputs.projectDescription, ...inputs.contexts.map((c) => c.description)]) {
    if (!text) continue;
    for (const [id] of [...inText(text, marts)].sort((a, b) => a[1] - b[1])) if (!out.includes(id)) out.push(id);
  }
  return out;
}
