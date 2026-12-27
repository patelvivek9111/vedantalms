const KEYBOARD_INSET_MIN = 80;

type ViewportLike = {
  height: number;
  offsetTop: number;
  scale: number;
};

/** Keyboard overlap in CSS pixels. Pinch-zoom is ignored so a zoomed page is not treated as a keyboard. */
export function readKeyboardInset(layoutHeight: number, viewport: ViewportLike | null | undefined): number {
  if (!viewport || viewport.scale > 1.01) return 0;
  const inset = Math.round(layoutHeight - viewport.height - viewport.offsetTop);
  return inset >= KEYBOARD_INSET_MIN ? inset : 0;
}

/** Pixels to scroll so the focused field sits inside the visible area above the keyboard. */
export function scrollDeltaToRevealField(
  fieldTop: number,
  fieldBottom: number,
  visibleTop: number,
  visibleBottom: number,
  margin = 16
): number {
  if (fieldBottom > visibleBottom - margin) {
    return fieldBottom - (visibleBottom - margin);
  }
  if (fieldTop < visibleTop + margin) {
    return fieldTop - (visibleTop + margin);
  }
  return 0;
}
