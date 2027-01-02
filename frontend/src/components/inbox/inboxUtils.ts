import { format, isThisYear, isToday, isYesterday } from 'date-fns';
import { stripHtmlToText } from '../../utils/htmlUtils';

export function parseThreadSubject(subject: string) {
  const parts = subject.split(' — ');
  if (parts.length < 2) {
    return { context: null as string | null, title: subject };
  }
  return { context: parts[0], title: parts.slice(1).join(' — ') };
}

export function getOtherParticipantNames(conversation: any, currentUserId: string) {
  const others = (conversation?.participants || []).filter(
    (p: any) => p._id?.toString() !== currentUserId?.toString()
  );
  return others
    .map((p: any) =>
      p.firstName && p.lastName
        ? `${p.firstName} ${p.lastName}`.trim()
        : p.firstName || p.lastName || p.email || 'Former user'
    )
    .join(', ');
}

export const getInitials = (user: any) => {
  if (!user) return '?';
  if (user.firstName && user.lastName) return (user.firstName[0] + user.lastName[0]).toUpperCase();
  if (user.firstName) return user.firstName[0].toUpperCase();
  if (user.lastName) return user.lastName[0].toUpperCase();
  if (user.email) return user.email[0].toUpperCase();
  return '?';
};

/** Time for today, then the day, with the year once it is no longer this one. */
export function formatListDate(value: string | Date) {
  const date = new Date(value);
  if (isToday(date)) return format(date, 'h:mm aaa');
  if (isYesterday(date)) return 'Yesterday';
  return format(date, isThisYear(date) ? 'MMM d' : 'MMM d, yyyy');
}

/** Message text with its paragraph and line breaks kept; tags alone would run the words together. */
function messageLines(body: string | undefined | null) {
  return (body || '')
    .split(/<br\s*\/?>|<\/(?:p|div|li|h[1-6]|blockquote|tr)>|\r?\n/i)
    .map((line) => stripHtmlToText(line))
    .filter(Boolean);
}

export function formatMessagePreview(body: string | undefined | null, maxLength = 80): string {
  const text = messageLines(body).join(' ');
  if (!text) return '';
  if (text.length <= maxLength) return text;
  return `${text.substring(0, maxLength)}…`;
}

export const FOLDER_OPTIONS = [
  { value: 'inbox', label: 'Inbox' },
  { value: 'sent', label: 'Sent' },
  { value: 'archived', label: 'Archived' },
  { value: 'favorite', label: 'Starred' },
  { value: 'deleted', label: 'Deleted' },
  { value: 'notices', label: 'Notices' },
] as const;

export function buildForwardSubject(subject: string): string {
  const trimmed = (subject || '').trim();
  if (!trimmed) return 'Fwd: ';
  if (/^fwd:\s/i.test(trimmed)) return trimmed;
  if (/^re:\s/i.test(trimmed)) return trimmed.replace(/^re:\s/i, 'Fwd: ');
  return `Fwd: ${trimmed}`;
}

function formatMessageSender(msg: { senderId?: { firstName?: string; lastName?: string; email?: string } }): string {
  const sender = msg.senderId;
  if (!sender) return 'Unknown';
  const name = `${sender.firstName || ''} ${sender.lastName || ''}`.trim();
  return name || sender.email || 'Unknown';
}

/** Plain-text body for compose when forwarding a thread. */
export function buildForwardBody(messages: Array<{ body?: string; bodyHtml?: string; createdAt?: string; senderId?: any }>, conversation: { subject?: string }): string {
  const { title } = parseThreadSubject(conversation?.subject || '');
  const subjectLine = title || conversation?.subject || '(no subject)';
  const lines: string[] = ['', '---------- Forwarded message ----------'];
  for (const msg of messages) {
    const body = messageLines(msg.bodyHtml ?? msg.body).join('\n');
    const date = msg.createdAt ? format(new Date(msg.createdAt), 'PPpp') : '';
    lines.push(`From: ${formatMessageSender(msg)}`);
    if (date) lines.push(`Date: ${date}`);
    lines.push(`Subject: ${subjectLine}`);
    lines.push('');
    lines.push(body);
    lines.push('');
  }
  return lines.join('\n').trimStart();
}
