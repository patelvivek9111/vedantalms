import { useEffect, useRef, useState } from 'react';
import { helpApi, type RequestDetail } from './helpApi';

const EVERY_MS = 20_000;

/**
 * Keeps an open request fresh. A small check runs while the tab is visible; the request is read
 * again only when it has changed. Staff also learn who else has it open.
 */
export function useLiveRequest(request: RequestDetail | null, onChange: (r: RequestDetail) => void, typing = false) {
  const [others, setOthers] = useState<{ name: string; typing: boolean }[]>([]);
  const [updated, setUpdated] = useState(false);
  const now = useRef({ request, onChange, typing });
  now.current = { request, onChange, typing };
  const id = request?.id;
  const staff = request ? request.viewer !== 'requester' : false;

  useEffect(() => {
    if (!id) return undefined;
    let gone = false;
    setOthers([]);
    setUpdated(false);
    const check = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const seen = await helpApi.pulse(id, { typing: now.current.typing });
        if (gone) return;
        setOthers(seen.others);
        const open = now.current.request;
        if (!open || open.id !== id || seen.version <= open.version) return;
        const fresh = await helpApi.request(id);
        if (gone || fresh.version <= (now.current.request?.version ?? 0)) return;
        now.current.onChange(fresh);
        setUpdated(true);
      } catch {
        /* The next check tries again. */
      }
    };
    void check();
    const timer = window.setInterval(() => void check(), EVERY_MS);
    const onVisible = () => void check();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      gone = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      if (staff) helpApi.pulse(id, { leaving: true }).catch(() => undefined);
    };
  }, [id, staff]);

  // Colleagues should see "is writing" soon after the first word, not at the next check.
  useEffect(() => {
    if (id && staff && typing) helpApi.pulse(id, { typing: true }).then((s) => setOthers(s.others)).catch(() => undefined);
  }, [id, staff, typing]);

  return { others, updated };
}
