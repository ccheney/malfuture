// Exercise V5 framing on two genuine WebRTC peers. Discovery stays on this
// origin. No STUN server, public lobby, production API or microphone is used.
import assert from 'node:assert/strict';
import { runInLocalPage, runToolMain } from './cdp-browser.mjs';

async function loopback() {
  const { P2PRoom } = await import('/src/net/p2p.ts');
  const errors = [];
  const sent = [];
  const received = [];
  const hostMessages = [];
  const config = {
    enableTrackers: false,
    enableSignal: false,
    iceServers: [],
    onError: (error) => errors.push(String(error)),
  };
  const host = new P2PRoom({ ...config, onMessage: (_, msg) => hostMessages.push(msg) });
  const guest = new P2PRoom({ ...config, onMessage: (_, msg) => received.push(msg) });
  async function waitFor(condition, label) {
    const since = performance.now();
    while (!condition()) {
      if (performance.now() - since > 8000)
        throw Error(label + ' timed out ' + JSON.stringify({ errors, sent }));
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
  try {
    const { roomCode } = await host.hostRoom('Host');
    await guest.joinRoom(roomCode, 'Guest');
    const id = guest.localPeerId;
    await waitFor(() => host._peers.get(id)?.snapshotDc?.readyState === 'open', 'second channel');
    const { dc, snapshotDc } = host._peers.get(id);
    // Omit the middle snapshot at the sender. seq 3 must only use the
    // dictionary for acknowledged seq 1 even though seq 2 was encoded.
    const send = snapshotDc.send.bind(snapshotDc);
    snapshotDc.send = (frame) => {
      const view = new DataView(frame);
      const seq = view.getUint32(8);
      sent.push([seq, view.getUint32(12)]);
      if (seq !== 2) send(frame);
    };
    const units = Array.from({ length: 250 }, (_, i) => [i, 'scout', 0, i + 0.5, i * 2]);
    function snapshot(netSeq) {
      const body = {
        netSeq,
        tick: netSeq,
        time: netSeq * 0.05,
        units,
        teams: [],
        buildings: [],
        gameOver: false,
      };
      if (netSeq > 1) Object.assign(body, { delta: true, baseNetSeq: 1 });
      host.sendSnapshotGroup([id], body);
    }
    snapshot(1);
    await waitFor(() => received.some((msg) => msg.snap?.netSeq === 1), 'baseline');
    guest.sendToHost({ t: 'snap_ack', netSeq: 1 });
    await waitFor(() => hostMessages.some((msg) => msg.t === 'snap_ack'), 'baseline ack');
    snapshot(2);
    host.send(id, { t: 'cmd_ack' });
    host.send(id, { t: 'replay_chunk', text: 'a'.repeat(64000) });
    snapshot(3);
    await waitFor(() => received.length >= 4, 'command, replay and recovered delta');
    return {
      reliable: [dc.label, dc.ordered, dc.maxRetransmits],
      snapshots: [snapshotDc.label, snapshotDc.ordered, snapshotDc.maxRetransmits],
      sent,
      errors,
      recovered: received
        .filter((msg) => msg.snap)
        .map((msg) => [msg.snap.netSeq, msg.snap.units.length]),
      control: received.filter((msg) => !msg.snap).map((msg) => [msg.t, msg.text?.length || 0]),
    };
  } finally {
    guest.close();
    host.close();
  }
}

runToolMain(async () => {
  const result = await runInLocalPage(loopback);
  console.log(result);
  assert.deepEqual(result.reliable, ['malfuture', true, null]);
  assert.deepEqual(result.snapshots, ['malfuture-snap', false, 0]);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.sent, [
    [1, 0],
    [2, 1],
    [3, 1],
  ]);
  assert.deepEqual(result.recovered, [
    [1, 250],
    [3, 250],
  ]);
  assert.deepEqual(result.control, [
    ['cmd_ack', 0],
    ['replay_chunk', 64000],
  ]);
});
