import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import axios from 'axios';
import {
  AdminUserManagement,
  canSuspend,
  fetchAllSchoolUsers,
  schoolDirectoryUsers,
} from '@/pages/AdminUserManagement';

vi.mock('axios');
vi.mock('@/services/api', () => ({ getImageUrl: (p: string) => p, default: {} }));
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: vi.fn(() => ({ user: { _id: 'a1', firstName: 'Ada', lastName: 'Admin', role: 'admin' }, logout: vi.fn(), setUser: vi.fn() })),
}));
vi.mock('@/contexts/ThemeContext', () => ({ useTheme: vi.fn(() => ({ theme: 'light', setTheme: vi.fn() })) }));

const mockedAxios = axios as any;

const u = (id: string, extra: Record<string, unknown> = {}) => ({
  _id: id, firstName: `First${id}`, lastName: `Last${id}`, email: `${id}@example.com`,
  role: 'student', status: 'active', createdAt: '2026-01-01T00:00:00Z', lastLogin: null, ...extra,
});

describe('admin user list', () => {
  beforeEach(() => {
    mockedAxios.get.mockReset();
  });

  it('keeps users who never signed in and drops platform operators', () => {
    const rows = schoolDirectoryUsers([
      u('never'),
      u('blank', { lastLogin: '' }),
      u('seen', { lastLogin: '2026-12-01T00:00:00Z' }),
      u('ops', { role: 'platform_admin' }),
    ] as any);
    expect(rows.map((r) => r._id)).toEqual(['never', 'blank', 'seen']);
  });

  it('offers suspend to active and inactive users, not to suspended ones', () => {
    expect(canSuspend({ status: 'active' })).toBe(true);
    expect(canSuspend({ status: 'inactive' })).toBe(true);
    expect(canSuspend({ status: 'suspended' })).toBe(false);
  });

  it('loads every page with the current filters', async () => {
    mockedAxios.get
      .mockResolvedValueOnce({ data: { success: true, data: [u('1'), u('2')], pagination: { page: 1, totalPages: 3 } } })
      .mockResolvedValueOnce({ data: { success: true, data: [u('3')], pagination: { page: 2, totalPages: 3 } } })
      .mockResolvedValueOnce({ data: { success: true, data: [u('4')], pagination: { page: 3, totalPages: 3 } } });
    const rows = await fetchAllSchoolUsers({ role: 'student', status: 'inactive', search: 'ann' }, {});
    expect(rows.map((r) => r._id)).toEqual(['1', '2', '3', '4']);
    expect(mockedAxios.get).toHaveBeenCalledTimes(3);
    const urls = mockedAxios.get.mock.calls.map((c: any[]) => new URL(c[0], 'http://x'));
    urls.forEach((url: URL, i: number) => {
      expect(url.searchParams.get('page')).toBe(String(i + 1));
      expect(url.searchParams.get('limit')).toBe('200');
      expect(url.searchParams.get('role')).toBe('student');
      expect(url.searchParams.get('status')).toBe('inactive');
      expect(url.searchParams.get('search')).toBe('ann');
    });
  });

  it('stops after one request when there is a single page', async () => {
    mockedAxios.get.mockResolvedValueOnce({ data: { success: true, data: [u('1')], pagination: { page: 1, totalPages: 1 } } });
    await fetchAllSchoolUsers({ role: 'all', status: 'all', search: '' }, {});
    expect(mockedAxios.get).toHaveBeenCalledTimes(1);
  });

  it('shows a never-signed-in user and a suspend button for an inactive user', async () => {
    mockedAxios.get.mockResolvedValue({
      data: {
        success: true,
        data: [u('new', { firstName: 'Neha', lastName: 'Never' }), u('idle', { firstName: 'Ivan', lastName: 'Idle', status: 'inactive' })],
        pagination: { page: 1, totalPages: 1 },
      },
    });
    render(
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <AdminUserManagement />
      </MemoryRouter>
    );
    await waitFor(() => expect(screen.getAllByText(/Neha/).length).toBeGreaterThan(0));
    expect(screen.getAllByText('Never').length).toBeGreaterThan(0);
    expect(screen.getAllByLabelText('Suspend Ivan Idle').length).toBeGreaterThan(0);
    expect(screen.queryByLabelText('Activate Ivan Idle')).toBeNull();
  });
});
