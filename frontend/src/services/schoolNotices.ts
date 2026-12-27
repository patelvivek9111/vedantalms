import api from './api';

export type SchoolNoticeCategory = 'general' | 'event' | 'holiday' | 'exam' | 'fees' | 'urgent';

export type SchoolNotice = {
  _id: string;
  title: string;
  body: string;
  category: SchoolNoticeCategory;
  sentAt: string;
  readAt: string | null;
};

export const SCHOOL_NOTICE_CATEGORY: Record<SchoolNoticeCategory, string> = {
  general: 'General',
  event: 'Event',
  holiday: 'Holiday',
  exam: 'Exam',
  fees: 'Fees',
  urgent: 'Urgent',
};

const NOTICE_ROLES = new Set([
  'student',
  'teacher',
  'teaching_assistant',
  'admin',
  'registrar',
  'department_admin',
]);

export function canReadSchoolNotices(role?: string) {
  return Boolean(role && NOTICE_ROLES.has(role));
}

export async function fetchSchoolNotices(): Promise<SchoolNotice[]> {
  const res = await api.get('/sis/circulars/inbox');
  return Array.isArray(res.data?.data) ? res.data.data : [];
}

export async function markSchoolNoticeRead(id: string) {
  await api.post(`/sis/circulars/${id}/read`);
}
