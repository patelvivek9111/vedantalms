import React, { createContext, useContext, useState, useEffect, ReactNode, type Context } from 'react';
import api from '../services/api';
import { clearStoredInstitutionCode } from '../utils/institutionSession';
import { disconnectMessagingSocket } from '../utils/messagingSocket';
import { clearDownloadTokenCache } from '../services/fileUploadApi';
import { setMemoryAuthToken } from '../utils/authToken';
import { clearRequestCache } from '../lib/requestCache';
import { prefetchWhileSigningIn, rememberRole } from '../lib/prefetch';

export interface StudentViewClaim {
  courseId?: string;
  testStudentUserId?: string;
  instructorUserId?: string;
  sessionId?: string;
}

export interface User {
  _id: string;
  firstName: string;
  lastName: string;
  email: string;
  role: string;
  bio?: string;
  profilePicture?: string;
  rootAccountId?: string | null;
  /** Synthetic Test Student used by Instructor Student View */
  isTestStudent?: boolean;
  /** Present while JWT carries a course-scoped studentView claim */
  studentView?: StudentViewClaim | null;
  /** Students only: the school's student ID (admission number). */
  admissionNumber?: string;
}

interface AuthContextType {
  user: User | null;
  setUser: React.Dispatch<React.SetStateAction<User | null>>;
  token: string | null;
  setToken: React.Dispatch<React.SetStateAction<string | null>>;
  loading: boolean;
  login: (email: string, password: string) => Promise<User>;
  loginWithToken: (token: string) => Promise<User>;
  signup: (firstName: string, lastName: string, email: string, password: string, termsAccepted: boolean) => Promise<void>;
  logout: () => Promise<void>;
}

function createAuthContext(): Context<AuthContextType | undefined> {
  return createContext<AuthContextType | undefined>(undefined);
}

// Preserve context identity across Vite HMR so useAuth and AuthProvider stay in sync.
const hotData = import.meta.hot?.data as { authContext?: Context<AuthContextType | undefined> } | undefined;
const AuthContext = hotData?.authContext ?? createAuthContext();

if (import.meta.hot && hotData) {
  hotData.authContext = AuthContext;
}

function mapUser(userData: Record<string, unknown>): User {
  const rawClaim = userData.studentView;
  let studentView: StudentViewClaim | null = null;
  if (rawClaim && typeof rawClaim === 'object') {
    const c = rawClaim as Record<string, unknown>;
    studentView = {
      courseId: c.courseId ? String(c.courseId) : undefined,
      testStudentUserId: c.testStudentUserId ? String(c.testStudentUserId) : undefined,
      instructorUserId: c.instructorUserId ? String(c.instructorUserId) : undefined,
      sessionId: c.sessionId ? String(c.sessionId) : undefined,
    };
  }
  return {
    _id: String(userData.id || userData._id),
    firstName: String(userData.firstName),
    lastName: String(userData.lastName),
    email: String(userData.email),
    role: String(userData.role),
    bio: String(userData.bio || ''),
    profilePicture: String(userData.profilePicture || ''),
    rootAccountId: userData.rootAccountId ? String(userData.rootAccountId) : null,
    admissionNumber: userData.admissionNumber ? String(userData.admissionNumber) : undefined,
    isTestStudent: Boolean(userData.isTestStudent),
    studentView,
  };
}

/**
 * The MySl8te team works across schools, so their requests must not name one. A school picked earlier
 * in this tab would otherwise go along, and shut them out if that school is suspended.
 */
function forgetSchoolForPlatform(user: User) {
  if (user.role === 'platform_admin') clearStoredInstitutionCode();
}

/**
 * Who is signed in. The link of a suspended school answers "paused" to everyone, so ask once more
 * without the school in case this is the MySl8te team, who still have to be able to restore it.
 */
async function fetchMe() {
  try {
    return await api.get('/auth/me');
  } catch (err) {
    const code = (err as { response?: { data?: { code?: string } } }).response?.data?.code;
    if (code !== 'INSTITUTION_SUSPENDED') throw err;
    const again = await api.get('/auth/me', { headers: { 'X-Account-Code': '' } });
    if (again.data?.user?.role !== 'platform_admin') throw err;
    return again;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;

    prefetchWhileSigningIn();
    fetchMe()
      .then((response) => {
        if (cancelled) return;
        if (response.data.success) {
          const mapped = mapUser(response.data.user);
          forgetSchoolForPlatform(mapped);
          setUser(mapped);
        } else {
          setUser(null);
          setToken(null);
          setMemoryAuthToken(null);
        }
      })
      .catch((err: { response?: { status?: number } }) => {
        if (cancelled) return;
        if (err.response?.status === 401) {
          rememberRole(null);
          // Do not call /auth/logout here — a stale /auth/me can race with login and wipe a fresh cookie.
          setUser(null);
          setToken(null);
          setMemoryAuthToken(null);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const login = async (email: string, password: string) => {
    const response = await api.post('/auth/login', { email, password });
    const { token: authToken, user: userData } = response.data;
    const mapped = mapUser(userData);
    setMemoryAuthToken(authToken);
    setToken(authToken);
    forgetSchoolForPlatform(mapped);
    setUser(mapped);
    return mapped;
  };

  useEffect(() => {
    if (user?.role) rememberRole(user.role);
  }, [user?.role]);

  const loginWithToken = async (authToken: string) => {
    clearRequestCache(0);
    setMemoryAuthToken(authToken);
    setToken(authToken);
    const me = await api.get('/auth/me');
    const userData = me.data?.data || me.data?.user || me.data;
    const mapped = mapUser(userData);
    setUser(mapped);
    return mapped;
  };

  const signup = async (
    firstName: string,
    lastName: string,
    email: string,
    password: string,
    termsAccepted: boolean
  ) => {
    const response = await api.post('/auth/register', {
      firstName,
      lastName,
      email,
      password,
      termsAccepted,
    });
    const { token: authToken, user: userData } = response.data;
    const mapped = mapUser(userData);
    setMemoryAuthToken(authToken);
    setToken(authToken);
    setUser(mapped);
  };

  const logout = async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      /* cookie may already be cleared */
    }
    disconnectMessagingSocket();
    clearDownloadTokenCache();
    localStorage.removeItem('courseColors');
    setMemoryAuthToken(null);
    rememberRole(null);
    clearRequestCache(0);
    setToken(null);
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, setUser, token, setToken, loading, login, loginWithToken, signup, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
