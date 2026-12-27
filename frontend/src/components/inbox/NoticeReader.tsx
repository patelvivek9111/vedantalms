import React from 'react';
import { format } from 'date-fns';
import { ChevronLeft } from 'lucide-react';
import { SCHOOL_NOTICE_CATEGORY, type SchoolNotice } from '../../services/schoolNotices';

const NoticeReader: React.FC<{ notice: SchoolNotice; onBack: () => void }> = ({ notice, onBack }) => {
  const category = notice.category !== 'general' ? SCHOOL_NOTICE_CATEGORY[notice.category] : null;
  const sent = notice.sentAt ? format(new Date(notice.sentAt), 'MMM d, yyyy, h:mm aaa') : '';

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-ms-page">
      <header className="safe-area-inset-top shrink-0 border-b border-ms-line">
        <div className="flex items-start gap-1 py-3 pl-2 pr-3 lg:py-4 lg:pl-7 lg:pr-4">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md !p-0 text-ms-muted transition-colors hover:bg-ms-sunk hover:text-ms-ink lg:hidden"
            aria-label="Back to notices"
          >
            <ChevronLeft className="h-6 w-6" aria-hidden />
          </button>
          <div className="min-w-0 flex-1 py-1">
            <h2 className="break-words text-[20px] font-semibold leading-tight text-ms-ink lg:text-[22px]">{notice.title}</h2>
            <p className="mt-1 break-words text-[15px] leading-snug text-ms-muted">
              {['School notice', category, sent].filter(Boolean).join(' · ')}
            </p>
          </div>
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5 lg:px-7">
        <p className="whitespace-pre-wrap text-[16px] leading-relaxed text-ms-ink">{notice.body}</p>
        <p className="mt-6 text-[15px] text-ms-muted">School notices are for reading.</p>
      </div>
    </div>
  );
};

export default NoticeReader;
