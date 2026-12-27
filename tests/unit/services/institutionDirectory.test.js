const {
  searchInstitutions,
  getInstitutionByCode,
  isMarketingHost,
  buildCrossHostLoginUrl,
  marketingHostsFromEnv,
} = require('../../../services/tenancy/institutionDirectory.service');
const Account = require('../../../models/account.model');
const AccountDomain = require('../../../models/accountDomain.model');
const AccountBrand = require('../../../models/accountBrand.model');

jest.mock('../../../models/account.model');
jest.mock('../../../models/accountDomain.model', () => ({
  normalizeHost: (raw) => {
    if (!raw) return '';
    let host = String(raw).trim().toLowerCase();
    host = host.replace(/^https?:\/\//, '');
    host = host.split('/')[0].split(':')[0];
    if (host.startsWith('www.')) host = host.slice(4);
    return host;
  },
  find: jest.fn(),
}));
jest.mock('../../../models/accountBrand.model', () => ({
  find: jest.fn(),
  getForRoot: jest.fn(),
}));
jest.mock('../../../controllers/accountBrand.controller', () => ({
  serializeBrand: (brand) => ({
    displayName: brand?.displayName || '',
    wordmark: brand?.wordmark || '',
    logoUrl: brand?.logoUrl || '',
    faviconUrl: '',
    loginBackgroundUrl: '',
    loginTagline: '',
    primaryColor: brand?.primaryColor || '#4F46E5',
    secondaryColor: '#7C3AED',
  }),
}));

describe('institutionDirectory.service', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env = { ...originalEnv };
    delete process.env.MARKETING_HOSTS;
    delete process.env.FRONTEND_URL;
    delete process.env.APP_URL;
    delete process.env.PUBLIC_URL;
    delete process.env.RENDER_EXTERNAL_URL;
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  describe('isMarketingHost', () => {
    it('defaults localhost to marketing portal', () => {
      expect(isMarketingHost('localhost')).toBe(true);
      expect(isMarketingHost('127.0.0.1')).toBe(true);
    });

    it('respects MARKETING_HOSTS override', () => {
      process.env.MARKETING_HOSTS = 'mysl8te.com,www.mysl8te.com';
      // Re-require not needed — function reads env each call via marketingHostsFromEnv
      expect(isMarketingHost('mysl8te.com')).toBe(true);
      expect(isMarketingHost('localhost')).toBe(false);
    });

    it('does not treat school hosts as marketing when not listed', () => {
      process.env.MARKETING_HOSTS = 'mysl8te.com';
      expect(isMarketingHost('lincoln.mysl8te.com')).toBe(false);
    });
  });

  describe('searchInstitutions', () => {
    it('returns empty for short queries', async () => {
      expect(await searchInstitutions('a')).toEqual([]);
      expect(Account.find).not.toHaveBeenCalled();
    });

    it('returns public-safe institution payloads', async () => {
      const accountId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
      Account.find.mockReturnValue({
        select: () => ({
          sort: () => ({
            limit: () => ({
              lean: () =>
                Promise.resolve([{ _id: accountId, name: 'Lincoln High', code: 'LINCOLN' }]),
            }),
          }),
        }),
      });
      AccountBrand.find.mockReturnValue({
        lean: () =>
          Promise.resolve([
            { rootAccountId: accountId, displayName: 'Lincoln', wordmark: 'LINCOLN', logoUrl: '' },
          ]),
      });
      AccountDomain.find.mockReturnValue({
        select: () => ({
          lean: () =>
            Promise.resolve([
              { rootAccountId: accountId, host: 'lincoln.localhost', isPrimary: true },
            ]),
        }),
      });

      const results = await searchInstitutions('Linc');
      expect(results).toHaveLength(1);
      expect(results[0]).toMatchObject({
        name: 'Lincoln High',
        code: 'LINCOLN',
        primaryHost: 'lincoln.localhost',
        brand: expect.objectContaining({ displayName: 'Lincoln', wordmark: 'LINCOLN' }),
      });
    });
  });

  describe('getInstitutionByCode + buildCrossHostLoginUrl', () => {
    it('builds same-origin path when hosts match', async () => {
      Account.findOne.mockReturnValue({
        select: () => ({
          lean: () => Promise.resolve({ _id: 'id1', name: 'Lincoln High', code: 'LINCOLN' }),
        }),
      });
      AccountBrand.getForRoot.mockResolvedValue({ displayName: 'Lincoln', wordmark: 'LINCOLN' });
      AccountDomain.find.mockReturnValue({
        select: () => ({
          lean: () => Promise.resolve([{ host: 'localhost', isPrimary: true }]),
        }),
      });

      const institution = await getInstitutionByCode('lincoln');
      expect(institution.code).toBe('LINCOLN');
      expect(buildCrossHostLoginUrl(institution, { currentHost: 'localhost' })).toBeNull();
    });

    it('builds cross-host login URL when school has a dedicated host', async () => {
      const institution = {
        code: 'LINCOLN',
        primaryHost: 'lincoln.mysl8te.com',
      };
      expect(
        buildCrossHostLoginUrl(institution, { currentHost: 'mysl8te.com', protocol: 'https' })
      ).toBe('https://lincoln.mysl8te.com/login?account=LINCOLN');
    });

    it('keeps a public visitor on the current site when the school host is localhost', () => {
      const institution = {
        code: 'DEFAULT',
        primaryHost: 'localhost',
      };
      expect(
        buildCrossHostLoginUrl(institution, { currentHost: 'mysl8te.com', protocol: 'https' })
      ).toBeNull();
      expect(
        buildCrossHostLoginUrl(institution, { currentHost: 'www.mysl8te.com', protocol: 'https' })
      ).toBeNull();
    });
  });

  describe('marketingHostsFromEnv', () => {
    it('parses comma-separated MARKETING_HOSTS', () => {
      process.env.MARKETING_HOSTS = ' a.com , b.com ';
      const hosts = marketingHostsFromEnv();
      expect(hosts.has('a.com')).toBe(true);
      expect(hosts.has('b.com')).toBe(true);
    });
  });
});
