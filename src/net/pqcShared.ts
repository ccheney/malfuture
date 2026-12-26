export type PqcKemAlgorithm = 'ML-KEM-512' | 'ML-KEM-768' | 'ML-KEM-1024';
export type PqcHybridKemAlgorithm = 'X25519-ML-KEM-768' | 'X25519-ML-KEM-1024';
export type PqcEnvelopeAlgorithm = PqcKemAlgorithm | PqcHybridKemAlgorithm;
export type PqcDsaAlgorithm = 'ML-DSA-44' | 'ML-DSA-65' | 'ML-DSA-87';
export type PqcAeadAlgorithm = 'AES-256-GCM';

export const MAX_SIGNED_RESPONSE_SKEW_MS = 120_000;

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

export function buildSignedResponseMessageText(
  keyId: string,
  timestamp: number,
  payload: Record<string, unknown>
): string {
  return `malfuture-pqc-v1:signed-resp:${keyId}:${timestamp}:${JSON.stringify(payload)}`;
}

export function isSignedResponseMetadataValid(
  bundle: PqcPublicKeyBundle,
  sig: PqcResponseSignature,
  nowMs = Date.now()
): boolean {
  return Boolean(
    sig &&
    sig.v === 1 &&
    sig.keyId === bundle.keyId &&
    sig.alg === bundle.dsa.alg &&
    Number.isFinite(sig.timestamp) &&
    Math.abs(nowMs - sig.timestamp) <= MAX_SIGNED_RESPONSE_SKEW_MS
  );
}

/** Bind the host signature to all signaling inputs, including the DTLS fingerprint in the SDP. */
export function signalAuthAction(body: Record<string, unknown>): string {
  return (
    'signal-v1:' +
    JSON.stringify([
      body.action,
      body.hostSecret,
      body.peerId,
      body.maxPeers,
      body.toPeerId,
      body.offerId,
      body.answer,
      body.ackOffers,
      body.hiddenSec,
    ])
  );
}
