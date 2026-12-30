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

/** `theirs` is the same thing in the words staff read. */
export const IMPACTS: { id: Impact; label: string; theirs: string; short: string }[] = [
  { id: 'question', label: 'I have a question', theirs: 'They have a question', short: 'Question' },
  { id: 'blocked', label: 'I cannot do my work', theirs: 'They cannot do their work', short: 'Cannot work' },
  { id: 'many', label: 'Several people have this problem', theirs: 'Several people have this problem', short: 'Several people' },
];

export type Priority = 'urgent' | 'high' | 'normal' | 'low';
export const PRIORITIES: { id: Priority; label: string }[] = [
  { id: 'urgent', label: 'Urgent' },
  { id: 'high', label: 'High' },
  { id: 'normal', label: 'Normal' },
  { id: 'low', label: 'Low' },
];
export const priorityLabel = (id?: string) => PRIORITIES.find((p) => p.id === id)?.label ?? 'Normal';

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

export type RequestEvent = {
  at: string;
  byName: string;
  what: 'status' | 'assignee' | 'priority' | 'topic' | 'tags' | 'logged' | 'merged';
  to: string;
};

export type RequestDetail = RequestSummary & {
  viewer: 'requester' | 'school' | 'platform';
  school: { name: string; code: string } | null;
  escalatedAt: string | null;
  solvedAt: string | null;
  messages: RequestMessage[];
  /** Goes up with every saved change, so an open page can tell that it is out of date. */
  version: number;
  mergedInto: { number: number; id: string | null } | null;
  rating: { good: boolean; comment: string } | null;
  /** When a reply is expected, if the desk shares its reply times. */
  replyBy: string | null;
  requester?: { name: string; email: string; role: string; signedIn: boolean };
  assignee?: { id: string; name: string } | null;
  context?: { page?: string; browser?: string; screen?: string };
  priority?: Priority;
  tags?: string[];
  dueAt?: string | null;
  loggedBy?: string;
  history?: RequestEvent[];
  others?: { total: number; recent: { id: string; number: number; subject: string; status: RequestStatus; canMerge: boolean }[] };
};

export type DeskView = 'open' | 'escalated' | 'late' | 'unassigned' | 'mine' | 'waiting' | 'platform' | 'solved' | 'all';
export type DeskSort = 'due' | 'newest' | 'oldest' | 'active' | 'priority';

export type DeskRow = RequestSummary & {
  priority: Priority;
  tags: string[];
  dueAt: string | null;
  solvedAt: string | null;
  from: string;
  role: string;
  assignee: string | null;
  school: string | null;
  /** How a school's request reached MySl8te. Empty when it started there. */
  escalatedBy: 'school' | 'late' | null;
};

export type DeskQuery = Partial<Record<'view' | 'q' | 'topic' | 'priority' | 'assignee' | 'tag' | 'school' | 'sort' | 'page', string>>;

export type DeskList = {
  view: DeskView;
  sort: DeskSort;
  page: number;
  pages: number;
  total: number;
  counts: Partial<Record<DeskView, number>>;
  requests: DeskRow[];
};

export type Named = { id: string; name: string };
export type DeskChoices = { staff: Named[]; tags: string[]; schools: Named[] };
export type DeskPerson = Named & { email: string; role: string };
export type DeskChange = { status?: RequestStatus; priority?: Priority; topic?: string; assigneeId?: string | null; tags?: string[]; addTag?: string };
export type SavedReply = { id: string; title: string; body: string; uses: number };

export type DeskConfig = {
  canEdit: boolean;
  saved: boolean;
  timezone: string;
  allDay: boolean;
  /** Sunday first. */
  days: { open: boolean; from: string; to: string }[];
  holidays: string[];
  /** Working minutes. */
  targets: Record<Priority, number>;
  showTarget: boolean;
  lateReminders: boolean;
  shareEvenly: boolean;
  topicOwners: { topic: string; userId: string }[];
  autoSolveDays: number;
  alertEmail: string;
  staff: Named[];
};

export type ReportTotals = {
  asked: number;
  solved: number;
  firstReplyMinutes: number | null;
  onTime: number | null;
  solveMinutes: number | null;
  rated: number;
  good: number;
};

export type DeskReport = {
  open: number;
  late: number;
  totals: ReportTotals;
  before: ReportTotals;
  askedAt: number[];
  solvedAt: number[];
  topics: { topic: string; n: number }[];
  people: (Named & { solved: number; rated: number; good: number; firstReplyMinutes: number | null })[] | null;
  schools: (Named & { asked: number; passedOn: number; open: number; late: number })[] | null;
};

export type MyRequests = { page: number; pages: number; total: number; all: number; requests: RequestSummary[] };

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
  guestRating: (token: string, body: { good: boolean; comment?: string }) =>
    data<RequestDetail>(api.post('/support/guest/rating', body, guest(token))),

  settings: () => data<SupportSettings>(api.get('/support/settings')),
  saveSettings: (body: Partial<SupportSettings>) => data<SupportSettings>(api.put('/support/settings', body)),
  mine: (params: { show?: string; q?: string; page?: string } = {}) => data<MyRequests>(api.get('/support/requests', { params })),
  create: (form: RequestForm, files: File[]) => data<RequestDetail>(post('/support/requests', form, files)),
  request: (id: string) => data<RequestDetail>(api.get(`/support/requests/${id}`)),
  reply: (id: string, fields: { body: string; internal?: boolean; status?: RequestStatus; solved?: boolean; savedReplyId?: string }, files: File[] = []) =>
    data<RequestDetail>(post(`/support/requests/${id}/messages`, fields, files)),
  update: (id: string, body: DeskChange) =>
    data<RequestDetail>(api.patch(`/support/requests/${id}`, body)),
  staff: (id: string) => data<{ id: string; name: string }[]>(api.get(`/support/requests/${id}/staff`)),
  escalate: (id: string, note: string) => data<RequestDetail>(api.post(`/support/requests/${id}/escalate`, { note })),
  sendBack: (id: string, note: string) => data<{ moved: true }>(api.post(`/support/requests/${id}/send-back`, { note })),
  file: async (id: string, fileId: string) =>
    (await api.get(`/support/requests/${id}/files/${fileId}`, { responseType: 'blob' })).data as Blob,
  rate: (id: string, body: { good: boolean; comment?: string }) => data<RequestDetail>(api.post(`/support/requests/${id}/rating`, body)),
  pulse: (id: string, body: { typing?: boolean; leaving?: boolean }) =>
    data<{ version: number; others: { name: string; typing: boolean }[] }>(api.post(`/support/requests/${id}/pulse`, body)),
  merge: (id: string, intoId: string) => data<RequestDetail>(api.post(`/support/requests/${id}/merge`, { intoId })),

  desk: (params: DeskQuery) => data<DeskList>(api.get('/support/desk', { params })),
  deskWaiting: () => data<{ open: number }>(api.get('/support/desk/waiting')),
  deskChoices: () => data<DeskChoices>(api.get('/support/desk/choices')),
  deskPeople: (q: string) => data<DeskPerson[]>(api.get('/support/desk/people', { params: { q } })),
  deskCreate: (body: { personId: string; topic: string; impact: Impact; subject: string; message: string }) =>
    data<RequestDetail>(api.post('/support/desk/requests', body)),
  deskBulk: (ids: string[], change: DeskChange) =>
    data<{ done: number; failed: { id: string; message: string }[] }>(api.post('/support/desk/bulk', { ids, change })),
  deskExport: async (params: DeskQuery) => (await api.get('/support/desk/export', { params, responseType: 'blob' })).data as Blob,
  deskReport: (from: Date, to: Date) => data<DeskReport>(api.get('/support/desk/report', { params: { from: from.toISOString(), to: to.toISOString() } })),
  deskConfig: () => data<DeskConfig>(api.get('/support/desk/config')),
  saveDeskConfig: (body: DeskConfig) => data<DeskConfig>(api.put('/support/desk/config', body)),
  savedReplies: () => data<SavedReply[]>(api.get('/support/desk/saved-replies')),
  addSavedReply: (body: { title: string; body: string }) => data<SavedReply>(api.post('/support/desk/saved-replies', body)),
  updateSavedReply: (id: string, body: { title: string; body: string }) => data<SavedReply>(api.put(`/support/desk/saved-replies/${id}`, body)),
  removeSavedReply: (id: string) => data(api.delete(`/support/desk/saved-replies/${id}`)),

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

export const ARRIVED = { school: 'Passed on by the school', late: 'The school did not reply in time' } as const;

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
