import { expect, test } from 'vitest';
import { mentionedMarts } from './mentions';

const marts = [
  { id: 'rev', title: 'Revenue' },
  { id: 'revf', title: 'Revenue. Fact' },
  { id: 'ord', title: 'Orders' },
  { id: 'ad', title: 'Ads' },
  { id: 'a', title: 'Ad' },
  { id: 'us', title: 'Users' },
];
const ctx = (description: string | null) => ({ id: 'c', name: 'C', description });
const inputs = (projectDescription: string | null, ...contexts: (string | null)[]) => ({ projectDescription, contexts: contexts.map(ctx) });

test('finds a Data Mart by a link to it and by its exact title', () => {
  expect(mentionedMarts(inputs('See [the orders](https://x.io/ui/p1/data-marts/ord/overview) and the Users table.'), marts)).toEqual(['ord', 'us']);
});

test('orders by the project description first, then contexts in their order, each by first position in the text', () => {
  const out = mentionedMarts(inputs('Users come first, then Orders.', 'Orders again, then Ads.', 'Revenue. Fact here'), marts);
  expect(out).toEqual(['us', 'ord', 'ad', 'revf']);
});

test('lists each Data Mart once, at its first place', () => {
  expect(mentionedMarts(inputs('Orders and Users', 'Users and Orders'), marts)).toEqual(['ord', 'us']);
});

test('a link counts at the place of the link, a title at the place of the title', () => {
  expect(mentionedMarts(inputs('Users, then /data-marts/ord/overview'), marts)).toEqual(['us', 'ord']);
  expect(mentionedMarts(inputs('/data-marts/ord/overview then Users'), marts)).toEqual(['ord', 'us']);
});

test('a title that is only part of a longer title that is also a Data Mart does not count', () => {
  expect(mentionedMarts(inputs('Look at Revenue. Fact first.'), marts)).toEqual(['revf']);
  expect(mentionedMarts(inputs('Look at Revenue. Fact first, and at Revenue alone.'), marts)).toEqual(['revf', 'rev']);
});

test('a title counts as a whole phrase, case-sensitive', () => {
  expect(mentionedMarts(inputs('The orders table, the Ordersheet, Ads-heavy and Adsense'), marts)).toEqual(['ad']);
});

test('titles shorter than 3 characters are skipped', () => {
  expect(mentionedMarts(inputs('Ad and Ads', null), [{ id: 'a', title: 'Ad' }, { id: 'ads', title: 'Ads' }])).toEqual(['ads']);
});

test('a link to an unknown Data Mart is ignored, and empty or missing descriptions mention nothing', () => {
  expect(mentionedMarts(inputs('/data-marts/ghost/overview'), marts)).toEqual([]);
  expect(mentionedMarts(inputs(null, null, ''), marts)).toEqual([]);
});

test('an encoded id in a link is read', () => {
  expect(mentionedMarts(inputs('/data-marts/a%20b/data-setup'), [{ id: 'a b', title: 'Spaced' }])).toEqual(['a b']);
});
