import { useEffect, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { fetchAcademicSettings } from '../services/academicApi';
import { resolveOfficeModules } from '../pages/registrar/officeNav';

let cached: { userId: string; answer: Promise<boolean> } | null = null;

/** Asked once per signed-in person, since the menus and pages that need it are on every screen. */
function ask(userId: string) {
  if (cached?.userId !== userId) {
    const answer = fetchAcademicSettings().then((r) => resolveOfficeModules(r.data?.institutionMode, r.data?.officeModules).includes('college'));
    cached = { userId, answer };
    // A failed request must not hide the page until the next reload.
    answer.catch(() => {
      if (cached?.answer === answer) cached = null;
    });
  }
  return cached!.answer;
}

/**
 * Whether this institution runs college academics (semesters, course choice, university exams).
 * Null until known. Only students and teachers are asked about; the Office has its own menu.
 */
export function useCollegeAcademics(): boolean | null {
  const { user } = useAuth();
  const userId = user && ['student', 'teacher'].includes(user.role) ? String(user._id || user.email || '') : '';
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    if (!userId) {
      setOn(false);
      return undefined;
    }
    let cancelled = false;
    setOn(null);
    ask(userId)
      .then((v) => !cancelled && setOn(v))
      .catch(() => !cancelled && setOn(false));
    return () => {
      cancelled = true;
    };
  }, [userId]);
  return on;
}
