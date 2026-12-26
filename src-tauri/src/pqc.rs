//! Native Rust Post-Quantum Cryptography module for MALFUTURE Desktop (`src-tauri/src/pqc.rs`).
//!
//! Provides FIPS 203 (ML-KEM-512/768/1024 + hybrid X25519-ML-KEM-768/1024),
//! FIPS 204 (ML-DSA-44/65/87), HKDF-SHA-256 key derivation, and AES-256-GCM
//! authenticated encryption wire-compatible with `api/_pqc.ts` (Node 24 / OpenSSL 3.5)
//! and `src/net/pqc.ts` (WebCrypto) across macOS (WKWebView), Windows (WebView2),
//! and Linux (WebKitGTK).
//!
//! Secret keys (ML-DSA signing keys, ML-KEM decapsulation keys, and AES-256-GCM
//! response session keys) remain exclusively inside Rust memory behind opaque handles.

use std::collections::{HashMap, VecDeque};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;

use aes_gcm::aead::{Aead, Payload};
use aes_gcm::{Aes256Gcm, KeyInit, Nonce};
use base64::engine::general_purpose::URL_SAFE_NO_PAD as BASE64URL;
use base64::Engine as _;
use fips203::traits::{Decaps, Encaps, KeyGen, SerDes as KemSerDes};
use fips203::{ml_kem_1024, ml_kem_512, ml_kem_768};
use fips204::traits::{SerDes as DsaSerDes, Signer, Verifier};
use fips204::{ml_dsa_44, ml_dsa_65, ml_dsa_87};
use hkdf::Hkdf;
use rand_core::{OsRng, RngCore};
use serde::{Deserialize, Serialize};
use sha2::Sha256;
use x25519_dalek::{PublicKey as X25519PublicKey, StaticSecret as X25519StaticSecret};

const MAX_SESSIONS: usize = 256;
const MAX_KEY_HANDLES: usize = 64;

// RFC 9881 / RFC 9935 / RFC 8410 ASN.1 SubjectPublicKeyInfo (SPKI) fixed DER prefixes.
const SPKI_ML_KEM_512: &[u8] = &[
    0x30, 0x82, 0x03, 0x32, 0x30, 0x0b, 0x06, 0x09, 0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x04,
    0x01, 0x03, 0x82, 0x03, 0x21, 0x00,
];
const SPKI_ML_KEM_768: &[u8] = &[
    0x30, 0x82, 0x04, 0xb2, 0x30, 0x0b, 0x06, 0x09, 0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x04,
    0x02, 0x03, 0x82, 0x04, 0xa1, 0x00,
];
const SPKI_ML_KEM_1024: &[u8] = &[
    0x30, 0x82, 0x06, 0x32, 0x30, 0x0b, 0x06, 0x09, 0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x04,
    0x03, 0x03, 0x82, 0x06, 0x21, 0x00,
];
const SPKI_ML_DSA_44: &[u8] = &[
    0x30, 0x82, 0x05, 0x32, 0x30, 0x0b, 0x06, 0x09, 0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x03,
    0x11, 0x03, 0x82, 0x05, 0x21, 0x00,
];
const SPKI_ML_DSA_65: &[u8] = &[
    0x30, 0x82, 0x07, 0xb2, 0x30, 0x0b, 0x06, 0x09, 0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x03,
    0x12, 0x03, 0x82, 0x07, 0xa1, 0x00,
];
const SPKI_ML_DSA_87: &[u8] = &[
    0x30, 0x82, 0x0a, 0x32, 0x30, 0x0b, 0x06, 0x09, 0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x03,
    0x13, 0x03, 0x82, 0x0a, 0x21, 0x00,
];
const SPKI_X25519: &[u8] = &[
    0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x6e, 0x03, 0x21, 0x00,
];

struct StoredSession {
    alg: String,
    key_id: String,
    resp_key: [u8; 32],
}

enum StoredDsaKey {
    MlDsa44(ml_dsa_44::PrivateKey),
    MlDsa65(ml_dsa_65::PrivateKey),
    MlDsa87(ml_dsa_87::PrivateKey),
}

enum StoredKemKey {
    MlKem512(ml_kem_512::DecapsKey),
    MlKem768(ml_kem_768::DecapsKey),
    MlKem1024(ml_kem_1024::DecapsKey),
}

struct BoundedStore<V> {
    map: HashMap<String, V>,
    order: VecDeque<String>,
    cap: usize,
}

impl<V> BoundedStore<V> {
    fn new(cap: usize) -> Self {
        Self {
            map: HashMap::new(),
            order: VecDeque::new(),
            cap,
        }
    }

    fn insert(&mut self, key: String, value: V) {
        if self.map.len() >= self.cap {
            if let Some(oldest) = self.order.pop_front() {
                self.map.remove(&oldest);
            }
        }
        self.order.push_back(key.clone());
        self.map.insert(key, value);
    }

    fn get(&self, key: &str) -> Option<&V> {
        self.map.get(key)
    }

    fn remove(&mut self, key: &str) -> Option<V> {
        self.map.remove(key)
    }
}

pub struct PqcState {
    next_id: AtomicU64,
    sessions: Mutex<BoundedStore<StoredSession>>,
    dsa_keys: Mutex<BoundedStore<StoredDsaKey>>,
    kem_keys: Mutex<BoundedStore<StoredKemKey>>,
}

impl PqcState {
    pub fn new() -> Self {
        Self {
            next_id: AtomicU64::new(1),
            sessions: Mutex::new(BoundedStore::new(MAX_SESSIONS)),
            dsa_keys: Mutex::new(BoundedStore::new(MAX_KEY_HANDLES)),
            kem_keys: Mutex::new(BoundedStore::new(MAX_KEY_HANDLES)),
        }
    }

    fn alloc_id(&self, prefix: &str) -> String {
        let n = self.next_id.fetch_add(1, Ordering::Relaxed);
        let mut rnd = [0u8; 8];
        OsRng.fill_bytes(&mut rnd);
        format!("{prefix}-{n}-{}", BASE64URL.encode(rnd))
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PqcCapabilitiesWire {
    pub supported: bool,
    pub ml_kem_768: bool,
    pub ml_dsa_65: bool,
    pub x25519: bool,
    pub hybrid_kem: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PqcDsaVerifyArgs {
    pub alg: String,
    pub public_key: String,
    pub message_text: String,
    pub signature: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PqcSealRequestArgs {
    pub key_id: String,
    pub kem_alg: String,
    pub kem_public_key: String,
    pub hybrid_alg: Option<String>,
    pub x25519_public_key: Option<String>,
    pub payload_json: String,
    pub prefer_hybrid: Option<bool>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PqcRequestEnvelopeWire {
    pub v: u8,
    pub alg: String,
    pub key_id: String,
    pub kem_ciphertext: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub x25519_public_key: Option<String>,
    pub salt: String,
    pub iv: String,
    pub ciphertext: String,
    pub tag: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PqcSealRequestResult {
    pub envelope: PqcRequestEnvelopeWire,
    pub alg: String,
    pub key_id: String,
    pub session_id: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PqcResponseEnvelopeWire {
    pub v: u8,
    pub alg: String,
    pub key_id: String,
    pub iv: String,
    pub ciphertext: String,
    pub tag: String,
    pub sig_alg: String,
    pub signature: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PqcOpenResponseArgs {
    pub dsa_alg: String,
    pub dsa_public_key: String,
    pub session_id: String,
    pub response_envelope: PqcResponseEnvelopeWire,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PqcGeneratedKeyPairWire {
    pub alg: String,
    pub public_key: String,
    pub key_handle: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PqcDsaSignArgs {
    pub alg: String,
    pub key_handle: String,
    pub message_text: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PqcKemEncapsulateArgs {
    pub alg: String,
    pub peer_public_key: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PqcKemEncapsulateResult {
    pub ciphertext: String,
    pub shared_key: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PqcKemDecapsulateArgs {
    pub alg: String,
    pub key_handle: String,
    pub ciphertext: String,
}

fn decode_b64url(input: &str) -> Result<Vec<u8>, String> {
    if input.is_empty() {
        return Err("Expected non-empty base64url string".to_string());
    }
    BASE64URL
        .decode(input.as_bytes())
        .map_err(|e| format!("Invalid base64url encoding: {e}"))
}

fn encode_spki(prefix: &[u8], raw: &[u8]) -> String {
    let mut der = Vec::with_capacity(prefix.len() + raw.len());
    der.extend_from_slice(prefix);
    der.extend_from_slice(raw);
    BASE64URL.encode(der)
}

fn strip_spki<'a>(der: &'a [u8], prefix: &[u8], expected_raw_len: usize, label: &str) -> Result<&'a [u8], String> {
    if der.len() != prefix.len() + expected_raw_len || !der.starts_with(prefix) {
        return Err(format!(
            "Invalid {label} SPKI DER public key (got {} bytes, expected {})",
            der.len(),
            prefix.len() + expected_raw_len
        ));
    }
    Ok(&der[prefix.len()..])
}

fn derive_session_keys(ikm: &[u8], salt: &[u8], alg: &str) -> Result<([u8; 32], [u8; 32]), String> {
    let hk = Hkdf::<Sha256>::new(Some(salt), ikm);
    let mut req_key = [0u8; 32];
    let mut resp_key = [0u8; 32];
    let req_info = format!("malfuture-pqc-v1:{alg}:req");
    let resp_info = format!("malfuture-pqc-v1:{alg}:resp");
    hk.expand(req_info.as_bytes(), &mut req_key)
        .map_err(|_| "HKDF req key derivation failed".to_string())?;
    hk.expand(resp_info.as_bytes(), &mut resp_key)
        .map_err(|_| "HKDF resp key derivation failed".to_string())?;
    Ok((req_key, resp_key))
}

pub fn capabilities() -> PqcCapabilitiesWire {
    PqcCapabilitiesWire {
        supported: true,
        ml_kem_768: true,
        ml_dsa_65: true,
        x25519: true,
        hybrid_kem: true,
    }
}

pub fn verify_dsa_signature(alg: &str, public_key_b64: &str, message_text: &str, signature_b64: &str) -> Result<bool, String> {
    let der = decode_b64url(public_key_b64)?;
    let sig_bytes = decode_b64url(signature_b64)?;
    let msg = message_text.as_bytes();
    match alg {
        "ML-DSA-44" => {
            let raw = strip_spki(&der, SPKI_ML_DSA_44, ml_dsa_44::PK_LEN, "ML-DSA-44")?;
            let pk_arr: [u8; ml_dsa_44::PK_LEN] = raw.try_into().map_err(|_| "ML-DSA-44 key size mismatch")?;
            let sig_arr: [u8; ml_dsa_44::SIG_LEN] = match sig_bytes.try_into() {
                Ok(a) => a,
                Err(_) => return Ok(false),
            };
            let pk = ml_dsa_44::PublicKey::try_from_bytes(pk_arr).map_err(|e| format!("{e}"))?;
            Ok(pk.verify(msg, &sig_arr, &[]))
        }
        "ML-DSA-65" => {
            let raw = strip_spki(&der, SPKI_ML_DSA_65, ml_dsa_65::PK_LEN, "ML-DSA-65")?;
            let pk_arr: [u8; ml_dsa_65::PK_LEN] = raw.try_into().map_err(|_| "ML-DSA-65 key size mismatch")?;
            let sig_arr: [u8; ml_dsa_65::SIG_LEN] = match sig_bytes.try_into() {
                Ok(a) => a,
                Err(_) => return Ok(false),
            };
            let pk = ml_dsa_65::PublicKey::try_from_bytes(pk_arr).map_err(|e| format!("{e}"))?;
            Ok(pk.verify(msg, &sig_arr, &[]))
        }
        "ML-DSA-87" => {
            let raw = strip_spki(&der, SPKI_ML_DSA_87, ml_dsa_87::PK_LEN, "ML-DSA-87")?;
            let pk_arr: [u8; ml_dsa_87::PK_LEN] = raw.try_into().map_err(|_| "ML-DSA-87 key size mismatch")?;
            let sig_arr: [u8; ml_dsa_87::SIG_LEN] = match sig_bytes.try_into() {
                Ok(a) => a,
                Err(_) => return Ok(false),
            };
            let pk = ml_dsa_87::PublicKey::try_from_bytes(pk_arr).map_err(|e| format!("{e}"))?;
            Ok(pk.verify(msg, &sig_arr, &[]))
        }
        other => Err(format!("Unsupported ML-DSA algorithm: {other}")),
    }
}

pub fn kem_encapsulate_raw(alg: &str, peer_public_key_b64: &str) -> Result<(Vec<u8>, [u8; 32]), String> {
    let der = decode_b64url(peer_public_key_b64)?;
    match alg {
        "ML-KEM-512" => {
            let raw = strip_spki(&der, SPKI_ML_KEM_512, ml_kem_512::EK_LEN, "ML-KEM-512")?;
            let arr: [u8; ml_kem_512::EK_LEN] = raw.try_into().map_err(|_| "ML-KEM-512 key size mismatch")?;
            let ek = ml_kem_512::EncapsKey::try_from_bytes(arr).map_err(|e| format!("{e}"))?;
            let (ssk, ct) = ek.try_encaps().map_err(|e| format!("{e}"))?;
            Ok((ct.into_bytes().to_vec(), ssk.into_bytes()))
        }
        "ML-KEM-768" => {
            let raw = strip_spki(&der, SPKI_ML_KEM_768, ml_kem_768::EK_LEN, "ML-KEM-768")?;
            let arr: [u8; ml_kem_768::EK_LEN] = raw.try_into().map_err(|_| "ML-KEM-768 key size mismatch")?;
            let ek = ml_kem_768::EncapsKey::try_from_bytes(arr).map_err(|e| format!("{e}"))?;
            let (ssk, ct) = ek.try_encaps().map_err(|e| format!("{e}"))?;
            Ok((ct.into_bytes().to_vec(), ssk.into_bytes()))
        }
        "ML-KEM-1024" => {
            let raw = strip_spki(&der, SPKI_ML_KEM_1024, ml_kem_1024::EK_LEN, "ML-KEM-1024")?;
            let arr: [u8; ml_kem_1024::EK_LEN] = raw.try_into().map_err(|_| "ML-KEM-1024 key size mismatch")?;
            let ek = ml_kem_1024::EncapsKey::try_from_bytes(arr).map_err(|e| format!("{e}"))?;
            let (ssk, ct) = ek.try_encaps().map_err(|e| format!("{e}"))?;
            Ok((ct.into_bytes().to_vec(), ssk.into_bytes()))
        }
        other => Err(format!("Unsupported ML-KEM algorithm: {other}")),
    }
}

pub fn seal_request(state: &PqcState, args: PqcSealRequestArgs) -> Result<PqcSealRequestResult, String> {
    let use_hybrid = args.prefer_hybrid.unwrap_or(true)
        && args.hybrid_alg.as_deref().is_some_and(|s| !s.is_empty())
        && args.x25519_public_key.as_deref().is_some_and(|s| !s.is_empty());

    let alg = if use_hybrid {
        args.hybrid_alg.clone().unwrap_or_else(|| args.kem_alg.clone())
    } else {
        args.kem_alg.clone()
    };

    let (kem_ct_bytes, kem_shared) = kem_encapsulate_raw(&args.kem_alg, &args.kem_public_key)?;
    let kem_ciphertext = BASE64URL.encode(&kem_ct_bytes);

    let (ikm, client_x25519_b64): (Vec<u8>, Option<String>) = if use_hybrid {
        let server_x_b64 = args
            .x25519_public_key
            .as_deref()
            .ok_or_else(|| "Missing server X25519 public key".to_string())?;
        let server_x_der = decode_b64url(server_x_b64)?;
        let server_x_raw = strip_spki(&server_x_der, SPKI_X25519, 32, "X25519")?;
        let server_x_arr: [u8; 32] = server_x_raw.try_into().map_err(|_| "X25519 key size mismatch")?;
        let server_x_pub = X25519PublicKey::from(server_x_arr);

        let client_secret = X25519StaticSecret::random_from_rng(OsRng);
        let client_public = X25519PublicKey::from(&client_secret);
        let x_shared = client_secret.diffie_hellman(&server_x_pub);
        let client_x_spki = encode_spki(SPKI_X25519, client_public.as_bytes());

        let mut combined = Vec::with_capacity(64);
        combined.extend_from_slice(&kem_shared);
        combined.extend_from_slice(x_shared.as_bytes());
        (combined, Some(client_x_spki))
    } else {
        (kem_shared.to_vec(), None)
    };

    let mut salt_bytes = [0u8; 32];
    let mut iv_bytes = [0u8; 12];
    OsRng.fill_bytes(&mut salt_bytes);
    OsRng.fill_bytes(&mut iv_bytes);

    let (req_key, resp_key) = derive_session_keys(&ikm, &salt_bytes, &alg)?;
    let cipher = Aes256Gcm::new_from_slice(&req_key).map_err(|_| "Invalid AES-256-GCM key")?;
    let aad = format!("malfuture-pqc-v1:req:{alg}:{}", args.key_id);
    let encrypted = cipher
        .encrypt(
            Nonce::from_slice(&iv_bytes),
            Payload {
                msg: args.payload_json.as_bytes(),
                aad: aad.as_bytes(),
            },
        )
        .map_err(|_| "AES-256-GCM request encryption failed".to_string())?;

    if encrypted.len() < 16 {
        return Err("AES-256-GCM output unexpectedly short".to_string());
    }
    let split_at = encrypted.len() - 16;
    let ct_bytes = &encrypted[..split_at];
    let tag_bytes = &encrypted[split_at..];

    let session_id = state.alloc_id("sess");
    {
        let mut guard = state
            .sessions
            .lock()
            .map_err(|_| "PQC session lock poisoned".to_string())?;
        guard.insert(
            session_id.clone(),
            StoredSession {
                alg: alg.clone(),
                key_id: args.key_id.clone(),
                resp_key,
            },
        );
    }

    Ok(PqcSealRequestResult {
        envelope: PqcRequestEnvelopeWire {
            v: 1,
            alg: alg.clone(),
            key_id: args.key_id.clone(),
            kem_ciphertext,
            x25519_public_key: client_x25519_b64,
            salt: BASE64URL.encode(salt_bytes),
            iv: BASE64URL.encode(iv_bytes),
            ciphertext: BASE64URL.encode(ct_bytes),
            tag: BASE64URL.encode(tag_bytes),
        },
        alg,
        key_id: args.key_id,
        session_id,
    })
}

pub fn open_response(state: &PqcState, args: PqcOpenResponseArgs) -> Result<String, String> {
    let env = args.response_envelope;
    if env.v != 1 {
        return Err("Invalid PQC response envelope".to_string());
    }

    let session = {
        let mut guard = state
            .sessions
            .lock()
            .map_err(|_| "PQC session lock poisoned".to_string())?;
        guard
            .remove(&args.session_id)
            .ok_or_else(|| "PQC response envelope session not found".to_string())?
    };

    if env.key_id != session.key_id || env.alg != session.alg {
        return Err("PQC response envelope session mismatch".to_string());
    }

    let sig_msg = format!(
        "malfuture-pqc-v1:resp-sig:{}:{}:{}:{}:{}",
        env.alg, env.key_id, env.iv, env.ciphertext, env.tag
    );
    let sig_alg = if env.sig_alg.is_empty() {
        args.dsa_alg.as_str()
    } else {
        env.sig_alg.as_str()
    };
    if sig_alg != args.dsa_alg {
        return Err("PQC response signature algorithm mismatch".to_string());
    }

    let valid = verify_dsa_signature(&args.dsa_alg, &args.dsa_public_key, &sig_msg, &env.signature)?;
    if !valid {
        return Err("Invalid PQC response ML-DSA signature".to_string());
    }

    let iv_bytes = decode_b64url(&env.iv)?;
    let ct_bytes = decode_b64url(&env.ciphertext)?;
    let tag_bytes = decode_b64url(&env.tag)?;
    if iv_bytes.len() != 12 || tag_bytes.len() != 16 {
        return Err("Invalid PQC response AES-GCM parameters".to_string());
    }

    let mut combined = Vec::with_capacity(ct_bytes.len() + tag_bytes.len());
    combined.extend_from_slice(&ct_bytes);
    combined.extend_from_slice(&tag_bytes);

    let cipher = Aes256Gcm::new_from_slice(&session.resp_key).map_err(|_| "Invalid AES-256-GCM key")?;
    let aad = format!("malfuture-pqc-v1:resp:{}:{}", session.alg, session.key_id);
    let plaintext = cipher
        .decrypt(
            Nonce::from_slice(&iv_bytes),
            Payload {
                msg: &combined,
                aad: aad.as_bytes(),
            },
        )
        .map_err(|_| "AES-256-GCM response decryption failed".to_string())?;

    String::from_utf8(plaintext).map_err(|e| format!("Invalid UTF-8 in PQC response: {e}"))
}

pub fn generate_dsa_keypair(state: &PqcState, alg: &str) -> Result<PqcGeneratedKeyPairWire, String> {
    let (spki, stored) = match alg {
        "ML-DSA-44" => {
            let (pk, sk) = ml_dsa_44::try_keygen().map_err(|e| format!("{e}"))?;
            (encode_spki(SPKI_ML_DSA_44, &pk.into_bytes()), StoredDsaKey::MlDsa44(sk))
        }
        "ML-DSA-65" => {
            let (pk, sk) = ml_dsa_65::try_keygen().map_err(|e| format!("{e}"))?;
            (encode_spki(SPKI_ML_DSA_65, &pk.into_bytes()), StoredDsaKey::MlDsa65(sk))
        }
        "ML-DSA-87" => {
            let (pk, sk) = ml_dsa_87::try_keygen().map_err(|e| format!("{e}"))?;
            (encode_spki(SPKI_ML_DSA_87, &pk.into_bytes()), StoredDsaKey::MlDsa87(sk))
        }
        other => return Err(format!("Unsupported ML-DSA algorithm: {other}")),
    };

    let handle = state.alloc_id("dsa");
    let mut guard = state
        .dsa_keys
        .lock()
        .map_err(|_| "PQC DSA store lock poisoned".to_string())?;
    guard.insert(handle.clone(), stored);

    Ok(PqcGeneratedKeyPairWire {
        alg: alg.to_string(),
        public_key: spki,
        key_handle: handle,
    })
}

pub fn sign_dsa(state: &PqcState, args: PqcDsaSignArgs) -> Result<String, String> {
    let guard = state
        .dsa_keys
        .lock()
        .map_err(|_| "PQC DSA store lock poisoned".to_string())?;
    let key = guard
        .get(&args.key_handle)
        .ok_or_else(|| "Unknown PQC DSA key handle".to_string())?;
    let msg = args.message_text.as_bytes();
    let sig: Vec<u8> = match (args.alg.as_str(), key) {
        ("ML-DSA-44", StoredDsaKey::MlDsa44(sk)) => sk.try_sign(msg, &[]).map_err(|e| format!("{e}"))?.to_vec(),
        ("ML-DSA-65", StoredDsaKey::MlDsa65(sk)) => sk.try_sign(msg, &[]).map_err(|e| format!("{e}"))?.to_vec(),
        ("ML-DSA-87", StoredDsaKey::MlDsa87(sk)) => sk.try_sign(msg, &[]).map_err(|e| format!("{e}"))?.to_vec(),
        _ => return Err("ML-DSA key handle algorithm mismatch".to_string()),
    };
    Ok(BASE64URL.encode(sig))
}

pub fn generate_kem_keypair(state: &PqcState, alg: &str) -> Result<PqcGeneratedKeyPairWire, String> {
    let (spki, stored) = match alg {
        "ML-KEM-512" => {
            let (ek, dk) = ml_kem_512::KG::try_keygen().map_err(|e| format!("{e}"))?;
            (encode_spki(SPKI_ML_KEM_512, &ek.into_bytes()), StoredKemKey::MlKem512(dk))
        }
        "ML-KEM-768" => {
            let (ek, dk) = ml_kem_768::KG::try_keygen().map_err(|e| format!("{e}"))?;
            (encode_spki(SPKI_ML_KEM_768, &ek.into_bytes()), StoredKemKey::MlKem768(dk))
        }
        "ML-KEM-1024" => {
            let (ek, dk) = ml_kem_1024::KG::try_keygen().map_err(|e| format!("{e}"))?;
            (encode_spki(SPKI_ML_KEM_1024, &ek.into_bytes()), StoredKemKey::MlKem1024(dk))
        }
        other => return Err(format!("Unsupported ML-KEM algorithm: {other}")),
    };

    let handle = state.alloc_id("kem");
    let mut guard = state
        .kem_keys
        .lock()
        .map_err(|_| "PQC KEM store lock poisoned".to_string())?;
    guard.insert(handle.clone(), stored);

    Ok(PqcGeneratedKeyPairWire {
        alg: alg.to_string(),
        public_key: spki,
        key_handle: handle,
    })
}

pub fn kem_encapsulate(args: PqcKemEncapsulateArgs) -> Result<PqcKemEncapsulateResult, String> {
    let (ct, shared) = kem_encapsulate_raw(&args.alg, &args.peer_public_key)?;
    Ok(PqcKemEncapsulateResult {
        ciphertext: BASE64URL.encode(ct),
        shared_key: BASE64URL.encode(shared),
    })
}

pub fn kem_decapsulate(state: &PqcState, args: PqcKemDecapsulateArgs) -> Result<String, String> {
    let ct_bytes = decode_b64url(&args.ciphertext)?;
    let guard = state
        .kem_keys
        .lock()
        .map_err(|_| "PQC KEM store lock poisoned".to_string())?;
    let key = guard
        .get(&args.key_handle)
        .ok_or_else(|| "Unknown PQC KEM key handle".to_string())?;
    let shared: [u8; 32] = match (args.alg.as_str(), key) {
        ("ML-KEM-512", StoredKemKey::MlKem512(dk)) => {
            let arr: [u8; ml_kem_512::CT_LEN] = ct_bytes.try_into().map_err(|_| "ML-KEM-512 ciphertext size mismatch")?;
            let ct = ml_kem_512::CipherText::try_from_bytes(arr).map_err(|e| format!("{e}"))?;
            dk.try_decaps(&ct).map_err(|e| format!("{e}"))?.into_bytes()
        }
        ("ML-KEM-768", StoredKemKey::MlKem768(dk)) => {
            let arr: [u8; ml_kem_768::CT_LEN] = ct_bytes.try_into().map_err(|_| "ML-KEM-768 ciphertext size mismatch")?;
            let ct = ml_kem_768::CipherText::try_from_bytes(arr).map_err(|e| format!("{e}"))?;
            dk.try_decaps(&ct).map_err(|e| format!("{e}"))?.into_bytes()
        }
        ("ML-KEM-1024", StoredKemKey::MlKem1024(dk)) => {
            let arr: [u8; ml_kem_1024::CT_LEN] = ct_bytes.try_into().map_err(|_| "ML-KEM-1024 ciphertext size mismatch")?;
            let ct = ml_kem_1024::CipherText::try_from_bytes(arr).map_err(|e| format!("{e}"))?;
            dk.try_decaps(&ct).map_err(|e| format!("{e}"))?.into_bytes()
        }
        _ => return Err("ML-KEM key handle algorithm mismatch".to_string()),
    };
    Ok(BASE64URL.encode(shared))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trips_ml_dsa_65_sign_and_verify() {
        let state = PqcState::new();
        let kp = generate_dsa_keypair(&state, "ML-DSA-65").unwrap();
        let msg = "malfuture-host-auth-v1:create:ABCD12:1700000000000:nonce1234567890ab";
        let sig = sign_dsa(
            &state,
            PqcDsaSignArgs {
                alg: "ML-DSA-65".to_string(),
                key_handle: kp.key_handle,
                message_text: msg.to_string(),
            },
        )
        .unwrap();
        assert!(verify_dsa_signature("ML-DSA-65", &kp.public_key, msg, &sig).unwrap());
        assert!(!verify_dsa_signature("ML-DSA-65", &kp.public_key, "tampered", &sig).unwrap());
    }

    #[test]
    fn native_room_signer_accepts_signal_and_seat_ipc_payloads() {
        let state = PqcState::new();
        let key = generate_dsa_keypair(&state, "ML-DSA-65").unwrap();
        let wire = serde_json::to_value(&key).unwrap();
        // The WebView constructs these domain-specific inputs and sends the
        // native handle through the existing pqc_dsa_sign command.
        let actions = [
            r#"signal-v1:["poll","0123456789abcdef0123456789abcdef",null,5,null,null,null,[],0]"#,
            "seat-v1:5",
        ];
        for action in actions {
            let text = format!(
                "malfuture-host-auth-v1:{action}:MALF-ABCD:1700000000000:nonce1234567890ab"
            );
            let args = serde_json::from_value(serde_json::json!({
                "alg": wire["alg"],
                "keyHandle": wire["keyHandle"],
                "messageText": text,
            }))
            .unwrap();
            let signature = sign_dsa(&state, args).unwrap();
            let public_key = wire["publicKey"].as_str().unwrap();
            assert!(verify_dsa_signature("ML-DSA-65", public_key, &text, &signature).unwrap());
            let different_room = text.replace("MALF-ABCD", "MALF-EFGH");
            assert!(!verify_dsa_signature("ML-DSA-65", public_key, &different_room, &signature).unwrap());
        }
    }

    #[test]
    fn round_trips_ml_kem_768_encapsulate_and_decapsulate() {
        let state = PqcState::new();
        let kp = generate_kem_keypair(&state, "ML-KEM-768").unwrap();
        let enc = kem_encapsulate(PqcKemEncapsulateArgs {
            alg: "ML-KEM-768".to_string(),
            peer_public_key: kp.public_key,
        })
        .unwrap();
        let dec = kem_decapsulate(
            &state,
            PqcKemDecapsulateArgs {
                alg: "ML-KEM-768".to_string(),
                key_handle: kp.key_handle,
                ciphertext: enc.ciphertext,
            },
        )
        .unwrap();
        assert_eq!(enc.shared_key, dec);
    }

    #[test]
    fn seals_hybrid_request_and_opens_signed_response_envelope() {
        let client = PqcState::new();
        let (server_ek, server_dk) = ml_kem_768::KG::try_keygen().unwrap();
        let server_x_sec = X25519StaticSecret::random_from_rng(OsRng);
        let server_x_pub = X25519PublicKey::from(&server_x_sec);
        let (server_dsa_pk, server_dsa_sk) = ml_dsa_65::try_keygen().unwrap();

        let server_kem_spki = encode_spki(SPKI_ML_KEM_768, &server_ek.into_bytes());
        let server_x_spki = encode_spki(SPKI_X25519, server_x_pub.as_bytes());
        let server_dsa_spki = encode_spki(SPKI_ML_DSA_65, &server_dsa_pk.into_bytes());

        let sealed = seal_request(
            &client,
            PqcSealRequestArgs {
                key_id: "0123456789abcdef".to_string(),
                kem_alg: "ML-KEM-768".to_string(),
                kem_public_key: server_kem_spki,
                hybrid_alg: Some("X25519-ML-KEM-768".to_string()),
                x25519_public_key: Some(server_x_spki),
                payload_json: r#"{"action":"create","room":"TEST"}"#.to_string(),
                prefer_hybrid: Some(true),
            },
        )
        .unwrap();

        assert_eq!(sealed.envelope.alg, "X25519-ML-KEM-768");
        let kem_ct_bytes = decode_b64url(&sealed.envelope.kem_ciphertext).unwrap();
        let kem_ct = ml_kem_768::CipherText::try_from_bytes(kem_ct_bytes.try_into().unwrap()).unwrap();
        let kem_shared = server_dk.try_decaps(&kem_ct).unwrap().into_bytes();

        let client_x_der = decode_b64url(sealed.envelope.x25519_public_key.as_ref().unwrap()).unwrap();
        let client_x_raw: [u8; 32] = strip_spki(&client_x_der, SPKI_X25519, 32, "X25519")
            .unwrap()
            .try_into()
            .unwrap();
        let x_shared = server_x_sec.diffie_hellman(&X25519PublicKey::from(client_x_raw));

        let mut ikm = Vec::with_capacity(64);
        ikm.extend_from_slice(&kem_shared);
        ikm.extend_from_slice(x_shared.as_bytes());
        let salt = decode_b64url(&sealed.envelope.salt).unwrap();
        let (req_key, resp_key) = derive_session_keys(&ikm, &salt, "X25519-ML-KEM-768").unwrap();

        // Server decrypts client request
        let iv = decode_b64url(&sealed.envelope.iv).unwrap();
        let mut ct_and_tag = decode_b64url(&sealed.envelope.ciphertext).unwrap();
        ct_and_tag.extend_from_slice(&decode_b64url(&sealed.envelope.tag).unwrap());
        let req_cipher = Aes256Gcm::new_from_slice(&req_key).unwrap();
        let req_pt = req_cipher
            .decrypt(
                Nonce::from_slice(&iv),
                Payload {
                    msg: &ct_and_tag,
                    aad: b"malfuture-pqc-v1:req:X25519-ML-KEM-768:0123456789abcdef",
                },
            )
            .unwrap();
        assert_eq!(String::from_utf8(req_pt).unwrap(), r#"{"action":"create","room":"TEST"}"#);

        // Server seals & signs response
        let resp_iv = [7u8; 12];
        let resp_cipher = Aes256Gcm::new_from_slice(&resp_key).unwrap();
        let resp_enc = resp_cipher
            .encrypt(
                Nonce::from_slice(&resp_iv),
                Payload {
                    msg: br#"{"ok":true,"code":"ABCD12"}"#,
                    aad: b"malfuture-pqc-v1:resp:X25519-ML-KEM-768:0123456789abcdef",
                },
            )
            .unwrap();
        let resp_ct_b64 = BASE64URL.encode(&resp_enc[..resp_enc.len() - 16]);
        let resp_tag_b64 = BASE64URL.encode(&resp_enc[resp_enc.len() - 16..]);
        let resp_iv_b64 = BASE64URL.encode(resp_iv);
        let sig_msg = format!(
            "malfuture-pqc-v1:resp-sig:X25519-ML-KEM-768:0123456789abcdef:{resp_iv_b64}:{resp_ct_b64}:{resp_tag_b64}"
        );
        let sig = server_dsa_sk.try_sign(sig_msg.as_bytes(), &[]).unwrap();

        let opened = open_response(
            &client,
            PqcOpenResponseArgs {
                dsa_alg: "ML-DSA-65".to_string(),
                dsa_public_key: server_dsa_spki,
                session_id: sealed.session_id,
                response_envelope: PqcResponseEnvelopeWire {
                    v: 1,
                    alg: "X25519-ML-KEM-768".to_string(),
                    key_id: "0123456789abcdef".to_string(),
                    iv: resp_iv_b64,
                    ciphertext: resp_ct_b64,
                    tag: resp_tag_b64,
                    sig_alg: "ML-DSA-65".to_string(),
                    signature: BASE64URL.encode(sig),
                },
            },
        )
        .unwrap();
        assert_eq!(opened, r#"{"ok":true,"code":"ABCD12"}"#);
    }

    #[test]
    fn verifies_node_openssl_35_ml_dsa_65_interop_vector() {
        // Real ML-DSA-65 SPKI DER public key and empty-context signature produced by Node 24 / OpenSSL 3.5
        // (matching api/_pqc.ts on Vercel).
        let spki = "MIIHsjALBglghkgBZQMEAxIDggehABPrldK7EJVlKSqSsdiS_MmggQP6mD5Wfun8GhbPb4DHm_-epaBMSz-3y7qiMmgkNHM0ylkXqjDmjacVSG2uY_WWmIg5bXxh9xsMxrJWoCo3AoLmunhLsivJx9XgsoYvP24c7Db6NtNsd9n0jQWa1isO_FOpjQMc4qV2NoSXONOjFkO3glfknnvqU2V3KGZTnpTF_F3SKyZU1iykVgKM41SyuFVPfOXmzgVH7lgOVV0tGTAwoqncrwvMvNvhWDf8JnbC_dIn6ML7E0sBuoP_AryRogqg2C3hzfCbRy57mxCp0kXohynqNOETNbn0Lm9RQXH1RurQwFD0pYGPGSCrUTdyLPNEbkRo_NjJXJlKi3hJ1slU6CoF8XxwFr4CiZylv5ZdvIMDWyXypArgpdDLwLXPB0w9UuR5OdpytLAUIaU61-q4fjT3cHF8MkRJyfpd3gUKs1Wt5PRW04vCcWFZg2iYFOnMLhPgiAcJ3waWZnnJVmsy01uQHiTVsAMJG5gFbIoGncqKhAHKw5FgeCb5Mca7sJtBrLN0Sq3rTsQCpgDkAkOshh8ZReYJDQP2t00ROMBgPh0Kv2fCJSXS-e8kKVGUaoiBb-F6NDlRFltQGbVRyVefOmt_BCj7fHN1yBWHpQVW4VcHsVuCpnkev0LiJt9J1CkpAAMC6XLNv0UWHcsyRl-sdJG0okgy9yx1qgkgM_aoiwOUGIA4PIV0KPpa9Bny9oeGO2cYrM_ShGEMGSDrYstW5hhY6k711yMECwW5ifuLfE2rzxRMiAoPmEuaLuGHOexsl6Ao1p3wuLieb3LI16qkjJTXbZX8EUt5n3w0gzrtP7P_RpFzOpqYi2CrQYKWNEUuj2Llq-DeJq0p9xOAg8bxUKcQTHHzNeil1Rp2mdYpDFRV-QEvus99zES3fGPA6NRI7q0UrG-VvfVo7ZKb-WrFzgMgT9bZSd_nws-4QMpWdG_SVNaAHDgxeb1ZjQoBzfPBmTX2dmEP1Gzzu9qSBfh7f4OXP6_1FVIti-GgvGathAr87V_0io22T_ujQ0k7u1vF-T4I6i7pEIXXt2DnKDa8lDyBh1XbGXL8RyAOy524k1F6j2G2o0JRcg5Dh_cgxYqUZ2S2YTM1lErdqHk_VnI6eNos9Kh6zixE30nb_1u0x0p9GBu-85UKe2c5M3hj1WijzZNmKrCbDr4Jrpu9CRM5PoBVDFeRF_-vymzaHkwJDLeJpD3XPPclh99YDuYMbe1QfSxN3AKC8sphkbvt79o8L_guKHhsx3PyCZtlqWwReyJ8ghF3-4dbH1mJnrL7NzQj9hmXWW1LuyqfELUaFJw-Ltf-xY3CsZRaRxNSROt_Jqm0OiMb8jLdIJ7SSI35EXHW1DdYLjT6U4cjM6krXA7YwWq1yer1ifvOOw2IfhDVSQj470DX7Y-COdcJGanAEFo-oNnxGGVkEi4TyaQPkkFH5Mrp-hh34Cwl7MBTEjobUTKE3R1B8FYxEf-faCJ6LBZESHePCsTOwD_c2yxFLDJSLa6yZcWUENefWbCcl_kDC2-n6FFdFApg3VhLS1Pu4YxJARijCaV2hQyLXRQ6n7tvV6s42ZZ7kidp1_jeJPg97hkRg-gp8tutWiK2rTDJVQHsUj--FLi-3tzHZYnc0GsYjKejwhuURUFIP2Pnwm05FwMIOOUjcdCTfq_lY553eCuOHmJQZhk3jnAVxiU21IIhwJe3qrvvq5vGK9a9VaeRay96qEhlENtgDSawo1287w6QGR9oXCVVdK6PX7SrcSCu_OJpIIlfuAPwH14SKUD0YClohBZdINAJH3NJ_hkj2yvVgxSmG4LJk-hASIoPF17HKupLXyRw2HFDbjXUf88TtHGVfQQXblY6BPNkyLQWyjL5cuE6P2pbPm0MJYHAVN-Rd2xw5Dw2653LKVtLSZmW16_UcgbLca8Ga1c_M7Q2hY2mr2Tsl1tLXq3gUoZCLnas3j7Kcfs32dx9feIj0asRS940d9BOsp7WvruBKW0RnHCxlqLCV1bqLhokSddNMzphxwLHWL9ktft-MQdxWyOs0PiDjENHOTJpFex7chsFrTVFdNXVCAYR_kg1pxQnhNrdV0sTkfGAdun5lFhEy5aoNZydh_DZ6XCdzvPQBvJ6ubDeYb_j3TTaNs_Uu1_URWuBEINavORqJ4akgj34A20dzj49Hb9-WPxGkiX_qVwqPj-w-MV5P2JMhTz-w6rYezTSOJLZwNKQDIy59SRjxmc5wvyRJu-_AhxjERshEywrrCGgLNW--r3qn72CygBkR0UNdIq20xCD65RQkK42n8MpMzrzxuEjnRMiPhbgFESix55XJyjuz7Ig3Fmt7OA47gsC04abPLSTbvskuIYW1w1_dy2EbGpqjGNtQ03DimBPBWMncZLXgf-M0JgmwJ8XT_WScqxJHBxn77uApAAmFO0AtT_j6866g-xX12b_iLgrCooyhic49C9jHB7M7i1Zc_ZSC07V8-L8iNAQsdpQgWM6SefaMmpJFx7xyTyPQ0SvrMJxC3gYi28xzLwYnDU67sAwecX0aJmTtkpJa6YmpzBWwd-z_zeU6ZMF3ob4k2h0iqxzftC_rPJJwDlYegbE";
        let sig = "yT4tZ37fJ2htvs9fucXJKWsXZxlvhBUzbrho_-PLesFB37psaAzv0pdOkPUNcdu64PtgtcevT2Fs4WkpsXyZbf4h5OuieAxOOr1zMX5M1sA2qa_rPfB67-35yFFoaWiCYUcwWgBvegqfZQ1i5lYEvH78uQpYkIJgHE2jLzlMXM9wDbR_MQl393656UphVgbCbSg7NZswreyoM7oLqYoNtqxU9_rskWCyiq96l9SGXKMruPIS5rq2bBT-j7j4zySoZxOiDdAGRcrmObv0LqJEKSNGjttVSI0_5XSiHpz4sCeW8l_-GxhhKWg4-hYEPXBbw0hVjIMaUEgOQ46_r0ITMXKTeIFU_CjqN7dIk0B9KSDcwmyxP-Jo0XZKbQCrxbCniuM3-VHx5boguAZaMv0jqv0RFetY08e8ObloqCtPmM0YyzvUBLywqOz_efiVpFqWb2K6lKFBM5W7dy00-YSF-Fjs_9JmME14Dve1dX_KQOrb2mTm4vjuzlLPH3wz0uW68Wdf9l4BzT3voZ5rd5Im4a5ix5X0zJpnyaBldM7rMxKWp7xVpDMqx83ygFKuMbHmn4mcx74IOFaRjemR-uEW43GzcPjM9Mu4cB3gDVLrMAp9W-P8JHzv6KeZ6To_4Jm8cwRIWMDXp_39R0NGPzm7MMpkaI0I0l4CutrBHrHI2as7vO6FCA7kkJzvEClOMfXQY6kocVZRf0mb2yLS9SzYIxLo8nSGgBvM1XIXxMufXwEGBSxSXCHHCKaET0MHJGcXaHnrcOoaqjRwk62ybnO-P4ZpTedKCCSr4Jdjd7m8QNK3SiN97mRmAcw4RN1U-X8ZLvyyiMR6aZ22OMJWmXzwhZnmwk8SRWzKLjYz8fCabuSkFw_mWXIK8XjrIoqIPJKsRDMxVtsE8TrrBCPFbt2cLDtHNnzObBXhLJujX1LVSKyy3M0RuBBklrdIPFzrV2VdG2vGVL08jcfPK6_kTBrK6eRCLrgPIrHdBXEOQuRPuaeXF41ByWe-HgSuZmbSKBxBKjjBSS_fQIodx1mYBKV3Brf0KkOrx5_6FVxGO9NMuvnn8eEC3PWR3Fw8LGkxuAR9Ok1tVdRdihfMFqAwBq7Ts-SL_-lHQY4XXk6wcFWdPSCfW5Ayrh2Yoa3XW8QlB679qY59Vbhq85PTgy9r0e3ixl7PT6SU-TYGdvPWMr3kAd-5daBLjGnJOGnrOrpTF0b8UhxTHmUYm3UTMrZSrMnlI1i_4bFs_XgeLeRvFcjXq16TqVbYvFtuvFZojs6JbV-qGpB-2DiZEnMS8tKrWUwqAJc9AULBaDb57ulCQ2leid10fBQ3jPOXrUecCP8sxFsNpgloHVCnuxJI0EP-1Nl1-NxA_Od5FSiW_-qh4SuUHntGsiwH-zcy-iCRHzH-zqESU4DP7Gr3EFew7SeQOt_Lk6YNm4Jb623AAkaxaEWwzILw5Y5tuzP2auKff6lzJ8b5drh2Jio33f4hFIchNTKPS-Yx-S5hwHxQfCTXxbXCAdyep4DE2YfHMOACW2dda8tcnUjpvcCTxUacICvX7kOjhBhBIDSE6xzqLKu1ARJt-bvHWSltPXx7K6RiSWqdAMJ2aUtdHjm-KVvSc3LLRPsXbdXyfJpC94txYucqi3rGEFWZpHQq4-lX7egacZajud1_OEZAqoFOcjzj1iR2zg6i4eG_4dQAKb8xQRFZQ9A8NC-9TvkzXoS0Wc5IqNsI_zcqtqp6zo6TMJKzRv-4TjsMEfkIxV1EwTQwjohbufFDqyoIaO3NTiKMdXFGvqMps__1_XIvFc-b-AODtLaU7wnokB4tFNJ3mUeSAqPKR7TeKdwNzrHxq1cmYFBKfRp8G3iuIH1ae0UW91tDayfUuHaWwxcR1222xrOLRxQxQPjrgev85c13ylm4fMn4qNcLt0LN40Giy6u5h-Q1AbjHFs0eEvz3085k7gZozK0OgqyZScbYedkUjwhrAqGZHQG7mCjzrGxHgw-Mu-iaOZ93cp4zrU95Xb1Sl4se9sqG8lIew_H2VJtPZSOk36F8F4KWnnuhnH9ZKoeJpYbhOm5tBglFPrGVghuZCA3EkIATbgBRHrVFmKLsacNmnJ8raVRBN-zh6ToCCy3ibCYbFODyChBe1q9ORWjbQX3ZZSGudKESCcUc5_gT0KVvLVobvfLFkq2l0oyZZESqDh96KRhC3BwqBuCS2NubiR3WN_J9WoihHHNE4wne9EJVdPeDcsIho8ZS6hJvf6U4ah9Exk3Ndlk41R8AKSd6XacQ2MQCnLmPDDtQ1lwKJpIU-zmc3xOJviNf7v_7Z7-vBKG5MJiEGyYPxZ78yKf1TaGTWlaExkTsk3myWQvkSi3XicG2-0E8azNVi25URe0ZzIRBuE8K6hiqxqQ3zKV8sFuHuZIBJMlpBQQARmXhlFfo-v3zHaNus0lCAqrYtrMCi7-cEIe-UDMyfK8RVfPx2H-REyVWLCeB4LmEvCG3g8Q-iz9ZdK2ungZ_t6SFT4hGyjqitsQBDaUer1oHjadcRVbzaC9xZMZGlcJzSmgkN09hk8yVDs67RGezcKuviL-A-6SAwmTtA6P6UhTseDU0KqGfoih21apSr9NlVoswLFhUmXw7ubEU5SEM9lokFWKxkrZr7b8Yg1uh7XdE8U3H815_3Ztq4D3S8SplykKeiT1qsJTgERnGis-E3hUcsAPpR3PeOw43AJWq3DTA-ZzYAirqnizoz1cK0Pnmhg6r2S1JMNaG-mJi3wha9ODLCQlJsbbDVdS1qlZ5b2UcUXbmjKE40vBgkZm7dm0F8snsdZMYgRR57KbjgiP76I2W8-haDZk0LaqKpliOC5CSc1X4AnxDHtinl0fXjECR9gtWxlBKz4q0oZ4xD18RE8oZ4bUs6p2jQheOokEe0rNVXOkfnSVNpg1dtAhC5x49fiX9O_nL5vjRpc6gTRSIzyFoS5FbQMCWSKoa1eXFyMQp8FivexdE-_B2PL1CDAxPcXQqc7xCYCBOloYNoz93p1URJ79zz6uQJRXn4ydgyG4OvwWPWqTCMSIblsHuYIVyJdBkKzKuVhmopgQ478cB-XwKtNgGDo4v3W_MnGCXX0FL8zmGSEWckfHn-MVblWTzlnLqerZAh_8FwPIc7wOTbWlXsiXPB8Mb61QdTGnrvoG9sLsv_yEjaUdrmvC8byic4qh4YoqKzacvtsxZH8JAnba0ym3VXkAUhLriIxbt6NR9vS3vSK8o1TTGWwhBnmIS00GLGHWpFAtpCVZNovDfgg4TRTAOxzyB5Ok-SjnqCTuSTccDtw5YbUEbPd47HipvwM9MyZc_GUnnHo3FHDqQgfRHuZu2UYZ4xyh4jFijf_MyF3na3mFJHBEXgoBexR8xBxcQvzVN4EP6OhMdecTKzP2pvQkn0O1Gtg2s1BcmfDhCYYI3bH5yEiUhU86TSeCXoVZERWy8iy4dgfxiuaG19PwToKj7UMt2JeLHiNDdUvyPtQ1IDQnCrlz2kChzaIuS-ReghhaB6O00vXPkkxMozZgO-XsCBXOtDfWuPEq99n2K0lWr_ZWGYe4aAMG26ES5go1yGzLaZATkhjvqV-HbQ8JJme7qDVB1xxtQJJhEPpAvNAkdyhKztoDP31WuD-abDLt6l6KobEjIL9lTZr55PMUUcbDFO14Yn4b7Snp88SA2cT0ZC7XVm_PbaYRFxSoK-tcDnDAN6_RswoFOkVL5Ogpv6eQhcHCIZqDRp4BRffxV_Z-Rtg0B-7nsaZochWSyrnBpWl4s0NhCYQe4HWZrwShJS5Cv9UlkhqygpBsXCkjqETUNAwDBDXKIhGPB6RZrwyrQx-RUBUhPovbWhbRrH98_ydxGBGW1zapkrYGtz4tY0pspIl5RC6bSOCXKBo2YRCBYjYKinM6E00sjHvaAVJ2J7Inr4KZXKe4NY3rF8pjblc_NxzKAtj0CCE4w4CozxYJ4CDTXuXh5hjxkXwSWStoGhSeQWu1WkTVR4iH47DTMmOEMmrkbCy1s_ZEe2Sg9AO2jb_uT2SrxgbULG-zdL-YYUuEYxu39bNPrl5PCA13mkc6ca5QbuPHaIPsYp12ZVIIsXVKFe4gBOzyYlxEOKznk5aZTHsqeaqjU1-AT0vXA4Rt_Z8jCHb_Ac2n22Ht0NpfV4zvepA9wy8TsTB2Sv-yV9JLBgTh_MWNsMk0BPq_Cfoe707RS9sOiDec32PiXNLOXiTskkx_VTbCnGM6Bbv2OEW8nXM_As5rEajKeNwHwfsWdNyejjW-1lOU8wZLsqj4BREF7BWAM4WQQVDc6nPsUBtrt3lcF0kibZY5N8Y_GJ-hMVyGzxKEDQVRsa-EdHic3Zoqd6PMQJHGN_gSCg63lKTpQvuomNT9eeH2TrrHD2wADbnyXs9LX6gAAAAAAAAAAAAAACQ4TGCMs";
        assert!(verify_dsa_signature("ML-DSA-65", spki, "malfuture-pqc-v1:interop-check", sig).unwrap());
    }
}
