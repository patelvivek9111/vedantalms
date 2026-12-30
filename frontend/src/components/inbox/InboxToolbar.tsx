import React, { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { FOLDER_OPTIONS } from './inboxUtils';
import type { InboxFolder } from '../../hooks/inbox/useInboxUrlState';
import { ms } from '../../styles/ms';

type InboxToolbarProps = {
  /** Left out for people who don't filter by course. */
  courseOptions?: { value: string; label: string }[];
  selectedCourse: string;
  selectedFolder: InboxFolder;
  search: string;
  unreadCount: number;
  noticeUnreadCount?: number;
  onCourseChange: (course: string) => void;
  onFolderChange: (folder: InboxFolder) => void;
  onSearchChange: (search: string) => void;
};

const InboxToolbar: React.FC<InboxToolbarProps> = ({
  courseOptions,
  selectedCourse,
  selectedFolder,
  search,
  unreadCount,
  noticeUnreadCount = 0,
  onCourseChange,
  onFolderChange,
  onSearchChange,
}) => {
  // The address bar keeps a trimmed copy, so the box holds its own text; otherwise a space could never be typed.
  const [text, setText] = useState(search);
  useEffect(() => {
    setText((current) => (current.trim() === search ? current : search));
  }, [search]);

  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:gap-4">
      <div
        className="relative -mx-4 flex gap-1 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0 lg:mr-auto"
        role="group"
        aria-label="Folders"
      >
        {FOLDER_OPTIONS.map((option) => {
          const active = selectedFolder === option.value;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={active}
              onClick={() => onFolderChange(option.value)}
              className={`shrink-0 rounded-md px-3 py-2.5 text-[16px] leading-none transition-colors focus-visible:![outline-offset:-2px] ${
                active
                  ? 'bg-ms-accent font-semibold text-ms-on-accent'
                  : 'text-ms-muted hover:bg-ms-sunk hover:text-ms-ink'
              }`}
            >
              {option.label}
              {option.value === 'inbox' && unreadCount > 0 && (
                <span className="ml-1.5 tabular-nums">
                  {unreadCount}
                  <span className="sr-only"> unread</span>
                </span>
              )}
              {option.value === 'notices' && noticeUnreadCount > 0 && (
                <span className="ml-1.5 tabular-nums">
                  {noticeUnreadCount}
                  <span className="sr-only"> unread</span>
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="flex gap-3">
        <div className="relative min-w-0 flex-1 lg:w-72 lg:flex-none">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-ms-muted"
            aria-hidden
          />
          <input
            type="search"
            aria-label="Search messages"
            placeholder="Search messages"
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              onSearchChange(event.target.value);
            }}
            className={`${ms.input} !mt-0 !pl-10`}
          />
        </div>

        {courseOptions && (
          <select
            aria-label="Course"
            value={selectedCourse}
            onChange={(event) => onCourseChange(event.target.value)}
            className={`${ms.input} !mt-0 !w-36 shrink-0 sm:!w-52`}
          >
            {courseOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        )}
      </div>
    </div>
  );
};

export default InboxToolbar;
