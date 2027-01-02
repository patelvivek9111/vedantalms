import axios from 'axios';
import { API_URL, getBackendOrigin } from '../config';
import { installRequestCache, isPrefetch } from '../lib/requestCache';
import { getMemoryAuthToken } from '../utils/authToken';
import { optimizeCloudinaryUrl } from '../utils/cloudinaryUrl';
import { resolveInstitutionCodeFromLocation } from '../utils/institutionSession';

const getBaseURL = () => {
  if (!API_URL || API_URL === '') {
    return '/api';
  }
  return `${API_URL}/api`;
};

const api = axios.create({
  baseURL: getBaseURL(),
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

installRequestCache(api, axios.getAdapter);

const PUBLIC_APP_PATHS = new Set([
  '/login',
  '/signup',
  '/forgot-password',
  '/reset-password',
  '/privacy',
  '/terms',
  '/find-school',
  '/',
]);

function isSessionBootstrapRequest(url: string | undefined): boolean {
  const rel = String(url || '').replace(/^\//, '');
  return (
    rel === 'auth/me' ||
    rel.startsWith('auth/me?') ||
    rel === 'auth/login' ||
    rel.startsWith('auth/login?') ||
    rel === 'auth/register' ||
    rel.startsWith('auth/register?') ||
    rel === 'auth/forgot-password' ||
    rel === 'auth/reset-password' ||
    rel === 'auth/logout'
  );
}

function isPublicAppPath(): boolean {
  const path = window.location.pathname.replace(/\/$/, '') || '/';
  return PUBLIC_APP_PATHS.has(path) || path === '/help' || path.startsWith('/help/');
}

export const normalizeApiInstancePath = (url: string | undefined, baseURL: string | undefined): string | undefined => {
  if (!url || /^https?:\/\//i.test(url)) return url;
  const base = (baseURL || '').replace(/\/$/, '');
  if (base.endsWith('/api') && url.startsWith('/api/')) {
    return url.slice(4) || '/';
  }
  return url;
};

api.interceptors.request.use(
  (config) => {
    config.url = normalizeApiInstancePath(config.url, config.baseURL);
    const token = getMemoryAuthToken();
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    const institutionCode = resolveInstitutionCodeFromLocation();
    // A call can name its own school, or none with an empty value.
    if (institutionCode && config.headers['X-Account-Code'] === undefined) {
      config.headers['X-Account-Code'] = institutionCode;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

function isStudentViewSessionEndedError(error: {
  response?: { data?: { error?: string; message?: string } };
}): boolean {
  const msg = String(error.response?.data?.error || error.response?.data?.message || '');
  return /Student View session has ended/i.test(msg);
}

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      const requestUrl = error.config?.url;
      // Leave Student View closes the session while in-flight SV Bearer requests may still
      // land as 401. Do not hard-redirect to /login — Leave swaps back to the instructor JWT.
      if (
        !isSessionBootstrapRequest(requestUrl) &&
        !isPrefetch(error.config) &&
        !isPublicAppPath() &&
        !isStudentViewSessionEndedError(error)
      ) {
        window.location.href = '/login';
      }
    }
    return Promise.reject(error);
  }
);

export const updateUserProfile = async (profile: {
  firstName?: string;
  lastName?: string;
  bio?: string;
  profilePicture?: string;
}) => {
  return api.put('/users/me', profile);
};

export const uploadProfilePicture = async (file: File) => {
  const formData = new FormData();
  formData.append('profilePicture', file);
  return api.post('/users/me/profile-picture', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  });
};

export const getUserPreferences = async () => {
  return api.get('/users/me/preferences');
};

export const updateUserPreferences = async (prefs: {
  language?: string;
  timeZone?: string;
  theme?: string;
  courseColors?: { [courseId: string]: string };
  showOnlineStatus?: boolean;
}) => {
  return api.put('/users/me/preferences', prefs);
};

export const getLoginActivity = async (page = 1, limit = 20, days = 150) => {
  return api.get(`/auth/login-activity?page=${page}&limit=${limit}&days=${days}`);
};

export const updateOverviewConfig = async (courseId: string, config: {
  showLatestAnnouncements?: boolean;
  numberOfAnnouncements?: number;
}) => {
  const response = await api.put(`/courses/${courseId}/overview-config`, config);
  return response.data;
};

export const getImageUrl = (
  filename: string,
  options?: { width?: number }
): string => {
  if (!filename) return '';
  if (filename.startsWith('http')) {
    // Absolute Cloudinary URLs get f_auto/q_auto (and optional width) at delivery time.
    return optimizeCloudinaryUrl(filename, options);
  }

  const backendBase = (API_URL || getBackendOrigin()).replace(/\/$/, '');

  if (filename.startsWith('/api/files/')) {
    // Private files need the sign-in cookie, which the browser only sends to the site's own address.
    const isPublicImage = /^\/api\/files\/[^/]+\/public$/.test(filename);
    return `${isPublicImage ? backendBase : API_URL.replace(/\/$/, '')}${filename}`;
  }

  const uploadPath = filename.startsWith('/uploads/')
    ? filename
    : `/uploads/${filename}`;

  return `${backendBase}${uploadPath}`;
};

export default api;
