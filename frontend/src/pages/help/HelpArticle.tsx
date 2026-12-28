import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { ms } from '../../styles/ms';
import { audienceForRole, audienceText, findGuide, TOPICS, type Guide } from './guides';
import { helpApi, helpError } from './helpApi';
import { helpUi } from './helpUi';
import { RichText } from './RichText';
import { useTitle } from './HelpLayout';

/** A random id kept in this browser, so changing an answer does not count twice. */
function voterId(): string {
  const key = 'help:voter';
  try {
    const saved = localStorage.getItem(key);
    if (saved) return saved;
    const fresh = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(key, fresh);
    return fresh;
  } catch {
    return Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
  }
}

function Feedback({ guide }: { guide: Guide }) {
  const [voter] = useState(voterId);
  const [answer, setAnswer] = useState<boolean | null>(null);
  const [comment, setComment] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  const send = async (helpful: boolean, text?: string) => {
    setError('');
    const before = answer;
    setAnswer(helpful);
    try {
      await helpApi.sendFeedback(guide.slug, { helpful, voter, ...(text ? { comment: text } : {}) });
      if (text) setSent(true);
    } catch (err) {
      if (!text) setAnswer(before);
      setError(helpError(err, 'We could not save your answer. Please try again.'));
    }
  };

  return (
    <section aria-labelledby="helpful" className="mt-12 border-t border-ms-line pt-6 print:hidden">
      <h2 id="helpful" className={helpUi.h3}>
        Did this answer your question?
      </h2>
      <div className="mt-3 flex gap-3">
        {[true, false].map((value) => (
          <button
            key={String(value)}
            type="button"
            aria-pressed={answer === value}
            onClick={() => void send(value)}
            className={`${ms.btnSecondary} min-w-20 ${answer === value ? '!border-ms-accent ring-1 ring-ms-accent' : ''}`}
          >
            {value ? 'Yes' : 'No'}
          </button>
        ))}
      </div>
      <div aria-live="polite">
        {answer === true && !error && <p className={`${ms.small} mt-3`}>Thank you. We saved your answer.</p>}
        {answer === false && (
          <div className="mt-5 max-w-[560px]">
            {sent ? (
              <p className={ms.small}>Thank you. We use these notes to improve the guides.</p>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (comment.trim()) void send(false, comment.trim());
                }}
              >
                <label htmlFor="feedback" className={ms.label}>
                  What was missing or wrong?
                </label>
                <textarea
                  id="feedback"
                  rows={3}
                  maxLength={1000}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  className={helpUi.field}
                />
                <button type="submit" disabled={!comment.trim()} className={`${ms.btnSecondary} mt-3 disabled:opacity-60`}>
                  Send note
                </button>
              </form>
            )}
            <p className={`${ms.small} mt-4`}>
              Need an answer?{' '}
              <Link to="/help/contact" className={helpUi.link}>
                Contact support
              </Link>
              . Notes here do not get a reply.
            </p>
          </div>
        )}
        {error && <p className={`${helpUi.error} mt-3`}>{error}</p>}
      </div>
    </section>
  );
}

export function HelpArticle() {
  const { slug } = useParams();
  const { user } = useAuth();
  const guide = findGuide(slug);
  useTitle(guide?.title ?? 'Guide not found');

  if (!guide) {
    return (
      <div className="max-w-[68ch]">
        <h1 className={helpUi.h1}>We could not find that guide</h1>
        <p className={`${ms.body} mb-6 mt-3`}>It may have been renamed. Search for it, or look through the full list.</p>
        <Link to="/help" className={helpUi.btn}>
          See all guides
        </Link>
      </div>
    );
  }

  const topic = TOPICS.find((t) => t.id === guide.topic);
  const audience = audienceForRole(user?.role);
  const canOpen = guide.open && user && user.role !== 'platform_admin' && (guide.audience.length === 0 || (audience && guide.audience.includes(audience)));
  const meta = [audienceText(guide), guide.needsComputer ? 'You need a computer for this' : ''].filter(Boolean).join('. ');

  return (
    <div className="grid gap-x-16 gap-y-12 lg:grid-cols-[minmax(0,720px)_minmax(240px,300px)] lg:justify-between">
      <article key={guide.slug}>
        <nav aria-label="Breadcrumb" className="text-[16px] text-ms-muted print:hidden">
          <Link to="/help" className={helpUi.link}>
            Guides
          </Link>
          <span aria-hidden> / </span>
          <span>{topic?.label}</span>
        </nav>
        <h1 className={`${helpUi.h1} mt-3`}>{guide.title}</h1>
        <p className={`${ms.lead} mt-3 max-w-[60ch]`}>{guide.summary}</p>
        {meta && <p className={`${ms.small} mt-3`}>{meta}.</p>}
        {canOpen && guide.open && (
          <Link to={guide.open.to} className={`${ms.btnPrimary} mt-5 print:hidden`}>
            {guide.open.label}
          </Link>
        )}

        {guide.sections.map((section, i) => (
          <section key={i} className="mt-8 max-w-[68ch]">
            {section.heading && <h2 className={`${helpUi.h2} mb-2.5`}>{section.heading}</h2>}
            {section.text?.map((t) => (
              <p key={t} className={`${helpUi.text} mb-3 last:mb-0`}>
                <RichText>{t}</RichText>
              </p>
            ))}
            {section.steps && (
              <ol className="space-y-3">
                {section.steps.map((step, n) => (
                  <li key={step} className={`${helpUi.text} grid grid-cols-[1.75rem_1fr]`}>
                    <span className="font-semibold tabular-nums text-ms-accent" aria-hidden>
                      {n + 1}
                    </span>
                    <span>
                      <RichText>{step}</RichText>
                    </span>
                  </li>
                ))}
              </ol>
            )}
            {section.points && (
              <ul className="list-disc space-y-2 pl-5 marker:text-ms-muted">
                {section.points.map((point) => (
                  <li key={point} className={`${helpUi.text} pl-1`}>
                    <RichText>{point}</RichText>
                  </li>
                ))}
              </ul>
            )}
            {i === 0 && guide.image && (
              <figure className="mt-8">
                <a href={`${import.meta.env.BASE_URL}help/${guide.image.name}.webp`} target="_blank" rel="noopener noreferrer" aria-label="Open the picture at full size">
                  <img
                    src={`${import.meta.env.BASE_URL}help/${guide.image.name}.webp`}
                    alt={guide.image.alt}
                    width={1280}
                    height={800}
                    loading="lazy"
                    decoding="async"
                    className="h-auto w-full rounded-lg border border-ms-line"
                  />
                </a>
                <figcaption className={`${ms.small} mt-2`}>
                  Sample school with made-up people. Your screen may look a little different.
                </figcaption>
              </figure>
            )}
          </section>
        ))}

        <Feedback guide={guide} />
      </article>

      <aside className="space-y-10 print:hidden" aria-label="More help">
        <div>
          <h2 className={helpUi.h2}>Related guides</h2>
          <ul className="mt-2 border-t border-ms-line">
            {guide.related.map((other) => {
              const g = findGuide(other);
              return (
                g && (
                  <li key={other} className="border-b border-ms-line">
                    <Link to={`/help/articles/${other}`} className="block py-2.5 text-[16px] leading-snug text-ms-accent underline-offset-4 hover:underline">
                      {g.title}
                    </Link>
                  </li>
                )
              );
            })}
          </ul>
        </div>
        <button type="button" onClick={() => window.print()} className={ms.btnSecondary}>
          Print guide
        </button>
      </aside>
    </div>
  );
}
