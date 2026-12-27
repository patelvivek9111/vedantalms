import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type React from 'react';
import { getMotion, preloadMotion } from '../utils/motion';

/**
 * Drag or arrow-key reordering for items laid out in a wrapping grid. The dragged item takes the
 * place of whichever item is under the pointer, and the others slide over to make room.
 *
 * The grid's direct children must be in the same order as `ids`. Motion runs on the
 * `[data-reorder-item]` inside each child, so the children themselves always sit at their real
 * position and can be measured while things are moving.
 */
export function useGridReorder(ids: string[], onReorder: (ids: string[]) => void) {
  const gridRef = useRef<HTMLDivElement | null>(null);
  const positionsRef = useRef<Flip.FlipState | null>(null);
  const refocusRef = useRef<string | null>(null);
  const latest = useRef({ ids, onReorder });
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');

  latest.current = { ids, onReorder };

  useEffect(() => preloadMotion(), []);

  const order = ids.join(',');
  useLayoutEffect(() => {
    const positions = positionsRef.current;
    positionsRef.current = null;
    if (positions) getMotion()?.Flip.from(positions, { duration: 0.25, ease: 'power2.out' });

    // Moving a node in the document drops its focus.
    const id = refocusRef.current;
    refocusRef.current = null;
    if (id) gridRef.current?.querySelector<HTMLElement>(`[data-reorder-handle="${id}"]`)?.focus();
  }, [order]);

  const move = useCallback((id: string, to: number) => {
    const { ids: current, onReorder: commit } = latest.current;
    const from = current.indexOf(id);
    if (from < 0 || to < 0 || to >= current.length || to === from) return;

    const items = gridRef.current?.querySelectorAll('[data-reorder-item]');
    positionsRef.current = items ? (getMotion()?.Flip.getState(items) ?? null) : null;

    const next = [...current];
    next.splice(from, 1);
    next.splice(to, 0, id);
    setAnnouncement(`Moved to position ${to + 1} of ${next.length}`);
    commit(next);
  }, []);

  useEffect(() => {
    if (!draggingId) return undefined;
    const followPointer = (event: PointerEvent) => {
      const over = Array.from(gridRef.current?.children ?? []).findIndex((child) => {
        const box = child.getBoundingClientRect();
        return (
          event.clientX >= box.left &&
          event.clientX <= box.right &&
          event.clientY >= box.top &&
          event.clientY <= box.bottom
        );
      });
      if (over >= 0) move(draggingId, over);
    };
    const stop = () => setDraggingId(null);
    window.addEventListener('pointermove', followPointer);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    return () => {
      window.removeEventListener('pointermove', followPointer);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
    };
  }, [draggingId, move]);

  const handleProps = (id: string) => ({
    'data-reorder-handle': id,
    onPointerDown: (event: React.PointerEvent) => {
      if (event.button !== 0) return;
      event.preventDefault();
      setDraggingId(id);
    },
    // Keeps the page's swipe and pull-to-refresh gestures out of the drag.
    onTouchStart: (event: React.TouchEvent) => event.stopPropagation(),
    onKeyDown: (event: React.KeyboardEvent) => {
      const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
      if (!step) return;
      event.preventDefault();
      refocusRef.current = id;
      move(id, latest.current.ids.indexOf(id) + step);
    },
  });

  return { gridRef, draggingId, announcement, handleProps };
}

export type ReorderHandleProps = ReturnType<ReturnType<typeof useGridReorder>['handleProps']>;
