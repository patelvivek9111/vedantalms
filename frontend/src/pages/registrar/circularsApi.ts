import axios from 'axios';
import { registrarAuthHeaders, registrarGet, registrarPatch, registrarPost, registrarUrl } from './registrarApi';

export type Group = 'parents' | 'students' | 'staff';
export type Channel = 'in_app' | 'email' | 'sms' | 'whatsapp';
export type Category = 'general' | 'event' | 'holiday' | 'exam' | 'fees' | 'urgent';

export const GROUP_LABEL: Record<Group, string> = { parents: 'Parents', students: 'Students', staff: 'Staff' };
export const CHANNEL_LABEL: Record<Channel, string> = { in_app: 'In the app', email: 'Email', sms: 'SMS', whatsapp: 'WhatsApp' };
export const CATEGORY_LABEL: Record<Category, string> = { general: 'General', event: 'Event', holiday: 'Holiday', exam: 'Exam', fees: 'Fees', urgent: 'Urgent' };

export type Circular = {
  _id: string;
  title: string;
  body: string;
  category: Category;
  scope: 'school' | 'classes';
  classGroupIds: string[];
  classLabels?: string[];
  groups: Group[];
  channels: Channel[];
  status: 'draft' | 'sent';
  sentAt?: string | null;
  recipientCount: number;
  readCount?: number;
  deliveredCount?: number;
  updatedAt?: string;
};

export type Draft = Pick<Circular, 'title' | 'body' | 'category' | 'scope' | 'classGroupIds' | 'groups' | 'channels'>;

export type Preview = {
  total: number;
  byGroup: Record<Group, number>;
  withAppLogin: number;
  withEmail: number;
  withPhone: number;
  smsReady: boolean;
  whatsappReady: boolean;
};

export type DeliveryRow = {
  _id: string;
  group: Group;
  name: string;
  email: string;
  phone: string;
  userId: string | null;
  readAt: string | null;
  channels: { channel: Channel; status: 'sent' | 'failed' | 'skipped'; reason?: string }[];
};

export type Report = {
  circular: Circular;
  total: number;
  read: number;
  channels: Partial<Record<Channel, { sent: number; failed: number; skipped: number }>>;
  rows: DeliveryRow[];
  page: number;
  pages: number;
};

export type Template = { _id: string; name: string; title: string; body: string; category: Category; dltTemplateId?: string };
export type Notice = { _id: string; title: string; body: string; category: Category; sentAt: string; readAt: string | null; studentIds?: string[] };

export const circularsApi = {
  list: () => registrarGet<{ data: Circular[] }>('/api/sis/circulars'),
  create: (body: Draft) => registrarPost<{ data: Circular }>('/api/sis/circulars', body),
  update: (id: string, body: Partial<Draft>) => registrarPatch<{ data: Circular }>(`/api/sis/circulars/${id}`, body),
  remove: async (id: string) => (await axios.delete(registrarUrl(`/api/sis/circulars/${id}`), { headers: registrarAuthHeaders() })).data,
  preview: (body: Partial<Draft>) => registrarPost<{ data: Preview }>('/api/sis/circulars/preview', body),
  send: (id: string) => registrarPost<{ data: Report }>(`/api/sis/circulars/${id}/send`),
  report: (id: string, params: { filter?: string; page?: number } = {}) => registrarGet<{ data: Report }>(`/api/sis/circulars/${id}/report`, params),
  inbox: () => registrarGet<{ data: Notice[] }>('/api/sis/circulars/inbox'),
  markRead: (id: string) => registrarPost(`/api/sis/circulars/${id}/read`),
  templates: () => registrarGet<{ data: Template[] }>('/api/sis/message-templates'),
  createTemplate: (body: Partial<Template>) => registrarPost<{ data: Template }>('/api/sis/message-templates', body),
  updateTemplate: (id: string, body: Partial<Template>) => registrarPatch<{ data: Template }>(`/api/sis/message-templates/${id}`, body),
  deleteTemplate: async (id: string) => (await axios.delete(registrarUrl(`/api/sis/message-templates/${id}`), { headers: registrarAuthHeaders() })).data,
};
