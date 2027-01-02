import React, { useEffect, useRef } from 'react';
import { FileText } from 'lucide-react';
import { openBlobUrl } from '../files';

/** An iPhone shows only the first page of a PDF inside a page, so the phone's own viewer opens it. */
export default function PdfPreview({ url, title }: { url: string; title: string }) {
  const opened = useRef('');
  const ready = url.startsWith('blob:');

  useEffect(() => {
    if (!ready || opened.current === url) return;
    opened.current = url;
    void openBlobUrl(url, title);
  }, [ready, url, title]);

  return (
    <div className="flex flex-col items-center gap-3 py-8 text-center">
      <FileText className="h-10 w-10 text-gray-500 dark:text-gray-400" aria-hidden />
      <p className="break-words text-base text-gray-800 dark:text-gray-200">{title}</p>
      <button
        type="button"
        disabled={!ready}
        onClick={() => void openBlobUrl(url, title)}
        className="min-h-[44px] rounded-lg bg-indigo-600 px-5 text-base font-semibold text-white disabled:opacity-60"
      >
        {ready ? 'Open PDF' : 'Loading PDF…'}
      </button>
    </div>
  );
}
