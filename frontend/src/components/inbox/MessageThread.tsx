import React, { useEffect, useRef } from 'react';
import { format } from 'date-fns';
import { Archive, ArchiveRestore, ChevronLeft, Forward, Reply, Star, Trash2 } from 'lucide-react';
import RichTextEditor from '../common/RichTextEditor';
import FileAttachmentPanel from '../files/FileAttachmentPanel';
import MessageAttachments from './MessageAttachments';
import PersonAvatar from './PersonAvatar';
import ReportContent from '../safety/ReportContent';
import { messageHtmlForRender } from '../../utils/messageSanitizer';
import type { NormalizedFile } from '../../utils/fileTypes';
import { getOtherParticipantNames, parseThreadSubject } from './inboxUtils';
import { ms } from '../../styles/ms';

type MessageThreadProps = {
  conversation: any;
  messages: any[];
  messagesLoading: boolean;
  messagesFailed: boolean;
  currentUserId: string;
  starred: boolean;
  busy: boolean;
  moveLabel: 'Archive' | 'Unarchive' | 'Restore';
  showReplyBox: boolean;
  reply: string;
  replyAttachments: NormalizedFile[];
  sending: boolean;
  sendError: string | null;
  onBack: () => void;
  onRetry: () => void;
  onToggleStar: () => void;
  onMove: () => void;
  onDelete: () => void;
  onShowReply: () => void;
  onHideReply: () => void;
  onForward: () => void;
  onReplyChange: (value: string) => void;
  onReplyAttachmentsChange: (files: NormalizedFile[]) => void;
  onSendReply: (event: React.FormEvent) => void;
};

const ICON_BUTTON =
  'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md !p-0 text-ms-muted transition-colors hover:bg-ms-sunk hover:text-ms-ink disabled:opacity-60';

const MessageThread: React.FC<MessageThreadProps> = ({
  conversation,
  messages,
  messagesLoading,
  messagesFailed,
  currentUserId,
  starred,
  busy,
  moveLabel,
  showReplyBox,
  reply,
  replyAttachments,
  sending,
  sendError,
  onBack,
  onRetry,
  onToggleStar,
  onMove,
  onDelete,
  onShowReply,
  onHideReply,
  onForward,
  onReplyChange,
  onReplyAttachmentsChange,
  onSendReply,
}) => {
  const { context, title } = parseThreadSubject(conversation.subject || '');
  const scrollRef = useRef<HTMLDivElement>(null);
  const MoveIcon = moveLabel === 'Archive' ? Archive : ArchiveRestore;

  // Messages run oldest to newest, so start at the newest.
  useEffect(() => {
    const box = scrollRef.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [conversation._id, messages.length, showReplyBox]);

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col bg-ms-page">
      <header className="safe-area-inset-top shrink-0 border-b border-ms-line">
        <div className="flex items-start gap-1 py-3 pl-2 pr-3 lg:py-4 lg:pl-7 lg:pr-4">
          <button type="button" onClick={onBack} className={`${ICON_BUTTON} lg:hidden`} aria-label="Back to conversations">
            <ChevronLeft className="h-6 w-6" aria-hidden />
          </button>
          <div className="min-w-0 flex-1 py-1">
            <h2 className="break-words text-[20px] font-semibold leading-tight text-ms-ink lg:text-[22px]">
              {title || 'No subject'}
            </h2>
            <p className="mt-1 break-words text-[15px] leading-snug text-ms-muted">
              {[getOtherParticipantNames(conversation, currentUserId), context].filter(Boolean).join(', ')}
            </p>
          </div>
          <button
            type="button"
            onClick={onToggleStar}
            aria-pressed={starred}
            aria-label="Star this conversation"
            title={starred ? 'Remove star' : 'Star'}
            className={`${ICON_BUTTON} ${starred ? '!text-ms-accent' : ''}`}
          >
            <Star className={`h-[19px] w-[19px] ${starred ? 'fill-current' : ''}`} aria-hidden />
          </button>
          <button type="button" onClick={onMove} disabled={busy} aria-label={moveLabel} title={moveLabel} className={ICON_BUTTON}>
            <MoveIcon className="h-[19px] w-[19px]" aria-hidden />
          </button>
          <button type="button" onClick={onDelete} disabled={busy} aria-label="Delete" title="Delete" className={ICON_BUTTON}>
            <Trash2 className="h-[19px] w-[19px]" aria-hidden />
          </button>
        </div>
      </header>

      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 lg:px-7">
        {messagesLoading ? (
          <p role="status" className="py-6 text-[16px] text-ms-muted">
            Loading…
          </p>
        ) : messagesFailed ? (
          <div role="alert" className="py-6">
            <p className="text-[16px] text-ms-ink">These messages didn't load.</p>
            <button type="button" onClick={onRetry} className={`${ms.btnSecondary} mt-3`}>
              Try again
            </button>
          </div>
        ) : (
          <ol className="divide-y divide-ms-line">
            {messages.map((message) => {
              const sender = message.senderId;
              const name = `${sender?.firstName || ''} ${sender?.lastName || ''}`.trim() || sender?.email || 'Unknown';
              return (
                <li key={message._id} className="flex gap-3.5 py-6">
                  <PersonAvatar person={sender} />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-baseline gap-x-3">
                      <span className="text-[16px] font-semibold text-ms-ink">
                        {String(sender?._id) === String(currentUserId) ? 'You' : name}
                      </span>
                      <time dateTime={message.createdAt} className="text-[15px] text-ms-muted">
                        {format(new Date(message.createdAt), "MMM d, yyyy 'at' h:mm aaa")}
                      </time>
                    </p>
                    <div
                      className="prose mt-1.5 max-w-[70ch] break-words text-[16px] leading-relaxed text-ms-ink dark:prose-invert"
                      dangerouslySetInnerHTML={{ __html: messageHtmlForRender(message) }}
                    />
                    <MessageAttachments
                      fileAssetIds={message.fileAssetIds}
                      attachments={message.attachments}
                      className="mt-3"
                    />
                  </div>
                  {String(sender?._id) !== String(currentUserId) && (
                    <ReportContent kind="message" author={sender} html={messageHtmlForRender(message)} />
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </div>

      <footer className="safe-area-inset-bottom shrink-0 border-t border-ms-line">
        {showReplyBox ? (
          <form
            className="max-h-[60dvh] space-y-3 overflow-y-auto px-4 py-4 lg:px-7"
            onSubmit={onSendReply}
            aria-label="Reply"
          >
            <RichTextEditor
              id="reply-message"
              variant="composer"
              height={170}
              content={reply}
              onChange={onReplyChange}
              placeholder="Write a reply"
              className="!rounded-md !border-ms-line !bg-ms-page !text-[16px] !text-ms-ink"
            />
            <div className="flex flex-wrap items-start justify-between gap-3">
              <FileAttachmentPanel
                compact
                files={replyAttachments}
                onChange={onReplyAttachmentsChange}
                category="temporary"
                label="Attach files"
                accept="image/*,application/pdf,.doc,.docx"
              />
              <div className="ml-auto flex gap-3">
                <button type="button" onClick={onHideReply} disabled={sending} className={ms.btnSecondary}>
                  Close
                </button>
                <button type="submit" disabled={sending || !reply.trim()} className={ms.btnPrimary}>
                  {sending ? 'Sending…' : 'Send reply'}
                </button>
              </div>
            </div>
            {sendError && (
              <p role="alert" className="text-[16px] text-red-700 dark:text-red-300">
                {sendError}
              </p>
            )}
          </form>
        ) : (
          <div className="flex gap-3 px-4 py-3.5 lg:px-7">
            <button type="button" onClick={onShowReply} className={`${ms.btnPrimary} flex-1 gap-2 sm:flex-none`}>
              <Reply className="h-[18px] w-[18px]" aria-hidden />
              {reply.trim() ? 'Continue reply' : 'Reply'}
            </button>
            <button
              type="button"
              onClick={onForward}
              disabled={messagesLoading || messages.length === 0}
              className={`${ms.btnSecondary} flex-1 gap-2 disabled:opacity-60 sm:flex-none`}
            >
              <Forward className="h-[18px] w-[18px]" aria-hidden />
              Forward
            </button>
          </div>
        )}
      </footer>
    </div>
  );
};

export default MessageThread;
