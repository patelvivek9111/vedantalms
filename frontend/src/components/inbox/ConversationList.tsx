import React, { useState } from 'react';
import { Archive, ArchiveRestore, Star, Trash2 } from 'lucide-react';
import PersonAvatar from './PersonAvatar';
import { formatListDate, formatMessagePreview, getOtherParticipantNames } from './inboxUtils';

type ConversationListProps = {
  conversations: any[];
  currentUserId: string;
  openId?: string;
  checkedIds: string[];
  busy: boolean;
  /** What the archive button does in this folder. */
  moveLabel: 'Archive' | 'Unarchive' | 'Restore';
  onOpen: (conversation: any) => void;
  onToggleStar: (conversation: any) => void;
  onCheckedChange: (ids: string[]) => void;
  onMove: () => void;
  onDelete: () => void;
};

const TEXT_BUTTON =
  'rounded-md px-2.5 py-2 text-[15px] font-semibold leading-none text-ms-accent transition-colors hover:bg-ms-sunk';
const ACTION =
  'inline-flex items-center gap-1.5 rounded-md px-2.5 py-2 text-[15px] font-medium leading-none text-ms-ink transition-colors hover:bg-ms-sunk disabled:opacity-60';
const CHECKBOX = 'h-[18px] w-[18px] shrink-0 cursor-pointer';
const ACCENT = { accentColor: 'rgb(var(--ms-accent))' };

const ConversationList: React.FC<ConversationListProps> = ({
  conversations,
  currentUserId,
  openId,
  checkedIds,
  busy,
  moveLabel,
  onOpen,
  onToggleStar,
  onCheckedChange,
  onMove,
  onDelete,
}) => {
  const [selecting, setSelecting] = useState(false);
  const showChecks = selecting || checkedIds.length > 0;
  const allChecked = checkedIds.length === conversations.length;
  const MoveIcon = moveLabel === 'Archive' ? Archive : ArchiveRestore;

  const toggle = (id: string) =>
    onCheckedChange(checkedIds.includes(id) ? checkedIds.filter((other) => other !== id) : [...checkedIds, id]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-[52px] shrink-0 flex-wrap items-center gap-x-1 border-b border-ms-line px-4 py-1.5">
        {showChecks ? (
          <>
            <label className="mr-auto flex cursor-pointer items-center gap-3 py-1.5 text-[15px] text-ms-ink">
              <input
                type="checkbox"
                aria-label="Select all conversations"
                checked={allChecked}
                onChange={() => onCheckedChange(allChecked ? [] : conversations.map((conv) => conv._id))}
                className={CHECKBOX}
                style={ACCENT}
              />
              {checkedIds.length ? `${checkedIds.length} selected` : 'Select all'}
            </label>
            {checkedIds.length > 0 && (
              <>
                <button type="button" onClick={onMove} disabled={busy} className={ACTION}>
                  <MoveIcon className="h-4 w-4" aria-hidden />
                  {moveLabel}
                </button>
                <button type="button" onClick={onDelete} disabled={busy} className={ACTION}>
                  <Trash2 className="h-4 w-4" aria-hidden />
                  Delete
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                setSelecting(false);
                onCheckedChange([]);
              }}
              className={TEXT_BUTTON}
            >
              Done
            </button>
          </>
        ) : (
          <>
            <p className="mr-auto text-[15px] text-ms-muted">
              {conversations.length} {conversations.length === 1 ? 'conversation' : 'conversations'}
            </p>
            <button type="button" onClick={() => setSelecting(true)} className={TEXT_BUTTON}>
              Select
            </button>
          </>
        )}
      </div>

      <ul className="min-h-0 flex-1 divide-y divide-ms-line lg:overflow-y-auto" aria-label="Conversations">
        {conversations.map((conv) => {
          const unread = conv.unreadCount > 0;
          const others = conv.participants.filter((person: any) => String(person._id) !== String(currentUserId));
          const starred = conv.participants.find((person: any) => String(person._id) === String(currentUserId))?.starred;
          const names = getOtherParticipantNames(conv, currentUserId) || 'Unknown';
          const last = conv.lastMessage;
          const lastSender = last?.senderId?._id ?? last?.senderId;
          const preview = formatMessagePreview(last?.body, 120);
          const isOpen = openId === conv._id;
          const checked = checkedIds.includes(conv._id);

          return (
            <li
              key={conv._id}
              className={`group relative flex items-start transition-colors ${
                isOpen || checked ? 'bg-ms-sunk' : 'hover:bg-ms-sunk/60'
              }`}
            >
              {showChecks && (
                <label className="flex cursor-pointer items-center self-stretch pl-4">
                  <input
                    type="checkbox"
                    aria-label={`Select conversation with ${names}`}
                    checked={checked}
                    onChange={() => toggle(conv._id)}
                    className={CHECKBOX}
                    style={ACCENT}
                  />
                </label>
              )}

              <button
                type="button"
                onClick={() => onOpen(conv)}
                aria-current={isOpen ? 'true' : undefined}
                className="flex min-w-0 flex-1 items-start gap-3 px-4 py-3.5 text-left focus-visible:![outline-offset:-2px]"
              >
                <PersonAvatar person={others[0]} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    {unread && (
                      <span className="h-2 w-2 shrink-0 rounded-full bg-ms-accent">
                        <span className="sr-only">{conv.unreadCount} unread</span>
                      </span>
                    )}
                    <span
                      className={`min-w-0 flex-1 truncate text-[16px] leading-snug text-ms-ink ${unread ? 'font-bold' : 'font-medium'}`}
                    >
                      {names}
                    </span>
                    {last && (
                      <span className={`shrink-0 text-[14px] tabular-nums ${unread ? 'font-semibold text-ms-accent' : 'text-ms-muted'}`}>
                        {formatListDate(last.createdAt)}
                      </span>
                    )}
                  </span>
                  <span
                    className={`block truncate pr-8 text-[15px] leading-snug text-ms-ink ${unread ? 'font-semibold' : ''}`}
                  >
                    {conv.subject}
                  </span>
                  {preview && (
                    <span className="mt-0.5 block truncate pr-8 text-[15px] leading-snug text-ms-muted">
                      {String(lastSender) === String(currentUserId) ? `You: ${preview}` : preview}
                    </span>
                  )}

                </span>
              </button>

              <button
                type="button"
                onClick={() => onToggleStar(conv)}
                aria-pressed={Boolean(starred)}
                aria-label={`Star conversation with ${names}`}
                title={starred ? 'Remove star' : 'Star'}
                className={`absolute bottom-2.5 right-2 inline-flex h-9 w-9 items-center justify-center rounded-md !p-0 transition hover:bg-ms-line/60 focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100 ${
                  starred ? 'text-ms-accent' : 'text-ms-muted opacity-0'
                }`}
              >
                <Star className={`h-[18px] w-[18px] ${starred ? 'fill-current' : ''}`} aria-hidden />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
};

export default ConversationList;
