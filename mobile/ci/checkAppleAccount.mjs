/**
 * Asks Apple whether the four secrets work, before a Mac spends time on a build, and names the one that is wrong.
 * Only reads. Never shows a secret, because the log of a public repository is public.
 *
 *   TEAM=... KEY_ID=... ISSUER=... node ci/checkAppleAccount.mjs <key file from readAppleKey.mjs>
 */
import { sign } from 'node:crypto';
import { readFileSync } from 'node:fs';

const APP = 'com.mysl8te.app';
const [TEAM, KEY_ID, ISSUER] = ['TEAM', 'KEY_ID', 'ISSUER'].map((name) => (process.env[name] || '').trim());
const key = readFileSync(process.argv[2], 'utf8');
const problems = [];
const problem = (text) => problems.push(text);

const isId = (text) => /^[A-Z0-9]{10}$/.test(text);
const isIssuer = (text) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(text);
const shape = (text) => (isIssuer(text) ? 'an Issuer ID' : isId(text) ? 'a 10 character ID' : `${text.length} characters of something else`);
if (!isId(KEY_ID)) problem(`APP_STORE_KEY_ID should be the 10 character Key ID, and holds ${shape(KEY_ID)}.`);
if (!isIssuer(ISSUER)) problem(`APP_STORE_ISSUER_ID should be the long Issuer ID with dashes, and holds ${shape(ISSUER)}.`);
if (!isId(TEAM)) problem(`APPLE_TEAM_ID should be the 10 character Team ID, and holds ${shape(TEAM)}.`);
if (isId(KEY_ID) && KEY_ID === TEAM) problem('APP_STORE_KEY_ID and APPLE_TEAM_ID hold the same ID. They are different ones.');

const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
function pass(who) {
  const now = Math.floor(Date.now() / 1000);
  const text = `${encode({ alg: 'ES256', kid: KEY_ID, typ: 'JWT' })}.${encode({ ...who, iat: now - 30, exp: now + 300, aud: 'appstoreconnect-v1' })}`;
  return `${text}.${sign('sha256', Buffer.from(text), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
}
async function ask(path, who = { iss: ISSUER }) {
  const response = await fetch(`https://api.appstoreconnect.apple.com/v1/${path}`, { headers: { Authorization: `Bearer ${pass(who)}` } });
  const answer = await response.json().catch(() => ({}));
  return { status: response.status, data: answer.data || [], why: (answer.errors || []).map((e) => e.code).join(', '), words: (answer.errors || []).map((e) => `${e.title} ${e.detail}`).join(' ') };
}

const apps = await ask(`apps?filter[bundleId]=${APP}&fields[apps]=bundleId`);
console.log(`Apple answered ${apps.status} ${apps.why} ${apps.words}`);
if (apps.status === 401) {
  const personal = await ask('apps?limit=1', { sub: 'user' });
  if (personal.status !== 401) problem('The key is an Individual Key. Make a new one under Team Keys, with the role Admin.');
  else if (!problems.length)
    problem(
      'Apple does not know this key. Either APP_STORE_KEY_ID or APP_STORE_ISSUER_ID belongs to another key, or the key was revoked, or it was made on developer.apple.com instead of in App Store Connect.'
    );
} else if (apps.status === 403) {
  // Tells the developer account's agreement apart from App Store Connect's own.
  for (const path of ['bundleIds?limit=1', 'certificates?limit=1', 'users?limit=1']) {
    const other = await ask(path);
    console.log(`${path.split('?')[0]}: ${other.status} ${other.why} ${other.words}`);
  }
  problem(`Apple knows the key and refuses it (${apps.why}). Look for an agreement to accept in App Store Connect, and check that the key has the role Admin.`);
} else if (apps.status !== 200) {
  problem(`Apple answered ${apps.status} ${apps.why}.`);
} else {
  const ids = await ask(`bundleIds?filter[identifier]=${APP}&limit=50`);
  const id = ids.data.find((entry) => entry.attributes.identifier === APP);
  if (ids.status === 403) problem('The key may not manage app IDs. Make a new Team Key with the role Admin.');
  else if (!id) problem(`There is no App ID ${APP} yet on developer.apple.com, under Identifiers.`);
  else {
    if (id.attributes.seedId !== TEAM) problem('APPLE_TEAM_ID is not the team that owns the app.');
    const abilities = await ask(`bundleIds/${id.id}/bundleIdCapabilities`);
    if (!abilities.data.some((a) => a.attributes.capabilityType === 'PUSH_NOTIFICATIONS')) problem(`Push Notifications is off for the App ID ${APP}.`);
  }
  if (!apps.data.length) problem(`There is no app with the bundle ID ${APP} yet in App Store Connect, under Apps.`);
}

// What TestFlight says about the newest build and the testers. No names or addresses: this log is public.
if (apps.data.length) {
  const app = apps.data[0].id;
  const builds = await ask(`builds?filter[app]=${app}&sort=-uploadedDate&limit=1&fields[builds]=version,processingState,expired`);
  for (const build of builds.data) {
    const detail = await ask(`builds/${build.id}/buildBetaDetail`);
    console.log(`TestFlight build ${build.attributes.version}: ${build.attributes.processingState}, for internal testers ${detail.data.attributes?.internalBuildState}`);
  }
  const groups = await ask(`betaGroups?filter[app]=${app}&limit=20`);
  for (const group of groups.data) {
    const testers = await ask(`betaGroups/${group.id}/betaTesters?limit=50`);
    const held = await ask(`betaGroups/${group.id}/builds?limit=5&fields[builds]=version`);
    console.log(
      `TestFlight group: ${group.attributes.isInternalGroup ? 'internal' : 'external'}, every build ${group.attributes.hasAccessToAllBuilds}, ` +
        `builds [${held.data.map((b) => b.attributes.version)}], testers [${testers.data.map((t) => t.attributes.state || t.attributes.inviteType)}] ${testers.words}`
    );
  }
}

for (const text of problems) console.log(`::error::${text}`);
if (!problems.length) console.log('The four secrets work, and the app exists at Apple.');
process.exit(problems.length ? 1 : 0);
