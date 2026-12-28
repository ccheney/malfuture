import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { signedBundle, verifyBundleSignature } from './signed-bundle.mjs';
import { assemble, locales, releaseTag, schedule, smallUpdates, verifyAssets } from './desktop.mjs';

test('each installer is assigned to one worker, with distinct artifact names', () => {
  const { native, mac } = schedule();
  assert.deepEqual(native, [{ platform: 'windows-x64' }, { platform: 'linux-x64' }]);
  assert.deepEqual(mac, [{ platform: 'macos-arm64' }, { platform: 'macos-x64' }]);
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
  // What each kind of installed game asks for, and what it must get.
  const updates = {
    'darwin-aarch64': 'macos-arm64.app.tar.gz',
    'darwin-x86_64': 'macos-x64.app.tar.gz',
    'windows-x86_64': 'windows-x64-setup.exe',
    'windows-x86_64-msi': 'windows-x64.msi',
    'linux-x86_64': 'linux-x64.AppImage',
    'linux-x86_64-deb': 'linux-x64.deb',
    'linux-x86_64-rpm': 'linux-x64.rpm',
  };
  const data = [];
  for (const platformKey of ['macos-arm64', 'macos-x64', 'windows-x64', 'linux-x64']) {
    const packages = Object.values(updates).filter((name) => name.startsWith(platformKey));
    const signatures = Object.fromEntries(packages.map((name) => [name.slice(platformKey.length), 'test-' + name]));
    writeFileSync(join(dir, platformKey + '.meta.json'), JSON.stringify({ platformKey, signatures }));
    if (platformKey.startsWith('macos')) packages.push(platformKey + '.dmg');
    for (const file of packages.flatMap((name) => (name.endsWith('.dmg') ? [name] : [name, name + '.sig']))) {
      const name = 'MALFUTURE-' + file;
      const hash = sha(file.endsWith('.sig') ? 'test-' + file.slice(0, -4) + '\n' : name);
      assets.push({ name, state: 'uploaded', size: 100, digest: 'sha256:' + hash });
      data.push(hash + (platformKey === 'windows-x64' ? ' *' : '  ') + name);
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
  assert.equal(sums.size, 26);
  const manifest = (locale) =>
    JSON.parse(readFileSync(join(output, locale ? 'latest-' + locale + '.json' : 'latest.json'), 'utf8'));
  assert.deepEqual(manifest(), manifest('en'));
  for (const locale of locales) {
    assert.deepEqual(manifest(locale), manifest());
  }
  const { platforms } = manifest();
  assert.deepEqual(Object.keys(platforms).sort(), Object.keys(updates).sort());
  for (const [target, name] of Object.entries(updates)) {
    const url = 'https://github.com/example/game/releases/download/v1.3.0/MALFUTURE-' + name;
    assert.deepEqual(platforms[target], { signature: 'test-' + name, url });
  }
  const all = [...sums].map(([name, hash]) => ({
    name,
    digest: 'sha256:' + hash,
    size: 100,
    state: 'uploaded',
  }));
  verifyAssets(sums, all);
  assert.throws(() => verifyAssets(sums, all.slice(1)), /Missing draft/);
  for (const patch of [{ size: 0 }, { state: 'starter' }, { digest: 'sha256:bad' }]) {
    assert.throws(() => verifyAssets(sums, [{ ...all[0], ...patch }, ...all.slice(1)]), /corrupt/);
  }

  // Small updates are optional: good ones are published, others are taken out of the draft.
  const [arm, intel, windows, , linux] = smallUpdates;
  assert.deepEqual(
    smallUpdates,
    ['macos-arm64', 'macos-x64', 'windows-x64', 'windows-x64.msi', 'linux-x64', 'linux-x64.deb', 'linux-x64.rpm'].map(
      (name) => 'MALFUTURE-' + name + '.small-update'
    )
  );
  const small = (name, digest = sha(name), state = 'uploaded') => ({ name, state, size: 9, digest: 'sha256:' + digest });
  const withSmall = (receipts, uploads) => {
    writeFileSync(receipt, [...data, ...receipts.map((name) => sha(name) + '  ' + name)].join('\n'));
    const discarded = [];
    const discard = (asset) => discarded.push(asset.name);
    const published = assemble(dir, output, 'v1.3.0', 'example/game', [...assets, ...uploads], discard);
    assert.deepEqual(manifest().platforms, before);
    return [smallUpdates.filter((name) => published.has(name)), discarded];
  };
  const before = manifest().platforms;
  assert.deepEqual(withSmall([arm, intel], [small(arm), small(intel)]), [[arm, intel], []]);
  assert.deepEqual(withSmall([arm], [small(arm)]), [[arm], []]);
  assert.deepEqual(withSmall([arm, intel], [small(arm)]), [[arm], []]);
  assert.deepEqual(withSmall([], [small(arm)]), [[], [arm]]);
  assert.deepEqual(withSmall(smallUpdates, smallUpdates.map((name) => small(name))), [smallUpdates, []]);
  assert.deepEqual(withSmall([windows, linux], [small(windows), small(linux, 'bad')]), [[windows], [linux]]);
  assert.deepEqual(withSmall([arm, intel], [small(arm, 'bad'), small(intel)]), [[intel], [arm]]);
  assert.deepEqual(withSmall([arm], [small(arm, sha(arm), 'starter')]), [[], [arm]]);
  assert.throws(() => withSmall(['MALFUTURE-linux-arm64.small-update'], []), /Bad or duplicate/);
  assert.throws(() => withSmall([arm, arm], []), /Bad or duplicate/);
  writeFileSync(receipt, data.join('\n'));

  const damaged = join(dir, 'windows-x64.meta.json');
  const { platformKey, signatures } = JSON.parse(readFileSync(damaged, 'utf8'));
  for (const wrong of [{ ...signatures, '.msi': 'wrong' }, { '-setup.exe': signatures['-setup.exe'] }, undefined]) {
    writeFileSync(damaged, JSON.stringify({ platformKey, signatures: wrong }));
    assert.throws(check, /Invalid updater metadata/);
  }
  rmSync(damaged);
  assert.throws(check, /Missing platform/);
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

  // Run the actual CI staging command with a disposable key and nested bundle directories.
  mkdirSync(join(dir, 'src-tauri'));
  writeFileSync(join(dir, 'src-tauri', 'tauri.conf.json'), JSON.stringify({ plugins: { updater: { pubkey: pub } } }));
  for (const [platform, suffixes] of [
    ['windows-x64', ['-setup.exe', '.msi']],
    ['macos-arm64', ['.app.tar.gz', '.dmg']],
    ['macos-x64', ['.app.tar.gz', '.dmg']],
    ['linux-x64', ['.AppImage', '.deb', '.rpm']],
  ]) {
    const bundle = join(dir, platform, 'bundle');
    const output = join(dir, platform, 'output');
    mkdirSync(join(bundle, 'nested'), { recursive: true });
    const expected = [platform + '.meta.json'];
    for (const suffix of suffixes) {
      const file = join(bundle, 'nested', 'game' + suffix);
      const name = 'MALFUTURE-' + platform + suffix;
      expected.push(name);
      writeFileSync(file, data);
      if (suffix !== '.dmg') {
        writeFileSync(file + '.sig', encoded(body) + '\n');
        expected.push(name + '.sig');
      }
    }
    const staged = spawnSync('bun', [join(import.meta.dirname, 'stage.mjs'), platform, bundle, output], {
      cwd: dir,
      encoding: 'utf8',
    });
    assert.equal(staged.status, 0, staged.stderr);
    assert.deepEqual(readdirSync(output).sort(), expected.sort());
    const signed = suffixes.filter((suffix) => suffix !== '.dmg').map((suffix) => [suffix, encoded(body)]);
    const receipt = JSON.parse(readFileSync(join(output, platform + '.meta.json'), 'utf8'));
    assert.deepEqual(receipt, { platformKey: platform, signatures: Object.fromEntries(signed) });
  }

  await assert.rejects(verifyBundleSignature(path, encoded(body.replace(comment, 'file:other')), pub), /metadata/);
  const wrongKey = Buffer.from(key);
  wrongKey[3] ^= 1;
  await assert.rejects(
    verifyBundleSignature(path, encoded(body), encoded('test\n' + encoded(wrongKey))),
    /format or key/
  );
  writeFileSync(path, 'unrelated appimage');
  await assert.rejects(verifyBundleSignature(path, encoded(body), pub), /does not match/);
});
