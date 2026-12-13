// Sends real mail through nodemailer to a tiny local SMTP server, for both mailers the app uses
// (system email service and the landing-page contact form). Guards the nodemailer major upgrade.
const net = require('net');

jest.mock('../../../models/systemSettings.model', () => ({ getSettings: jest.fn() }));
const SystemSettings = require('../../../models/systemSettings.model');

function startSmtpSink() {
  const messages = [];
  const auths = [];
  const server = net.createServer((sock) => {
    let buf = '';
    let inData = false;
    let data = '';
    let current = {};
    let loginStep = 0;
    const say = (l) => sock.write(`${l}\r\n`);
    say('220 sink ESMTP');
    sock.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      let i;
      while ((i = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 2);
        if (inData) {
          if (line === '.') {
            inData = false;
            messages.push({ ...current, raw: data });
            data = '';
            say('250 2.0.0 queued');
          } else data += `${line.startsWith('..') ? line.slice(1) : line}\n`;
          continue;
        }
        if (loginStep === 1) { auths.push(Buffer.from(line, 'base64').toString()); loginStep = 2; say('334 UGFzc3dvcmQ6'); continue; }
        if (loginStep === 2) { loginStep = 0; say('235 2.7.0 ok'); continue; }
        const cmd = line.slice(0, 4).toUpperCase();
        if (cmd === 'EHLO') { sock.write('250-sink\r\n250-AUTH PLAIN LOGIN\r\n250 8BITMIME\r\n'); }
        else if (cmd === 'HELO') say('250 sink');
        else if (cmd === 'AUTH') {
          const [, mech, arg] = line.split(' ');
          if (mech.toUpperCase() === 'PLAIN') { auths.push(Buffer.from(arg || '', 'base64').toString().split('\0')[1]); say('235 2.7.0 ok'); }
          else { loginStep = 1; say('334 VXNlcm5hbWU6'); }
        } else if (cmd === 'MAIL') { current = { from: line, to: [] }; say('250 ok'); }
        else if (cmd === 'RCPT') { current.to.push(line); say('250 ok'); }
        else if (cmd === 'DATA') { inData = true; say('354 go'); }
        else if (cmd === 'QUIT') { say('221 bye'); sock.end(); }
        else say('250 ok');
      }
    });
    sock.on('error', () => {});
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port, messages, auths })));
}

describe('mail delivery over SMTP', () => {
  let sink;
  const prevEnv = { ...process.env };
  beforeAll(async () => { sink = await startSmtpSink(); });
  afterAll(async () => { process.env = prevEnv; await new Promise((r) => sink.server.close(r)); });
  beforeEach(() => {
    sink.messages.length = 0;
    sink.auths.length = 0;
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    SystemSettings.getSettings.mockResolvedValue({
      email: { smtpHost: '127.0.0.1', smtpPort: sink.port, smtpUser: 'mailer@school.example', smtpPassword: 'pw', fromEmail: 'noreply@school.example', fromName: 'Test School' },
    });
  });
  afterEach(() => jest.restoreAllMocks());

  test('the system email service verifies the server, signs in and delivers the message', async () => {
    jest.isolateModules(() => {});
    const emailService = require('../../../utils/emailService');
    emailService.resetEmailTransporter();
    const res = await emailService.sendEmail(['a@school.example', 'b@school.example'], 'Invite to MySl8te', '<p>Hello <b>there</b></p>');
    expect(res.success).toBe(true);
    expect(sink.auths).toContain('mailer@school.example');
    expect(sink.messages).toHaveLength(1);
    const m = sink.messages[0];
    expect(m.from).toMatch(/noreply@school\.example/);
    expect(m.to.join()).toMatch(/a@school\.example/);
    expect(m.to.join()).toMatch(/b@school\.example/);
    expect(m.raw).toMatch(/^Subject: Invite to MySl8te$/m);
    expect(m.raw).toMatch(/^From: "?Test School"? <noreply@school\.example>$/m);
    expect(m.raw).toMatch(/text\/html/);
    expect(m.raw).toMatch(/Hello there/); // plain-text part made from the HTML
  });

  test('the email service reports failure instead of throwing when the server is unreachable', async () => {
    SystemSettings.getSettings.mockResolvedValue({
      email: { smtpHost: '127.0.0.1', smtpPort: 1, smtpUser: 'u', smtpPassword: 'p' },
    });
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const emailService = require('../../../utils/emailService');
    emailService.resetEmailTransporter();
    const res = await emailService.sendEmail('a@school.example', 'x', '<p>x</p>');
    expect(res.success).toBe(false);
  });

  test('the contact form delivers through CONTACT_SMTP_* with reply-to set to the visitor', async () => {
    delete process.env.RESEND_API_KEY;
    process.env.CONTACT_SMTP_HOST = '127.0.0.1';
    process.env.CONTACT_SMTP_PORT = String(sink.port);
    process.env.CONTACT_SMTP_USER = 'contact@school.example';
    process.env.CONTACT_SMTP_PASS = 'pw';
    process.env.CONTACT_SMTP_FROM = 'contact@school.example';
    process.env.CONTACT_INQUIRY_RECIPIENT = 'sales@mysl8te.example';
    SystemSettings.getSettings.mockResolvedValue({ email: {} });
    let result;
    await jest.isolateModulesAsync(async () => {
      const { sendContactInquiry } = require('../../../utils/contactFormMail');
      result = await sendContactInquiry({ name: 'Pat Doe', email: 'pat@visitor.example', organization: 'Oak School', jobTitle: 'Principal', userCount: '400', extra: '' });
    });
    expect(result).toBeTruthy();
    expect(sink.messages).toHaveLength(1);
    const m = sink.messages[0];
    expect(m.to.join()).toMatch(/sales@mysl8te\.example/);
    expect(m.raw).toMatch(/^Reply-To: pat@visitor\.example$/m);
    expect(m.raw).toMatch(/Oak School/);
  });

  test('nodemailer is on the patched major', () => {
    const major = Number(require('nodemailer/package.json').version.split('.')[0]);
    expect(major).toBeGreaterThanOrEqual(10);
  });
});
