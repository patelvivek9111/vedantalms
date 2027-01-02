import React, { useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Check, File, GripVertical, Megaphone, MessageSquare, MoreVertical } from 'lucide-react';
import type { ReorderHandleProps } from '../../hooks/useGridReorder';
import { inkOn } from '../../utils/brandPalette';
import { courseLinkHandlers } from '../../lib/prefetch';

const COURSE_COLORS = [
  { name: 'Olive Green', value: '#556B2F' },
  { name: 'Sage Green', value: '#9CAF88' },
  { name: 'Terra Cotta', value: '#E2725B' },
  { name: 'Warm Brown', value: '#8B4513' },
  { name: 'Moss Green', value: '#606C38' },
  { name: 'Clay Brown', value: '#D2691E' },
  { name: 'Forest Green', value: '#228B22' },
  { name: 'Earth Red', value: '#CD5C5C' },
  { name: 'Sand Beige', value: '#F4A460' },
  { name: 'Deep Brown', value: '#654321' },
];

const SHORTCUTS = [
  { id: 'announcements', name: 'Announcements', icon: Megaphone },
  { id: 'modules', name: 'Modules', icon: BookOpen },
  { id: 'pages', name: 'Pages', icon: File },
  { id: 'discussions', name: 'Discussions', icon: MessageSquare },
];

export const MAX_SHORTCUTS = 3;

export interface CourseCardGrade {
  label: string;
  loading: boolean;
  value: number | null;
  letter?: string;
}

interface CourseCardProps {
  courseId: string;
  title: string;
  code?: string;
  instructor?: string;
  color: string;
  /** Omit to hide the grade line. */
  grade?: CourseCardGrade;
  shortcutIds: string[];
  menuOpen: boolean;
  dragging?: boolean;
  /** Omit to hide the reorder handle. */
  reorderHandleProps?: ReorderHandleProps;
  onOpen: () => void;
  onOpenSection: (section: string) => void;
  onMenuToggle: (open: boolean) => void;
  onColorChange: (color: string) => void;
  onShortcutToggle: (id: string) => void;
}

const stop = (event: React.SyntheticEvent) => event.stopPropagation();

export function CourseCard({
  courseId,
  title,
  code,
  instructor,
  color,
  grade,
  shortcutIds,
  menuOpen,
  dragging = false,
  reorderHandleProps,
  onOpen,
  onOpenSection,
  onMenuToggle,
  onColorChange,
  onShortcutToggle,
}: CourseCardProps) {
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const name = code || title;
  const loadAhead = useMemo(() => courseLinkHandlers(courseId), [courseId]);
  const hasGrade = typeof grade?.value === 'number' && !Number.isNaN(grade.value);

  const closeOnEscape = (event: React.KeyboardEvent) => {
    if (event.key !== 'Escape' || !menuOpen) return;
    event.stopPropagation();
    onMenuToggle(false);
    menuButtonRef.current?.focus();
  };

  return (
    <article
      data-course-card
      data-reorder-item
      onClick={onOpen}
      {...loadAhead}
      className={`group relative flex h-full cursor-pointer flex-col rounded-lg border bg-ms-page transition-colors hover:border-ms-muted ${
        dragging ? 'border-ms-accent shadow-lg' : 'border-ms-line'
      } ${menuOpen ? 'z-30' : ''}`}
    >
      <div
        className="flex min-h-[84px] items-end gap-2 rounded-t-[7px] px-4 pb-3 pt-10"
        style={{ backgroundColor: color, color: inkOn(color) }}
      >
        <h3 className="min-w-0 flex-1">
          <Link
            to={`/courses/${courseId}`}
            onClick={stop}
            className="ms-display line-clamp-2 break-words !p-0 text-[24px] !leading-[1.1] focus-visible:!outline-current"
          >
            {name}
          </Link>
        </h3>

        <div className="absolute right-2 top-2 flex items-center gap-0.5" onClick={stop} onKeyDown={closeOnEscape}>
          {reorderHandleProps && (
            <button
              type="button"
              {...reorderHandleProps}
              aria-label={`Reorder ${name}. Use the arrow keys to move it.`}
              title="Drag to reorder"
              className={`flex h-8 w-8 touch-none items-center justify-center rounded-md !p-0 transition-opacity focus-visible:opacity-100 focus-visible:!outline-current group-hover:opacity-100 [@media(hover:none)]:opacity-100 ${
                dragging ? 'cursor-grabbing opacity-100' : 'cursor-grab opacity-0'
              }`}
            >
              <GripVertical className="h-[18px] w-[18px]" aria-hidden />
            </button>
          )}
          <div data-course-menu>
            <button
              ref={menuButtonRef}
              type="button"
              onClick={() => onMenuToggle(!menuOpen)}
              aria-label={`Course appearance options for ${name}`}
              aria-expanded={menuOpen}
              className="flex h-8 w-8 items-center justify-center rounded-md !p-0 transition-colors hover:bg-black/15 focus-visible:!outline-current"
            >
              <MoreVertical className="h-[18px] w-[18px]" aria-hidden />
            </button>

            {menuOpen && (
              <div className="absolute right-0 top-9 w-[248px] cursor-default rounded-lg border border-ms-line bg-ms-page p-4 text-ms-ink shadow-lg">
                <p className="text-[15px] font-semibold">Course color</p>
                <div className="mt-2.5 grid grid-cols-5 gap-2">
                  {COURSE_COLORS.map((option) => {
                    const selected = option.value.toLowerCase() === color.toLowerCase();
                    return (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => onColorChange(option.value)}
                        aria-label={option.name}
                        aria-pressed={selected}
                        title={option.name}
                        style={{ backgroundColor: option.value, color: inkOn(option.value) }}
                        className="flex h-9 w-9 items-center justify-center rounded-md !p-0"
                      >
                        {selected && <Check className="h-4 w-4" strokeWidth={3} aria-hidden />}
                      </button>
                    );
                  })}
                </div>

                <p className="mt-4 text-[15px] font-semibold">Shortcuts</p>
                <p className="text-[14px] text-ms-muted">Choose up to {MAX_SHORTCUTS}.</p>
                <div className="-mx-2 mt-1.5">
                  {SHORTCUTS.map(({ id, name: label, icon: Icon }) => {
                    const selected = shortcutIds.includes(id);
                    return (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={selected}
                        disabled={!selected && shortcutIds.length >= MAX_SHORTCUTS}
                        onClick={() => onShortcutToggle(id)}
                        className="flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left text-[15px] transition-colors hover:bg-ms-sunk disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Icon className="h-4 w-4 text-ms-muted" aria-hidden />
                        <span className="flex-1">{label}</span>
                        {selected && <Check className="h-4 w-4 text-ms-accent" aria-hidden />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-1 flex-col px-4 pb-2 pt-3">
        {code && title !== code && (
          <p className="line-clamp-2 text-[16px] font-medium leading-snug text-ms-ink">{title}</p>
        )}
        {instructor && <p className="mt-0.5 truncate text-[15px] text-ms-muted">{instructor}</p>}

        <div className="mt-auto flex items-end justify-between gap-3 pt-4">
          {grade ? (
            <div className="min-w-0 pb-1.5" title={grade.letter}>
              <p className="ms-display text-[22px] tabular-nums text-ms-ink">
                {grade.loading ? '…' : hasGrade ? `${grade.value!.toFixed(2)}%` : '—'}
              </p>
              <p className="mt-1 text-[14px] leading-tight text-ms-muted">
                {grade.loading || hasGrade ? grade.label : 'No grades yet'}
              </p>
            </div>
          ) : (
            <span />
          )}
          <div className="-mr-2 flex shrink-0">
            {SHORTCUTS.filter(({ id }) => shortcutIds.includes(id)).map(({ id, name: label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                title={label}
                aria-label={`Go to ${label} for ${name}`}
                onClick={(event) => {
                  event.stopPropagation();
                  onOpenSection(id);
                }}
                className="flex h-10 w-10 items-center justify-center rounded-md !p-0 text-ms-muted transition-colors hover:bg-ms-sunk hover:text-ms-ink"
              >
                <Icon className="h-[18px] w-[18px]" aria-hidden />
              </button>
            ))}
          </div>
        </div>
      </div>
    </article>
  );
}
