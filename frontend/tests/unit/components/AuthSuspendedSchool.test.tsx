import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('@/services/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));

import api from '@/services/api';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';
import { getStoredInstitutionCode, setStoredInstitutionCode } from '@/utils/institutionSession';

const get = api.get as unknown as ReturnType<typeof vi.fn>;
const Who = () => {
  const { user, loading } = useAuth();
  return <p>{loading ? 'loading' : (user?.role ?? 'nobody')}</p>;
};
const answer = (role: string) => (_url: string, config?: { headers?: Record<string, string> }) =>
  config?.headers?.['X-Account-Code'] === ''
    ? Promise.resolve({ data: { success: true, user: { _id: 'u1', firstName: 'A', lastName: 'B', email: 'a@example.com', role } } })
    : Promise.reject({ response: { status: 403, data: { code: 'INSTITUTION_SUSPENDED' } } });

describe('opening the link of a suspended school while signed in', () => {
  beforeEach(() => setStoredInstitutionCode('HILL'));
  afterEach(() => sessionStorage.clear());

  it('keeps the MySl8te team signed in and forgets the school', async () => {
    get.mockImplementation(answer('platform_admin'));
    render(<AuthProvider><Who /></AuthProvider>);
    expect(await screen.findByText('platform_admin')).toBeInTheDocument();
    expect(getStoredInstitutionCode()).toBeNull();
  });

  it('does not let anyone else in through it', async () => {
    get.mockImplementation(answer('teacher'));
    render(<AuthProvider><Who /></AuthProvider>);
    expect(await screen.findByText('nobody')).toBeInTheDocument();
    expect(getStoredInstitutionCode()).toBe('HILL');
  });
});
