import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

vi.mock('@/pages/registrar/registrarApi', () => ({
  registrarGet: vi.fn(),
  registrarPost: vi.fn(),
  registrarPatch: vi.fn(),
  registrarUrl: (p: string) => p,
  registrarAuthHeaders: () => ({}),
  downloadCsv: vi.fn(),
}));
vi.mock('axios', () => ({ default: { get: vi.fn(), post: vi.fn(), put: vi.fn() } }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { role: 'registrar' }, logout: vi.fn() }) }));

import axios from 'axios';
import { registrarGet, registrarPatch, registrarPost } from '@/pages/registrar/registrarApi';
import { RegistrarTransport } from '@/pages/registrar/RegistrarTransport';
import { BusTracker } from '@/pages/public/BusTracker';
import { BusTab } from '@/pages/parent/ParentHome';
import type { Route as BusRoute } from '@/pages/registrar/transportApi';

const get = registrarGet as unknown as ReturnType<typeof vi.fn>;
const post = registrarPost as unknown as ReturnType<typeof vi.fn>;
const patch = registrarPatch as unknown as ReturnType<typeof vi.fn>;
const ax = axios as unknown as { get: ReturnType<typeof vi.fn>; post: ReturnType<typeof vi.fn> };

const route = (over: Partial<BusRoute> = {}): BusRoute => ({
  _id: 'r1', name: 'Route 1', code: 'R1', active: true, trackingToken: 'tok_abcdefghijklmnopqrstuvwx', alertRadiusMeters: 800, seats: 1, live: true,
  vehicle: { number: 'KA01AB1234', capacity: 40, driverName: 'Suresh', driverPhone: '9811111111', attendantName: '', attendantPhone: '' },
  stops: [{ _id: 'st1', name: 'MG Road', order: 0, pickupTime: '07:30', dropTime: '15:10', lat: 12.97, lng: 77.6, fee: 1200000 }],
  lastPosition: { lat: 12.96, lng: 77.59, speedKmh: 20, at: new Date().toISOString() },
  trip: { direction: 'pickup', startedAt: new Date().toISOString() },
  ...over,
});

beforeEach(() => vi.clearAllMocks());

describe('Transport desk', () => {
  it('creates a route with stops, reading a pasted map position and the fee in rupees', async () => {
    get.mockResolvedValue({ data: [] });
    post.mockResolvedValue({ data: route() });
    render(<RegistrarTransport />);
    fireEvent.click(await screen.findByRole('button', { name: 'New route' }));
    fireEvent.change(screen.getByLabelText('Route name *'), { target: { value: 'Route 1' } });
    fireEvent.change(screen.getByLabelText('Seats'), { target: { value: '32' } });
    fireEvent.change(screen.getByLabelText('Stop 1 name'), { target: { value: 'MG Road' } });
    fireEvent.change(screen.getByLabelText('Stop 1 map position'), { target: { value: '12.9756, 77.6066' } });
    fireEvent.change(screen.getByLabelText('Stop 1 yearly fee'), { target: { value: '12000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add stop' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save route' }));
    await waitFor(() => expect(post).toHaveBeenCalled());
    const body = post.mock.calls[0][1];
    expect(post.mock.calls[0][0]).toBe('/api/sis/transport/routes');
    expect(body.vehicle.capacity).toBe(32);
    expect(body.stops).toHaveLength(1);
    expect(body.stops[0]).toMatchObject({ name: 'MG Road', lat: 12.9756, lng: 77.6066, fee: 1200000, order: 0 });
  });

  it('shows a live bus, its tracking link as a QR code, and seats students', async () => {
    get.mockImplementation(async (path: string) => {
      if (path === '/api/sis/transport/routes') return { data: [route()] };
      if (path === '/api/sis/transport/routes/r1/roster') return { data: { route: route(), stops: [{ ...route().stops[0], students: [] }] } };
      if (path === '/api/sis/transport/unseated') return { data: [{ _id: 's1', firstName: 'Asha', lastName: 'Rao', admissionNumber: 'S-1', classLevel: '5', section: 'A' }] };
      return { data: [] };
    });
    post.mockResolvedValue({ data: {} });
    render(<RegistrarTransport />);
    expect(await screen.findByRole('link', { name: /live just now/ })).toBeTruthy();
    expect(screen.getByText(/on a morning trip/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open Route 1' }));
    expect(await screen.findByLabelText('Tracking link code')).toBeTruthy();
    expect(screen.getByText(/\/bus\/tok_abcdefghijklmnopqrstuvwx$/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    fireEvent.click(await screen.findByRole('button', { name: /\+ Asha Rao · S-1/ }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/api/sis/transport/seats', { studentId: 's1', routeId: 'r1', stopId: 'st1' }));
    expect(await screen.findByText('Asha added.')).toBeTruthy();
    expect(patch).not.toHaveBeenCalled();
  });
});

describe('Bus tracker (attendant’s phone)', () => {
  const geo = { watchPosition: vi.fn(), clearWatch: vi.fn() };
  beforeEach(() => {
    Object.defineProperty(navigator, 'geolocation', { value: geo, configurable: true });
  });
  afterEach(() => vi.useRealTimers());
  const view = (trip: unknown) => ({
    route: { name: 'Route 1', code: 'R1', vehicle: { number: 'KA01' } },
    trip,
    stops: [{ _id: 'st1', name: 'MG Road', pickupTime: '07:30', dropTime: '15:10', students: [{ _id: 's1', name: 'Asha R.', classLabel: '5-A', status: null }] }],
  });
  const renderAt = () =>
    render(
      <MemoryRouter initialEntries={['/bus/tok_abcdefghijklmnopqrstuvwx']}>
        <Routes>
          <Route path="/bus/:token" element={<BusTracker />} />
        </Routes>
      </MemoryRouter>
    );

  it('starts a trip, sends the phone’s location, and marks a student boarded', async () => {
    let trip: unknown = null;
    ax.get.mockImplementation(async () => ({ data: { data: view(trip) } }));
    ax.post.mockImplementation(async (url: string) => {
      if (url.endsWith('/trip')) trip = { _id: 't1', direction: 'pickup', startedAt: new Date().toISOString() };
      return { data: { data: { tracked: true, trip: true, alerted: 0 } } };
    });
    geo.watchPosition.mockImplementation((ok: (p: unknown) => void) => {
      ok({ coords: { latitude: 12.97, longitude: 77.6, speed: 5 } });
      return 7;
    });
    renderAt();
    fireEvent.click(await screen.findByRole('button', { name: 'Start morning pick-up' }));
    await waitFor(() => expect(ax.post).toHaveBeenCalledWith(expect.stringMatching(/\/api\/public\/transport\/track\/tok_abcdefghijklmnopqrstuvwx\/trip$/), { direction: 'pickup' }));
    expect(await screen.findByText(/Morning pick-up running/)).toBeTruthy();
    await waitFor(() => expect(ax.post).toHaveBeenCalledWith(expect.stringMatching(/\/position$/), { lat: 12.97, lng: 77.6, speedKmh: 18 }));
    fireEvent.click(screen.getByRole('button', { name: 'Boarded: Asha R.' }));
    await waitFor(() => expect(ax.post).toHaveBeenCalledWith(expect.stringMatching(/\/mark$/), { studentId: 's1', kind: 'boarded' }));
  });

  it('says so when the link does not work', async () => {
    ax.get.mockRejectedValue({ response: { status: 404 } });
    renderAt();
    expect(await screen.findByText(/This tracking link does not work/)).toBeTruthy();
  });
});

describe('Parent: bus', () => {
  it('shows the stop, crew phones, distance and today’s boarding', async () => {
    get.mockResolvedValue({
      data: {
        seat: { direction: 'both' },
        route: { name: 'Route 1', code: 'R1', vehicle: { number: 'KA01', capacity: 40, driverName: 'Suresh', driverPhone: '9811111111', attendantName: 'Lata', attendantPhone: '9822222222' } },
        stop: { name: 'MG Road', pickupTime: '07:30', dropTime: '15:10', lat: 12.97, lng: 77.6 },
        trip: { direction: 'pickup', startedAt: new Date().toISOString() },
        position: { lat: 12.96, lng: 77.59, speedKmh: 20, at: new Date().toISOString() },
        distanceMeters: 1500,
        today: [{ kind: 'boarded', at: new Date().toISOString(), direction: 'pickup' }],
      },
    });
    render(<BusTab id="s1" />);
    expect(await screen.findByText('MG Road')).toBeTruthy();
    expect(screen.getByRole('link', { name: '9811111111' }).getAttribute('href')).toBe('tel:9811111111');
    expect(document.body.textContent).toMatch(/about 1.5 km from your stop/);
    expect(screen.getByText(/Boarded the bus/)).toBeTruthy();
    expect(get).toHaveBeenCalledWith('/api/parent/children/s1/transport');
  });

  it('says when the child does not use the bus', async () => {
    get.mockResolvedValue({ data: { seat: null } });
    render(<BusTab id="s1" />);
    expect(await screen.findByText('Your child does not use the school bus.')).toBeTruthy();
  });
});
