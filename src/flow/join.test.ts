import { joinOf } from './join';

const src = (aliasPath: string, dataMartId: string, ok = true) => ({ aliasPath, dataMartId, title: dataMartId, isAccessibleForReporting: ok });
it('roots at the later step when it reaches the earlier one', () => {
  const b = new Map([['O', { availableSources: [src('sessions', 'S')], mainUniqueCountKeyFields: [], blendedFields: [] }]]);
  expect(joinOf('S', 'O', b)).toEqual({ root: 'O', joined: 'S', alias: 'sessions' });
});
it('roots at the earlier step otherwise, and picks the shortest accessible path', () => {
  const b = new Map([['S', { availableSources: [src('a.orders', 'O'), src('orders', 'O'), src('o', 'O', false)], mainUniqueCountKeyFields: [], blendedFields: [] }]]);
  expect(joinOf('S', 'O', b)).toEqual({ root: 'S', joined: 'O', alias: 'orders' });
});
it('is null with no relationship', () => { expect(joinOf('S', 'O', new Map())).toBeNull(); });
