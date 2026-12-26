import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { gunzipSync, gzipSync } from 'node:zlib';
import { applySmallUpdate, encodeSmallUpdate, makeSmallUpdate, pieces, storedGzip } from './small-update.mjs';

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
  const { signature, tar } = applySmallUpdate(installed(), fixture);
  assert.equal(signature, 'test signature');
  assert.ok(tar.equals(next()));
  // The same digest is in the Rust test.
  assert.equal(sha256(storedGzip(tar)), 'eb69e26b4171bde8b36646e101a10a8062beb431ff1cdbd31a539bc453167598');
});

test('only changes are carried, and pieces do not depend on their offset', () => {
  const update = encodeSmallUpdate(installed(), next(), 'test signature');
  assert.ok(update.length < 6_000);
  assert.ok(applySmallUpdate(installed(), update).tar.equals(next()));
  for (const data of [Buffer.alloc(1), Buffer.alloc(600_000), next()]) {
    assert.ok(Buffer.concat([...pieces(data)]).equals(data));
    assert.ok(gunzipSync(storedGzip(data)).equals(data));
    assert.ok(applySmallUpdate([data], encodeSmallUpdate([data], data, '')).tar.equals(data));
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
  const tar = release(3, [2, 6, 1, 3, 5, 4], script);
  const update = encodeSmallUpdate([old], tar, '');
  assert.ok(update.length < tar.length / 3);
  assert.ok(applySmallUpdate([old], update).tar.equals(tar));
  assert.ok(applySmallUpdate([oldest], update).tar.equals(tar));
  assert.throws(() => applySmallUpdate([release(1, [3, 1, 4, 2, 5], none)], update), /missing/);
});

test('a small update is written only when its signature and contents are right', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'malfuture-small-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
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
  assert.ok(applySmallUpdate(installed(), readFileSync(output)).tar.equals(tar));
  assert.deepEqual(readdirSync(join(dir, 'out')), ['game.small-update']);

  rmSync(output);
  writeFileSync(oldPackage, readFileSync(oldPackage).subarray(0, 100));
  await assert.rejects(make(signer('version:1.2.3')));
  assert.ok(!existsSync(output));
});
