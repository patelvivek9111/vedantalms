import { afterEach, describe, expect, it } from 'vitest';
import { schoolLoginHref, visibleSchoolHost } from '../../../src/services/institutionDirectory';

const originalLocation = window.location;

function setHost(hostname: string) {
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { ...originalLocation, hostname, origin: `https://${hostname}` },
  });
}

afterEach(() => {
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: originalLocation,
  });
});

describe('schoolLoginHref', () => {
  it('does not send a public phone to localhost when the school host is leftover localhost', () => {
    setHost('www.mysl8te.com');
    expect(
      schoolLoginHref({
        name: 'MySl8te',
        code: 'DEFAULT',
        primaryHost: 'localhost',
        loginPath: 'http://localhost/login?account=DEFAULT',
        crossHostLoginUrl: 'http://localhost/login?account=DEFAULT',
      })
    ).toBe('/login?account=DEFAULT');
    expect(visibleSchoolHost('localhost')).toBeNull();
  });

  it('still opens a dedicated school host', () => {
    setHost('mysl8te.com');
    expect(
      schoolLoginHref({
        name: 'Lincoln High',
        code: 'LINCOLN',
        primaryHost: 'lincoln.mysl8te.com',
        crossHostLoginUrl: 'https://lincoln.mysl8te.com/login?account=LINCOLN',
      })
    ).toBe('https://lincoln.mysl8te.com/login?account=LINCOLN');
  });
});
