# Multiplayer trust boundaries

The room host owns the simulation and sees the whole world. Guests trust that host. A room code locates a room and a callsign is public. Neither grants control of a seat after launch.

When the host runtime supports ML-DSA-65, the browser WebCrypto or Tauri key provider creates a room identity. The signaling service checks a signed registration with Node/OpenSSL and pins its public key. Further registration, poll acknowledgements, SDP answers and closure require both the room secret and a fresh host signature covering the operation, room, parameters, time and nonce. The server consumes a verified nonce atomically across instances. The room cannot downgrade during its lifetime. Existing public matchmaking uses its own identity.

With no supported signing provider, the host uses the random room secret over HTTPS. HTTPS, the signaling service and WebRTC DTLS remain trusted in both modes. There is no external proof of the real-world identity of the first host to register a code. Signatures authenticate host requests to the service. They do not replace the transport encryption, attest guest software or protect against a malicious host.

At launch the host privately sends each guest an opaque 256-bit random capability over its ordered channel. When available, the room identity also signs a room- and slot-specific nonce included in that capability. The host retains the exact issued bytes for that slot and match, so presenting a new self-signed value cannot grant access. A fresh random part invalidates old capabilities on rematches. The guest retains only its own token in tab-scoped session storage. Anyone who copies a tab's storage or controls its JavaScript could assume its seat. A different tab without the capability cannot recover a disconnected player's slot.

## Runtime responsibilities

- Browser WebCrypto in `src/net/pqc.ts` probes ML-DSA-65 independently of ML-KEM-768. A signing-only runtime can authenticate rooms even if it cannot open a matchmaking envelope. The private signing key stays non-exportable.
- Tauri uses the same TypeScript request construction. Where the WebView lacks full support, the desktop bridge delegates signing to `pqc_generate_dsa_keypair` and `pqc_dsa_sign` in `src-tauri/src/lib.rs` and `src-tauri/src/pqc.rs`. The WebView gets a key handle and public key. The native key store is bounded and process-local.
- Node/OpenSSL verifies the public key and ML-DSA-65 signature via `api/_pqc.ts`. The signaling API uses the nonce store's clock, allowing up to 120 seconds of client skew. Production workers share Redis time and a 240-second atomic nonce reservation. A signed room fails closed on a missing or invalid signature. The original `/api/matchmake` envelope remains available when both KEM and signing are supported.

## Transport and visibility

Commands, chat, seat assignment and replay chunks stay on ordered reliable WebRTC. Live snapshots use an unordered channel with zero retransmits. The sender names the acknowledged baseline and compression dictionary on each update. Missing history triggers a full refresh. A terminal snapshot uses reliable delivery because no later update can repair its loss. The reliable path also handles startup and runtimes where opening the second stream fails. Discovery remains STUN-only, so networks requiring a TURN relay may fail to connect.

The host projects state, order references and events for each authorized alliance before computing deltas. Guest acknowledgements only apply to their own stream. An ordinary peer cannot opt itself into omniscient spectator access. Snapshot filtering does not conceal packet timing or total encoded size.

## Local verification

Run `node tools/check-webrtc.mjs` with Chrome installed to check two local peers, drop a snapshot at the sender and confirm recovery and reliable control delivery. This test stays on the same machine and uses no public signaling service. Run `bun run test tests/{signalApi,signalSchedules,tauriPqc,matchmakeApi,netSync,netVisibility,netSnapshotLinks,snapshotBinary}.test.ts` for API, IPC contract, seat and simulation coverage. Run `cargo test --locked --manifest-path src-tauri/Cargo.toml pqc` to exercise the native backend including room and seat messages.
