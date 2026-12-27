import { describe, expect, it } from 'vitest';
import { readKeyboardInset, scrollDeltaToRevealField } from '../../../src/utils/loginKeyboard';

describe('login keyboard', () => {
  it('measures the covered area and ignores a small browser-chrome change', () => {
    expect(readKeyboardInset(844, { height: 500, offsetTop: 0, scale: 1 })).toBe(344);
    expect(readKeyboardInset(844, { height: 800, offsetTop: 0, scale: 1 })).toBe(0);
    expect(readKeyboardInset(844, { height: 420, offsetTop: 0, scale: 1.4 })).toBe(0);
  });

  it('scrolls only when the focused field is outside the visible area', () => {
    expect(scrollDeltaToRevealField(406, 448, 0, 500)).toBe(0);
    expect(scrollDeltaToRevealField(406, 448, 0, 420)).toBe(44);
    expect(scrollDeltaToRevealField(4, 46, 0, 420)).toBe(-12);
  });
});
