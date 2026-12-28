import type { RequestDetail } from '../helpApi';

export const REPLY_WORDS = [
  { word: '{name}', means: 'first name of the person who asked' },
  { word: '{number}', means: 'request number' },
  { word: '{school}', means: 'school name' },
  { word: '{me}', means: 'your first name' },
];

/** Puts the details of a request into a saved reply. Braces that are not one of our words stay as typed. */
export function fillReply(body: string, request: RequestDetail, me = ''): string {
  const values: Record<string, string> = {
    '{name}': request.requester?.name.split(' ')[0] ?? '',
    '{number}': String(request.number),
    '{school}': request.school?.name ?? 'your school',
    '{me}': me,
  };
  return body.replace(/\{(name|number|school|me)\}/g, (word) => values[word]);
}
