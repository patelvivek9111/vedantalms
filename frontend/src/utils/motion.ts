/**
 * GSAP for signed-in pages. It loads on demand, outside the main bundle, and callers get `null`
 * until it is ready or when the person prefers reduced motion. Every caller must work without it.
 */
type MotionLib = {
  gsap: typeof import('gsap').gsap;
  Flip: typeof import('gsap/Flip').Flip;
};

let lib: MotionLib | null = null;
let loading: Promise<void> | null = null;

const motionAllowed = () =>
  typeof window !== 'undefined' &&
  Boolean(window.matchMedia?.('(prefers-reduced-motion: no-preference)')?.matches);

export function preloadMotion(): void {
  if (lib || loading || !motionAllowed()) return;
  loading = Promise.all([import('gsap'), import('gsap/Flip')])
    .then(([{ gsap }, { Flip }]) => {
      gsap.registerPlugin(Flip);
      lib = { gsap, Flip };
    })
    .catch(() => {
      // Motion is decoration; allow a later retry.
      loading = null;
    });
}

export function getMotion(): MotionLib | null {
  return motionAllowed() ? lib : null;
}

/** Closes the gap left by a finished row. Resolves at once when motion is unavailable. */
export function collapseRow(row: HTMLElement | null): Promise<void> {
  const motion = getMotion();
  if (!motion || !row) return Promise.resolve();
  return new Promise((resolve) => {
    motion.gsap.to(row, {
      height: 0,
      paddingTop: 0,
      paddingBottom: 0,
      opacity: 0,
      overflow: 'hidden',
      duration: 0.25,
      ease: 'power2.inOut',
      onComplete: () => resolve(),
      onInterrupt: () => resolve(),
    });
  });
}
