const { extractTokenFromRequest, extractTokenFromSocketHandshake } = require('../../../utils/authCookie');

const request = (authorization, cookie) => ({
  headers: { authorization },
  cookies: cookie ? { lms_auth: cookie } : {},
});

describe('sign-in token on a request', () => {
  it('uses the header token before the cookie', () => {
    expect(extractTokenFromRequest(request('Bearer tab-token', 'cookie-token'))).toBe('tab-token');
  });

  it.each(['Bearer null', 'Bearer undefined', 'Bearer ', undefined])(
    'falls back to the cookie when the header is %p',
    (header) => {
      expect(extractTokenFromRequest(request(header, 'cookie-token'))).toBe('cookie-token');
      expect(extractTokenFromRequest(request(header))).toBeNull();
      expect(
        extractTokenFromSocketHandshake({
          handshake: { headers: { authorization: header, cookie: 'lms_auth=cookie-token' } },
        })
      ).toBe('cookie-token');
    }
  );
});
