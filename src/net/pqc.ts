/**
 * Zero-dependency browser WebCrypto Post-Quantum Cryptography module (`src/net/pqc.ts`).
 *
 * Implements FIPS 203 (ML-KEM-768 / hybrid X25519-ML-KEM-768), FIPS 204 (ML-DSA-65),
 * HKDF-SHA-256 key derivation, and AES-256-GCM authenticated encryption using native
 * `globalThis.crypto.subtle` with zero npm dependencies.
 */

export type PqcKemAlgorithm = 'ML-KEM-512' | 'ML-KEM-768' | 'ML-KEM-1024';
export type PqcHybridKemAlgorithm = 'X25519-ML-KEM-768' | 'X25519-ML-KEM-1024';
export type PqcEnvelopeAlgorithm = PqcKemAlgorithm | PqcHybridKemAlgorithm;
export type PqcDsaAlgorithm = 'ML-DSA-44' | 'ML-DSA-65' | 'ML-DSA-87';
export type PqcAeadAlgorithm = 'AES-256-GCM';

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
  reason?: string;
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

export interface PqcRuntimeCapabilities {
  supported: boolean;
  mlKem768: boolean;
  mlDsa65: boolean;
  x25519: boolean;
  hybridKem: boolean;
}

export interface PqcHostIdentity {
  alg: PqcDsaAlgorithm;
  publicKey: string;
  privateKey: CryptoKey;
}

export interface PqcHostKemKeyPair {
  alg: PqcKemAlgorithm;
  publicKey: string;
  privateKey: CryptoKey;
}

export interface PqcEnvelopeSession {
  alg: PqcEnvelopeAlgorithm;
  keyId: string;
  respKey: CryptoKey;
}

interface PqcSubtleCrypto {
  generateKey: (
    algorithm: string | Record<string, unknown>,
    extractable: boolean,
    keyUsages: readonly string[]
  ) => Promise<CryptoKeyPair | CryptoKey>;
  importKey: (
    format: string,
    keyData: Uint8Array<ArrayBuffer>,
    algorithm: string | Record<string, unknown>,
    extractable: boolean,
    keyUsages: readonly string[]
  ) => Promise<CryptoKey>;
  exportKey: (format: string, key: CryptoKey) => Promise<ArrayBuffer>;
  encapsulateBits?: (
    algorithm: string | Record<string, unknown>,
    publicKey: CryptoKey
  ) => Promise<{ ciphertext: ArrayBuffer; sharedKey: ArrayBuffer }>;
  decapsulateBits?: (
    algorithm: string | Record<string, unknown>,
    privateKey: CryptoKey,
    ciphertext: Uint8Array<ArrayBuffer>
  ) => Promise<ArrayBuffer>;
  deriveBits: (algorithm: Record<string, unknown>, baseKey: CryptoKey, length: number) => Promise<ArrayBuffer>;
  sign: (
    algorithm: string | Record<string, unknown>,
    key: CryptoKey,
    data: Uint8Array<ArrayBuffer>
  ) => Promise<ArrayBuffer>;
  verify: (
    algorithm: string | Record<string, unknown>,
    key: CryptoKey,
    signature: Uint8Array<ArrayBuffer>,
    data: Uint8Array<ArrayBuffer>
  ) => Promise<boolean>;
  encrypt: (algorithm: Record<string, unknown>, key: CryptoKey, data: Uint8Array<ArrayBuffer>) => Promise<ArrayBuffer>;
  decrypt: (algorithm: Record<string, unknown>, key: CryptoKey, data: Uint8Array<ArrayBuffer>) => Promise<ArrayBuffer>;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function getSubtle(): PqcSubtleCrypto {
  const subtle = globalThis.crypto?.subtle as unknown as PqcSubtleCrypto | undefined;
  if (!subtle) {
    throw new Error('Secure connections are unavailable in this browser (open the game over HTTPS)');
  }
  return subtle;
}

function encodeUtf8(str: string): Uint8Array<ArrayBuffer> {
  const encoded = textEncoder.encode(str);
  const out = new Uint8Array(new ArrayBuffer(encoded.byteLength));
  out.set(encoded);
  return out;
}

function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(length));
  if (!globalThis.crypto?.getRandomValues) {
    throw new Error('Web Crypto getRandomValues is unavailable');
  }
  globalThis.crypto.getRandomValues(out);
  return out;
}

export function bytesToBase64Url(bytes: Uint8Array | ArrayBuffer): string {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = '';
  for (let i = 0; i < u8.length; i++) {
    binary += String.fromCharCode(u8[i]);
  }
  return globalThis.btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlToBytes(b64url: string): Uint8Array<ArrayBuffer> {
  if (typeof b64url !== 'string' || !b64url) {
    throw new Error('Expected non-empty base64url string');
  }
  let b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4 !== 0) {
    b64 += '=';
  }
  const binary = globalThis.atob(b64);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

let cachedCapabilitiesPromise: Promise<PqcRuntimeCapabilities> | null = null;

export function detectWebCryptoPqcSupport(): Promise<PqcRuntimeCapabilities> {
  if (cachedCapabilitiesPromise) return cachedCapabilitiesPromise;
  cachedCapabilitiesPromise = (async () => {
    try {
      const subtle = globalThis.crypto?.subtle as unknown as PqcSubtleCrypto | undefined;
      if (!subtle || typeof subtle.encapsulateBits !== 'function' || typeof subtle.decapsulateBits !== 'function') {
        return { supported: false, mlKem768: false, mlDsa65: false, x25519: false, hybridKem: false };
      }

      let mlKem768 = false;
      let mlDsa65 = false;
      let x25519 = false;

      try {
        const kp = (await subtle.generateKey({ name: 'ML-KEM-768' }, false, [
          'encapsulateBits',
          'decapsulateBits',
        ])) as CryptoKeyPair;
        mlKem768 = Boolean(kp?.publicKey && kp?.privateKey);
      } catch {
        mlKem768 = false;
      }

      try {
        const kp = (await subtle.generateKey({ name: 'ML-DSA-65' }, false, ['sign', 'verify'])) as CryptoKeyPair;
        mlDsa65 = Boolean(kp?.publicKey && kp?.privateKey);
      } catch {
        mlDsa65 = false;
      }

      try {
        const kp = (await subtle.generateKey({ name: 'X25519' }, false, ['deriveBits'])) as CryptoKeyPair;
        x25519 = Boolean(kp?.publicKey && kp?.privateKey);
      } catch {
        x25519 = false;
      }

      return {
        supported: mlKem768 && mlDsa65,
        mlKem768,
        mlDsa65,
        x25519,
        hybridKem: mlKem768 && mlDsa65 && x25519,
      };
    } catch {
      return { supported: false, mlKem768: false, mlDsa65: false, x25519: false, hybridKem: false };
    }
  })();
  return cachedCapabilitiesPromise;
}

function buildCanonicalBundleSigningPayload(bundleWithoutSig: Omit<PqcPublicKeyBundle, 'signature'>): string {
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

export async function verifyServerKeyBundle(bundle: PqcPublicKeyBundle): Promise<boolean> {
  try {
    if (!bundle || bundle.v !== 1 || !bundle.supported || !bundle.dsa?.publicKey || !bundle.signature) {
      return false;
    }
    const subtle = getSubtle();
    const dsaDer = base64UrlToBytes(bundle.dsa.publicKey);
    const pubKey = await subtle.importKey('spki', dsaDer, { name: bundle.dsa.alg }, false, ['verify']);
    const { signature, ...rest } = bundle;
    const msgBytes = encodeUtf8(buildCanonicalBundleSigningPayload(rest));
    const sigBytes = base64UrlToBytes(signature);
    return await subtle.verify({ name: bundle.dsa.alg }, pubKey, sigBytes, msgBytes);
  } catch {
    return false;
  }
}

export const MAX_SIGNED_RESPONSE_SKEW_MS = 120_000;

export async function verifySignedResponsePayload(
  bundle: PqcPublicKeyBundle,
  payload: Record<string, unknown>,
  sig: PqcResponseSignature,
  nowMs = Date.now()
): Promise<boolean> {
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
    const subtle = getSubtle();
    const dsaDer = base64UrlToBytes(bundle.dsa.publicKey);
    const pubKey = await subtle.importKey('spki', dsaDer, { name: bundle.dsa.alg }, false, ['verify']);
    const msgBytes = encodeUtf8(
      `malfuture-pqc-v1:signed-resp:${sig.keyId}:${sig.timestamp}:${JSON.stringify(payload)}`
    );
    const sigBytes = base64UrlToBytes(sig.signature);
    return await subtle.verify({ name: bundle.dsa.alg }, pubKey, sigBytes, msgBytes);
  } catch {
    return false;
  }
}

async function deriveSessionKeys(
  ikmBytes: Uint8Array<ArrayBuffer>,
  saltBytes: Uint8Array<ArrayBuffer>,
  alg: PqcEnvelopeAlgorithm
): Promise<{ reqKey: CryptoKey; respKey: CryptoKey }> {
  const subtle = getSubtle();
  const hkdfBase = await subtle.importKey('raw', ikmBytes, 'HKDF', false, ['deriveBits']);
  const reqBits = await subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: saltBytes,
      info: encodeUtf8(`malfuture-pqc-v1:${alg}:req`),
    },
    hkdfBase,
    256
  );
  const respBits = await subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: saltBytes,
      info: encodeUtf8(`malfuture-pqc-v1:${alg}:resp`),
    },
    hkdfBase,
    256
  );
  const reqKey = await subtle.importKey('raw', new Uint8Array(reqBits), { name: 'AES-GCM' }, false, ['encrypt']);
  const respKey = await subtle.importKey('raw', new Uint8Array(respBits), { name: 'AES-GCM' }, false, ['decrypt']);
  return { reqKey, respKey };
}

export async function sealRequestEnvelope(
  bundle: PqcPublicKeyBundle,
  payload: Record<string, unknown>,
  opts: { preferHybrid?: boolean } = {}
): Promise<{ envelope: PqcRequestEnvelope; session: PqcEnvelopeSession }> {
  const subtle = getSubtle();
  if (typeof subtle.encapsulateBits !== 'function') {
    throw new Error('Web Crypto ML-KEM encapsulateBits is unavailable');
  }
  const caps = await detectWebCryptoPqcSupport();
  const useHybrid = opts.preferHybrid !== false && Boolean(bundle.hybridKem) && caps.x25519;
  const alg: PqcEnvelopeAlgorithm = useHybrid && bundle.hybridKem ? bundle.hybridKem.alg : bundle.kem.alg;

  const kemDer = base64UrlToBytes(bundle.kem.publicKey);
  const kemPubKey = await subtle.importKey('spki', kemDer, { name: bundle.kem.alg }, false, ['encapsulateBits']);
  const enc = await subtle.encapsulateBits({ name: bundle.kem.alg }, kemPubKey);
  const kemShared = new Uint8Array(enc.sharedKey);
  const kemCiphertext = bytesToBase64Url(enc.ciphertext);

  let ikm: Uint8Array<ArrayBuffer>;
  let x25519PublicKey: string | undefined;

  if (useHybrid && bundle.hybridKem) {
    const serverXDer = base64UrlToBytes(bundle.hybridKem.x25519PublicKey);
    const serverXPub = await subtle.importKey('spki', serverXDer, { name: 'X25519' }, false, []);
    const clientXPair = (await subtle.generateKey({ name: 'X25519' }, true, ['deriveBits'])) as CryptoKeyPair;
    const xSharedBuf = await subtle.deriveBits({ name: 'X25519', public: serverXPub }, clientXPair.privateKey, 256);
    const xShared = new Uint8Array(xSharedBuf);
    const clientXSpki = await subtle.exportKey('spki', clientXPair.publicKey);
    x25519PublicKey = bytesToBase64Url(clientXSpki);

    ikm = new Uint8Array(new ArrayBuffer(kemShared.length + xShared.length));
    ikm.set(kemShared, 0);
    ikm.set(xShared, kemShared.length);
  } else {
    ikm = new Uint8Array(new ArrayBuffer(kemShared.length));
    ikm.set(kemShared);
  }

  const saltBytes = randomBytes(32);
  const ivBytes = randomBytes(12);
  const { reqKey, respKey } = await deriveSessionKeys(ikm, saltBytes, alg);

  const aad = encodeUtf8(`malfuture-pqc-v1:req:${alg}:${bundle.keyId}`);
  const plaintextBytes = encodeUtf8(JSON.stringify(payload));
  const encryptedBuf = await subtle.encrypt(
    { name: 'AES-GCM', iv: ivBytes, additionalData: aad, tagLength: 128 },
    reqKey,
    plaintextBytes
  );
  const encryptedBytes = new Uint8Array(encryptedBuf);
  const ctBytes = encryptedBytes.subarray(0, encryptedBytes.length - 16);
  const tagBytes = encryptedBytes.subarray(encryptedBytes.length - 16);

  const envelope: PqcRequestEnvelope = {
    v: 1,
    alg,
    keyId: bundle.keyId,
    kemCiphertext,
    ...(x25519PublicKey ? { x25519PublicKey } : {}),
    salt: bytesToBase64Url(saltBytes),
    iv: bytesToBase64Url(ivBytes),
    ciphertext: bytesToBase64Url(ctBytes),
    tag: bytesToBase64Url(tagBytes),
  };

  return {
    envelope,
    session: {
      alg,
      keyId: bundle.keyId,
      respKey,
    },
  };
}

export async function openResponseEnvelope<T = Record<string, unknown>>(
  bundle: PqcPublicKeyBundle,
  session: PqcEnvelopeSession,
  responseEnvelope: PqcResponseEnvelope
): Promise<T> {
  if (!responseEnvelope || responseEnvelope.v !== 1) {
    throw new Error('Invalid PQC response envelope');
  }
  if (responseEnvelope.keyId !== session.keyId || responseEnvelope.alg !== session.alg) {
    throw new Error('PQC response envelope session mismatch');
  }

  const subtle = getSubtle();
  const dsaDer = base64UrlToBytes(bundle.dsa.publicKey);
  const dsaPub = await subtle.importKey('spki', dsaDer, { name: bundle.dsa.alg }, false, ['verify']);
  const sigMsg = encodeUtf8(
    `malfuture-pqc-v1:resp-sig:${responseEnvelope.alg}:${responseEnvelope.keyId}:${responseEnvelope.iv}:${responseEnvelope.ciphertext}:${responseEnvelope.tag}`
  );
  const sigBytes = base64UrlToBytes(responseEnvelope.signature);
  const validSig = await subtle.verify({ name: bundle.dsa.alg }, dsaPub, sigBytes, sigMsg);
  if (!validSig) {
    throw new Error('Invalid PQC response ML-DSA signature');
  }

  const ivBytes = base64UrlToBytes(responseEnvelope.iv);
  const ctBytes = base64UrlToBytes(responseEnvelope.ciphertext);
  const tagBytes = base64UrlToBytes(responseEnvelope.tag);
  const combined = new Uint8Array(new ArrayBuffer(ctBytes.length + tagBytes.length));
  combined.set(ctBytes, 0);
  combined.set(tagBytes, ctBytes.length);

  const aad = encodeUtf8(`malfuture-pqc-v1:resp:${session.alg}:${session.keyId}`);
  const ptBuf = await subtle.decrypt(
    { name: 'AES-GCM', iv: ivBytes, additionalData: aad, tagLength: 128 },
    session.respKey,
    combined
  );
  return JSON.parse(textDecoder.decode(ptBuf)) as T;
}

export async function generateHostPqcIdentity(alg: PqcDsaAlgorithm = 'ML-DSA-65'): Promise<PqcHostIdentity> {
  const subtle = getSubtle();
  const kp = (await subtle.generateKey({ name: alg }, false, ['sign', 'verify'])) as CryptoKeyPair;
  const spki = await subtle.exportKey('spki', kp.publicKey);
  return {
    alg,
    publicKey: bytesToBase64Url(spki),
    privateKey: kp.privateKey,
  };
}

export async function signHostAction(
  identity: PqcHostIdentity,
  action: string,
  roomCode: string,
  timestamp = Date.now(),
  nonce = bytesToBase64Url(randomBytes(16))
): Promise<PqcHostAuth> {
  const subtle = getSubtle();
  const msg = encodeUtf8(`malfuture-host-auth-v1:${action}:${roomCode}:${timestamp}:${nonce}`);
  const sigBuf = await subtle.sign({ name: identity.alg }, identity.privateKey, msg);
  return {
    alg: identity.alg,
    timestamp,
    nonce,
    signature: bytesToBase64Url(sigBuf),
  };
}

export async function generateHostKemKeyPair(alg: PqcKemAlgorithm = 'ML-KEM-768'): Promise<PqcHostKemKeyPair> {
  const subtle = getSubtle();
  const kp = (await subtle.generateKey({ name: alg }, false, ['encapsulateBits', 'decapsulateBits'])) as CryptoKeyPair;
  const spki = await subtle.exportKey('spki', kp.publicKey);
  return {
    alg,
    publicKey: bytesToBase64Url(spki),
    privateKey: kp.privateKey,
  };
}

export async function encapsulateForPeer(
  peerKemPublicKeyB64: string,
  alg: PqcKemAlgorithm = 'ML-KEM-768'
): Promise<{ ciphertext: string; sharedKey: Uint8Array<ArrayBuffer> }> {
  const subtle = getSubtle();
  if (typeof subtle.encapsulateBits !== 'function') {
    throw new Error('Web Crypto ML-KEM encapsulateBits is unavailable');
  }
  const der = base64UrlToBytes(peerKemPublicKeyB64);
  const pubKey = await subtle.importKey('spki', der, { name: alg }, false, ['encapsulateBits']);
  const res = await subtle.encapsulateBits({ name: alg }, pubKey);
  return {
    ciphertext: bytesToBase64Url(res.ciphertext),
    sharedKey: new Uint8Array(res.sharedKey),
  };
}

export async function decapsulateFromPeer(
  privateKey: CryptoKey,
  ciphertextB64: string,
  alg: PqcKemAlgorithm = 'ML-KEM-768'
): Promise<Uint8Array<ArrayBuffer>> {
  const subtle = getSubtle();
  if (typeof subtle.decapsulateBits !== 'function') {
    throw new Error('Web Crypto ML-KEM decapsulateBits is unavailable');
  }
  const ctBytes = base64UrlToBytes(ciphertextB64);
  const shared = await subtle.decapsulateBits({ name: alg }, privateKey, ctBytes);
  return new Uint8Array(shared);
}
