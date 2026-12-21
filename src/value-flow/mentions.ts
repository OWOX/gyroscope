import type { Inputs } from '../owox/sources';

/** The shortest title that counts as a mention; shorter ones match too much running text. */
const MIN_TITLE = 3;
const word = /[\p{L}\p{N}_]/u;
const LINK = /\/data-marts\/([^/?#\s)\]"'<>]+)/g;

interface Title { id: string; title: string; /** Longer titles that contain this one, with where. */ inside: { title: string; at: number }[] }

/** Whether `title` stands at `from` as a whole phrase: not run on into a word at either end. */
const whole = (text: string, from: number, title: string): boolean => {
  const to = from + title.length;
  const before = word.test(title[0]!) && from > 0 && word.test(text[from - 1]!);
  const after = word.test(title[title.length - 1]!) && to < text.length && word.test(text[to]!);
  return !before && !after;
};

/** The Data Mart titles that can match, each with the longer titles that contain it. */
function titlesOf(marts: { id: string; title: string }[]): Title[] {
  const all = marts.filter((m) => m.title.length >= MIN_TITLE);
  return all.map(({ id, title }) => ({
    id, title,
    inside: all.flatMap((o) => {
      if (o.title.length <= title.length) return [];
      const at: number[] = [];
      for (let i = o.title.indexOf(title); i >= 0; i = o.title.indexOf(title, i + 1)) at.push(i);
      return at.map((k) => ({ title: o.title, at: k }));
    }),
  }));
}

/** Where each Data Mart is first mentioned in one text, by a link to it or by its exact title. */
function inText(text: string, marts: { id: string; title: string }[], titles: Title[]): Map<string, number> {
  const at = new Map<string, number>();
  const note = (id: string, pos: number) => { if (!at.has(id) || pos < at.get(id)!) at.set(id, pos); };
  const known = new Set(marts.map((m) => m.id));
  for (const m of text.matchAll(LINK)) {
    let id: string;
    try { id = decodeURIComponent(m[1]!); } catch { id = m[1]!; }
    if (known.has(id)) note(id, m.index!);
  }
  // the first whole-phrase occurrence of a title that is not inside the occurrence of a longer Data Mart's title
  for (const t of titles) {
    for (let from = text.indexOf(t.title); from >= 0; from = text.indexOf(t.title, from + 1)) {
      if (!whole(text, from, t.title)) continue;
      if (t.inside.some((o) => from - o.at >= 0 && text.startsWith(o.title, from - o.at) && whole(text, from - o.at, o.title))) continue;
      note(t.id, from);
      break;
    }
  }
  return at;
}

/**
 * The ids of the Data Marts the project description and the contexts' descriptions mention, by a link (`/data-marts/<id>`) or by their exact title.
 * Project description first, then the contexts in their order, each text by first position; every Data Mart once.
 */
export function mentionedMarts(inputs: Pick<Inputs, 'projectDescription' | 'contexts'>, marts: { id: string; title: string }[]): string[] {
  const out: string[] = [];
  const titles = titlesOf(marts);
  for (const text of [inputs.projectDescription, ...inputs.contexts.map((c) => c.description)]) {
    if (!text) continue;
    for (const [id] of [...inText(text, marts, titles)].sort((a, b) => a[1] - b[1])) if (!out.includes(id)) out.push(id);
  }
  return out;
}
