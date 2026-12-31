import { describe, expect, it, vi } from 'vitest';

vi.unmock('axios');

import axios, { AxiosHeaders, type InternalAxiosRequestConfig } from 'axios';
import { API_URL } from '@/config';
import '@/utils/axiosSession';

async function sent(url: string, authorization?: string) {
  let seen: InternalAxiosRequestConfig | undefined;
  await axios.get(url, {
    headers: authorization ? { Authorization: authorization } : {},
    adapter: async (config) => {
      seen = config;
      return { data: null, status: 200, statusText: 'OK', headers: new AxiosHeaders(), config };
    },
  });
  return { cookie: seen!.withCredentials === true, authorization: seen!.headers.get('Authorization') ?? undefined };
}

describe('axios calls to our API', () => {
  const url = `${API_URL}/api/submissions/assignment/1`;

  it('send the cookie, and no "Bearer null", in a tab with no stored token', async () => {
    expect(await sent(url, 'Bearer null')).toEqual({ cookie: true, authorization: undefined });
  });

  it('keep a real token', async () => {
    expect(await sent(url, 'Bearer abc.def')).toEqual({ cookie: true, authorization: 'Bearer abc.def' });
  });

  it('leave calls to other sites alone', async () => {
    expect((await sent('https://res.cloudinary.com/x.png')).cookie).toBe(false);
  });
});
