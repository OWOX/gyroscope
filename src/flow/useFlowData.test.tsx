import { renderHook, waitFor, act } from '../test-host';
import { fakeOwox } from '../owox/fake';
import { useFlowData, type FlowPlan } from './useFlowData';
import { TOTAL_KEY } from './keys';

const plan = (stack: string | null): FlowPlan => ({
  nodes: [
    { martId: 'S', options: { column: stack ? [stack] : [], uniqueCount: [''] }, value: 'Unique Count', stack },
    { martId: 'O', options: { uniqueCount: [''] }, value: 'Unique Count', stack: null },
  ],
  links: [stack ? { martId: 'O', options: { column: [`s.${stack}`] }, from: 's__unique_count', to: 'Unique Count', sourceStack: `s.${stack}`, targetStack: null } : null],
});

const isLink = (options: Record<string, unknown>) => ((options.column as string[] | undefined) ?? []).some((c) => c.includes('.'));

function host(failLinkOnce = false) {
  let failed = false;
  const owox = fakeOwox({
    projectDescription: null, contexts: [], marts: [], details: {}, blendables: {},
    rows: (id, options) => {
      if (id === 'S') return [{ source: 'g', 'Unique Count': 5 }, { medium: 'cpc', 'Unique Count': 5 }];
      if (isLink(options)) {
        if (failLinkOnce && !failed) { failed = true; throw new Error('boom'); }
        return [{ 's.source': 'g', 's.medium': 'cpc', s__unique_count: 5, 'Unique Count': 3 }];
      }
      return [{ 'Unique Count': 3 }];
    },
  });
  const reads = () => owox.calls.filter((c) => c.path.startsWith('traverse:')).length;
  return { owox, reads };
}

it('reads every node and link once and folds them', async () => {
  const { owox, reads } = host();
  const { result } = renderHook(() => useFlowData(owox, plan('source'), 0));
  await waitFor(() => expect(result.current.data).not.toBeNull());
  expect(result.current.data!.steps).toHaveLength(2);
  expect(result.current.data!.links[0]).toEqual([{ source: 'g', target: TOTAL_KEY, from: 5, to: 3 }]);
  expect(result.current.loading).toBe(false);
  expect(result.current.error).toBeNull();
  expect(reads()).toBe(3);
});

it('rereads only what changed', async () => {
  const { owox, reads } = host();
  const { result, rerender } = renderHook(({ s }) => useFlowData(owox, plan(s), 0), { initialProps: { s: null as string | null } });
  await waitFor(() => expect(result.current.data).not.toBeNull());
  expect(reads()).toBe(2);
  rerender({ s: 'medium' });
  await waitFor(() => expect(result.current.data).not.toBeNull());
  expect(reads()).toBe(4);
});

it('retries only the failed read', async () => {
  const { owox, reads } = host(true);
  const { result } = renderHook(() => useFlowData(owox, plan('source'), 0));
  await waitFor(() => expect(result.current.error).toBe('boom'));
  expect(result.current.data).toBeNull();
  expect(result.current.loading).toBe(false);
  expect(reads()).toBe(3);
  act(() => result.current.retry());
  await waitFor(() => expect(result.current.data).not.toBeNull());
  expect(reads()).toBe(4);
  expect(result.current.error).toBeNull();
});

it('reads everything again on a new version', async () => {
  const { owox, reads } = host();
  const { result, rerender } = renderHook(({ v }) => useFlowData(owox, plan('source'), v), { initialProps: { v: 0 } });
  await waitFor(() => expect(result.current.data).not.toBeNull());
  rerender({ v: 1 });
  await waitFor(() => expect(reads()).toBe(6));
  await waitFor(() => expect(result.current.data).not.toBeNull());
});

it('reads nothing for a null plan', () => {
  const { owox, reads } = host();
  const { result } = renderHook(() => useFlowData(owox, null, 0));
  expect(result.current).toMatchObject({ data: null, loading: false, error: null, progress: null });
  expect(reads()).toBe(0);
});
