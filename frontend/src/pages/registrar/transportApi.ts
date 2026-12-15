import axios from 'axios';
import { API_URL } from '../../config';
import { registrarGet, registrarPatch, registrarPost } from './registrarApi';

export type Stop = { _id?: string; name: string; order: number; pickupTime: string; dropTime: string; lat: number | null; lng: number | null; fee: number };
export type Vehicle = { number: string; capacity: number; driverName: string; driverPhone: string; attendantName: string; attendantPhone: string };
export type Position = { lat: number | null; lng: number | null; speedKmh: number | null; at: string | null };
export type Route = {
  _id: string;
  name: string;
  code: string;
  vehicle: Vehicle;
  stops: Stop[];
  active: boolean;
  trackingToken: string;
  alertRadiusMeters: number;
  lastPosition?: Position;
  seats: number;
  live: boolean;
  trip?: { direction: 'pickup' | 'drop'; startedAt: string } | null;
};
export type MiniStudent = { _id: string; firstName: string; lastName?: string; admissionNumber: string; classLevel?: string; section?: string };
export type Roster = { route: Route; stops: (Stop & { students: { allocationId: string; direction: string; student: MiniStudent }[] })[] };
export type TrackerView = {
  route: { name: string; code: string; vehicle: { number: string } };
  trip: { _id: string; direction: 'pickup' | 'drop'; startedAt: string } | null;
  stops: { _id: string; name: string; pickupTime: string; dropTime: string; students: { _id: string; name: string; classLabel: string; status: 'boarded' | 'dropped' | 'absent' | null }[] }[];
};
export type ChildTransport =
  | { seat: null }
  | {
      seat: { direction: string };
      route: { name: string; code: string; vehicle: Vehicle };
      stop: { name: string; pickupTime: string; dropTime: string; lat: number | null; lng: number | null } | null;
      trip: { direction: 'pickup' | 'drop'; startedAt: string } | null;
      position: Position | null;
      distanceMeters: number | null;
      today: { kind: string; at: string; direction: string }[];
    };

const b = '/api/sis/transport';
export const transportApi = {
  routes: () => registrarGet<{ data: Route[] }>(`${b}/routes`),
  createRoute: (body: Partial<Route>) => registrarPost<{ data: Route }>(`${b}/routes`, body),
  updateRoute: (id: string, body: Partial<Route>) => registrarPatch<{ data: Route }>(`${b}/routes/${id}`, body),
  newLink: (id: string) => registrarPost<{ data: { trackingToken: string } }>(`${b}/routes/${id}/tracking-link`),
  roster: (id: string) => registrarGet<{ data: Roster }>(`${b}/routes/${id}/roster`),
  unseated: (q: string) => registrarGet<{ data: MiniStudent[] }>(`${b}/unseated`, { q }),
  seat: (body: { studentId: string; routeId: string; stopId: string; direction?: string }) => registrarPost(`${b}/seats`, body),
  unseat: (allocationId: string) => registrarPost(`${b}/seats/${allocationId}/remove`),
};

const track = (token: string) => `${API_URL}/api/public/transport/track/${encodeURIComponent(token)}`;
export const trackerApi = {
  view: async (token: string) => (await axios.get(track(token))).data.data as TrackerView,
  start: async (token: string, direction: 'pickup' | 'drop') => (await axios.post(`${track(token)}/trip`, { direction })).data.data,
  end: async (token: string) => (await axios.post(`${track(token)}/trip/end`)).data.data,
  position: async (token: string, p: { lat: number; lng: number; speedKmh?: number | null }) => (await axios.post(`${track(token)}/position`, p)).data.data as { tracked: boolean; trip: boolean; alerted: number },
  mark: async (token: string, studentId: string, kind: 'boarded' | 'dropped' | 'absent') => (await axios.post(`${track(token)}/mark`, { studentId, kind })).data.data,
};

export const trackingUrl = (token: string) => `${window.location.origin}/bus/${token}`;
export const mapsLink = (lat: number, lng: number) => `https://www.google.com/maps?q=${lat},${lng}`;
export const ago = (d?: string | null) => {
  if (!d) return '';
  const m = Math.round((Date.now() - new Date(d).getTime()) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
};
