import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';

/** The open tab, kept in the address as ?tab= so search, links and the back button can reach it. */
export function useTab<T extends string>(ids: readonly T[], fallback: T): [T, (tab: T) => void] {
  const [params, setParams] = useSearchParams();
  const asked = params.get('tab') as T | null;
  const tab = asked && ids.includes(asked) ? asked : fallback;
  const setTab = useCallback(
    (next: T) =>
      setParams(
        (prev) => {
          const p = new URLSearchParams(prev);
          if (next === fallback) p.delete('tab');
          else p.set('tab', next);
          return p;
        },
        { replace: true }
      ),
    [setParams, fallback]
  );
  return [tab, setTab];
}
