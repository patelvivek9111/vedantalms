const crypto = require('crypto');
const zlib = require('zlib');
const request = require('supertest');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const { SignedXml } = require('xml-crypto');

const app = require('../../../server');
const Account = require('../../../models/account.model');
const AuthenticationProvider = require('../../../models/authenticationProvider.model');
const Pseudonym = require('../../../models/pseudonym.model');
const User = require('../../../models/user.model');
const { ensureAccountMembership } = require('../../../services/tenancy/accountMembership.service');

const newKey = () =>
  crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
const schoolKey = newKey();
const attackerKey = newKey();

const IDP = 'https://idp.school.test';
const SP = 'https://mysl8te.test/saml';
const SUCCESS = 'urn:oasis:names:tc:SAML:2.0:status:Success';

function sign(xml, element, privateKey) {
  const sig = new SignedXml({
    privateKey,
    signatureAlgorithm: 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256',
    canonicalizationAlgorithm: 'http://www.w3.org/2001/10/xml-exc-c14n#',
  });
  const xpath = `//*[local-name()='${element}']`;
  sig.addReference({
    xpath,
    digestAlgorithm: 'http://www.w3.org/2001/04/xmlenc#sha256',
    transforms: [
      'http://www.w3.org/2000/09/xmldsig#enveloped-signature',
      'http://www.w3.org/2001/10/xml-exc-c14n#',
    ],
  });
  sig.computeSignature(xml, {
    location: { reference: `${xpath}/*[local-name()='Issuer']`, action: 'after' },
  });
  return sig.getSignedXml();
}

function assertionXml({ email, requestId, audience = SP, issuer = IDP, minutes = 5, id = '_assertion' }) {
  const at = (m) => new Date(Date.now() + m * 60000).toISOString();
  return `<saml:Assertion xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="${id}" Version="2.0" IssueInstant="${at(0)}"><saml:Issuer>${issuer}</saml:Issuer><saml:Subject><saml:NameID>${email}</saml:NameID><saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer"><saml:SubjectConfirmationData InResponseTo="${requestId}" NotOnOrAfter="${at(minutes)}"/></saml:SubjectConfirmation></saml:Subject><saml:Conditions NotBefore="${at(minutes - 10)}" NotOnOrAfter="${at(minutes)}"><saml:AudienceRestriction><saml:Audience>${audience}</saml:Audience></saml:AudienceRestriction></saml:Conditions><saml:AuthnStatement AuthnInstant="${at(0)}"/></saml:Assertion>`;
}

const responseXml = (requestId, assertion, issuer = IDP) =>
  `<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="_response" Version="2.0" IssueInstant="${new Date().toISOString()}" InResponseTo="${requestId}"><saml:Issuer>${issuer}</saml:Issuer><samlp:Status><samlp:StatusCode Value="${SUCCESS}"/></samlp:Status>${assertion}</samlp:Response>`;

describe('SAML sign-in', () => {
  let school;
  let provider;
  let admin;
  let warn;
  const email = `head-${Date.now()}@samlschool.com`;

  const startUrl = (p = provider) => `/api/auth/sso/saml/${p._id}/start`;

  async function startSignIn(p = provider) {
    const res = await request(app).get(startUrl(p)).expect(302);
    const url = new URL(res.headers.location);
    const xml = zlib.inflateRawSync(Buffer.from(url.searchParams.get('SAMLRequest'), 'base64')).toString();
    return xml.match(/\bID="([^"]+)"/)[1];
  }

  async function reply(xml, p = provider) {
    const res = await request(app)
      .post(`/api/auth/sso/saml/${p._id}/acs`)
      .set('Origin', IDP)
      .type('form')
      .send({ SAMLResponse: Buffer.from(xml).toString('base64') });
    expect(res.status).toBe(302);
    return new URL(res.headers.location).searchParams;
  }

  function expectRefused(params, reason) {
    expect(warn).toHaveBeenLastCalledWith(
      '[auth] SAML sign-in refused',
      expect.objectContaining({ reason: expect.stringMatching(reason) })
    );
    expect(params.get('ssoToken')).toBeNull();
    expect(params.get('ssoError')).toMatch(/could not be confirmed/);
  }

  const signedReply = (requestId, options = {}) =>
    sign(
      responseXml(requestId, assertionXml({ email, requestId, ...options }), options.issuer),
      'Assertion',
      options.key || schoolKey.privateKey
    );

  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => warn.mockRestore());

  beforeAll(async () => {
    if (mongoose.connection.readyState !== 1) await mongoose.connect(process.env.MONGODB_URI);
    school = await Account.create({ name: 'SAML School', code: `SAML${Date.now()}` });
    provider = await AuthenticationProvider.create({
      rootAccountId: school._id,
      authType: 'saml',
      name: 'School sign-in',
      settings: {
        ssoUrl: `${IDP}/sso`,
        entityId: IDP,
        spEntityId: SP,
        certificate: schoolKey.publicKey,
      },
    });
    admin = await User.create({
      firstName: 'Head',
      lastName: 'Teacher',
      email,
      password: 'Passw0rd!x',
      role: 'admin',
      rootAccountId: school._id,
      accountId: school._id,
    });
    await ensureAccountMembership({ user: admin, rootAccountId: school._id, role: 'admin' });
  });

  afterAll(async () => {
    const ids = { rootAccountId: school._id };
    await Promise.all([
      User.deleteMany(ids),
      Pseudonym.deleteMany(ids),
      AuthenticationProvider.deleteMany(ids),
      mongoose.connection.collection('accountusers').deleteMany(ids),
    ]);
    await Account.deleteOne({ _id: school._id });
  });

  const signedInAs = (params) => {
    expect(params.get('ssoError')).toBeNull();
    const claims = jwt.verify(params.get('ssoToken'), process.env.JWT_SECRET);
    return String(claims.id || claims._id || claims.userId);
  };

  describe('accepts', () => {
    it('a signed assertion, for someone who already has a login id', async () => {
      const id = await startSignIn();
      expect(signedInAs(await reply(signedReply(id)))).toBe(String(admin._id));
      const link = await Pseudonym.findOne({ rootAccountId: school._id, uniqueId: email }).lean();
      expect(link.externalId).toBe(email);
      // The second sign-in goes through the saved link.
      expect(signedInAs(await reply(signedReply(await startSignIn())))).toBe(String(admin._id));
    });

    it('a signed whole response', async () => {
      const id = await startSignIn();
      const xml = responseXml(id, assertionXml({ email, requestId: id }));
      expect(signedInAs(await reply(sign(xml, 'Response', schoolKey.privateKey)))).toBe(String(admin._id));
    });

    it('a new person when the school allows accounts to be created', async () => {
      await AuthenticationProvider.updateOne({ _id: provider._id }, { jitProvisioning: true });
      const fresh = `new-${Date.now()}@samlschool.com`;
      const userId = signedInAs(await reply(signedReply(await startSignIn(), { email: fresh })));
      await AuthenticationProvider.updateOne({ _id: provider._id }, { jitProvisioning: false });
      const user = await User.findById(userId).lean();
      expect(user).toMatchObject({ email: fresh, role: 'student' });
      expect(String(user.rootAccountId)).toBe(String(school._id));
    });
  });

  describe('refuses', () => {
    it('an unsigned reply', async () => {
      const id = await startSignIn();
      expectRefused(await reply(responseXml(id, assertionXml({ email, requestId: id }))), /signature/i);
    });

    it('an unsigned reply that only mentions a Signature', async () => {
      const id = await startSignIn();
      const xml = responseXml(id, assertionXml({ email, requestId: id }));
      expectRefused(await reply(xml.replace('</samlp:Response>', '<!-- Signature --></samlp:Response>')), /signature/i);
    });

    it("a reply signed with someone else's key", async () => {
      expectRefused(await reply(signedReply(await startSignIn(), { key: attackerKey.privateKey })), /signature/i);
    });

    it('a signed reply changed to name another person', async () => {
      const xml = signedReply(await startSignIn(), { email: 'pupil@samlschool.com' });
      expectRefused(await reply(xml.replace('pupil@samlschool.com', email)), /signature/i);
    });

    it('a forged assertion placed next to a genuine one', async () => {
      const id = await startSignIn();
      const genuine = signedReply(id, { email: 'pupil@samlschool.com' });
      const forged = assertionXml({ email, requestId: id, id: '_forged' });
      expectRefused(await reply(genuine.replace('</samlp:Status>', `</samlp:Status>${forged}`)), /multiple assertions/);
    });

    it('the same reply a second time', async () => {
      const xml = signedReply(await startSignIn());
      expect(signedInAs(await reply(xml))).toBe(String(admin._id));
      expectRefused(await reply(xml), /InResponseTo/);
    });

    it('a reply to a sign-in that was not started here', async () => {
      expectRefused(await reply(signedReply('_never-started')), /InResponseTo/);
    });

    it('an expired reply', async () => {
      expectRefused(await reply(signedReply(await startSignIn(), { minutes: -5 })), /subject confirmation/);
    });

    it('a reply meant for another website', async () => {
      expectRefused(await reply(signedReply(await startSignIn(), { audience: 'https://other.test' })), /audience/i);
    });

    it('a reply from another identity provider', async () => {
      expectRefused(await reply(signedReply(await startSignIn(), { issuer: 'https://other-idp.test' })), /issuer/i);
    });
  });

  it('stays off for a school with no certificate', async () => {
    const bare = await AuthenticationProvider.create({
      rootAccountId: school._id,
      authType: 'saml',
      settings: { ssoUrl: `${IDP}/sso`, entityId: IDP },
    });
    const res = await request(app).get(startUrl(bare)).expect(400);
    expect(res.body.message).toMatch(/certificate/);
    const params = await reply(responseXml('_x', assertionXml({ email, requestId: '_x' })), bare);
    expect(params.get('ssoToken')).toBeNull();
    expect(params.get('ssoError')).toMatch(/certificate/);
  });

  it('will not save SAML settings without a certificate', async () => {
    const res = await request(app)
      .post('/api/auth/sso/providers')
      .set('Authorization', `Bearer ${admin.getSignedJwtToken()}`)
      .set('x-account-id', String(school._id))
      .send({ authType: 'saml', settings: { ssoUrl: `${IDP}/sso`, entityId: IDP } });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/certificate/);
  });
});
