import React, { useState } from 'react';
import { Eye, HelpCircle, LogOut } from 'lucide-react';
import {
  STUDENT_VIEW_BANNER_TITLE,
  STUDENT_VIEW_V1_LIMITS,
} from '../../features/studentView/limits';

export type StudentViewBannerProps = {
  visible: boolean;
  bannerText?: string;
  leaving?: boolean;
  onLeave: () => void;
  /** When true, Reset is disabled (e.g. mid-leave). */
  resetDisabled?: boolean;
  resetting?: boolean;
  onReset?: () => void;
};

/**
 * Persistent course chrome banner while instructor is in Student View.
 */
const StudentViewBanner: React.FC<StudentViewBannerProps> = ({
  visible,
  bannerText = STUDENT_VIEW_BANNER_TITLE,
  leaving = false,
  onLeave,
  resetDisabled = false,
  resetting = false,
  onReset,
}) => {
  const [showLimits, setShowLimits] = useState(false);

  if (!visible) return null;

  return (
    <div
      role="status"
      data-testid="student-view-banner"
      className="sticky top-0 z-[60] w-full border-b border-amber-300 bg-amber-100 text-amber-950 dark:border-amber-700 dark:bg-amber-950/90 dark:text-amber-50"
    >
      <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2 text-sm font-medium sm:items-center">
          <Eye className="mt-0.5 h-4 w-4 shrink-0 sm:mt-0" aria-hidden />
          <span>{bannerText || STUDENT_VIEW_BANNER_TITLE}</span>
          <div className="relative">
            <button
              type="button"
              data-testid="student-view-limits-help"
              aria-expanded={showLimits}
              aria-label="Student View limitations"
              onClick={() => setShowLimits((v) => !v)}
              className="inline-flex h-7 w-7 items-center justify-center rounded-md text-amber-900 hover:bg-amber-200/70 dark:text-amber-50 dark:hover:bg-amber-900/60"
            >
              <HelpCircle className="h-4 w-4" aria-hidden />
            </button>
            {showLimits ? (
              <div
                data-testid="student-view-limits-tooltip"
                className="absolute left-0 top-full z-[70] mt-1 w-72 rounded-md border border-amber-300 bg-white p-3 text-xs font-normal text-slate-800 shadow-lg dark:border-amber-700 dark:bg-slate-900 dark:text-slate-100"
              >
                <p className="mb-1.5 font-semibold text-slate-900 dark:text-slate-50">
                  Student View limits (v1)
                </p>
                <ul className="list-disc space-y-1 pl-4">
                  {STUDENT_VIEW_V1_LIMITS.map((limit) => (
                    <li key={limit}>{limit}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="student-view-reset"
            disabled={resetDisabled || leaving || resetting}
            onClick={onReset}
            title="Reset Test Student history for this course"
            className="min-h-[36px] rounded-md border border-amber-400/80 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 disabled:cursor-not-allowed disabled:opacity-50 dark:border-amber-600 dark:bg-amber-900/40 dark:text-amber-50"
          >
            {resetting ? 'Resetting…' : 'Reset Student View'}
          </button>
          <button
            type="button"
            data-testid="student-view-leave"
            disabled={leaving}
            onClick={onLeave}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-900 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-200 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden />
            {leaving ? 'Leaving…' : 'Leave Student View'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default StudentViewBanner;
