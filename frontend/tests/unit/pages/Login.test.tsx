import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AxiosError } from 'axios';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Login } from '../../../src/pages/Login';

vi.unmock('axios');
const auth = vi.hoisted(() => ({ login: vi.fn(), loginWithToken: vi.fn(), user: null }));
const tenantState = vi.hoisted(() => ({ tenant: null as unknown, loading: false }));
vi.mock('../../../src/contexts/AuthContext', () => ({ useAuth: () => auth }));
vi.mock('../../../src/contexts/TenantContext', () => ({ useTenant: () => tenantState }));

const renderPage = (entry = '/login') =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="*" element={<p>signed in</p>} />
      </Routes>
    </MemoryRouter>
  );

const email = () => screen.getByLabelText(/Email address/);
const password = () => screen.getByLabelText(/^Password/);
const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
const fill = () => {
  fireEvent.change(email(), { target: { value: 'asha@example.edu' } });
  fireEvent.change(password(), { target: { value: 'secret' } });
};

describe('Login', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    tenantState.tenant = null;
    Element.prototype.scrollIntoView = vi.fn();
  });

  it('signs in with the typed details and leaves the page', async () => {
    auth.login.mockResolvedValue({ role: 'student' });
    renderPage();
    fill();
    submit();
    expect(await screen.findByText('signed in')).toBeInTheDocument();
    expect(auth.login).toHaveBeenCalledWith('asha@example.edu', 'secret');
  });

  it('checks both fields before calling the server', () => {
    renderPage();
    submit();
    expect(screen.getByText('Email is required')).toBeInTheDocument();
    expect(screen.getByText('Password is required')).toBeInTheDocument();
    fireEvent.change(email(), { target: { value: 'asha' } });
    expect(screen.getByText('Please enter a valid email address')).toBeInTheDocument();
    expect(auth.login).not.toHaveBeenCalled();
  });

  it('gives the same message for a wrong password and a wrong school', async () => {
    auth.login.mockRejectedValue(
      new AxiosError('x', undefined, undefined, undefined, {
        status: 403,
        data: { code: 'WRONG_SCHOOL', message: 'Other school' },
      } as never)
    );
    renderPage();
    fill();
    submit();
    expect(await screen.findByText('Incorrect login details or school selected.')).toBeInTheDocument();
  });

  it('lets the eyes follow the email text while that field is focused', async () => {
    renderPage();
    const field = email();
    field.focus();
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: 'studentname' } });

    await waitFor(() => {
      const pupil = document.querySelector('svg[viewBox="0 0 140 80"] circle');
      expect(pupil).toBeTruthy();
      expect(Number(pupil?.getAttribute('cx'))).not.toBe(0);
    });
  });

  it('closes the eyes for a hidden password and opens them when the password is shown', async () => {
    renderPage();
    const field = password();
    field.focus();
    fireEvent.focus(field);

    const pupils = () => [...document.querySelectorAll('svg[viewBox="0 0 140 80"] circle')];
    await waitFor(() => {
      expect(pupils()).toHaveLength(2);
      expect(pupils()[0]).toHaveStyle({ opacity: '0' });
      expect(pupils()[1]).toHaveStyle({ opacity: '0' });
    });

    fireEvent.click(screen.getByRole('button', { name: 'Show password' }));
    await waitFor(() => {
      expect(pupils()[0]).toHaveStyle({ opacity: '1' });
      expect(pupils()[1]).toHaveStyle({ opacity: '1' });
    });
  });

  it('shows and hides the password', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Show password' }));
    expect(password()).toHaveAttribute('type', 'text');
    fireEvent.click(screen.getByRole('button', { name: 'Hide password' }));
    expect(password()).toHaveAttribute('type', 'password');
  });

  it('links to password reset, school search and the catalog', () => {
    renderPage();
    expect(screen.getByRole('link', { name: 'Forgot password?' })).toHaveAttribute('href', '/forgot-password');
    expect(screen.getByRole('link', { name: /Find yours/ })).toHaveAttribute('href', '/find-school');
    expect(screen.getByRole('link', { name: /catalog/i })).toHaveAttribute('href', '/catalog');
  });

  it('offers only school single sign-on when the school has no password sign-in', () => {
    tenantState.tenant = { name: 'North', authProviders: [{ _id: '1', authType: 'saml', name: 'North SSO' }] };
    renderPage();
    expect(screen.getByRole('button', { name: 'Continue with North SSO' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sign in' })).not.toBeInTheDocument();
  });

  it('signs in with a single sign-on token and shows a single sign-on error', async () => {
    auth.loginWithToken.mockResolvedValue({ role: 'student' });
    const first = renderPage('/login?ssoToken=abc');
    expect(await screen.findByText('signed in')).toBeInTheDocument();
    expect(auth.loginWithToken).toHaveBeenCalledWith('abc');
    first.unmount();
    renderPage('/login?ssoError=Not%20allowed');
    expect(await screen.findByText('Not allowed')).toBeInTheDocument();
  });
});
