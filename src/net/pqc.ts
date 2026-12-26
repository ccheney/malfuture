/**
 * Zero-dependency browser WebCrypto Post-Quantum Cryptography module (`src/net/pqc.ts`).
 *
 * Implements FIPS 203 (ML-KEM-768 / hybrid X25519-ML-KEM-768), FIPS 204 (ML-DSA-65),
 * HKDF-SHA-256 key derivation, and AES-256-GCM authenticated encryption using native
 * `globalThis.crypto.subtle` with zero npm dependencies.
 */

import { t } from '../i18n/format.js';
import { invokeTauriCommand, isTauriRuntime } from './tauriRuntime.js';
import {
  MAX_SIGNED_RESPONSE_SKEW_MS,
  buildCanonicalBundleSigningPayload,
  buildSignedResponseMessageText,
  isSignedResponseMetadataValid,
} from './pqcShared.js';
import type {
  PqcAeadAlgorithm,
  PqcDsaAlgorithm,
  PqcEnvelopeAlgorithm,
  PqcHostAuth,
  PqcHybridKemAlgorithm,
  PqcKemAlgorithm,
  PqcPublicKeyBundle,
  PqcRequestEnvelope,
  PqcResponseEnvelope,
  PqcResponseSignature,
  PqcUnsupportedCapabilities,
} from './pqcShared.js';

export { MAX_SIGNED_RESPONSE_SKEW_MS };
export type {
  PqcAeadAlgorithm,
  PqcDsaAlgorithm,
  PqcEnvelopeAlgorithm,
  PqcHostAuth,
  PqcHybridKemAlgorithm,
  PqcKemAlgorithm,
  PqcPublicKeyBundle,
  PqcRequestEnvelope,
  PqcResponseEnvelope,
  PqcResponseSignature,
  PqcUnsupportedCapabilities,
};

export interface PqcRuntimeCapabilities {
  supported: boolean;
  mlKem768: boolean;
  mlDsa65: boolean;
  x25519: boolean;
  hybridKem: boolean;
}

export interface PqcNativePrivateKeyRef {
  readonly nativeHandle: string;
  readonly alg: string;
}

export type PqcPrivateKey = CryptoKey | PqcNativePrivateKeyRef;

export interface PqcHostIdentity {
  alg: PqcDsaAlgorithm;
  publicKey: string;
  privateKey: PqcPrivateKey;
}

export interface PqcHostKemKeyPair {
  alg: PqcKemAlgorithm;
  publicKey: string;
  privateKey: PqcPrivateKey;
}

export interface PqcEnvelopeSession {
  alg: PqcEnvelopeAlgorithm;
  keyId: string;
  respKey?: CryptoKey;
  nativeSessionId?: string;
}

function isNativeKeyRef(key: PqcPrivateKey): key is PqcNativePrivateKeyRef {
  return typeof key === 'object' && key !== null && 'nativeHandle' in key && typeof key.nativeHandle === 'string';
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
    throw new Error(
      t(
        'uiFront.net.pqc.httpsRequired',
        undefined,
        'Secure connections are unavailable in this browser (open the game over HTTPS)'
      )
    );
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
    throw new Error(t('uiFront.net.pqc.randomUnavailable', undefined, 'Web Crypto getRandomValues is unavailable'));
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
    throw new Error(t('uiFront.net.pqc.badBase64', undefined, 'Expected non-empty base64url string'));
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
let activePqcBackend: 'webcrypto' | 'tauri' | 'none' = 'none';

export function resetPqcCapabilitiesCacheForTests(): void {
  cachedCapabilitiesPromise = null;
  activePqcBackend = 'none';
}

export function detectWebCryptoPqcSupport(): Promise<PqcRuntimeCapabilities> {
  if (cachedCapabilitiesPromise) return cachedCapabilitiesPromise;
  cachedCapabilitiesPromise = (async () => {
    try {
      const subtle = globalThis.crypto?.subtle as unknown as PqcSubtleCrypto | undefined;
      // Signaling and seat recovery only require ML-DSA. Matchmaking
      // envelopes additionally require KEM, which can ship independently.
      let mlDsa65 = false;
      if (typeof subtle?.generateKey === 'function') {
        try {
          const kp = (await subtle.generateKey({ name: 'ML-DSA-65' }, false, ['sign', 'verify'])) as CryptoKeyPair;
          mlDsa65 = Boolean(kp?.publicKey && kp?.privateKey);
        } catch {
          // An unsupported browser can still delegate to the native provider.
        }
      }
      if (subtle && typeof subtle.encapsulateBits === 'function' && typeof subtle.decapsulateBits === 'function') {
        let mlKem768 = false;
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
          const kp = (await subtle.generateKey({ name: 'X25519' }, false, ['deriveBits'])) as CryptoKeyPair;
          x25519 = Boolean(kp?.publicKey && kp?.privateKey);
        } catch {
          x25519 = false;
        }

        if (mlKem768 && mlDsa65) {
          activePqcBackend = 'webcrypto';
          return {
            supported: true,
            mlKem768,
            mlDsa65,
            x25519,
            hybridKem: x25519,
          };
        }
      }

      if (isTauriRuntime()) {
        try {
          const nativeCaps = await invokeTauriCommand<PqcRuntimeCapabilities>('pqc_capabilities');
          if (nativeCaps?.supported) {
            activePqcBackend = 'tauri';
            return {
              supported: true,
              mlKem768: Boolean(nativeCaps.mlKem768),
              mlDsa65: Boolean(nativeCaps.mlDsa65),
              x25519: Boolean(nativeCaps.x25519),
              hybridKem: Boolean(nativeCaps.hybridKem),
            };
          }
        } catch {
          // Fall through to unsupported
        }
      }

      activePqcBackend = mlDsa65 ? 'webcrypto' : 'none';
      return { supported: false, mlKem768: false, mlDsa65, x25519: false, hybridKem: false };
    } catch {
      activePqcBackend = 'none';
      return { supported: false, mlKem768: false, mlDsa65: false, x25519: false, hybridKem: false };
    }
  })();
  return cachedCapabilitiesPromise;
}

async function shouldUseTauriPqc(): Promise<boolean> {
  await detectWebCryptoPqcSupport();
  return activePqcBackend === 'tauri';
}

async function verifyDsaSignature(
  dsa: { alg: PqcDsaAlgorithm; publicKey: string },
  messageText: string,
  signatureB64: string
): Promise<boolean> {
  if (await shouldUseTauriPqc()) {
    return await invokeTauriCommand<boolean>('pqc_dsa_verify', {
      args: {
        alg: dsa.alg,
        publicKey: dsa.publicKey,
        messageText,
        signature: signatureB64,
      },
    });
  }
  const subtle = getSubtle();
  const dsaDer = base64UrlToBytes(dsa.publicKey);
  const pubKey = await subtle.importKey('spki', dsaDer, { name: dsa.alg }, false, ['verify']);
  const msgBytes = encodeUtf8(messageText);
  const sigBytes = base64UrlToBytes(signatureB64);
  return await subtle.verify({ name: dsa.alg }, pubKey, sigBytes, msgBytes);
}

export async function verifyServerKeyBundle(bundle: PqcPublicKeyBundle): Promise<boolean> {
  try {
    if (!bundle || bundle.v !== 1 || !bundle.supported || !bundle.dsa?.publicKey || !bundle.signature) {
      return false;
    }
    const { signature, ...rest } = bundle;
    return await verifyDsaSignature(bundle.dsa, buildCanonicalBundleSigningPayload(rest), signature);
  } catch {
    return false;
  }
}

export async function verifySignedResponsePayload(
  bundle: PqcPublicKeyBundle,
  payload: Record<string, unknown>,
  sig: PqcResponseSignature,
  nowMs = Date.now()
): Promise<boolean> {
  try {
    if (!isSignedResponseMetadataValid(bundle, sig, nowMs)) {
      return false;
    }
    return await verifyDsaSignature(
      bundle.dsa,
      buildSignedResponseMessageText(sig.keyId, sig.timestamp, payload),
      sig.signature
    );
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
  if (await shouldUseTauriPqc()) {
    const res = await invokeTauriCommand<{
      envelope: PqcRequestEnvelope;
      alg: PqcEnvelopeAlgorithm;
      keyId: string;
      sessionId: string;
    }>('pqc_seal_request', {
      args: {
        keyId: bundle.keyId,
        kemAlg: bundle.kem.alg,
        kemPublicKey: bundle.kem.publicKey,
        hybridAlg: bundle.hybridKem?.alg ?? null,
        x25519PublicKey: bundle.hybridKem?.x25519PublicKey ?? null,
        payloadJson: JSON.stringify(payload),
        preferHybrid: opts.preferHybrid !== false,
      },
    });
    return {
      envelope: res.envelope,
      session: {
        alg: res.alg,
        keyId: res.keyId,
        nativeSessionId: res.sessionId,
      },
    };
  }
  const subtle = getSubtle();
  if (typeof subtle.encapsulateBits !== 'function') {
    throw new Error(
      t('uiFront.net.pqc.encapsulateUnavailable', undefined, 'Web Crypto ML-KEM encapsulateBits is unavailable')
    );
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
    throw new Error(t('uiFront.net.pqc.invalidEnvelope', undefined, 'Invalid PQC response envelope'));
  }
  if (responseEnvelope.keyId !== session.keyId || responseEnvelope.alg !== session.alg) {
    throw new Error(t('uiFront.net.pqc.sessionMismatch', undefined, 'PQC response envelope session mismatch'));
  }

  if (session.nativeSessionId) {
    const plaintext = await invokeTauriCommand<string>('pqc_open_response', {
      args: {
        dsaAlg: bundle.dsa.alg,
        dsaPublicKey: bundle.dsa.publicKey,
        sessionId: session.nativeSessionId,
        responseEnvelope,
      },
    });
    return JSON.parse(plaintext) as T;
  }

  if (!session.respKey) {
    throw new Error(t('uiFront.net.pqc.sessionMismatch', undefined, 'PQC response envelope session mismatch'));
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
    throw new Error(t('uiFront.net.pqc.invalidSignature', undefined, 'Invalid PQC response ML-DSA signature'));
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

async function generatePqcKeyPair<TAlg extends PqcDsaAlgorithm | PqcKemAlgorithm>(
  tauriCmd: 'pqc_generate_dsa_keypair' | 'pqc_generate_kem_keypair',
  alg: TAlg,
  usages: readonly string[]
): Promise<{ alg: TAlg; publicKey: string; privateKey: PqcPrivateKey }> {
  if (await shouldUseTauriPqc()) {
    const kp = await invokeTauriCommand<{ alg: TAlg; publicKey: string; keyHandle: string }>(tauriCmd, { alg });
    return {
      alg: kp.alg,
      publicKey: kp.publicKey,
      privateKey: { nativeHandle: kp.keyHandle, alg: kp.alg },
    };
  }
  const subtle = getSubtle();
  const kp = (await subtle.generateKey({ name: alg }, false, usages)) as CryptoKeyPair;
  const spki = await subtle.exportKey('spki', kp.publicKey);
  return {
    alg,
    publicKey: bytesToBase64Url(spki),
    privateKey: kp.privateKey,
  };
}

export async function generateHostPqcIdentity(alg: PqcDsaAlgorithm = 'ML-DSA-65'): Promise<PqcHostIdentity> {
  return await generatePqcKeyPair('pqc_generate_dsa_keypair', alg, ['sign', 'verify']);
}

export async function signHostAction(
  identity: PqcHostIdentity,
  action: string,
  roomCode: string,
  timestamp = Date.now(),
  nonce = bytesToBase64Url(randomBytes(16))
): Promise<PqcHostAuth> {
  const msgText = `malfuture-host-auth-v1:${action}:${roomCode}:${timestamp}:${nonce}`;
  if (isNativeKeyRef(identity.privateKey)) {
    const signature = await invokeTauriCommand<string>('pqc_dsa_sign', {
      args: {
        alg: identity.alg,
        keyHandle: identity.privateKey.nativeHandle,
        messageText: msgText,
      },
    });
    return {
      alg: identity.alg,
      timestamp,
      nonce,
      signature,
    };
  }
  const subtle = getSubtle();
  const msg = encodeUtf8(msgText);
  const sigBuf = await subtle.sign({ name: identity.alg }, identity.privateKey, msg);
  return {
    alg: identity.alg,
    timestamp,
    nonce,
    signature: bytesToBase64Url(sigBuf),
  };
}

export async function generateHostKemKeyPair(alg: PqcKemAlgorithm = 'ML-KEM-768'): Promise<PqcHostKemKeyPair> {
  return await generatePqcKeyPair('pqc_generate_kem_keypair', alg, ['encapsulateBits', 'decapsulateBits']);
}

export async function encapsulateForPeer(
  peerKemPublicKeyB64: string,
  alg: PqcKemAlgorithm = 'ML-KEM-768'
): Promise<{ ciphertext: string; sharedKey: Uint8Array<ArrayBuffer> }> {
  if (await shouldUseTauriPqc()) {
    const res = await invokeTauriCommand<{ ciphertext: string; sharedKey: string }>('pqc_kem_encapsulate', {
      args: {
        alg,
        peerPublicKey: peerKemPublicKeyB64,
      },
    });
    return {
      ciphertext: res.ciphertext,
      sharedKey: base64UrlToBytes(res.sharedKey),
    };
  }
  const subtle = getSubtle();
  if (typeof subtle.encapsulateBits !== 'function') {
    throw new Error(
      t('uiFront.net.pqc.encapsulateUnavailable', undefined, 'Web Crypto ML-KEM encapsulateBits is unavailable')
    );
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
  privateKey: PqcPrivateKey,
  ciphertextB64: string,
  alg: PqcKemAlgorithm = 'ML-KEM-768'
): Promise<Uint8Array<ArrayBuffer>> {
  if (isNativeKeyRef(privateKey)) {
    const sharedB64 = await invokeTauriCommand<string>('pqc_kem_decapsulate', {
      args: {
        alg,
        keyHandle: privateKey.nativeHandle,
        ciphertext: ciphertextB64,
      },
    });
    return base64UrlToBytes(sharedB64);
  }
  const subtle = getSubtle();
  if (typeof subtle.decapsulateBits !== 'function') {
    throw new Error(
      t('uiFront.net.pqc.decapsulateUnavailable', undefined, 'Web Crypto ML-KEM decapsulateBits is unavailable')
    );
  }
  const ctBytes = base64UrlToBytes(ciphertextB64);
  const shared = await subtle.decapsulateBits({ name: alg }, privateKey, ctBytes);
  return new Uint8Array(shared);
}
