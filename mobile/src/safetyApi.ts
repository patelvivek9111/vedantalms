import api from '@web/services/api';
import { helpApi } from '@web/pages/help/helpApi';

export type Person = { _id: string; firstName?: string; lastName?: string; profilePicture?: string };

export const blockedPeople = async (): Promise<Person[]> => (await api.get('/inbox/blocks')).data.data;
export const block = (id: string) => api.put(`/inbox/blocks/${id}`);
export const unblock = (id: string) => api.delete(`/inbox/blocks/${id}`);

/** A report goes to the school's help desk, where staff already answer and pass things on to MySl8te. */
export const report = (what: { kind: 'message' | 'post'; name: string; reason: string; details: string; quoted: string }) =>
  helpApi.create(
    {
      topic: 'other',
      impact: 'question',
      subject: `Report: ${what.reason}`.slice(0, 160),
      message: [
        `Reported ${what.kind === 'message' ? 'message' : 'discussion post'} by ${what.name}.`,
        `Reason: ${what.reason}`,
        what.details && `Details: ${what.details}`,
        `What it says:\n${what.quoted || '(only a file or picture)'}`,
      ]
        .filter(Boolean)
        .join('\n\n')
        .slice(0, 5000),
      page: `${window.location.pathname}${window.location.search}`.slice(0, 300),
      browser: 'MySl8te iPhone app',
      screen: `${window.innerWidth}x${window.innerHeight}`,
    },
    []
  );
