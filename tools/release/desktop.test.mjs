import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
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
