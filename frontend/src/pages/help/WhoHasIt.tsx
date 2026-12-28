import React, { useEffect, useRef } from 'react';
import { ms } from '../../styles/ms';
import type { RequestLevel, RequestStatus } from './helpApi';

type Props = {
  level: RequestLevel;
  status: RequestStatus;
  /** False when the request never belonged to a school, so there is no school step to show. */
  viaSchool: boolean;
  schoolName?: string | null;
  /** Set for the people answering, who see the asker's name instead of "You". */
  asker?: string;
  /** When a reply is expected, if the desk shares its reply times. */
  replyBy?: string | null;
  /** Play the line from the asker to the desk, for a request that was sent a moment ago. */
  justSent?: boolean;
};

/**
 * Shows whose turn it is: the person who asked, their school, or MySl8te. The finished state is in
 * the markup. GSAP only draws the line when the request moves, and is loaded for that alone.
 */
export function WhoHasIt({ level, status, viaSchool, schoolName, asker, replyBy, justSent = false }: Props) {
  const line = useRef<HTMLSpanElement>(null);
  const stops = [
    { id: 'you', label: asker || 'You' },
    ...(viaSchool ? [{ id: 'school', label: schoolName || 'Your school' }] : []),
    ...(level === 'platform' || !viaSchool ? [{ id: 'platform', label: 'MySl8te' }] : []),
  ];
  const deskAt = stops.findIndex((s) => s.id === level);
  const holder = status === 'open' ? deskAt : 0;
  const reach = stops.length > 1 ? (deskAt / (stops.length - 1)) * 100 : 0;
  const before = useRef<number>(justSent ? 0 : reach);

  useEffect(() => {
    const from = before.current;
    before.current = reach;
    const el = line.current;
    if (!el || from === reach) return undefined;
    if (!window.matchMedia?.('(prefers-reduced-motion: no-preference)').matches) return undefined;
    let revert: (() => void) | undefined;
    let gone = false;
    import('gsap')
      .then(({ gsap }) => {
        if (gone) return;
        const ctx = gsap.context(() => {
          gsap.fromTo(el, { width: `${from}%` }, { width: `${reach}%`, duration: 0.7, ease: 'power2.inOut' });
        });
        revert = () => ctx.revert();
      })
      .catch(() => {
        /* the line is already in its final place */
      });
    return () => {
      gone = true;
      revert?.();
    };
  }, [reach]);

  const sentence =
    status === 'solved'
      ? 'This request is solved.'
      : status === 'waiting'
        ? asker
          ? `Answered. Waiting for ${asker} to reply or mark it solved.`
          : 'There is a reply. It is your turn if you need more help.'
        : `${stops[holder]?.id === 'platform' ? 'MySl8te' : schoolName || 'Your school'} has this and needs to reply.`;

  return (
    <div>
      <div className="relative mx-1.5 mb-3 h-3" aria-hidden>
        <span className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-ms-line" />
        <span ref={line} className="absolute left-0 top-1/2 h-0.5 -translate-y-1/2 bg-ms-accent" style={{ width: `${reach}%` }} />
        {stops.map((s, i) => {
          const here = status !== 'solved' && i === holder;
          return (
            <span
              key={s.id}
              className={`absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-ms-accent ${here ? 'bg-ms-accent ring-4 ring-ms-accent/20' : 'bg-ms-page'}`}
              style={{ left: `${stops.length > 1 ? (i / (stops.length - 1)) * 100 : 0}%` }}
            />
          );
        })}
      </div>
      <div className="flex justify-between gap-3 text-[15px] leading-tight" aria-hidden>
        {stops.map((s, i) => (
          <span key={s.id} className={`max-w-[45%] ${status !== 'solved' && i === holder ? 'font-semibold text-ms-ink' : 'text-ms-muted'} ${i === stops.length - 1 ? 'text-right' : ''}`}>
            {s.label}
          </span>
        ))}
      </div>
      <p className={`${ms.small} mt-3 !text-[16px]`}>{sentence}</p>
      {status === 'open' && replyBy && (
        <p className="mt-1 text-[16px] font-medium text-ms-ink">
          They aim to reply by {new Date(replyBy).toLocaleString(undefined, { weekday: 'long', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}.
        </p>
      )}
    </div>
  );
}
