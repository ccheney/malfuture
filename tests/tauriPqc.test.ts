import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import {
  exportPublicBundle,
  loadOrCreateServerKeyring,
  openPqcRequestEnvelope,
  sealPqcResponseEnvelope,
  verifyHostPqcAuth,
} from '../api/_pqc.js';
import {
  decapsulateFromPeer,
  detectWebCryptoPqcSupport,
  encapsulateForPeer,
  generateHostKemKeyPair,
  generateHostPqcIdentity,
  openResponseEnvelope,
  resetPqcCapabilitiesCacheForTests,
  sealRequestEnvelope,
  signHostAction,
  verifyServerKeyBundle,
} from '../src/net/pqc.js';
import { P2PRoom } from '../src/net/p2p.js';
import { signalAuthAction } from '../src/net/pqcShared.js';
import { BootSplashController } from '../src/ui/bootSplash.js';

function withMockedRuntime(
  opts: { subtle?: unknown; invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> },
  fn: () => Promise<void>
): Promise<void> {
  const g = globalThis as Record<string, unknown>;
  const origCrypto = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  const origTauri = g.__TAURI_INTERNALS__;
  resetPqcCapabilitiesCacheForTests();
  if ('subtle' in opts) {
    Object.defineProperty(globalThis, 'crypto', {
      value: {
        subtle: opts.subtle,
        getRandomValues: (arr: Uint8Array) => {
          for (let i = 0; i < arr.length; i++) arr[i] = (i * 37 + 13) & 0xff;
          return arr;
        },
      },
      configurable: true,
      writable: true,
    });
  }
  if (opts.invoke) {
    g.__TAURI_INTERNALS__ = { invoke: opts.invoke };
  } else {
    delete g.__TAURI_INTERNALS__;
  }
  return fn().finally(() => {
    resetPqcCapabilitiesCacheForTests();
    if (origCrypto) {
      Object.defineProperty(globalThis, 'crypto', origCrypto);
    }
    if (origTauri === undefined) {
      delete g.__TAURI_INTERNALS__;
    } else {
      g.__TAURI_INTERNALS__ = origTauri;
    }
  });
}

async function verifyRoomSigning() {
  let registration: Record<string, unknown> | undefined;
  const room = new P2PRoom({
    enableSignal: false,
    enableTrackers: false,
    enableBroadcastChannel: false,
    signalFetch: async (_, opts) => {
      registration = JSON.parse(String(opts?.body));
      return Response.json({ ok: true });
    },
  });
  try {
    const info = await room.hostRoom('Host', { roomCode: 'MALF-ABCD' });
    assert.ok(info);
    const { roomCode, peerId } = info;
    await room._signalPost({ action: 'host', roomCode, peerId, hostSecret: 'a'.repeat(32), maxPeers: 5 });
    assert.ok(registration);
    const key = registration.hostPqcPublicKey;
    assert.ok(typeof key === 'string' && key);
    const verify = (auth: unknown, action: string) =>
      verifyHostPqcAuth({
        auth,
        action,
        roomCode,
        expectedPublicKey: key,
        expectedAlg: 'ML-DSA-65',
        consumeNonce: async () => true,
      });
    await verify(registration.pqcAuth, signalAuthAction(registration));
    const proof = room.seatProof(5);
    assert.ok(proof);
    const [timestamp, nonce, signature] = proof.split('.');
    const claim = { alg: 'ML-DSA-65', timestamp: Number(timestamp), nonce, signature };
    await verify(claim, 'seat-v1:5');
    await assert.rejects(verify(claim, 'seat-v1:4'), /invalid host PQC signature/);
  } finally {
    room.close();
  }
}

test('WebCrypto can sign room handshakes and private seat proofs without a KEM provider', async () => {
  const subtle = globalThis.crypto.subtle;
  const signingOnly = {
    generateKey: subtle.generateKey.bind(subtle),
    exportKey: subtle.exportKey.bind(subtle),
    digest: subtle.digest.bind(subtle),
    sign: subtle.sign.bind(subtle),
  };
  await withMockedRuntime({ subtle: signingOnly }, async () => {
    const caps = await detectWebCryptoPqcSupport();
    assert.equal(caps.supported, false);
    assert.equal(caps.mlDsa65, true);
    await verifyRoomSigning();
  });
});

test('PQC falls back cleanly to unsupported in non-PQC browsers (Safari/Firefox) without Tauri', async () => {
  await withMockedRuntime({ subtle: {} }, async () => {
    const caps = await detectWebCryptoPqcSupport();
    assert.deepEqual(caps, {
      supported: false,
      mlKem768: false,
      mlDsa65: false,
      x25519: false,
      hybridKem: false,
    });
  });
});

test('PQC delegates transparently to Tauri Rust FIPS 203/204 IPC when WebView lacks WebCrypto PQC', async () => {
  const keyring = loadOrCreateServerKeyring();
  const bundle = exportPublicBundle(keyring);
  const calls: string[] = [];

  // Mock Tauri IPC backed by Node 24 real FIPS 203/204 crypto to verify exact IPC contract
  const cryptoMod = await import('node:crypto');
  const sessions = new Map<string, Buffer>();
  const dsaKeys = new Map<string, import('node:crypto').KeyObject>();
  const kemKeys = new Map<string, import('node:crypto').KeyObject>();

  await withMockedRuntime(
    {
      subtle: { digest: globalThis.crypto.subtle.digest.bind(globalThis.crypto.subtle) },
      invoke: async (cmd: string, rawArgs?: Record<string, unknown>) => {
        calls.push(cmd);
        if (cmd === 'pqc_capabilities') {
          return { supported: true, mlKem768: true, mlDsa65: true, x25519: true, hybridKem: true };
        }
        if (cmd === 'pqc_dsa_verify') {
          const a = rawArgs?.args as { alg: string; publicKey: string; messageText: string; signature: string };
          const pub = cryptoMod.createPublicKey({
            key: Buffer.from(a.publicKey, 'base64url'),
            format: 'der',
            type: 'spki',
          });
          return cryptoMod.verify(null, Buffer.from(a.messageText, 'utf8'), pub, Buffer.from(a.signature, 'base64url'));
        }
        if (cmd === 'pqc_seal_request') {
          const a = rawArgs?.args as { payloadJson: string };
          const { sealPqcRequestEnvelope } = await import('../api/_pqc.js');
          const { envelope, session } = sealPqcRequestEnvelope(bundle, JSON.parse(a.payloadJson));
          sessions.set('sess-1', session.respKey);
          return { envelope, alg: session.alg, keyId: session.keyId, sessionId: 'sess-1' };
        }
        if (cmd === 'pqc_open_response') {
          const a = rawArgs?.args as {
            sessionId: string;
            responseEnvelope: Parameters<typeof openResponseEnvelope>[2];
          };
          const respKey = sessions.get(a.sessionId)!;
          const { openPqcResponseEnvelope } = await import('../api/_pqc.js');
          const opened = openPqcResponseEnvelope(
            bundle,
            { alg: a.responseEnvelope.alg, keyId: a.responseEnvelope.keyId, reqKey: Buffer.alloc(32), respKey },
            a.responseEnvelope
          );
          return JSON.stringify(opened);
        }
        if (cmd === 'pqc_generate_dsa_keypair') {
          const kp = cryptoMod.generateKeyPairSync('ml-dsa-65');
          dsaKeys.set('dsa-1', kp.privateKey);
          return {
            alg: 'ML-DSA-65',
            publicKey: (kp.publicKey.export({ type: 'spki', format: 'der' }) as Buffer).toString('base64url'),
            keyHandle: 'dsa-1',
          };
        }
        if (cmd === 'pqc_dsa_sign') {
          const a = rawArgs?.args as { keyHandle: string; messageText: string };
          const sig = cryptoMod.sign(null, Buffer.from(a.messageText, 'utf8'), dsaKeys.get(a.keyHandle)!);
          return sig.toString('base64url');
        }
        if (cmd === 'pqc_generate_kem_keypair') {
          const kp = cryptoMod.generateKeyPairSync('ml-kem-768');
          kemKeys.set('kem-1', kp.privateKey);
          return {
            alg: 'ML-KEM-768',
            publicKey: (kp.publicKey.export({ type: 'spki', format: 'der' }) as Buffer).toString('base64url'),
            keyHandle: 'kem-1',
          };
        }
        if (cmd === 'pqc_kem_encapsulate') {
          const a = rawArgs?.args as { peerPublicKey: string };
          const pub = cryptoMod.createPublicKey({
            key: Buffer.from(a.peerPublicKey, 'base64url'),
            format: 'der',
            type: 'spki',
          });
          const enc = cryptoMod.encapsulate(pub);
          return {
            ciphertext: enc.ciphertext.toString('base64url'),
            sharedKey: enc.sharedKey.toString('base64url'),
          };
        }
        if (cmd === 'pqc_kem_decapsulate') {
          const a = rawArgs?.args as { keyHandle: string; ciphertext: string };
          const shared = cryptoMod.decapsulate(kemKeys.get(a.keyHandle)!, Buffer.from(a.ciphertext, 'base64url'));
          return shared.toString('base64url');
        }
        throw new Error(`Unexpected invoke: ${cmd}`);
      },
    },
    async () => {
      const caps = await detectWebCryptoPqcSupport();
      assert.equal(caps.supported, true);
      assert.equal(caps.hybridKem, true);

      assert.equal(await verifyServerKeyBundle(bundle), true);

      const { envelope, session } = await sealRequestEnvelope(bundle, { action: 'create', room: 'ALPHA' });
      assert.equal(session.nativeSessionId, 'sess-1');
      const serverOpened = openPqcRequestEnvelope(keyring, envelope);
      assert.equal(serverOpened.payload.room, 'ALPHA');

      const respEnv = sealPqcResponseEnvelope(keyring, serverOpened.session, { ok: true, code: 'XY1234' });
      const clientOpened = await openResponseEnvelope<{ ok: boolean; code: string }>(bundle, session, respEnv);
      assert.equal(clientOpened.code, 'XY1234');

      const hostId = await generateHostPqcIdentity('ML-DSA-65');
      const hostAuth = await signHostAction(hostId, 'register', 'XY1234');
      await verifyHostPqcAuth({
        auth: hostAuth,
        action: 'register',
        roomCode: 'XY1234',
        expectedPublicKey: hostId.publicKey,
        expectedAlg: 'ML-DSA-65',
        consumeNonce: async () => true,
      });

      await verifyRoomSigning();
      const kemKp = await generateHostKemKeyPair('ML-KEM-768');
      const enc = await encapsulateForPeer(kemKp.publicKey, 'ML-KEM-768');
      const dec = await decapsulateFromPeer(kemKp.privateKey, enc.ciphertext, 'ML-KEM-768');
      assert.deepEqual(Buffer.from(enc.sharedKey), Buffer.from(dec));

      assert.ok(calls.includes('pqc_capabilities'));
      assert.ok(calls.includes('pqc_dsa_verify'));
      assert.ok(calls.includes('pqc_seal_request'));
      assert.ok(calls.includes('pqc_open_response'));
      assert.ok(calls.includes('pqc_generate_dsa_keypair'));
      assert.ok(calls.includes('pqc_dsa_sign'));
      assert.ok(calls.includes('pqc_generate_kem_keypair'));
      assert.ok(calls.includes('pqc_kem_encapsulate'));
      assert.ok(calls.includes('pqc_kem_decapsulate'));
    }
  );
});

test('BootSplashController hides #boot-pqc-info in unsupported browsers and reveals it when Tauri PQC is active', async () => {
  const g = globalThis as Record<string, unknown>;
  const origDocument = g.document;

  const makeMockDoc = () => {
    const pqcEl = { hidden: false };
    const versionEl = { textContent: 'v1.1.1' };
    return {
      pqcEl,
      versionEl,
      doc: {
        getElementById(id: string) {
          if (id === 'boot-pqc-info') return pqcEl;
          if (id === 'boot-version') return versionEl;
          return null;
        },
      },
    };
  };

  try {
    // 1. Unsupported browser (Safari/Firefox) -> stays hidden
    const m1 = makeMockDoc();
    g.document = m1.doc;
    await withMockedRuntime({ subtle: {} }, async () => {
      new BootSplashController();
      assert.equal(m1.pqcEl.hidden, true, 'hidden immediately before capability check resolves');
      await new Promise((r) => setTimeout(r, 15));
      assert.equal(m1.pqcEl.hidden, true, 'remains hidden when browser lacks WebCrypto PQC');
    });

    // 2. Tauri desktop runtime -> revealed once pqc_capabilities returns supported: true
    const m2 = makeMockDoc();
    g.document = m2.doc;
    await withMockedRuntime(
      {
        subtle: {},
        invoke: async (cmd: string) => {
          if (cmd === 'pqc_capabilities') {
            return { supported: true, mlKem768: true, mlDsa65: true, x25519: true, hybridKem: true };
          }
          return null;
        },
      },
      async () => {
        new BootSplashController();
        await new Promise((r) => setTimeout(r, 15));
        assert.equal(m2.pqcEl.hidden, false, 'revealed when Tauri native Rust PQC is active');
      }
    );
  } finally {
    if (origDocument === undefined) {
      delete g.document;
    } else {
      g.document = origDocument;
    }
  }
});
