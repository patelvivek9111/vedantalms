import { useEffect, type RefObject } from 'react';

/**
 * Landing page motion. The markup already shows the finished state, so with reduced motion,
 * or if GSAP fails to load, nothing is missing. GSAP is imported on demand to keep it out of
 * the main bundle, which signed-in users also download.
 */
export function useLandingMotion(root: RefObject<HTMLElement>) {
  useEffect(() => {
    if (!window.matchMedia?.('(prefers-reduced-motion: no-preference)').matches) return;

    let cancelled = false;
    let revert: (() => void) | undefined;

    Promise.all([import('gsap'), import('gsap/ScrollTrigger')])
      .then(([{ gsap }, { ScrollTrigger }]) => {
        if (cancelled || !root.current) return;
        gsap.registerPlugin(ScrollTrigger);

        const ctx = gsap.context(() => {
          // A teacher enters one mark; the total and the student's page follow.
          gsap
            .timeline({ delay: 0.9, defaults: { duration: 0.35, ease: 'power2.out', stagger: 0.28 } })
            .fromTo('[data-grade="before"]', { opacity: 1 }, { opacity: 0, immediateRender: true }, 0)
            .fromTo('[data-grade="after"]', { opacity: 0, y: 8 }, { opacity: 1, y: 0, immediateRender: true }, 0.1);

          gsap.from('[data-code-char]', {
            yPercent: 60,
            opacity: 0,
            duration: 0.5,
            ease: 'power3.out',
            stagger: 0.05,
            scrollTrigger: { trigger: '[data-code]', start: 'top 80%', once: true },
          });

          gsap.from('[data-sheet]', {
            y: 90,
            ease: 'none',
            scrollTrigger: { trigger: '[data-sheet-area]', start: 'top bottom', end: 'center center', scrub: 0.4 },
          });
        }, root);
        revert = () => ctx.revert();
      })
      .catch(() => {
        // Motion is decoration; the page is complete without it.
      });

    return () => {
      cancelled = true;
      revert?.();
    };
  }, [root]);
}
