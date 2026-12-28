// One receipt per platform. Keep each signed package and its signature together.
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { platforms } from './desktop.mjs';
import { signedBundle, verifyBundleSignature } from './signed-bundle.mjs';

const [platformKey, bundleRoot, output] = process.argv.slice(2);
if (!Object.hasOwn(platforms, platformKey)) throw new Error('Unknown platform ' + platformKey);
const { updates, installers } = platforms[platformKey];
const files = readdirSync(bundleRoot, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => join(entry.parentPath, entry.name));
const publicKey = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8')).plugins.updater.pubkey;
const prefix = 'MALFUTURE-' + platformKey;
mkdirSync(output, { recursive: true });
const signatures = {};
for (const suffix of Object.values(updates)) {
  const path = signedBundle(files, suffix);
  signatures[suffix] = readFileSync(path + '.sig', 'utf8').trim();
  await verifyBundleSignature(path, signatures[suffix], publicKey);
  copyFileSync(path, join(output, prefix + suffix));
  copyFileSync(path + '.sig', join(output, prefix + suffix + '.sig'));
}
for (const suffix of installers) {
  const path = files.find((file) => file.endsWith(suffix));
  if (!path) throw new Error('Missing installer ' + suffix);
  copyFileSync(path, join(output, prefix + suffix));
}
writeFileSync(join(output, platformKey + '.meta.json'), JSON.stringify({ platformKey, signatures }, null, 2) + '\n');
console.log('Staged ' + platformKey);
