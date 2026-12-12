const { resolveJwtSecret, DEFAULT_DEV_JWT_SECRET } = require('../../../utils/jwtSecret');

describe('jwtSecret', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.RENDER;
    delete process.env.RAILWAY_ENVIRONMENT;
    delete process.env.FLY_APP_NAME;
    delete process.env.K_SERVICE;
    delete process.env.DYNO;
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('returns dev fallback secret for local development', () => {
    process.env.NODE_ENV = 'development';
    delete process.env.JWT_SECRET;
    expect(resolveJwtSecret()).toBe(DEFAULT_DEV_JWT_SECRET);
  });

  it('returns dev fallback secret when NODE_ENV is unset on a local machine', () => {
    delete process.env.NODE_ENV;
    delete process.env.JWT_SECRET;
    expect(resolveJwtSecret()).toBe(DEFAULT_DEV_JWT_SECRET);
  });

  it('returns the configured secret when set', () => {
    process.env.NODE_ENV = 'production';
    process.env.JWT_SECRET = 'a-real-secret';
    expect(resolveJwtSecret()).toBe('a-real-secret');
  });

  it('throws in production when JWT_SECRET is missing or default', () => {
    process.env.NODE_ENV = 'production';
    process.env.JWT_SECRET = DEFAULT_DEV_JWT_SECRET;
    expect(() => resolveJwtSecret()).toThrow(/JWT_SECRET/);
    delete process.env.JWT_SECRET;
    expect(() => resolveJwtSecret()).toThrow(/JWT_SECRET/);
  });

  it('throws for other environments such as staging', () => {
    process.env.NODE_ENV = 'staging';
    delete process.env.JWT_SECRET;
    expect(() => resolveJwtSecret()).toThrow(/JWT_SECRET/);
  });

  it('throws on a hosting platform even when NODE_ENV is unset', () => {
    delete process.env.NODE_ENV;
    delete process.env.JWT_SECRET;
    process.env.RENDER = 'true';
    expect(() => resolveJwtSecret()).toThrow(/JWT_SECRET/);
  });
});
