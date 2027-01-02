import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import axios, { type AxiosAdapter, type AxiosInstance } from 'axios';

// The real one: the shared setup replaces axios with a stand-in.
vi.unmock('axios');

describe('request cache', () => {
  let sent: string[];
  let answers: Record<string, () => unknown>;
  let client: AxiosInstance;
  let lib: typeof import('@/lib/requestCache');

  const adapter: AxiosAdapter = async (config) => {
    sent.push(`${config.method} ${config.url}`);
    const make = answers[config.url || ''];
    if (!make) throw new Error('network');
    return { data: JSON.stringify(make()), status: 200, statusText: 'OK', headers: {}, config };
  };
  const visit = (path: string) => window.history.pushState({}, '', path);
  const wait = (ms: number) => vi.advanceTimersByTime(ms);

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.resetModules();
    lib = await import('@/lib/requestCache');
    sent = [];
    answers = { '/api/courses': () => [{ title: 'Algebra' }], '/api/grades': () => ({ total: 81 }) };
    client = axios.create({ adapter });
    lib.installRequestCache(client, (own) => own as unknown as AxiosAdapter);
    visit('/first');
  });
  afterEach(() => vi.useRealTimers());

  it('sends one request when two parts of a page ask at the same time', async () => {
    const [a, b] = await Promise.all([client.get('/api/courses'), client.get('/api/courses')]);
    expect(sent).toHaveLength(1);
    a.data[0].title = 'changed by one part';
    expect(b.data[0].title).toBe('Algebra');
  });

  it('uses the last answer when a page is opened again, but not when the same page asks again', async () => {
    await client.get('/api/courses');
    wait(10_000);
    await client.get('/api/courses');
    expect(sent).toHaveLength(2);
    wait(10_000);
    visit('/second');
    await client.get('/api/courses');
    expect(sent).toHaveLength(2);
    wait(40_000);
    visit('/third');
    await client.get('/api/courses');
    expect(sent).toHaveLength(3);
  });

  it('asks again after anything is changed, and keeps nothing until the server has settled', async () => {
    answers['/api/submissions/1/grade'] = () => ({ ok: true });
    await client.get('/api/grades');
    await client.post('/api/submissions/1/grade', { grade: 90 });
    answers['/api/grades'] = () => ({ total: 90 });
    visit('/second');
    expect((await client.get('/api/grades')).data.total).toBe(90);
    answers['/api/grades'] = () => ({ total: 91 });
    visit('/third');
    expect((await client.get('/api/grades')).data.total).toBe(91);
  });

  it('does not keep an answer that was on its way when something changed', async () => {
    let release = () => {};
    const slow: AxiosAdapter = async (config) => {
      const response = await adapter(config);
      if (config.method === 'get') await new Promise<void>((resolve) => (release = resolve));
      return response;
    };
    const other = axios.create({ adapter: slow });
    lib.installRequestCache(other, (own) => own as unknown as AxiosAdapter);
    const reading = other.get('/api/grades');
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    lib.clearRequestCache(0);
    release();
    await reading;
    expect(lib.lastCopy('/api/grades')).toBeUndefined();
  });

  it('never gives one person the answers of another', async () => {
    await client.get('/api/grades', { headers: { Authorization: 'Bearer one' } });
    await client.get('/api/grades', { headers: { Authorization: 'Bearer two' } });
    expect(sent).toHaveLength(2);
  });

  it('never keeps sign-in, messages or live quiz answers, or failures', async () => {
    for (const url of ['/api/auth/me', '/api/inbox/conversations', '/api/quizwave/live']) {
      answers[url] = () => ({});
      await client.get(url);
      await client.get(url);
    }
    expect(sent).toHaveLength(6);
    await expect(client.get('/api/missing')).rejects.toThrow('network');
    await expect(client.get('/api/missing')).rejects.toThrow('network');
    expect(sent).toHaveLength(8);
  });

  it('shows the last copy at once, then the new one only when it is different', async () => {
    const show = vi.fn();
    await lib.loadShowingLast(client, '/api/grades', show);
    expect(show.mock.calls).toEqual([[{ total: 81 }, false]]);

    wait(60_000);
    show.mockClear();
    await lib.loadShowingLast(client, '/api/grades', show);
    expect(show.mock.calls).toEqual([[{ total: 81 }, true]]);

    wait(60_000);
    show.mockClear();
    answers['/api/grades'] = () => ({ total: 95 });
    await lib.loadShowingLast(client, '/api/grades', show);
    expect(show.mock.calls).toEqual([[{ total: 81 }, true], [{ total: 95 }, false]]);

    wait(11 * 60_000);
    expect(lib.lastCopy('/api/grades')).toBeUndefined();
  });
});
