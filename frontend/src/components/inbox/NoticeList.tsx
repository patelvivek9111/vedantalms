import React from 'react';
import { Megaphone } from 'lucide-react';
import { formatListDate, formatMessagePreview } from './inboxUtils';
import { SCHOOL_NOTICE_CATEGORY, type SchoolNotice } from '../../services/schoolNotices';

type NoticeListProps = {
  notices: SchoolNotice[];
  openId?: string;
  onOpen: (notice: SchoolNotice) => void;
};

const NoticeList: React.FC<NoticeListProps> = ({ notices, openId, onOpen }) => (
  <div className="flex min-h-0 flex-1 flex-col">
    <div className="flex min-h-[52px] shrink-0 items-center border-b border-ms-line px-4 py-1.5">
      <p className="text-[15px] text-ms-muted">
        {notices.length} {notices.length === 1 ? 'notice' : 'notices'}
      </p>
    </div>
    <ul className="min-h-0 flex-1 divide-y divide-ms-line lg:overflow-y-auto" aria-label="Notices">
      {notices.map((notice) => {
        const unread = !notice.readAt;
        const isOpen = openId === notice._id;
        const preview = formatMessagePreview(notice.body, 120);
        return (
          <li key={notice._id} className={`transition-colors ${isOpen ? 'bg-ms-sunk' : 'hover:bg-ms-sunk/60'}`}>
            <button
              type="button"
              onClick={() => onOpen(notice)}
              aria-current={isOpen ? 'true' : undefined}
              className="flex w-full min-w-0 items-start gap-3 px-4 py-3.5 text-left focus-visible:![outline-offset:-2px]"
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ms-sunk text-ms-ink">
                <Megaphone className="h-[18px] w-[18px]" aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  {unread && (
                    <span className="h-2 w-2 shrink-0 rounded-full bg-ms-accent">
                      <span className="sr-only">Unread</span>
                    </span>
                  )}
                  <span className={`min-w-0 flex-1 truncate text-[16px] leading-snug text-ms-ink ${unread ? 'font-bold' : 'font-medium'}`}>
                    School notice
                  </span>
                  <span className={`shrink-0 text-[14px] tabular-nums ${unread ? 'font-semibold text-ms-accent' : 'text-ms-muted'}`}>
                    {formatListDate(notice.sentAt)}
                  </span>
                </span>
                <span className={`block truncate text-[15px] leading-snug text-ms-ink ${unread ? 'font-semibold' : ''}`}>
                  {notice.title}
                </span>
                {preview && <span className="mt-0.5 block truncate text-[15px] leading-snug text-ms-muted">{preview}</span>}
                {notice.category !== 'general' && (
                  <span className="mt-1 block text-[15px] text-ms-muted">{SCHOOL_NOTICE_CATEGORY[notice.category]}</span>
                )}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  </div>
);

export default NoticeList;
