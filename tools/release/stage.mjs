// One receipt per target. Keep the signed archive and its signature together.
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { platforms } from './desktop.mjs';
import { signedBundle, verifyBundleSignature } from './signed-bundle.mjs';

const [platformKey, bundleRoot, output] = process.argv.slice(2);
if (!Object.hasOwn(platforms, platformKey)) throw new Error('Unknown platform ' + platformKey);
const [updaterPlatform, update, ...extra] = platforms[platformKey];
const files = readdirSync(bundleRoot, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => join(entry.parentPath, entry.name));
const publicKey = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8')).plugins.updater.pubkey;
const prefix = 'MALFUTURE-' + platformKey;
mkdirSync(output, { recursive: true });
for (const suffix of [update, ...extra]) {
  if (suffix.endsWith('.sig')) continue;
  const signed = suffix === update || extra.includes(suffix + '.sig');
  const path = signed ? signedBundle(files, suffix) : files.find((file) => file.endsWith(suffix));
  if (!path) throw new Error('Missing installer ' + suffix);
  if (signed) {
    const signature = readFileSync(path + '.sig', 'utf8').trim();
    await verifyBundleSignature(path, signature, publicKey);
    copyFileSync(path + '.sig', join(output, prefix + suffix + '.sig'));
  }
  copyFileSync(path, join(output, prefix + suffix));
}
const updaterAsset = prefix + update;
const signature = readFileSync(join(output, updaterAsset + '.sig'), 'utf8').trim();
writeFileSync(
  join(output, platformKey + '.meta.json'),
  JSON.stringify({ platformKey, updaterPlatform, updaterAsset, signature }, null, 2) + '\n'
);
console.log('Staged ' + platformKey);
