import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { signedBundle, verifyBundleSignature } from './signed-bundle.mjs';
import { assemble, locales, releaseTag, schedule, verifyAssets } from './desktop.mjs';

test('each installer is assigned to one worker, with distinct artifact names', () => {
  const { native, mac } = schedule();
  const destinations = new Set();
  const ids = new Set();
  for (const job of [...native, ...mac]) {
    const batch = job.locales.split(' ');
    ids.add(job.platform + '-' + batch[0]);
    assert.equal(mac.includes(job), job.platform.startsWith('macos-'));
    for (const locale of batch) {
      const key = job.platform + '/' + locale;
      assert.ok(!destinations.has(key));
      destinations.add(key);
    }
  }
  assert.equal(ids.size, native.length + mac.length);
  assert.equal(destinations.size, 32);
  for (const platform of ['macos-arm64', 'macos-x64', 'linux-x64', 'windows-x64']) {
    for (const locale of locales) assert.ok(destinations.has(platform + '/' + locale));
  }
  assert.equal(releaseTag('', '1.3.0'), 'v1.3.0');
  assert.equal(releaseTag('v1.3.0', '2.0.0'), 'v1.3.0');
  for (const name of ['master', 'v1.0', 'v1.0.0/other', 'v1.0.0\nref', 'v1.2.3;echo'])
    assert.throws(() => releaseTag(name, ''));
});

test(
  'Studio hook permits just the release workflow and rejects pull requests',
  { skip: process.platform === 'win32' },
  () => {
    const allowed = (event, ref, job = 'studio', workflow = 'desktop-release') =>
      spawnSync('/bin/bash', ['tools/release/studio-guard.sh'], {
        env: {
          GITHUB_REPOSITORY: 'ccheney/malfuture',
          GITHUB_REF: ref,
          GITHUB_JOB: job,
          GITHUB_EVENT_NAME: event,
          GITHUB_WORKFLOW_REF: 'ccheney/malfuture/.github/workflows/' + workflow + '.yml@' + ref,
        },
      }).status === 0;
    const main = 'refs/heads/master';
    assert.ok(allowed('push', 'refs/tags/v1.3.0'));
    assert.ok(allowed('workflow_dispatch', main));
    assert.ok(!allowed('workflow_dispatch', 'refs/heads/dev'));
    assert.ok(!allowed('workflow_dispatch', main, 'studio', 'other'));
    assert.ok(!allowed('workflow_dispatch', main, 'deploy'));
    assert.ok(!allowed('push', main));
    assert.ok(!allowed('pull_request_target', main));
    assert.ok(!allowed('pull_request', 'refs/pull/10/merge'));
  }
);

test('full receipt assembly checks every installer, signature, updater URL and digest', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'malfuture-release-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const output = join(dir, 'index');
  const assets = [];
  const sha = (buf) => createHash('sha256').update(buf).digest('hex');
  const entries = [
    ['macos-arm64', 'darwin-aarch64', '.app.tar.gz', '.dmg'],
    ['macos-x64', 'darwin-x86_64', '.app.tar.gz', '.dmg'],
    ['windows-x64', 'windows-x86_64', '-setup.exe', '.msi', '.msi.sig'],
    ['linux-x64', 'linux-x86_64', '.AppImage', '.deb', '.rpm'],
  ];
  const data = [];
  for (const locale of locales) {
    for (const [platformKey, updaterPlatform, ext, ...extra] of entries) {
      const prefix = 'MALFUTURE-' + locale + '-' + platformKey;
      const updaterAsset = prefix + ext;
      const signature = 'test-' + prefix;
      const meta = { locale, platformKey, updaterPlatform, updaterAsset, signature };
      writeFileSync(join(dir, locale + '--' + platformKey + '.meta.json'), JSON.stringify(meta));
      for (const suffix of [ext, ext + '.sig', ...extra]) {
        const name = prefix + suffix;
        const hash = sha(suffix === ext + '.sig' ? signature + '\n' : name);
        assets.push({ name, state: 'uploaded', size: 100, digest: 'sha256:' + hash });
        data.push(hash + (platformKey === 'windows-x64' ? ' *' : '  ') + name);
      }
    }
  }
  const receipt = join(dir, 'test.sha256');
  const check = () => assemble(dir, output, 'v1.3.0', 'example/game', assets);
  writeFileSync(receipt, data.slice(1).join('\n'));
  assert.throws(check, /Missing packages/);
  writeFileSync(receipt, [...data, data[0]].join('\n'));
  assert.throws(check, /duplicate/);
  writeFileSync(receipt, data.join('\r\n') + '\r\n');
  const sums = check();
  assert.equal(sums.size, 122);
  const manifest = (locale) =>
    JSON.parse(readFileSync(join(output, locale ? 'latest-' + locale + '.json' : 'latest.json'), 'utf8'));
  assert.deepEqual(manifest(), manifest('en'));
  for (const locale of locales) {
    const { platforms } = manifest(locale);
    for (const [platform, id, ext] of entries) {
      const name = 'MALFUTURE-' + locale + '-' + platform;
      assert.equal(platforms[id].signature, 'test-' + name);
      assert.equal(platforms[id].url, 'https://github.com/example/game/releases/download/v1.3.0/' + name + ext);
    }
  }
  const all = [...sums].map(([name, hash]) => ({ name, digest: 'sha256:' + hash, size: 100, state: 'uploaded' }));
  verifyAssets(sums, all);
  assert.throws(() => verifyAssets(sums, all.slice(1)), /Missing draft/);
  for (const patch of [{ size: 0 }, { state: 'starter' }, { digest: 'sha256:bad' }]) {
    assert.throws(() => verifyAssets(sums, [{ ...all[0], ...patch }, ...all.slice(1)]), /corrupt/);
  }
  const damaged = join(dir, 'uk--windows-x64.meta.json');
  const row = JSON.parse(readFileSync(damaged, 'utf8'));
  writeFileSync(damaged, JSON.stringify({ ...row, signature: 'wrong' }));
  assert.throws(check, /Invalid updater metadata/);
  rmSync(damaged);
  assert.throws(check, /Missing locale/);
});

test('staging ignores Linux deployment tools and requires exactly one matching signed game', () => {
  const helper = 'appimage/0-tools/linuxdeploy-x86_64.AppImage';
  const game = 'appimage/MALFUTURE_1.5.0_amd64.AppImage';
  const sig = game + '.sig';
  assert.equal(signedBundle([helper, game, sig], '.AppImage'), game);
  assert.throws(() => signedBundle([helper, sig], '.AppImage'), /found 0/);
  assert.throws(() => signedBundle([game, 'other/MALFUTURE_1.5.0_amd64.AppImage.sig'], '.AppImage'), /found 0/);
  assert.throws(() => signedBundle([helper, helper + '.sig', game, sig], '.AppImage'), /found 2/);
});

test('the signed archive, updater key and authenticated metadata must all match', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'malfuture-signing-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'game.AppImage');
  const data = Buffer.from('localized game');
  writeFileSync(path, data);
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const encoded = (data) => Buffer.from(data).toString('base64');
  const id = Buffer.from('test-key');
  const key = Buffer.concat([Buffer.from('Ed'), id, Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url')]);
  const pub = encoded('untrusted comment: test\n' + encoded(key));
  const signature = sign(null, createHash('blake2b512').update(data).digest(), privateKey);
  const signed = Buffer.concat([Buffer.from('ED'), id, signature]);
  const comment = 'file:game.AppImage';
  const seal = sign(null, Buffer.concat([signature, Buffer.from(comment)]), privateKey);
  const body = ['untrusted comment: test', encoded(signed), 'trusted comment: ' + comment, encoded(seal)].join('\n');
  await verifyBundleSignature(path, encoded(body), pub);
  await assert.rejects(verifyBundleSignature(path, encoded(body.replace(comment, 'file:other')), pub), /metadata/);
  const wrongKey = Buffer.from(key);
  wrongKey[3] ^= 1;
  await assert.rejects(verifyBundleSignature(path, encoded(body), encoded('test\n' + encoded(wrongKey))), /format or key/);
  writeFileSync(path, 'unrelated appimage');
  await assert.rejects(verifyBundleSignature(path, encoded(body), pub), /does not match/);
});
