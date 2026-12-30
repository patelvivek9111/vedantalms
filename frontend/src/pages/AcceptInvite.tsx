import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import api from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { useTenant } from '../contexts/TenantContext';
import FloatingLabelInput from '../components/common/FloatingLabelInput';
import FloatingLabelPasswordInput from '../components/common/FloatingLabelPasswordInput';
import { setStoredInstitutionCode } from '../utils/institutionSession';
import { homePathForRole } from '../utils/loginRedirect';

const ROLE_LABELS: Record<string, string> = {
  parent: 'Parent',
  student: 'Student',
  teacher: 'Teacher',
  registrar: 'Registrar',
  admin: 'Admin',
  department_admin: 'Department admin',
  accountant: 'Accountant',
  platform_admin: 'Platform admin',
};

function roleLabel(role: string) {
  const key = role.trim().toLowerCase();
  return ROLE_LABELS[key] || key.charAt(0).toUpperCase() + key.slice(1);
}

export function AcceptInvite() {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const navigate = useNavigate();
  const { user, login } = useAuth();
  const { tenant } = useTenant();

  const [email, setEmail] = useState('');
  const [role, setRole] = useState('student');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [password, setPassword] = useState('');
  const [pendingPasswordSetup, setPendingPasswordSetup] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [school, setSchool] = useState('');
  const title = useMemo(
    () => school || tenant?.brand?.displayName || tenant?.name || 'MySl8te',
    [school, tenant]
  );

  useEffect(() => {
    if (!token) {
      setError('Missing invitation token');
      setLoading(false);
      return;
    }
    api
      .get(`/auth/invites/${token}`)
      .then((res) => {
        if (res.data?.success) {
          const data = res.data.data;
          setEmail(data.email);
          setRole(data.role);
          if (data.school?.code) {
            setSchool(data.school.name);
            // The sign-in after this must go to the school that sent the invitation.
            setStoredInstitutionCode(data.school.code);
          }
          const isActivation = Boolean(data.pendingPasswordSetup);
          setPendingPasswordSetup(isActivation);
          if (isActivation) {
            setFirstName(data.firstName || '');
            setLastName(data.lastName || '');
          }
        } else {
          setError('Invitation not found');
        }
      })
      .catch(() => setError('Invitation is invalid or expired'))
      .finally(() => setLoading(false));
  }, [token]);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const body: {
        token: string;
        password: string;
        firstName?: string;
        lastName?: string;
      } = { token, password };
      // Activation: names are roster-verified server-side; still send for shared API compatibility (ignored).
      if (pendingPasswordSetup) {
        body.firstName = firstName || 'Student';
        body.lastName = lastName || 'User';
      } else {
        body.firstName = firstName;
        body.lastName = lastName;
      }
      await api.post('/auth/accept-invite', body);
      try {
        const signedIn = await login(email, password);
        navigate(homePathForRole(signedIn.role), { replace: true });
      } catch {
        navigate('/login', { replace: true });
      }
      return;
    } catch (err: unknown) {
      const msg =
        err &&
        typeof err === 'object' &&
        'response' in err &&
        (err as { response?: { data?: { message?: string } } }).response?.data?.message;
      setError(typeof msg === 'string' ? msg : 'Could not accept invitation');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-slate-50 px-4 py-10 dark:bg-slate-950">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-700 dark:bg-slate-900">
        <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-50">Join {title}</h1>
        <p className="mt-1 text-sm text-slate-500">
          {pendingPasswordSetup
            ? 'Set a password to finish activating your account.'
            : 'Accept your invitation to create an account.'}
        </p>

        {loading ? (
          <p className="mt-6 text-sm text-slate-500">Loading invitation…</p>
        ) : error && !email ? (
          <div className="mt-6 space-y-3">
            <p className="text-sm text-red-600" role="alert">
              {error}
            </p>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              If you already accepted, sign in with the email from the message. A Parent signs in there and opens the parent portal.
            </p>
            <Link to="/login" className="inline-block text-sm font-medium text-indigo-600">
              Sign in
            </Link>
          </div>
        ) : (
          <form className="mt-6 space-y-4" onSubmit={onSubmit}>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Invited as <span className="font-medium">{roleLabel(role)}</span> · {email}
            </p>
            {role === 'parent' && (
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Set a password to open the parent portal. Next time, sign in with this email.
              </p>
            )}
            {user && user.email.toLowerCase() !== email.toLowerCase() && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                You are signed in as {user.email}. Finishing this invitation signs you in as {email} instead.
              </p>
            )}
            {pendingPasswordSetup ? (
              <p
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300"
                data-testid="activation-verified-name"
              >
                Verified name:{' '}
                <span className="font-medium">
                  {firstName} {lastName}
                </span>
              </p>
            ) : (
              <>
                <FloatingLabelInput
                  id="invite-first"
                  label="First name"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  required
                />
                <FloatingLabelInput
                  id="invite-last"
                  label="Last name"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  required
                />
              </>
            )}
            <FloatingLabelPasswordInput
              id="invite-password"
              label="Password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            {error ? (
              <p className="text-sm text-red-600" role="alert">
                {error}
              </p>
            ) : null}
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-xl bg-indigo-600 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              {submitting
                ? 'Opening…'
                : role === 'parent'
                  ? 'Open parent portal'
                  : pendingPasswordSetup
                    ? 'Set password'
                    : 'Create account'}
            </button>
            <p className="text-center text-sm text-slate-500">
              Already have an account?{' '}
              <Link to="/login" className="font-medium text-indigo-600">
                Sign in
              </Link>
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
