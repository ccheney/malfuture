import crypto from 'node:crypto';
import type { KeyObject } from 'node:crypto';

export type PqcKemAlgorithm = 'ML-KEM-512' | 'ML-KEM-768' | 'ML-KEM-1024';
export type PqcHybridKemAlgorithm = 'X25519-ML-KEM-768' | 'X25519-ML-KEM-1024';
export type PqcEnvelopeAlgorithm = PqcKemAlgorithm | PqcHybridKemAlgorithm;
export type PqcDsaAlgorithm = 'ML-DSA-44' | 'ML-DSA-65' | 'ML-DSA-87';
export type PqcAeadAlgorithm = 'AES-256-GCM';

export const DEFAULT_PQC_KEM_ALGORITHM: PqcKemAlgorithm = 'ML-KEM-768';
export const DEFAULT_PQC_DSA_ALGORITHM: PqcDsaAlgorithm = 'ML-DSA-65';

export const SUPPORTED_KEM_ALGORITHMS: readonly PqcKemAlgorithm[] = ['ML-KEM-512', 'ML-KEM-768', 'ML-KEM-1024'];
export const SUPPORTED_HYBRID_KEM_ALGORITHMS: readonly PqcHybridKemAlgorithm[] = [
  'X25519-ML-KEM-768',
  'X25519-ML-KEM-1024',
];
export const SUPPORTED_DSA_ALGORITHMS: readonly PqcDsaAlgorithm[] = ['ML-DSA-44', 'ML-DSA-65', 'ML-DSA-87'];
export const SUPPORTED_AEAD_ALGORITHMS: readonly PqcAeadAlgorithm[] = ['AES-256-GCM'];

const MAX_HOST_AUTH_SKEW_MS = 120_000;
const HOST_AUTH_NONCE_TTL_SEC = 240;
const HOST_AUTH_NONCE_RE = /^[A-Za-z0-9_-]{16,128}$/;

export interface PqcPublicKeyBundle {
  v: 1;
  supported: true;
  ephemeral: boolean;
  keyId: string;
  kem: { alg: PqcKemAlgorithm; publicKey: string };
  hybridKem: { alg: PqcHybridKemAlgorithm; mlKemPublicKey: string; x25519PublicKey: string } | null;
  dsa: { alg: PqcDsaAlgorithm; publicKey: string };
  supportedAlgorithms: {
    kem: PqcKemAlgorithm[];
    hybridKem: PqcHybridKemAlgorithm[];
    dsa: PqcDsaAlgorithm[];
    aead: PqcAeadAlgorithm[];
  };
  signature: string;
}

export interface PqcUnsupportedCapabilities {
  supported: false;
  reason: string;
}

export interface PqcRequestEnvelope {
  v: 1;
  alg: PqcEnvelopeAlgorithm;
  keyId: string;
  kemCiphertext: string;
  x25519PublicKey?: string;
  salt: string;
  iv: string;
  ciphertext: string;
  tag: string;
}

export interface PqcResponseEnvelope {
  v: 1;
  alg: PqcEnvelopeAlgorithm;
  keyId: string;
  iv: string;
  ciphertext: string;
  tag: string;
  sigAlg: PqcDsaAlgorithm;
  signature: string;
}

export interface PqcResponseSignature {
  v: 1;
  keyId: string;
  alg: PqcDsaAlgorithm;
  timestamp: number;
  signature: string;
}

export interface PqcHostAuth {
  alg: PqcDsaAlgorithm;
  timestamp: number;
  nonce: string;
  signature: string;
}

export interface PqcServerKeyring {
  keyId: string;
  ephemeral: boolean;
  kemAlgorithm: PqcKemAlgorithm;
  dsaAlgorithm: PqcDsaAlgorithm;
  kemKeyPair: { publicKey: KeyObject; privateKey: KeyObject };
  x25519KeyPair: { publicKey: KeyObject; privateKey: KeyObject };
  dsaKeyPair: { publicKey: KeyObject; privateKey: KeyObject };
}

export interface PqcServerKeyringOptions {
  kemAlg?: PqcKemAlgorithm;
  dsaAlg?: PqcDsaAlgorithm;
  kemPrivateKey?: string;
  x25519PrivateKey?: string;
  dsaPrivateKey?: string;
}

export interface PqcEnvelopeServerSession {
  alg: PqcEnvelopeAlgorithm;
  keyId: string;
  respKey: Buffer;
}

export interface PqcEnvelopeClientSession {
  alg: PqcEnvelopeAlgorithm;
  keyId: string;
  reqKey: Buffer;
  respKey: Buffer;
}

export class PqcError extends Error {
  statusCode: number;
  code: string;

  constructor(message: string, statusCode = 400, code = 'PQC_ERROR') {
    super(message);
    this.name = 'PqcError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function toBase64Url(buf: Buffer | Uint8Array): string {
  return Buffer.from(buf).toString('base64url');
}

export function fromBase64Url(str: string): Buffer {
  if (typeof str !== 'string' || !str) {
    throw new PqcError('Expected non-empty base64url string', 400, 'PQC_INVALID_ENCODING');
  }
  const normalized = str.replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(normalized)) {
    throw new PqcError('Invalid base64url characters', 400, 'PQC_INVALID_ENCODING');
  }
  return Buffer.from(str, 'base64url');
}

export function isPqcKemAlgorithm(raw: unknown): raw is PqcKemAlgorithm {
  return typeof raw === 'string' && (SUPPORTED_KEM_ALGORITHMS as readonly string[]).includes(raw);
}

export function isPqcDsaAlgorithm(raw: unknown): raw is PqcDsaAlgorithm {
  return typeof raw === 'string' && (SUPPORTED_DSA_ALGORITHMS as readonly string[]).includes(raw);
}

export function isPqcEnvelopeAlgorithm(raw: unknown): raw is PqcEnvelopeAlgorithm {
  return (
    typeof raw === 'string' &&
    ((SUPPORTED_KEM_ALGORITHMS as readonly string[]).includes(raw) ||
      (SUPPORTED_HYBRID_KEM_ALGORITHMS as readonly string[]).includes(raw))
  );
}

let cachedNativeSupport: boolean | null = null;

export function isNativePqcSupported(): boolean {
  if (cachedNativeSupport !== null) return cachedNativeSupport;
  try {
    if (typeof crypto.encapsulate !== 'function' || typeof crypto.decapsulate !== 'function') {
      cachedNativeSupport = false;
      return false;
    }
    const kem = crypto.generateKeyPairSync('ml-kem-768');
    const dsa = crypto.generateKeyPairSync('ml-dsa-65');
    cachedNativeSupport = Boolean(kem?.publicKey && kem?.privateKey && dsa?.publicKey && dsa?.privateKey);
  } catch {
    cachedNativeSupport = false;
  }
  return cachedNativeSupport;
}

function parsePrivateKeyInput(raw: string, expectedType: string, label: string): KeyObject {
  const trimmed = raw.trim();
  let keyObj: KeyObject;
  if (trimmed.includes('-----BEGIN')) {
    keyObj = crypto.createPrivateKey({ key: trimmed, format: 'pem' });
  } else {
    const der =
      trimmed.includes('+') || trimmed.includes('/') || trimmed.includes('=')
        ? Buffer.from(trimmed, 'base64')
        : Buffer.from(trimmed, 'base64url');
    keyObj = crypto.createPrivateKey({ key: der, format: 'der', type: 'pkcs8' });
  }
  if (keyObj.asymmetricKeyType !== expectedType) {
    throw new PqcError(
      `${label} private key type mismatch: expected ${expectedType}, got ${String(keyObj.asymmetricKeyType)}`,
      500,
      'PQC_KEY_MISMATCH'
    );
  }
  return keyObj;
}

function resolveKemAlg(raw: unknown): PqcKemAlgorithm {
  if (raw === undefined || raw === null || raw === '') return DEFAULT_PQC_KEM_ALGORITHM;
  if (isPqcKemAlgorithm(raw)) return raw;
  throw new PqcError(`Unsupported ML-KEM algorithm: ${String(raw)}`, 500, 'PQC_UNSUPPORTED_ALG');
}

function resolveDsaAlg(raw: unknown): PqcDsaAlgorithm {
  if (raw === undefined || raw === null || raw === '') return DEFAULT_PQC_DSA_ALGORITHM;
  if (isPqcDsaAlgorithm(raw)) return raw;
  throw new PqcError(`Unsupported ML-DSA algorithm: ${String(raw)}`, 500, 'PQC_UNSUPPORTED_ALG');
}

export function loadOrCreateServerKeyring(opts: PqcServerKeyringOptions = {}): PqcServerKeyring {
  if (!isNativePqcSupported()) {
    throw new PqcError('Native post-quantum cryptography is unavailable in this Node runtime', 501, 'PQC_UNAVAILABLE');
  }

  const kemAlgorithm = resolveKemAlg(opts.kemAlg ?? process.env.MATCHMAKER_PQC_KEM_ALG);
  const dsaAlgorithm = resolveDsaAlg(opts.dsaAlg ?? process.env.MATCHMAKER_PQC_DSA_ALG);

  const kemEnv = opts.kemPrivateKey ?? process.env.MATCHMAKER_PQC_KEM_PRIVATE_KEY ?? '';
  const x25519Env = opts.x25519PrivateKey ?? process.env.MATCHMAKER_PQC_X25519_PRIVATE_KEY ?? '';
  const dsaEnv = opts.dsaPrivateKey ?? process.env.MATCHMAKER_PQC_DSA_PRIVATE_KEY ?? '';

  const kemKeyPair = kemEnv
    ? (() => {
        const privateKey = parsePrivateKeyInput(kemEnv, kemAlgorithm.toLowerCase(), 'KEM');
        return { privateKey, publicKey: crypto.createPublicKey(privateKey) };
      })()
    : crypto.generateKeyPairSync(kemAlgorithm.toLowerCase() as Lowercase<PqcKemAlgorithm>);

  const x25519KeyPair = x25519Env
    ? (() => {
        const privateKey = parsePrivateKeyInput(x25519Env, 'x25519', 'X25519');
        return { privateKey, publicKey: crypto.createPublicKey(privateKey) };
      })()
    : crypto.generateKeyPairSync('x25519');

  const dsaKeyPair = dsaEnv
    ? (() => {
        const privateKey = parsePrivateKeyInput(dsaEnv, dsaAlgorithm.toLowerCase(), 'DSA');
        return { privateKey, publicKey: crypto.createPublicKey(privateKey) };
      })()
    : crypto.generateKeyPairSync(dsaAlgorithm.toLowerCase() as Lowercase<PqcDsaAlgorithm>);

  const kemSpki = kemKeyPair.publicKey.export({ type: 'spki', format: 'der' }) as Buffer;
  const x25519Spki = x25519KeyPair.publicKey.export({ type: 'spki', format: 'der' }) as Buffer;
  const dsaSpki = dsaKeyPair.publicKey.export({ type: 'spki', format: 'der' }) as Buffer;

  const keyId = crypto
    .createHash('sha256')
    .update(kemSpki)
    .update(x25519Spki)
    .update(dsaSpki)
    .digest('hex')
    .slice(0, 16);
  const ephemeral = !(kemEnv && x25519Env && dsaEnv);

  return {
    keyId,
    ephemeral,
    kemAlgorithm,
    dsaAlgorithm,
    kemKeyPair,
    x25519KeyPair,
    dsaKeyPair,
  };
}

function getHybridAlgForKem(kemAlg: PqcKemAlgorithm): PqcHybridKemAlgorithm | null {
  if (kemAlg === 'ML-KEM-768') return 'X25519-ML-KEM-768';
  if (kemAlg === 'ML-KEM-1024') return 'X25519-ML-KEM-1024';
  return null;
}

export function buildCanonicalBundleSigningPayload(bundleWithoutSig: Omit<PqcPublicKeyBundle, 'signature'>): string {
  const ordered = {
    v: bundleWithoutSig.v,
    supported: bundleWithoutSig.supported,
    ephemeral: bundleWithoutSig.ephemeral,
    keyId: bundleWithoutSig.keyId,
    kem: {
      alg: bundleWithoutSig.kem.alg,
      publicKey: bundleWithoutSig.kem.publicKey,
    },
    hybridKem: bundleWithoutSig.hybridKem
      ? {
          alg: bundleWithoutSig.hybridKem.alg,
          mlKemPublicKey: bundleWithoutSig.hybridKem.mlKemPublicKey,
          x25519PublicKey: bundleWithoutSig.hybridKem.x25519PublicKey,
        }
      : null,
    dsa: {
      alg: bundleWithoutSig.dsa.alg,
      publicKey: bundleWithoutSig.dsa.publicKey,
    },
    supportedAlgorithms: {
      kem: [...bundleWithoutSig.supportedAlgorithms.kem],
      hybridKem: [...bundleWithoutSig.supportedAlgorithms.hybridKem],
      dsa: [...bundleWithoutSig.supportedAlgorithms.dsa],
      aead: [...bundleWithoutSig.supportedAlgorithms.aead],
    },
  };
  return `malfuture-pqc-v1:bundle:${JSON.stringify(ordered)}`;
}

export function exportPublicBundle(keyring: PqcServerKeyring): PqcPublicKeyBundle {
  const kemSpki = keyring.kemKeyPair.publicKey.export({ type: 'spki', format: 'der' }) as Buffer;
  const x25519Spki = keyring.x25519KeyPair.publicKey.export({ type: 'spki', format: 'der' }) as Buffer;
  const dsaSpki = keyring.dsaKeyPair.publicKey.export({ type: 'spki', format: 'der' }) as Buffer;

  const kemPublicKey = toBase64Url(kemSpki);
  const x25519PublicKey = toBase64Url(x25519Spki);
  const dsaPublicKey = toBase64Url(dsaSpki);
  const hybridAlg = getHybridAlgForKem(keyring.kemAlgorithm);

  const unsignedBundle: Omit<PqcPublicKeyBundle, 'signature'> = {
    v: 1,
    supported: true,
    ephemeral: keyring.ephemeral,
    keyId: keyring.keyId,
    kem: {
      alg: keyring.kemAlgorithm,
      publicKey: kemPublicKey,
    },
    hybridKem: hybridAlg
      ? {
          alg: hybridAlg,
          mlKemPublicKey: kemPublicKey,
          x25519PublicKey,
        }
      : null,
    dsa: {
      alg: keyring.dsaAlgorithm,
      publicKey: dsaPublicKey,
    },
    supportedAlgorithms: {
      kem: [...SUPPORTED_KEM_ALGORITHMS],
      hybridKem: [...SUPPORTED_HYBRID_KEM_ALGORITHMS],
      dsa: [...SUPPORTED_DSA_ALGORITHMS],
      aead: [...SUPPORTED_AEAD_ALGORITHMS],
    },
  };

  const signingMsg = Buffer.from(buildCanonicalBundleSigningPayload(unsignedBundle), 'utf8');
  const sigBuf = crypto.sign(null, signingMsg, keyring.dsaKeyPair.privateKey);
  return {
    ...unsignedBundle,
    signature: toBase64Url(sigBuf),
  };
}

export function verifyPublicBundleSignature(bundle: PqcPublicKeyBundle): boolean {
  try {
    if (!bundle || bundle.v !== 1 || !bundle.supported || !bundle.dsa?.publicKey || !bundle.signature) {
      return false;
    }
    if (!isPqcDsaAlgorithm(bundle.dsa.alg)) return false;
    const dsaDer = fromBase64Url(bundle.dsa.publicKey);
    const pubKey = crypto.createPublicKey({ key: dsaDer, format: 'der', type: 'spki' });
    if (pubKey.asymmetricKeyType !== bundle.dsa.alg.toLowerCase()) return false;

    const { signature, ...rest } = bundle;
    const msg = Buffer.from(buildCanonicalBundleSigningPayload(rest), 'utf8');
    const sigBuf = fromBase64Url(signature);
    return crypto.verify(null, msg, pubKey, sigBuf);
  } catch {
    return false;
  }
}

function deriveSessionKeys(ikm: Buffer, salt: Buffer, alg: PqcEnvelopeAlgorithm): { reqKey: Buffer; respKey: Buffer } {
  const reqInfo = Buffer.from(`malfuture-pqc-v1:${alg}:req`, 'utf8');
  const respInfo = Buffer.from(`malfuture-pqc-v1:${alg}:resp`, 'utf8');
  const reqKey = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, reqInfo, 32));
  const respKey = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, respInfo, 32));
  return { reqKey, respKey };
}

function buildRequestAad(alg: PqcEnvelopeAlgorithm, keyId: string): Buffer {
  return Buffer.from(`malfuture-pqc-v1:req:${alg}:${keyId}`, 'utf8');
}

function buildResponseAad(alg: PqcEnvelopeAlgorithm, keyId: string): Buffer {
  return Buffer.from(`malfuture-pqc-v1:resp:${alg}:${keyId}`, 'utf8');
}

function buildResponseSigMessage(
  alg: PqcEnvelopeAlgorithm,
  keyId: string,
  iv: string,
  ciphertext: string,
  tag: string
): Buffer {
  return Buffer.from(`malfuture-pqc-v1:resp-sig:${alg}:${keyId}:${iv}:${ciphertext}:${tag}`, 'utf8');
}

export function openPqcRequestEnvelope(
  keyring: PqcServerKeyring,
  rawEnvelope: unknown
): { payload: Record<string, unknown>; session: PqcEnvelopeServerSession } {
  if (!rawEnvelope || typeof rawEnvelope !== 'object') {
    throw new PqcError('Missing PQC envelope', 400, 'PQC_INVALID_ENVELOPE');
  }
  const env = rawEnvelope as Partial<PqcRequestEnvelope>;
  if (env.v !== 1) {
    throw new PqcError('Unsupported PQC envelope version', 400, 'PQC_INVALID_VERSION');
  }
  if (typeof env.keyId !== 'string' || env.keyId !== keyring.keyId) {
    throw new PqcError('PQC key rotated — refresh server key bundle', 409, 'PQC_KEY_ROTATED');
  }

  const expectedHybrid = getHybridAlgForKem(keyring.kemAlgorithm);
  if (env.alg !== keyring.kemAlgorithm && (!expectedHybrid || env.alg !== expectedHybrid)) {
    throw new PqcError(`Unsupported PQC envelope algorithm: ${String(env.alg)}`, 400, 'PQC_UNSUPPORTED_ALG');
  }
  const alg = env.alg;
  const isHybrid = alg.startsWith('X25519-');

  const kemCtBuf = fromBase64Url(String(env.kemCiphertext || ''));
  const saltBuf = fromBase64Url(String(env.salt || ''));
  const ivBuf = fromBase64Url(String(env.iv || ''));
  const ctBuf = fromBase64Url(String(env.ciphertext || ''));
  const tagBuf = fromBase64Url(String(env.tag || ''));

  if (kemCtBuf.length === 0) {
    throw new PqcError('Empty KEM ciphertext', 400, 'PQC_INVALID_ENVELOPE');
  }
  if (saltBuf.length < 16 || saltBuf.length > 64) {
    throw new PqcError('Invalid HKDF salt length', 400, 'PQC_INVALID_ENVELOPE');
  }
  if (ivBuf.length !== 12) {
    throw new PqcError('Invalid AES-GCM IV length', 400, 'PQC_INVALID_ENVELOPE');
  }
  if (tagBuf.length !== 16) {
    throw new PqcError('Invalid AES-GCM tag length', 400, 'PQC_INVALID_ENVELOPE');
  }

  let ikm: Buffer;
  try {
    const kemShared = crypto.decapsulate(keyring.kemKeyPair.privateKey, kemCtBuf);
    if (isHybrid) {
      if (typeof env.x25519PublicKey !== 'string' || !env.x25519PublicKey) {
        throw new PqcError('Missing client X25519 public key for hybrid envelope', 400, 'PQC_INVALID_ENVELOPE');
      }
      const x25519Der = fromBase64Url(env.x25519PublicKey);
      const clientX25519Pub = crypto.createPublicKey({ key: x25519Der, format: 'der', type: 'spki' });
      if (clientX25519Pub.asymmetricKeyType !== 'x25519') {
        throw new PqcError('Invalid client X25519 public key type', 400, 'PQC_INVALID_ENVELOPE');
      }
      const x25519Shared = crypto.diffieHellman({
        privateKey: keyring.x25519KeyPair.privateKey,
        publicKey: clientX25519Pub,
      });
      ikm = Buffer.concat([kemShared, x25519Shared]);
    } else {
      ikm = Buffer.from(kemShared);
    }
  } catch (err) {
    if (err instanceof PqcError) throw err;
    throw new PqcError('KEM decapsulation failed', 400, 'PQC_DECRYPT_FAILED');
  }

  const { reqKey, respKey } = deriveSessionKeys(ikm, saltBuf, alg);

  let plaintext: string;
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', reqKey, ivBuf);
    decipher.setAAD(buildRequestAad(alg, keyring.keyId));
    decipher.setAuthTag(tagBuf);
    const ptBuf = Buffer.concat([decipher.update(ctBuf), decipher.final()]);
    plaintext = ptBuf.toString('utf8');
  } catch {
    throw new PqcError('Invalid PQC envelope ciphertext or authentication tag', 400, 'PQC_DECRYPT_FAILED');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(plaintext);
  } catch {
    throw new PqcError('PQC envelope payload is not valid JSON', 400, 'PQC_INVALID_PAYLOAD');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new PqcError('PQC envelope payload must be a JSON object', 400, 'PQC_INVALID_PAYLOAD');
  }

  const payload = parsed as Record<string, unknown>;
  if (
    String(payload.action || '')
      .trim()
      .toLowerCase() === 'pqc_envelope'
  ) {
    throw new PqcError('Nested PQC envelopes are not permitted', 400, 'PQC_NESTED_ENVELOPE');
  }

  return {
    payload,
    session: {
      alg,
      keyId: keyring.keyId,
      respKey,
    },
  };
}

export function sealPqcResponseEnvelope(
  keyring: PqcServerKeyring,
  session: PqcEnvelopeServerSession,
  payload: Record<string, unknown>
): PqcResponseEnvelope {
  const ivBuf = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', session.respKey, ivBuf);
  cipher.setAAD(buildResponseAad(session.alg, session.keyId));
  const ptBuf = Buffer.from(JSON.stringify(payload), 'utf8');
  const ctBuf = Buffer.concat([cipher.update(ptBuf), cipher.final()]);
  const tagBuf = cipher.getAuthTag();

  const iv = toBase64Url(ivBuf);
  const ciphertext = toBase64Url(ctBuf);
  const tag = toBase64Url(tagBuf);

  const sigMsg = buildResponseSigMessage(session.alg, session.keyId, iv, ciphertext, tag);
  const sigBuf = crypto.sign(null, sigMsg, keyring.dsaKeyPair.privateKey);

  return {
    v: 1,
    alg: session.alg,
    keyId: session.keyId,
    iv,
    ciphertext,
    tag,
    sigAlg: keyring.dsaAlgorithm,
    signature: toBase64Url(sigBuf),
  };
}

export function sealPqcRequestEnvelope(
  bundle: PqcPublicKeyBundle,
  payload: Record<string, unknown>,
  opts: { preferHybrid?: boolean } = {}
): { envelope: PqcRequestEnvelope; session: PqcEnvelopeClientSession } {
  const useHybrid = opts.preferHybrid !== false && Boolean(bundle.hybridKem);
  const alg: PqcEnvelopeAlgorithm = useHybrid && bundle.hybridKem ? bundle.hybridKem.alg : bundle.kem.alg;

  const kemPubDer = fromBase64Url(bundle.kem.publicKey);
  const kemPubKey = crypto.createPublicKey({ key: kemPubDer, format: 'der', type: 'spki' });
  const { ciphertext: kemCtBuf, sharedKey: kemShared } = crypto.encapsulate(kemPubKey);

  let ikm: Buffer;
  let clientX25519PubB64: string | undefined;

  if (useHybrid && bundle.hybridKem) {
    const serverX25519Der = fromBase64Url(bundle.hybridKem.x25519PublicKey);
    const serverX25519Pub = crypto.createPublicKey({ key: serverX25519Der, format: 'der', type: 'spki' });
    const ephX25519 = crypto.generateKeyPairSync('x25519');
    const x25519Shared = crypto.diffieHellman({
      privateKey: ephX25519.privateKey,
      publicKey: serverX25519Pub,
    });
    const clientX25519Der = ephX25519.publicKey.export({ type: 'spki', format: 'der' }) as Buffer;
    clientX25519PubB64 = toBase64Url(clientX25519Der);
    ikm = Buffer.concat([kemShared, x25519Shared]);
  } else {
    ikm = Buffer.from(kemShared);
  }

  const saltBuf = crypto.randomBytes(32);
  const ivBuf = crypto.randomBytes(12);
  const { reqKey, respKey } = deriveSessionKeys(ikm, saltBuf, alg);

  const cipher = crypto.createCipheriv('aes-256-gcm', reqKey, ivBuf);
  cipher.setAAD(buildRequestAad(alg, bundle.keyId));
  const ptBuf = Buffer.from(JSON.stringify(payload), 'utf8');
  const ctBuf = Buffer.concat([cipher.update(ptBuf), cipher.final()]);
  const tagBuf = cipher.getAuthTag();

  const envelope: PqcRequestEnvelope = {
    v: 1,
    alg,
    keyId: bundle.keyId,
    kemCiphertext: toBase64Url(kemCtBuf),
    ...(clientX25519PubB64 ? { x25519PublicKey: clientX25519PubB64 } : {}),
    salt: toBase64Url(saltBuf),
    iv: toBase64Url(ivBuf),
    ciphertext: toBase64Url(ctBuf),
    tag: toBase64Url(tagBuf),
  };

  return {
    envelope,
    session: {
      alg,
      keyId: bundle.keyId,
      reqKey,
      respKey,
    },
  };
}

export function openPqcResponseEnvelope<T = Record<string, unknown>>(
  bundle: PqcPublicKeyBundle,
  session: PqcEnvelopeClientSession,
  responseEnvelope: PqcResponseEnvelope
): T {
  if (!responseEnvelope || responseEnvelope.v !== 1) {
    throw new PqcError('Invalid PQC response envelope', 502, 'PQC_INVALID_RESPONSE');
  }
  if (responseEnvelope.keyId !== session.keyId || responseEnvelope.alg !== session.alg) {
    throw new PqcError('PQC response envelope session mismatch', 502, 'PQC_SESSION_MISMATCH');
  }

  const dsaDer = fromBase64Url(bundle.dsa.publicKey);
  const dsaPub = crypto.createPublicKey({ key: dsaDer, format: 'der', type: 'spki' });
  const sigMsg = buildResponseSigMessage(
    responseEnvelope.alg,
    responseEnvelope.keyId,
    responseEnvelope.iv,
    responseEnvelope.ciphertext,
    responseEnvelope.tag
  );
  const sigBuf = fromBase64Url(responseEnvelope.signature);
  if (!crypto.verify(null, sigMsg, dsaPub, sigBuf)) {
    throw new PqcError('Invalid PQC response signature', 502, 'PQC_INVALID_SIGNATURE');
  }

  const ivBuf = fromBase64Url(responseEnvelope.iv);
  const ctBuf = fromBase64Url(responseEnvelope.ciphertext);
  const tagBuf = fromBase64Url(responseEnvelope.tag);

  const decipher = crypto.createDecipheriv('aes-256-gcm', session.respKey, ivBuf);
  decipher.setAAD(buildResponseAad(session.alg, session.keyId));
  decipher.setAuthTag(tagBuf);
  const ptBuf = Buffer.concat([decipher.update(ctBuf), decipher.final()]);
  return JSON.parse(ptBuf.toString('utf8')) as T;
}

function buildSignedResponseMessage(keyId: string, timestamp: number, payload: Record<string, unknown>): Buffer {
  return Buffer.from(`malfuture-pqc-v1:signed-resp:${keyId}:${timestamp}:${JSON.stringify(payload)}`, 'utf8');
}

export function signPqcResponsePayload(
  keyring: PqcServerKeyring,
  payload: Record<string, unknown>,
  timestamp = Date.now()
): PqcResponseSignature {
  const msg = buildSignedResponseMessage(keyring.keyId, timestamp, payload);
  const sigBuf = crypto.sign(null, msg, keyring.dsaKeyPair.privateKey);
  return {
    v: 1,
    keyId: keyring.keyId,
    alg: keyring.dsaAlgorithm,
    timestamp,
    signature: toBase64Url(sigBuf),
  };
}

export const MAX_SIGNED_RESPONSE_SKEW_MS = MAX_HOST_AUTH_SKEW_MS;

export function verifyPqcResponsePayloadSignature(
  bundle: PqcPublicKeyBundle,
  payload: Record<string, unknown>,
  sig: PqcResponseSignature,
  nowMs = Date.now()
): boolean {
  try {
    if (
      !sig ||
      sig.v !== 1 ||
      sig.keyId !== bundle.keyId ||
      sig.alg !== bundle.dsa.alg ||
      !Number.isFinite(sig.timestamp) ||
      Math.abs(nowMs - sig.timestamp) > MAX_SIGNED_RESPONSE_SKEW_MS
    ) {
      return false;
    }
    const dsaDer = fromBase64Url(bundle.dsa.publicKey);
    const pubKey = crypto.createPublicKey({ key: dsaDer, format: 'der', type: 'spki' });
    const msg = buildSignedResponseMessage(sig.keyId, sig.timestamp, payload);
    const sigBuf = fromBase64Url(sig.signature);
    return crypto.verify(null, msg, pubKey, sigBuf);
  } catch {
    return false;
  }
}

export function validateDsaPublicKey(
  publicKeyB64: unknown,
  algRaw: unknown
): { alg: PqcDsaAlgorithm; publicKey: string } {
  if (!isNativePqcSupported()) {
    throw new PqcError('PQC unavailable on server runtime', 501, 'PQC_UNAVAILABLE');
  }
  const alg: PqcDsaAlgorithm =
    algRaw === undefined || algRaw === null || algRaw === ''
      ? DEFAULT_PQC_DSA_ALGORITHM
      : isPqcDsaAlgorithm(algRaw)
        ? algRaw
        : (() => {
            throw new PqcError(`Unsupported ML-DSA algorithm: ${String(algRaw)}`, 400, 'PQC_UNSUPPORTED_ALG');
          })();

  if (typeof publicKeyB64 !== 'string' || !publicKeyB64) {
    throw new PqcError('Missing hostPqcPublicKey', 400, 'PQC_INVALID_KEY');
  }
  let der: Buffer;
  try {
    der = fromBase64Url(publicKeyB64);
    const pubKey = crypto.createPublicKey({ key: der, format: 'der', type: 'spki' });
    if (pubKey.asymmetricKeyType !== alg.toLowerCase()) {
      throw new PqcError(`hostPqcPublicKey does not match ${alg}`, 400, 'PQC_INVALID_KEY');
    }
    const canonical = pubKey.export({ type: 'spki', format: 'der' }) as Buffer;
    return { alg, publicKey: toBase64Url(canonical) };
  } catch (err) {
    if (err instanceof PqcError) throw err;
    throw new PqcError('Malformed hostPqcPublicKey', 400, 'PQC_INVALID_KEY');
  }
}

export function validateKemPublicKey(
  publicKeyB64: unknown,
  algRaw: unknown
): { alg: PqcKemAlgorithm; publicKey: string } {
  if (!isNativePqcSupported()) {
    throw new PqcError('PQC unavailable on server runtime', 501, 'PQC_UNAVAILABLE');
  }
  const alg: PqcKemAlgorithm =
    algRaw === undefined || algRaw === null || algRaw === ''
      ? DEFAULT_PQC_KEM_ALGORITHM
      : isPqcKemAlgorithm(algRaw)
        ? algRaw
        : (() => {
            throw new PqcError(`Unsupported ML-KEM algorithm: ${String(algRaw)}`, 400, 'PQC_UNSUPPORTED_ALG');
          })();

  if (typeof publicKeyB64 !== 'string' || !publicKeyB64) {
    throw new PqcError('Missing hostKemPublicKey', 400, 'PQC_INVALID_KEY');
  }
  try {
    const der = fromBase64Url(publicKeyB64);
    const pubKey = crypto.createPublicKey({ key: der, format: 'der', type: 'spki' });
    if (pubKey.asymmetricKeyType !== alg.toLowerCase()) {
      throw new PqcError(`hostKemPublicKey does not match ${alg}`, 400, 'PQC_INVALID_KEY');
    }
    const canonical = pubKey.export({ type: 'spki', format: 'der' }) as Buffer;
    return { alg, publicKey: toBase64Url(canonical) };
  } catch (err) {
    if (err instanceof PqcError) throw err;
    throw new PqcError('Malformed hostKemPublicKey', 400, 'PQC_INVALID_KEY');
  }
}

export function buildHostAuthMessage(action: string, roomCode: string, timestamp: number, nonce: string): Buffer {
  return Buffer.from(`malfuture-host-auth-v1:${action}:${roomCode}:${timestamp}:${nonce}`, 'utf8');
}

export function signHostPqcAuth(
  privateKey: KeyObject,
  alg: PqcDsaAlgorithm,
  action: string,
  roomCode: string,
  timestamp = Date.now(),
  nonce = toBase64Url(crypto.randomBytes(16))
): PqcHostAuth {
  const msg = buildHostAuthMessage(action, roomCode, timestamp, nonce);
  const sigBuf = crypto.sign(null, msg, privateKey);
  return {
    alg,
    timestamp,
    nonce,
    signature: toBase64Url(sigBuf),
  };
}

export async function verifyHostPqcAuth(params: {
  auth: unknown;
  action: string;
  roomCode: string;
  expectedPublicKey: string;
  expectedAlg: PqcDsaAlgorithm;
  consumeNonce: (nonceKey: string, ttlSec: number) => Promise<boolean>;
  nowMs?: number;
}): Promise<void> {
  if (!isNativePqcSupported()) {
    throw new PqcError('PQC unavailable on server runtime', 501, 'PQC_UNAVAILABLE');
  }
  const { auth, action, roomCode, expectedPublicKey, expectedAlg, consumeNonce } = params;
  const nowMs = params.nowMs ?? Date.now();

  if (!auth || typeof auth !== 'object') {
    throw new PqcError('Invalid pqcAuth object', 403, 'PQC_AUTH_INVALID');
  }
  const candidate = auth as Partial<PqcHostAuth>;
  if (candidate.alg !== expectedAlg) {
    throw new PqcError('Host PQC algorithm mismatch', 403, 'PQC_AUTH_ALG_MISMATCH');
  }
  const timestamp = Number(candidate.timestamp);
  if (!Number.isFinite(timestamp) || Math.abs(nowMs - timestamp) > MAX_HOST_AUTH_SKEW_MS) {
    throw new PqcError('Host PQC signature expired or clock skew too large', 403, 'PQC_AUTH_STALE');
  }
  if (typeof candidate.nonce !== 'string' || !HOST_AUTH_NONCE_RE.test(candidate.nonce)) {
    throw new PqcError('Invalid host PQC auth nonce', 403, 'PQC_AUTH_NONCE_INVALID');
  }
  if (typeof candidate.signature !== 'string' || !candidate.signature) {
    throw new PqcError('Missing host PQC signature', 403, 'PQC_AUTH_SIGNATURE_MISSING');
  }

  let verified = false;
  try {
    const pubDer = fromBase64Url(expectedPublicKey);
    const pubKey = crypto.createPublicKey({ key: pubDer, format: 'der', type: 'spki' });
    if (pubKey.asymmetricKeyType !== expectedAlg.toLowerCase()) {
      throw new PqcError('Stored host PQC key type mismatch', 403, 'PQC_AUTH_INVALID');
    }
    const msg = buildHostAuthMessage(action, roomCode, timestamp, candidate.nonce);
    const sigBuf = fromBase64Url(candidate.signature);
    verified = crypto.verify(null, msg, pubKey, sigBuf);
  } catch (err) {
    if (err instanceof PqcError) throw err;
    verified = false;
  }

  if (!verified) {
    throw new PqcError('Forbidden: invalid host PQC signature', 403, 'PQC_AUTH_FORBIDDEN');
  }

  const nonceKey = `${roomCode}:${candidate.nonce}`;
  const fresh = await consumeNonce(nonceKey, HOST_AUTH_NONCE_TTL_SEC);
  if (!fresh) {
    throw new PqcError('Forbidden: replayed host PQC auth nonce', 403, 'PQC_AUTH_REPLAY');
  }
}
