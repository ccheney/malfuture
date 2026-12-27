import { execFileSync } from 'node:child_process';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { createReadStream, readFileSync } from 'node:fs';

// Tauri's Linux bundle directory also contains packaging tools with the
// .AppImage extension. Select a signed pair, never two independent matches.
export function signedBundle(files, suffix) {
  const pairs = files.filter((path) => path.endsWith(suffix) && files.includes(path + '.sig'));
  if (pairs.length !== 1) {
    throw new Error(`Expected one signed ${suffix} bundle, found ${pairs.length}`);
  }
  return pairs[0];
}

const decode = (s) => Buffer.from(s, 'base64');
const lines = (s) => decode(s).toString('utf8').trimEnd().split(/\r?\n/);

// Verify Tauri's prehashed minisign format against the key embedded in the
// game. The release receipt alone only proves GitHub received the staged bytes.
export async function verifyBundleSignature(path, signature, publicKey) {
  const key = decode(lines(publicKey)[1]);
  const [, packet, comment, seal] = lines(signature);
  const signed = decode(packet);
  const prefix = 'trusted comment: ';
  if (
    key.length !== 42 ||
    signed.length !== 74 ||
    signed.toString('ascii', 0, 2) !== 'ED' ||
    !key.subarray(2, 10).equals(signed.subarray(2, 10)) ||
    !comment?.startsWith(prefix) ||
    !seal
  ) throw new Error('Unexpected Tauri signature format or key');
  const verifier = createPublicKey({
    key: { kty: 'OKP', crv: 'Ed25519', x: key.subarray(10).toString('base64url') },
    format: 'jwk',
  });
  const sig = signed.subarray(10);
  const sealed = Buffer.concat([sig, Buffer.from(comment.slice(prefix.length))]);
  if (!verify(null, sealed, verifier, decode(seal))) throw new Error('Invalid Tauri signature metadata');
  const hash = createHash('blake2b512');
  for await (const chunk of createReadStream(path, { highWaterMark: 1024 * 1024 })) hash.update(chunk);
  if (!verify(null, hash.digest(), verifier, sig)) throw new Error(`Tauri signature does not match ${path}`);
}

/** Sign a package for this version. The key comes from the environment, as it does for `tauri bundle`. */
export function signPackage(path) {
  const { version } = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'));
  execFileSync('bunx', ['--bun', 'tauri', 'signer', 'sign', '--app-version', version, path], { stdio: 'inherit' });
  return readFileSync(path + '.sig', 'utf8').trim();
}
