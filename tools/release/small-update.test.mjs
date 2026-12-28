import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { brotliCompressSync, gunzipSync, gzipSync } from 'node:zlib';
import { programs, repackAppImage } from './appimage.mjs';
import { releaseSource } from './msi.mjs';
import {
  applySmallUpdate,
  encodeSmallUpdate,
  makeSmallUpdate,
  MAX_SMALL_UPDATE,
  pieces,
  storedGzip,
} from './small-update.mjs';

const sha256 = (data) => createHash('sha256').update(data).digest('hex');

// 32 bytes per number that do not compress, like media. The Rust test makes the same.
const noise = (from, to) => {
  const blocks = [];
  for (let i = from; i < to; i++) blocks.push(createHash('sha256').update(Uint32Array.of(i)).digest());
  return Buffer.concat(blocks);
};
const installed = () => [noise(0, 12_000), noise(20_000, 21_000)];
const next = () =>
  Buffer.concat([Buffer.from('new code '.repeat(500)), ...installed().reverse(), noise(40_000, 40_050)]);

const tarOf = (files) => {
  const parts = [];
  for (const [name, data] of Object.entries(files)) {
    const head = Buffer.alloc(512);
    head.write(name);
    head.write(data.length.toString(8).padStart(11, '0'), 124);
    head.write('0', 156);
    parts.push(head, data, Buffer.alloc((512 - (data.length % 512)) % 512));
  }
  return Buffer.concat([...parts, Buffer.alloc(1024)]);
};

test('the app and the release agree on the format', () => {
  const fixture = readFileSync('src-tauri/tests/small-update.bin');
  const { signature, target } = applySmallUpdate(installed(), fixture);
  assert.equal(signature, 'test signature');
  assert.ok(target.equals(next()));
  // The same digest is in the Rust test.
  assert.equal(sha256(storedGzip(target)), 'eb69e26b4171bde8b36646e101a10a8062beb431ff1cdbd31a539bc453167598');
});

/** An installer that holds the program in blocks of 32 KB behind headers, with a table every 100 KB. */
const msiOf = (data) => {
  const blocks = [];
  for (let at = 0; at < data.length; at += 0x8000) {
    blocks.push(noise(80_000 + at, 80_001 + at).subarray(0, 8), data.subarray(at, at + 0x8000));
  }
  const cabinet = Buffer.concat(blocks);
  const parts = [Buffer.from([0xd0, 0xcf, 0x11, 0xe0]), Buffer.alloc(5_000, 'msi')];
  for (let at = 0; at < cabinet.length; at += 100_000) {
    parts.push(cabinet.subarray(at, at + 100_000), Buffer.alloc(4096, 'table'));
  }
  return Buffer.concat(parts);
};

test('an .msi reuses the media on both sides of its headers', () => {
  const target = msiOf(next());
  const update = encodeSmallUpdate(installed(), target, 'test signature');
  assert.ok(applySmallUpdate(installed(), update).target.equals(target));
  // Most is the data that is new in any case. A header costs its own size and a few bytes of recipe.
  const plain = encodeSmallUpdate(installed(), next(), 'test signature');
  assert.ok(update.length < plain.length + 1_000, update.length + ' against ' + plain.length);
  // The app rebuilds the same file from the same data. The digest is in the Rust test too.
  assert.ok(applySmallUpdate(installed(), readFileSync('src-tauri/tests/small-update-msi.bin')).target.equals(target));
  assert.equal(sha256(target), 'de61a8e1757d1eb60bdc6e7c476da6ab543256f22b327b97ee4c34ad757d48d7');

  // An older release with other neighbours has all of it, also a last block without a piece of its own.
  const older = Buffer.concat([noise(50_000, 51_000), installed()[1], noise(60_000, 60_100), installed()[0]]);
  assert.ok(applySmallUpdate([older], update).target.equals(target));
  // In other packages such a gap is a change like any other.
  assert.ok(encodeSmallUpdate(installed(), target.subarray(1), '').length > update.length + 2_000);
});

test('only changes are carried, and pieces do not depend on their offset', () => {
  const update = encodeSmallUpdate(installed(), next(), 'test signature');
  assert.ok(update.length < 6_000);
  assert.ok(applySmallUpdate(installed(), update).target.equals(next()));
  for (const data of [Buffer.alloc(1), Buffer.alloc(600_000), next()]) {
    assert.ok(Buffer.concat([...pieces(data)]).equals(data));
    assert.ok(gunzipSync(storedGzip(data)).equals(data));
    assert.ok(applySmallUpdate([data], encodeSmallUpdate([data], data, '')).target.equals(data));
  }
  assert.throws(() => applySmallUpdate(installed().slice(1), update), /missing/);
});

test('an app older than the previous release can use the small update too', () => {
  // The linker orders embedded files anew each time, but some keep their neighbour.
  const start = Buffer.from('RIFF....WEBPVP8 '.repeat(8));
  const media = (i) =>
    Buffer.concat([Buffer.from(`/assets/${i}.webp`), start, noise(i * 3000, i * 3000 + 400 + i * 400)]);
  const script = Buffer.concat([Buffer.from('/assets/worker-abc.js'), noise(90_000, 91_000)]);
  const code = (version) => Buffer.from(('call ' + version + ' ').repeat(2_000));
  const release = (version, order, extra) => Buffer.concat([code(version), ...order.map(media), extra, code(version)]);
  const none = Buffer.alloc(0);
  const oldest = release(1, [3, 1, 4, 2, 5, 6], none);
  const old = release(2, [1, 5, 2, 6, 3, 4], script);
  const target = release(3, [2, 6, 1, 3, 5, 4], script);
  const update = encodeSmallUpdate([old], target, '');
  assert.ok(update.length < target.length / 3);
  assert.ok(applySmallUpdate([old], update).target.equals(target));
  assert.ok(applySmallUpdate([oldest], update).target.equals(target));
  assert.throws(() => applySmallUpdate([release(1, [3, 1, 4, 2, 5], none)], update), /missing/);
});

test('files that follow another one without a name are told apart', () => {
  const embed = (name, data) => Buffer.concat([Buffer.from(name), brotliCompressSync(data)]);
  const script = (version) => embed('', Buffer.from(Array.from({ length: 9_000 }, (_, i) => version * i).join()));
  const music = embed('', noise(0, 3_000));
  const picture = embed('/assets/a.webp', noise(4_000, 5_000));
  const worker = (version) => embed('/assets/b.js', noise(version * 10_000, version * 10_000 + 500));
  const code = (version) => Buffer.from(('call ' + version + ' ').repeat(2_000));
  const oldest = Buffer.concat([code(1), worker(1), picture, script(1), music, code(1)]);
  const old = Buffer.concat([code(2), picture, script(3), worker(3), music, code(2)]);
  const target = Buffer.concat([code(3), worker(3), music, picture, script(3), code(3)]);
  const update = encodeSmallUpdate([old], target, '');
  // Both scripts are carried, the picture and the music are not, whatever stands before them.
  assert.ok(applySmallUpdate([oldest], update).target.equals(target));
  assert.ok(update.length < worker(3).length + script(3).length + 3_000);
});

/** A 64-bit Linux program: its header points to a section table at the end. */
const program = (body) => {
  const head = Buffer.alloc(64);
  head.write('\x7fELF\x02\x01\x01', 'latin1');
  head.writeBigUInt64LE(BigInt(64 + body.length), 40);
  head.writeUInt16LE(64, 58);
  head.writeUInt16LE(2, 60);
  return Buffer.concat([head, body, Buffer.alloc(128, 'section ')]);
};

test('the libraries behind the game in an AppImage are reused, but not the scripts inside it', () => {
  const mounter = program(Buffer.from('mount '.repeat(100)));
  const appImage = (version) => {
    const game = [`call ${version} `.repeat(2_000), '/assets/a.webp', noise(0, 3_000), '/assets/b.js', noise(4_000, 5_000)];
    const libraries = noise(6_000, 9_000);
    return Buffer.concat([mounter, program(Buffer.concat(game.map((part) => Buffer.from(part)))), libraries]);
  };
  const [first, game, ...others] = programs(appImage(1));
  assert.deepEqual([first, others], [{ start: 0, end: mounter.length }, []]);
  assert.equal(game.start, mounter.length);
  assert.equal(game.end, appImage(1).length - 3_000 * 32);
  assert.deepEqual(programs(Buffer.concat([noise(0, 10), mounter.subarray(0, 300)])), []);

  const update = encodeSmallUpdate([appImage(1)], appImage(22), '');
  assert.ok(applySmallUpdate([appImage(1)], update).target.equals(appImage(22)));
  // The script is carried, as older apps lack it. The media and the libraries are not.
  assert.ok(update.length > 1_000 * 32 && update.length < 1_500 * 32);
});

test('too many changes are noticed before the slow compression', () => {
  const start = Date.now();
  assert.throws(() => encodeSmallUpdate([noise(0, 10)], Buffer.alloc(2 * MAX_SMALL_UPDATE + 1), ''), /Too much changed/);
  assert.ok(Date.now() - start < 20_000);
});

test('an AppImage is packed again behind the same program, or left alone', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'malfuture-appimage-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'game.AppImage');
  const mounter = program(noise(0, 100));
  writeFileSync(path, Buffer.concat([mounter, Buffer.from('compressed')]));
  const calls = [];
  repackAppImage(path, (command, args) => {
    calls.push([command, args]);
    if (command === 'mksquashfs') writeFileSync(args[1], 'not compressed');
  });
  const [[unpack, unpackArgs], [pack, packArgs]] = calls;
  assert.deepEqual([unpack, pack, calls.length], ['unsquashfs', 'mksquashfs', 2]);
  assert.equal(unpackArgs[unpackArgs.indexOf('-offset') + 1], String(mounter.length));
  assert.equal(unpackArgs[unpackArgs.indexOf('-dest') + 1], packArgs[0]);
  assert.ok(packArgs.includes('uncompressed@name(malfuture)'));
  const packed = Buffer.concat([mounter, Buffer.from('not compressed')]);
  assert.ok(readFileSync(path).equals(packed));
  if (process.platform !== 'win32') assert.equal(statSync(path).mode & 0o777, 0o755);

  const fail = () => {
    throw new Error('disk full');
  };
  assert.throws(() => repackAppImage(path, fail), /disk full/);
  assert.ok(readFileSync(path).equals(packed));
  assert.deepEqual(readdirSync(dir), ['game.AppImage']);
  writeFileSync(path, 'something else');
  assert.throws(() => repackAppImage(path, fail), /Not an AppImage/);
});

/** A key pair and a function that signs files as Tauri does. */
function testSigner() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const encoded = (data) => Buffer.from(data).toString('base64');
  const id = Buffer.from('test-key');
  const x = Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url');
  const pub = encoded('untrusted comment: test\n' + encoded(Buffer.concat([Buffer.from('Ed'), id, x])));
  const signer =
    (comment, change = (data) => data) =>
    (path) => {
      const digest = createHash('blake2b512').update(change(readFileSync(path))).digest();
      const signature = sign(null, digest, privateKey);
      const seal = sign(null, Buffer.concat([signature, Buffer.from(comment)]), privateKey);
      const packet = encoded(Buffer.concat([Buffer.from('ED'), id, signature]));
      return encoded(['untrusted comment: test', packet, 'trusted comment: ' + comment, encoded(seal)].join('\n'));
    };
  return { pub, signer };
}

test('a small update is written only when its signature and contents are right', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'malfuture-small-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { pub, signer } = testSigner();
  mkdirSync(join(dir, 'out'));
  const oldPackage = join(dir, 'old.app.tar.gz');
  const newPackage = join(dir, 'new.app.tar.gz');
  const output = join(dir, 'out', 'game.small-update');
  const tar = tarOf({ 'Game.app/Contents/MacOS/game': next() });
  writeFileSync(oldPackage, gzipSync(tarOf({ 'Game.app/icon': installed()[1], 'Game.app/game': installed()[0] })));
  writeFileSync(newPackage, gzipSync(tar));
  const make = (sign, version = '1.2.3') =>
    makeSmallUpdate({ oldPackage, newPackage, output, publicKey: pub, version, sign });

  await assert.rejects(make(signer('version:1.2.3', () => 'other')), /does not match/);
  await assert.rejects(make(signer('file:game')), /version/);
  await assert.rejects(make(signer('version:1.2.2')), /version/);
  await assert.rejects(
    make(() => {
      throw new Error('no key');
    }),
    /no key/
  );
  assert.deepEqual(readdirSync(join(dir, 'out')), []);

  assert.equal(await make(signer('file:game\tversion:1.2.3')), readFileSync(output).length);
  assert.ok(applySmallUpdate(installed(), readFileSync(output)).target.equals(tar));
  assert.deepEqual(readdirSync(join(dir, 'out')), ['game.small-update']);

  rmSync(output);
  writeFileSync(oldPackage, readFileSync(oldPackage).subarray(0, 100));
  await assert.rejects(make(signer('version:1.2.3')));
  assert.ok(!existsSync(output));
});

test('on Windows and Linux the small update gives the published package and its own signature', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'malfuture-small-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { pub, signer } = testSigner();
  const old = Buffer.concat(installed());
  for (const suffix of ['-setup.exe', '.AppImage']) {
    const [oldPackage, newPackage, output] = ['old' + suffix, 'new' + suffix, 'game.small-update'].map((name) =>
      join(dir, name)
    );
    const setup = suffix === '-setup.exe';
    // Players keep the program that the setup installs, not the setup.
    writeFileSync(oldPackage, setup ? 'compressed setup' : old);
    writeFileSync(newPackage, next());
    const unpack = (path) => {
      assert.ok(setup);
      assert.equal(path, oldPackage);
      return old;
    };
    const sign = () => assert.fail('signed again');
    const make = () => makeSmallUpdate({ oldPackage, newPackage, output, publicKey: pub, version: '1.2.3', sign, unpack });

    await assert.rejects(make(), /ENOENT/);
    writeFileSync(newPackage + '.sig', signer('version:1.2.2')(newPackage));
    await assert.rejects(make(), /version/);
    writeFileSync(newPackage + '.sig', signer('version:1.2.3', () => 'other')(newPackage));
    await assert.rejects(make(), /does not match/);
    assert.ok(!existsSync(output));

    const signature = signer('timestamp:1\tfile:game\tversion:1.2.3')(newPackage);
    writeFileSync(newPackage + '.sig', signature + '\n');
    assert.ok((await make()) < 6_000);
    const rebuilt = applySmallUpdate([old], readFileSync(output));
    assert.equal(rebuilt.signature, signature);
    assert.ok(rebuilt.target.equals(next()));
    rmSync(output);
  }
});

test('one old package gives the small updates of all packages of its system', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'malfuture-small-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { pub, signer } = testSigner();
  const game = program(Buffer.concat(installed()));
  // The .deb and .rpm hold an icon that the AppImage has too, but the installed program lacks.
  const icon = noise(30_000, 31_000);
  const appImage = Buffer.concat([program(noise(0, 100)), game, icon]);
  for (const [old, suffix] of [
    ['old.AppImage', '.deb'],
    ['old.AppImage', '.rpm'],
    ['old-setup.exe', '.msi'],
  ]) {
    const [oldPackage, newPackage, output] = [old, 'new' + suffix, 'game.small-update'].map((name) => join(dir, name));
    writeFileSync(oldPackage, appImage);
    const target = Buffer.concat([icon, suffix === '.msi' ? msiOf(next()) : next()]);
    writeFileSync(newPackage, target);
    writeFileSync(newPackage + '.sig', signer('version:1.2.3')(newPackage));
    const sign = () => assert.fail('signed again');
    const unpack = () => game;
    await makeSmallUpdate({ oldPackage, newPackage, output, publicKey: pub, version: '1.2.3', sign, unpack });
    assert.ok(applySmallUpdate([game], readFileSync(output)).target.equals(target));
  }
});

test('the .msi is bundled again from its own source for releases', () => {
  const media = '<Media Id="1" Cabinet="app.cab" EmbedCab="yes" />';
  const source = releaseSource('<Product>' + media + '</Product>');
  assert.match(source, /^<Product><Media Id="1" Cabinet="app\.cab" EmbedCab="yes" CompressionLevel="none" \/><Property /);
  assert.match(source, /<Property Id="MSIRESTARTMANAGERCONTROL" Value="Disable" \/>/);
  assert.match(source, /<Property Id="REBOOT" Value="ReallySuppress" \/>/);
  assert.match(source, /<Custom Action="WaitForGame" Before="RemoveFiles">Installed<\/Custom>/);
  assert.match(source, /<\/Product>$/);
  for (const source of ['<Product/>', media + media]) assert.throws(() => releaseSource(source), /WiX/);
});

test('the Windows setup ends the game itself and no other program', () => {
  const folder = new URL('../../src-tauri/', import.meta.url);
  const config = JSON.parse(readFileSync(new URL('tauri.conf.json', folder), 'utf8'));
  const hooks = new URL(config.bundle.windows.nsis.installerHooks, folder);
  const check = readFileSync(new URL('close-game.nsh', hooks), 'utf8');
  for (const hook of ['PREINSTALL', 'PREUNINSTALL']) {
    assert.match(readFileSync(hooks, 'utf8'), new RegExp('NSIS_HOOK_' + hook + '\\s+!include .*close-game\\.nsh"'));
  }
  assert.match(check, /^!macroundef CheckIfAppIsRunning\s+!macro CheckIfAppIsRunning /m);
  assert.doesNotMatch(check, /RestartManager_|RSTRTMGR/);
});
