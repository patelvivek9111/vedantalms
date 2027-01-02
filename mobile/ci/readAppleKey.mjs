/**
 * Writes the App Store Connect key from $KEY to a file the way Apple's tools want it. Pasting a key into a secret often
 * loses its line breaks or its first and last line, which is put right here. Says what is wrong without showing the key.
 *
 *   KEY=... node ci/readAppleKey.mjs <file to write>
 */
import { createPrivateKey } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const fail = (why) => {
  console.log(`::error::The secret APP_STORE_KEY is not a usable Apple key: ${why}`);
  process.exit(1);
};

const pasted = (process.env.KEY || '').replace(/\\n/g, '\n');
const body = pasted.replace(/-{2,}\s*(BEGIN|END)[A-Z ]*-{2,}/g, '').replace(/["'\s]/g, '');
if (/^[A-Z0-9]{10}$/.test(body)) fail('it holds a Key ID. It needs everything inside the AuthKey_....p8 file.');
if (/^[0-9a-f-]{36}$/i.test(body)) fail('it holds the Issuer ID. It needs everything inside the AuthKey_....p8 file.');
if (/\.p8$/i.test(body)) fail("it holds the file's name. It needs everything inside the file.");
if (!/^[A-Za-z0-9+/]+=*$/.test(body)) fail('it has characters that a key never has. Paste everything inside the AuthKey_....p8 file.');

let bytes = Buffer.from(body, 'base64');
// The whole file turned into base64 first, as some guides say to do.
if (bytes.toString('latin1').includes('PRIVATE KEY')) {
  bytes = Buffer.from(bytes.toString('latin1').replace(/-{2,}\s*(BEGIN|END)[A-Z ]*-{2,}/g, '').replace(/\s/g, ''), 'base64');
}
let key;
try {
  key = createPrivateKey({ key: bytes, format: 'der', type: 'pkcs8' });
} catch {
  fail(`part of it is missing or changed (${body.length} characters, a whole key has about 200).`);
}
if (key.asymmetricKeyType !== 'ec') fail('it is another kind of key.');
writeFileSync(process.argv[2], key.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
