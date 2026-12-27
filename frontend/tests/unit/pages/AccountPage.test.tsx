import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  put: vi.fn(),
  post: vi.fn(),
  updateUserProfile: vi.fn(),
  updateUserPreferences: vi.fn(),
  getLoginActivity: vi.fn(),
  logout: vi.fn(),
  setTheme: vi.fn(),
  start: {} as Record<string, unknown>,
}));
vi.mock('@/services/api', () => ({
  default: { get: mocks.get, put: mocks.put, post: mocks.post },
  updateUserProfile: mocks.updateUserProfile,
  uploadProfilePicture: vi.fn(),
  updateUserPreferences: mocks.updateUserPreferences,
  getLoginActivity: mocks.getLoginActivity,
  getImageUrl: (path: string) => path,
}));
vi.mock('@/contexts/AuthContext', async () => {
  const { createContext, useContext, useState, createElement } = await import('react');
  const Context = createContext<any>(null);
  return {
    useAuth: () => useContext(Context),
    AuthProvider: ({ children }: any) => {
      const [user, setUser] = useState(mocks.start);
      return createElement(Context.Provider, { value: { user, setUser, logout: mocks.logout } }, children);
    },
  };
});
vi.mock('@/contexts/ThemeContext', () => ({ useTheme: () => ({ theme: 'light', setTheme: mocks.setTheme }) }));
vi.mock('@/components/common/MobileTopNav', () => ({ default: () => null }));
vi.mock('@/components/layout/BurgerMenu', () => ({ BurgerMenu: () => null }));

import { AuthProvider } from '@/contexts/AuthContext';
import AccountPage from '@/pages/AccountPage';
import { deviceName } from '@/components/account/ActivitySection';

const student = { _id: 's1', firstName: 'Asha', lastName: 'Rao', email: 'asha@school.test', role: 'student', bio: 'Reader', admissionNumber: 'A-17' };
const show = (section = '') =>
  render(
    <MemoryRouter initialEntries={[`/account${section && `?section=${section}`}`]}>
      <AuthProvider><AccountPage /></AuthProvider>
    </MemoryRouter>
  );
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.start = student;
  mocks.get.mockResolvedValue({ data: { success: true, user: student } });
  for (const call of [mocks.put, mocks.post, mocks.updateUserProfile, mocks.updateUserPreferences, mocks.logout]) call.mockResolvedValue({ data: {} });
});

describe('AccountPage', () => {
  it('keeps the student ID after refreshing and saving the profile, and lets the bio be cleared', async () => {
    show();
    await waitFor(() => expect(mocks.get).toHaveBeenCalledWith('/auth/me'));
    press('Edit profile');
    type('First name', ' ');
    press('Save');
    expect(screen.getByRole('alert').textContent).toBe('Add your first and last name.');
    type('First name', 'Anya ');
    type('Bio', '');
    press('Save');
    await screen.findByRole('button', { name: 'Edit profile' });
    expect(mocks.updateUserProfile).toHaveBeenCalledWith({ firstName: 'Anya', lastName: 'Rao', bio: '' });
    expect(screen.getAllByText('Anya Rao')).toHaveLength(2);
    expect(screen.getByText('A-17')).toBeTruthy();
    expect(screen.getByText('Not added yet')).toBeTruthy();
  });

  it('drops unsaved changes on cancel', () => {
    show();
    press('Edit profile');
    type('Bio', 'Something else');
    press('Cancel');
    press('Edit profile');
    expect((screen.getByLabelText('Bio') as HTMLTextAreaElement).value).toBe('Reader');
  });

  it('saves the theme', async () => {
    show('settings');
    press('Dark');
    expect(mocks.setTheme).toHaveBeenCalledWith('dark');
    await screen.findByText('Saved.');
    expect(mocks.updateUserPreferences).toHaveBeenCalledWith({ theme: 'dark' });
  });

  it('changes the password, then signs out; a refused password keeps the person signed in', async () => {
    show('settings');
    press('Change password');
    type('Current password', 'old-pass-1');
    type('New password', 'new-pass-1');
    type('New password again', 'new-pass-2');
    press('Change password');
    expect(screen.getByRole('alert').textContent).toBe("The two new passwords don't match.");
    expect(mocks.put).not.toHaveBeenCalled();

    type('New password again', 'new-pass-1');
    mocks.put.mockRejectedValueOnce({ response: { data: { message: 'Current password is incorrect' } } });
    press('Change password');
    await screen.findByText('Current password is incorrect');
    expect(mocks.logout).not.toHaveBeenCalled();

    press('Change password');
    await waitFor(() => expect(mocks.logout).toHaveBeenCalledTimes(1));
    expect(mocks.put).toHaveBeenLastCalledWith('/users/me/password', {
      currentPassword: 'old-pass-1', newPassword: 'new-pass-1', confirmPassword: 'new-pass-1',
    });
  });

  it('asks before signing out everywhere', async () => {
    show('settings');
    press('Sign out everywhere');
    expect(mocks.post).not.toHaveBeenCalled();
    press('Yes, sign out');
    await waitFor(() => expect(mocks.logout).toHaveBeenCalled());
    expect(mocks.post).toHaveBeenCalledWith('/auth/logout-all');
  });

  it('hides sign-in settings in Student View', () => {
    mocks.start = { ...student, studentView: { courseId: 'c1' } };
    show('settings');
    expect(screen.getByRole('button', { name: 'Dark' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Change password' })).toBeNull();
  });

  it('switches a notification off, and back on if saving fails', async () => {
    mocks.get.mockResolvedValue({ data: { success: true, data: { inApp: { messages: true } } } });
    show('notifications');
    const messages = await screen.findByRole('switch', { name: 'Messages' });
    expect(screen.queryByRole('switch', { name: 'New submissions' })).toBeNull();
    fireEvent.click(messages);
    await screen.findByText('Preferences saved.');
    expect(mocks.put.mock.calls[0][1].inApp.messages).toBe(false);
    mocks.put.mockRejectedValueOnce(new Error('offline'));
    fireEvent.click(messages);
    await screen.findByRole('alert');
    expect(messages.getAttribute('aria-checked')).toBe('false');
  });

  it('keeps a student report and library under account', () => {
    show();
    expect(screen.getByRole('link', { name: /Report/ }).getAttribute('href')).toBe('/reports/transcript');
    expect(screen.getByRole('link', { name: /Library/ }).getAttribute('href')).toBe('/my-library');
  });

  it('lists sign-ins, and starts again at page 1 when the period changes', async () => {
    const row = { _id: '1', timestamp: '2026-01-05T10:00:00Z', ipAddress: '10.0.0.1', userAgent: '', success: false, failureReason: 'Invalid password' };
    mocks.getLoginActivity.mockResolvedValue({ data: { data: [row], pagination: { total: 21, pages: 2 } } });
    show('activity');
    await screen.findByText('Wrong password');
    press('Older');
    await waitFor(() => expect(mocks.getLoginActivity).toHaveBeenLastCalledWith(2, 20, 150));
    type('Show activity from', '30');
    await waitFor(() => expect(mocks.getLoginActivity).toHaveBeenLastCalledWith(1, 20, 30));
  });

  it.each([
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36 Edg/140.0', 'Edge on Windows'],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36', 'Chrome on Windows'],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', 'Safari on iPhone'],
    ['Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36', 'Chrome on Android'],
    ['curl/8.0', 'Unknown device'],
  ])('names the device for %s', (agent, name) => expect(deviceName(agent)).toBe(name));
});
