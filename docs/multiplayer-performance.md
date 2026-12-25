# WebRTC snapshot codec comparison

**Decision.** All WebRTC snapshots and deltas use the compact DataView codec. Players need the same snapshot format to join a match. Protobuf is a benchmark-only development dependency. Its implementation is in `tools/bench/protobuf.mjs`.

## What changed for players

In a 504-unit battle, DataView reduced the average delta from 27,900 to 11,354 bytes. Five of 342 deltas needed multiple data channel messages, down from 341. Median local delivery fell from 2.4 to 1.6 ms. The same test with Protobuf averaged 12,447 bytes, split 25 deltas and took 1.8 ms for median delivery.

On small deltas JSON was cheaper to encode. DataView added about 0.01 ms of total host work per update in ordinary matches. The smaller messages, faster local delivery and lower guest cost justified that difference. The measured benefit is specific to these encodings and workloads.

## Framed bytes

Each row covers 360 packets per codec. These are the actual string UTF-8 or binary byte lengths supplied to `RTCDataChannel.send`, including game envelopes and per-chunk headers. The totals exclude SCTP, DTLS, IP, retransmissions, ACKs and other control traffic. The keyframe frequency was increased in the benchmark for sampling, so the totals describe this workload only.

| Scenario | JSON bytes | Protobuf bytes | DataView bytes | DataView reduction vs JSON |
| --- | ---: | ---: | ---: | ---: |
| Rustbasin, 2 slots | 1,884,608 | 801,429 | 747,282 | 60.3% |
| Helios Commons, 6 slots | 3,004,536 | 1,314,844 | 1,212,371 | 59.6% |
| Helios Commons, 504-unit peak | 11,525,087 | 5,133,257 | 4,681,166 | 59.4% |

## Deltas

| Scenario | Codec | Bytes per packet | Data channel messages | Split packets | Encode ms | Decode ms | Host ms | Guest ms | Delivery p50 / p95 ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Two slots | JSON | 4,437 | 342 | 0 / 342 | 0.013 | 0.026 | 0.120 | 0.185 | 0.4 / 0.8 |
| Two slots | Protobuf | 1,840 | 342 | 0 / 342 | 0.033 | 0.032 | 0.136 | 0.192 | 0.4 / 0.6 |
| Two slots | DataView | 1,726 | 342 | 0 / 342 | 0.027 | 0.020 | 0.130 | 0.180 | 0.3 / 0.6 |
| Six slots | JSON | 6,456 | 342 | 0 / 342 | 0.015 | 0.035 | 0.234 | 0.268 | 0.7 / 1.1 |
| Six slots | Protobuf | 2,719 | 342 | 0 / 342 | 0.044 | 0.036 | 0.251 | 0.274 | 0.5 / 0.8 |
| Six slots | DataView | 2,567 | 342 | 0 / 342 | 0.035 | 0.032 | 0.245 | 0.258 | 0.5 / 0.8 |
| 504-unit peak | JSON | 27,900 | 715 | 341 / 342 | 0.109 | 0.219 | 0.799 | 1.021 | 2.4 / 3.3 |
| 504-unit peak | Protobuf | 12,447 | 367 | 25 / 342 | 0.164 | 0.142 | 0.818 | 0.929 | 1.8 / 2.6 |
| 504-unit peak | DataView | 11,354 | 347 | 5 / 342 | 0.107 | 0.090 | 0.759 | 0.867 | 1.6 / 2.3 |

## Full snapshots

| Scenario | Codec | Bytes per packet | Data channel messages | Split packets | Encode ms | Decode ms | Host ms | Guest ms | Delivery p50 / p95 ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Two slots | JSON | 20,402 | 36 | 18 / 18 | 0.061 | 0.128 | 0.150 | 0.356 | 1.3 / 1.5 |
| Two slots | Protobuf | 9,556 | 18 | 0 / 18 | 0.128 | 0.106 | 0.200 | 0.328 | 1.0 / 1.1 |
| Two slots | DataView | 8,715 | 18 | 0 / 18 | 0.083 | 0.061 | 0.144 | 0.300 | 0.9 / 1.0 |
| Six slots | JSON | 44,262 | 54 | 18 / 18 | 0.117 | 0.206 | 0.306 | 0.511 | 2.7 / 2.9 |
| Six slots | Protobuf | 21,385 | 36 | 18 / 18 | 0.233 | 0.206 | 0.367 | 0.483 | 1.6 / 1.8 |
| Six slots | DataView | 18,584 | 36 | 18 / 18 | 0.161 | 0.111 | 0.306 | 0.383 | 1.4 / 1.6 |
| 504-unit peak | JSON | 110,182 | 126 | 18 / 18 | 0.261 | 0.467 | 0.822 | 1.267 | 6.3 / 7.4 |
| 504-unit peak | Protobuf | 48,680 | 63 | 18 / 18 | 0.511 | 0.467 | 0.906 | 1.256 | 3.8 / 4.2 |
| 504-unit peak | DataView | 44,347 | 57 | 18 / 18 | 0.333 | 0.233 | 0.717 | 1.006 | 3.3 / 3.8 |

## How to read the timing data

- **Encode and decode** are mean elapsed milliseconds per snapshot for serialization plus framing, and reassembly plus deserialization.
- **Host** includes shared snapshot packing and history reconstruction, encoding, framing and the synchronous data channel send calls. **Guest** includes decoding, history reconstruction and applying the snapshot to its own simulation. These are estimates of main-thread work from Chrome's high-resolution clock. Do not add the codec columns to them again.
- **Delivery** runs from the start of encoding until the guest finishes applying the snapshot. It includes local WebRTC scheduling and transfer. The test uses the same clock in one browser page and allows one packet in flight to isolate this latency. It measures neither an internet round trip nor sustained congestion. Browser timer resolution makes tiny differences uncertain.
- The two- and six-slot matches start from a seeded AI game. The stress case uses the same deployment as the [match study](performance.md). The harness advances the game at its 20 Hz timestep, samples the 80 ms snapshot schedule in simulation time, and forces one keyframe every 20 samples. Live game cadence and keyframe rules remain unchanged.
- Each scenario uses one local pair of WebRTC peers and three independent receiving simulations. The sender rotates codec order on every snapshot. Each run skips 20 warm-up packets and measures 18 full snapshots plus 342 deltas per codec. Each table entry is the median of three run summaries in Chrome 158 on an Apple M2 Max. All three runs produced the same byte and message counts. Every decoded packet had to match the original JSON representation before the run could complete.

An additional round-trip check covered 456 snapshots across all 37 catalog entries and a separate superweapon race. The test used seed 31781, one full snapshot and 11 successive deltas per scenario. Every decoded packet serialized identically to its JSON reference.

A separate timing check used two other maps after 3,600 simulation ticks. On Blackout Megaplex, average deltas measured 4,549 / 1,868 / 1,770 bytes for JSON, Protobuf and DataView. On Six Sector Ring the figures were 6,395 / 2,713 / 2,559. These later matches were run once each.

## Formats and version checks

The Protobuf benchmark uses protobufjs 8.8.1 and a proto3 schema with packed structure, signed integer and hundredth streams, a double stream, and UTF-8 strings. This avoids allocating a nested Protobuf message for every number in a unit patch. The DataView implementation writes tags and values directly into one byte sequence. Both use the same fixed dictionary of property names and common values. Unknown strings travel as UTF-8, with raw UTF-16 code units for unusually long strings or unpaired surrogates. Neither binary codec embeds the original packet as JSON.

The game encodes the already quantized network snapshot. A compact hundredth is used only if dividing its integer representation by 100 reconstructs the exact JavaScript number. Other finite fractions and large timestamps retain full double precision. JSON null and omitted-field semantics are preserved. Object IDs, event sequences, fog rules, AI behavior, save data and interpolation stay in their existing systems.

The transport hello identifies the required snapshot format. A missing or different version closes the connection in the lobby. The host builds each guest's delta on the last snapshot sent to that guest, which the ordered channel is bound to deliver first. Guests that share a baseline share one serialization and its binary frames. Control messages, game commands, lobby state, chat and replay transfers retain their existing formats. Only a guest accepts binary snapshots from its host.

Binary messages are at most 16 KiB including an eight-byte header. The header contains the magic number, version, part index and total payload length. The ordered channel allows one partial snapshot per connection. A new first part replaces an interrupted transfer. The existing send-buffer limit applies before any part is queued. The sender skips invalid or oversized snapshots without queuing any fragments. Missing parts and unknown versions cannot complete a snapshot.

Format 3 packs the encoded bytes before framing (`src/net/snapshotPacking.ts`). Repeated bytes become references to earlier ones, in the same snapshot or in the last one sent on that connection. A replacement connection starts with none. Successive deltas repeat most of their nested fields, so this roughly halves them. A checksum names the snapshot referred to. A full snapshot refers to nothing, so it repairs a guest that could not read a message. The stated size may not exceed the send-buffer limit or 255 times the message, and unpacking never writes past it.

Format 3 also adds a message count to the transport ping. When a match connection goes silent for two seconds, the guest sets up a second one through signalling and keeps the first until the second opens. The host's hello gives each guest a random link key. The guest's first message on a new connection names that key and the number of messages it has received, the host answers with its own count, and both sides send again what the other missed. The guest keeps its seat. Snapshots in flight on the old connection are lost, so the host sends it a keyframe with every lasting event since the last one it acknowledged. Deltas start again once the guest acknowledges a snapshot sent on the new connection; an older acknowledgement that is sent again does not count. If the old connection speaks first, the new one is dropped.

## Events

A snapshot carries the events since the last one sent to the guest and says where they resume, so a guest can tell a gap from a quiet moment. The host keeps the newest 1,000 events of any kind and older ones that leave a lasting mark: craters, destroyed props, debris, losses. A guest that is further behind than that history, or that rejoins with a new game, receives the terrain, destroyed props, debris and losses themselves (`NetWorldState` in `src/game/sim/netWorldSync.ts`). A guest that missed a broadcast does not get effects and combat sounds older than half a second, nor alerts older than eight seconds.

## Reproduction

```sh
bun install --frozen-lockfile
node tools/measure-wire.mjs 360
node tools/measure-wire.mjs 360 --late
node tools/smoke-webrtc.mjs
node tools/smoke-webrtc.mjs --stress
bun run test tests/snapshotBinary.test.ts tests/netSync.test.ts
```

The smoke tests use the production NetSession and room handshake, guest command acknowledgement, snapshot ACKs and interpolation. The ordinary and stress runs each delivered all 60 snapshots in order, with one keyframe, 59 deltas and no rejected snapshots. The stress run started with 504 units and ended with matching unit counts and crystal amounts. Separate regression tests cover mismatched versions, shared buffers across peers, malformed inputs, incomplete transfers, precision and send-queue limits.
