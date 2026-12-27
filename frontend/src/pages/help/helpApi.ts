import api from '../../services/api';

export type RequestStatus = 'open' | 'waiting' | 'solved';
export type RequestLevel = 'school' | 'platform';
export type Impact = 'question' | 'blocked' | 'many';
export type RequestTopic = 'sign-in' | 'courses' | 'grades' | 'office' | 'fees' | 'parents' | 'files' | 'account' | 'other';

export const REQUEST_TOPICS: { id: RequestTopic; label: string }[] = [
  { id: 'sign-in', label: 'Signing in or passwords' },
  { id: 'courses', label: 'Courses, assignments or quizzes' },
  { id: 'grades', label: 'Grades or report cards' },
  { id: 'files', label: 'Files or uploads' },
  { id: 'account', label: 'My account or messages' },
  { id: 'parents', label: 'Parent app' },
  { id: 'fees', label: 'Fees or receipts' },
  { id: 'office', label: 'Office work or student records' },
  { id: 'other', label: 'Something else' },
];

export const topicLabel = (id: string) => REQUEST_TOPICS.find((t) => t.id === id)?.label ?? 'Something else';

export const IMPACTS: { id: Impact; label: string; short: string }[] = [
  { id: 'question', label: 'I have a question', short: 'Question' },
  { id: 'blocked', label: 'I cannot do my work', short: 'Cannot work' },
  { id: 'many', label: 'Several people have this problem', short: 'Several people' },
];

export type RequestFile = { id: string; name: string; type: string; size: number };

export type RequestMessage = {
  id: string;
  from: 'requester' | 'school' | 'platform' | 'system';
  authorName: string;
  body: string;
  internal: boolean;
  createdAt: string;
  files: RequestFile[];
};

export type RequestSummary = {
  id: string;
  number: number;
  subject: string;
  topic: RequestTopic;
  impact: Impact;
  status: RequestStatus;
  level: RequestLevel;
  createdAt: string;
  lastActivityAt: string;
};

export type RequestDetail = RequestSummary & {
  viewer: 'requester' | 'school' | 'platform';
  school: { name: string; code: string } | null;
  escalatedAt: string | null;
  solvedAt: string | null;
  messages: RequestMessage[];
  requester?: { name: string; email: string; role: string; signedIn: boolean };
  assignee?: { id: string; name: string } | null;
  context?: { page?: string; browser?: string; screen?: string };
};

export type DeskView = 'open' | 'mine' | 'waiting' | 'platform' | 'solved';

export type DeskList = {
  view: DeskView;
  page: number;
  pages: number;
  total: number;
  counts: Partial<Record<DeskView, number>>;
  requests: (RequestSummary & { from: string; role: string; assignee: string | null; school: string | null })[];
};

export type SupportSettings = {
  schoolName: string;
  goesTo: RequestLevel;
  canAnswer: boolean;
  contactName: string;
  email: string;
  phone: string;
  hours: string;
  note: string;
  links: { label: string; url: string }[];
};

export type NoticeState = 'planned' | 'investigating' | 'fixing' | 'resolved';

export type StatusNotice = {
  id: string;
  title: string;
  message: string;
  state: NoticeState;
  startsAt: string;
  updatedAt: string;
  resolvedAt: string | null;
};

export type ServiceStatus = {
  checkedAt: string;
  services: { app: boolean; database: boolean };
  current: StatusNotice[];
  past: StatusNotice[];
};

export type RequestForm = {
  topic: string;
  impact: Impact;
  subject: string;
  message: string;
  page: string;
  browser: string;
  screen: string;
};

export type FeedbackReport = {
  totals: { slug: string; yes: number; no: number }[];
  comments: { id: string; slug: string; helpful: boolean; comment: string; at: string }[];
};

const data = async <T>(call: Promise<{ data: { data: T } }>): Promise<T> => (await call).data.data;

/** Posts plain fields as JSON, or as a form when there are files with them. */
function post(url: string, fields: object, files: File[]) {
  if (files.length === 0) return api.post(url, fields);
  const form = new FormData();
  Object.entries(fields).forEach(([key, value]) => form.append(key, String(value)));
  files.forEach((file) => form.append('files', file));
  // The shared client sends JSON unless told otherwise, which would drop the files.
  return api.post(url, form, { headers: { 'Content-Type': 'multipart/form-data' } });
}

const guest = (token: string) => ({ headers: { 'X-Support-Token': token } });

export const helpApi = {
  status: () => data<ServiceStatus>(api.get('/support/status', { timeout: 70_000 })),
  sendFeedback: (slug: string, body: { helpful: boolean; voter: string; comment?: string }) =>
    data(api.post(`/support/articles/${slug}/feedback`, body)),

  createGuest: (body: RequestForm & { name: string; email: string; schoolCode?: string; website: string }) =>
    data<{ number: number; token: string; level: RequestLevel; school: string | null }>(api.post('/support/guest', body)),
  guestRequest: (token: string) => data<RequestDetail>(api.get('/support/guest', guest(token))),
  guestReply: (token: string, body: { body: string; solved?: boolean }) =>
    data<RequestDetail>(api.post('/support/guest/messages', body, guest(token))),

  settings: () => data<SupportSettings>(api.get('/support/settings')),
  saveSettings: (body: Partial<SupportSettings>) => data<SupportSettings>(api.put('/support/settings', body)),
  mine: () => data<RequestSummary[]>(api.get('/support/requests')),
  create: (form: RequestForm, files: File[]) => data<RequestDetail>(post('/support/requests', form, files)),
  request: (id: string) => data<RequestDetail>(api.get(`/support/requests/${id}`)),
  reply: (id: string, fields: { body: string; internal?: boolean; status?: RequestStatus; solved?: boolean }, files: File[] = []) =>
    data<RequestDetail>(post(`/support/requests/${id}/messages`, fields, files)),
  update: (id: string, body: { status?: RequestStatus; topic?: string; assigneeId?: string | null }) =>
    data<RequestDetail>(api.patch(`/support/requests/${id}`, body)),
  staff: (id: string) => data<{ id: string; name: string }[]>(api.get(`/support/requests/${id}/staff`)),
  escalate: (id: string, note: string) => data<RequestDetail>(api.post(`/support/requests/${id}/escalate`, { note })),
  sendBack: (id: string, note: string) => data<{ moved: true }>(api.post(`/support/requests/${id}/send-back`, { note })),
  file: async (id: string, fileId: string) =>
    (await api.get(`/support/requests/${id}/files/${fileId}`, { responseType: 'blob' })).data as Blob,
  desk: (params: { view: DeskView; q: string; topic: string; page: number }) =>
    data<DeskList>(api.get('/support/desk', { params })),

  createNotice: (body: Pick<StatusNotice, 'title' | 'message' | 'state'>) => data<StatusNotice>(api.post('/support/notices', body)),
  updateNotice: (id: string, body: Pick<StatusNotice, 'title' | 'message' | 'state'>) =>
    data<StatusNotice>(api.patch(`/support/notices/${id}`, body)),
  removeNotice: (id: string) => data(api.delete(`/support/notices/${id}`)),
  feedbackReport: () => data<FeedbackReport>(api.get('/support/article-feedback')),
};

/** The server's own sentence when it sent one, otherwise the fallback. */
export function helpError(err: unknown, fallback: string): string {
  const response = (err as { response?: { status?: number; data?: { message?: unknown } } })?.response;
  if (!response) return 'We could not reach MySl8te. Check your connection and try again.';
  const message = response.data?.message;
  return typeof message === 'string' && message && response.status !== 500 ? message : fallback;
}

export const formatDay = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

export const formatDayTime = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** Statuses as the person who asked sees them, and as the people answering see them. */
export const ASKER_STATUS: Record<RequestStatus, string> = {
  open: 'Waiting for a reply',
  waiting: 'You have a reply',
  solved: 'Solved',
};
export const DESK_STATUS: Record<RequestStatus, string> = {
  open: 'Needs a reply',
  waiting: 'Waiting for them',
  solved: 'Solved',
};
export const NOTICE_STATE: Record<NoticeState, string> = {
  planned: 'Planned work',
  investigating: 'Looking into it',
  fixing: 'Being fixed',
  resolved: 'Fixed',
};
