// Release coordination stays on the workflow revision. Every compiler, bundler and
// web deploy checks out the resolved tag commit, including on a manual retry.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const locales = ['en', 'zh-CN', 'ru', 'de', 'es', 'ko', 'ja', 'uk'];
/**
 * The packages of each platform. `updates` are signed and offered to installed games. A game asks
 * for the kind of package that it was installed from, such as `linux-x86_64-deb`, and takes the
 * first one here when its kind is not listed. Another kind cannot replace it.
 */
export const platforms = {
  'macos-arm64': { updates: { 'darwin-aarch64': '.app.tar.gz' }, installers: ['.dmg'] },
  'macos-x64': { updates: { 'darwin-x86_64': '.app.tar.gz' }, installers: ['.dmg'] },
  'windows-x64': { updates: { 'windows-x86_64': '-setup.exe', 'windows-x86_64-msi': '.msi' }, installers: [] },
  'linux-x64': {
    updates: { 'linux-x86_64': '.AppImage', 'linux-x86_64-deb': '.deb', 'linux-x86_64-rpm': '.rpm' },
    installers: [],
  },
};

/** The first package of a platform had its small update before the others, so that name has no package in it. */
export const smallUpdateName = (platform, suffix) =>
  'MALFUTURE-' + platform + (suffix === Object.values(platforms[platform].updates)[0] ? '' : suffix) + '.small-update';

// Made after the packages, from the release before. A release is complete without them.
export const smallUpdates = Object.entries(platforms).flatMap(([platform, { updates }]) =>
  Object.values(updates).map((suffix) => smallUpdateName(platform, suffix))
);

export function schedule() {
  const targets = Object.keys(platforms).map((platform) => ({ platform }));
  return {
    native: targets.filter(({ platform }) => !platform.startsWith('macos-')),
    mac: targets.filter(({ platform }) => platform.startsWith('macos-')),
  };
}

export function releaseTag(raw, version) {
  const tag = raw || 'v' + version;
  if (!/^v\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(tag)) throw new Error('Expected a vX.Y.Z release tag');
  return tag;
}

const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8' }).trim();
const repo = process.env.GITHUB_REPOSITORY;
const api = (path, ...args) => gh('api', 'repos/' + repo + '/' + path, ...args);
const read = (path) => readFileSync(path, 'utf8');
const tagCommit = (tag) => api('commits/refs/tags/' + tag, '--jq', '.sha');

function prepare() {
  const tag = releaseTag(process.env.REQUESTED_TAG, JSON.parse(read('package.json')).version);
  const sha = tagCommit(tag);
  if (!/^[a-f0-9]{40}$/.test(sha) || (process.env.GITHUB_EVENT_NAME === 'push' && sha !== process.env.GITHUB_SHA)) {
    throw new Error('Release tag moved or could not be resolved');
  }
  const version = api('contents/package.json?ref=' + sha, '--jq', '.content | @base64d | fromjson | .version');
  if ('v' + version !== tag) throw new Error('Tag and package version disagree');
  const existing = JSON.parse(api('releases?per_page=100')).find((r) => r.tag_name === tag);
  if (existing && !existing.draft) throw new Error('Refusing to replace a public release');
  // The tag already exists. Supplying a target SHA also requests ref-writing rights
  // for that commit, which a dispatch from a newer workflow revision may not have.
  const id =
    existing?.id ??
    api(
      'releases',
      '-X',
      'POST',
      '-f',
      'tag_name=' + tag,
      '-f',
      'name=MALFUTURE ' + tag,
      '-F',
      'draft=true',
      '-f',
      'body=Each desktop download includes all eight languages and voice packs. The game uses your system language automatically. Signed updates and checksums are included. Play online at malfuture.com.',
      '--jq',
      '.id'
    );
  console.log('Preparing draft ' + tag + ' at ' + sha);
  const { native, mac } = schedule();
  for (const [name, value] of Object.entries({ tag, sha, id, native, mac })) {
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      name + '=' + (Array.isArray(value) ? JSON.stringify(value) : value) + '\n'
    );
  }
}

function expectedPackages() {
  const packages = new Set();
  for (const [platform, { updates, installers }] of Object.entries(platforms)) {
    const signed = Object.values(updates).flatMap((suffix) => [suffix, suffix + '.sig']);
    for (const suffix of [...signed, ...installers]) packages.add('MALFUTURE-' + platform + suffix);
  }
  return packages;
}

function checksums(files) {
  const sums = new Map();
  const expected = expectedPackages();
  const optional = new Set(smallUpdates);
  for (const file of files.filter((f) => f.endsWith('.sha256'))) {
    for (const line of read(file).trim().split(/\r?\n/)) {
      const match = /^([0-9a-f]{64}) [ *](\S+)$/.exec(line);
      if (!match || !(expected.delete(match[2]) || optional.delete(match[2]))) throw new Error('Bad or duplicate checksum in ' + file);
      sums.set(match[2], match[1]);
    }
  }
  if (expected.size) throw new Error('Missing packages: ' + [...expected].join(', '));
  return sums;
}

export function verifyAssets(sums, assets, allowIndex = false) {
  const missing = new Set(sums.keys());
  const index = new Set(['latest.json', 'SHA256SUMS.txt', ...locales.map((l) => 'latest-' + l + '.json')]);
  for (const asset of assets) {
    if (allowIndex && index.has(asset.name)) continue; // Previous draft attempt, replaced before publication.
    if (
      !missing.delete(asset.name) ||
      asset.state !== 'uploaded' ||
      asset.size <= 0 ||
      asset.digest !== 'sha256:' + sums.get(asset.name)
    )
      throw new Error('Unexpected or corrupt release asset: ' + asset.name);
  }
  if (missing.size) throw new Error('Missing draft assets: ' + [...missing].join(', '));
}

/** Leave out small updates that an earlier attempt left in the draft or that did not arrive whole. */
export function keepGoodSmallUpdates(sums, assets, discard) {
  const uploaded = assets.filter((asset) => smallUpdates.includes(asset.name));
  const bad = uploaded.filter(
    (asset) => asset.state !== 'uploaded' || asset.digest !== 'sha256:' + sums.get(asset.name)
  );
  for (const asset of bad) discard(asset);
  for (const name of smallUpdates) {
    if (!uploaded.some((asset) => asset.name === name && !bad.includes(asset))) sums.delete(name);
  }
  return assets.filter((asset) => !bad.includes(asset));
}

export function assemble(staged, output, tag, repository, assets, discard) {
  const files = readdirSync(staged, { recursive: true }).map((f) => join(staged, f));
  const sums = checksums(files);
  verifyAssets(sums, keepGoodSmallUpdates(sums, assets, discard), true);
  const updates = new Map();
  for (const path of files.filter((f) => f.endsWith('.meta.json'))) {
    const { platformKey, signatures } = JSON.parse(read(path));
    if (basename(path) !== platformKey + '.meta.json' || !Object.hasOwn(platforms, platformKey)) {
      throw new Error('Invalid updater metadata: ' + path);
    }
    for (const [target, suffix] of Object.entries(platforms[platformKey].updates)) {
      const asset = 'MALFUTURE-' + platformKey + suffix;
      const signature = signatures?.[suffix];
      const digest = (text) => createHash('sha256').update(text).digest('hex');
      if (
        !signature ||
        updates.has(target) ||
        ![digest(signature), digest(signature + '\n')].includes(sums.get(asset + '.sig'))
      ) {
        throw new Error('Invalid updater metadata: ' + path);
      }
      updates.set(target, { signature, url: `https://github.com/${repository}/releases/download/${tag}/${asset}` });
    }
  }
  const targets = Object.values(platforms).flatMap((platform) => Object.keys(platform.updates));
  if (updates.size !== targets.length) throw new Error('Missing platform metadata');
  mkdirSync(output, { recursive: true });
  const manifest =
    JSON.stringify(
      {
        version: tag.replace(/^v/, ''),
        notes: 'MALFUTURE ' + tag,
        pub_date: new Date().toISOString(),
        platforms: Object.fromEntries(updates),
      },
      null,
      2
    ) + '\n';
  // Installed single-language apps still poll latest-<locale>.json. Their
  // first multilingual update moves them onto the shared latest.json URL.
  for (const name of ['latest.json', ...locales.map((l) => 'latest-' + l + '.json')]) {
    writeFileSync(join(output, name), manifest);
  }
  const addFile = (name) =>
    sums.set(
      name,
      createHash('sha256')
        .update(readFileSync(join(output, name)))
        .digest('hex')
    );
  for (const locale of locales) addFile('latest-' + locale + '.json');
  addFile('latest.json');
  const lines = [...sums.keys()].sort().map((file) => sums.get(file) + '  ' + file + '\n');
  writeFileSync(join(output, 'SHA256SUMS.txt'), lines.join(''));
  addFile('SHA256SUMS.txt');
  return sums;
}

function publish() {
  const tag = process.env.RELEASE_TAG;
  const path = 'releases/' + process.env.DRAFT_ID;
  const assets = () => JSON.parse(api(path + '/assets?per_page=100', '--paginate', '--slurp')).flat();
  const verifyDraft = () => {
    const draft = JSON.parse(api(path));
    if (!draft.draft || draft.tag_name !== tag || tagCommit(tag) !== process.env.RELEASE_SHA)
      throw new Error('Draft or tag changed');
  };
  verifyDraft();
  const dir = 'release-index';
  const discard = (asset) => {
    console.log('Publishing without ' + asset.name);
    api('releases/assets/' + asset.id, '-X', 'DELETE');
  };
  const sums = assemble('receipts', dir, tag, repo, assets(), discard);
  gh('release', 'upload', tag, '--repo', repo, '--clobber', ...readdirSync(dir).map((f) => join(dir, f)));
  verifyDraft();
  verifyAssets(sums, assets());
  api(path, '-X', 'PATCH', '-F', 'draft=false', '-f', 'make_latest=true');
  console.log('Published ' + tag + ' with ' + sums.size + ' verified files');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  if (process.argv[2] === 'prepare') prepare();
  else if (process.argv[2] === 'publish') publish();
  else throw new Error('Expected prepare or publish');
}
