// node tools/smoke-webrtc.mjs [--json-host | --json-guest] [--stress]
// Exercise the real ordered WebRTC data channel inside one temporary Chrome
// profile. Manual SDP remains in the page. No external signaling or ICE servers.
import assert from 'node:assert/strict';
import { runInLocalPage, runToolMain } from './cdp-browser.mjs';

async function localMatch({ jsonHost, jsonGuest, stress }) {
  const { matchConfig, deployArmies } = await import('/tools/bench/scenarios.mjs');
  const send = RTCDataChannel.prototype.send;
  let binaryFrames = 0;
  let binaryBytes = 0;
  RTCDataChannel.prototype.send = function (data) {
    if (data instanceof ArrayBuffer) {
      binaryFrames++;
      binaryBytes += data.byteLength;
    }
    return send.call(this, data);
  };
  const { NetSession } = await import('/src/net/netSync.ts');
  const { Simulation } = await import('/src/game/simulation.ts');
  const roomOpts = {
    enableSignal: false,
    enableTrackers: false,
    enableBroadcastChannel: false,
    trackers: [],
    iceServers: [],
  };
  const settings = matchConfig(stress ? 6 : 2, stress ? 'helios_commons' : 'rustbasin');
  settings.slots[0].isHuman = settings.slots[1].isHuman = true;
  const authority = new Simulation(settings);
  const replica = new Simulation({ ...settings, localTeam: 1, isNetClient: true });
  if (stress) deployArmies(authority, 6, 80);
  const peakAtStart = authority.units.length;
  let received = 0,
    lastTick = 0,
    errors = 0,
    rejected = 0,
    commands = 0;
  const host = new NetSession({
    roomOpts: { ...roomOpts, binarySnapshots: !jsonHost },
    onError: () => errors++,
    onCommand: (team, cmd, payload) => {
      const applied = authority.executeNetCommand(team, cmd, payload);
      if (applied) commands++;
      return applied;
    },
  });
  const guest = new NetSession({
    roomOpts: { ...roomOpts, binarySnapshots: !jsonGuest },
    onError: () => errors++,
    onSnapshot: (snap) => {
      if (!replica.applyNetSnapshot(snap) || snap.tick <= lastTick) rejected++;
      received++;
      lastTick = snap.tick;
    },
  });
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const until = async (predicate, label) => {
    for (let i = 0; i < 500; i++) {
      if (predicate()) return;
      await sleep(20);
    }
    throw new Error(label + ' timeout, errors ' + errors + ', received ' + received);
  };
  try {
    const offer = await host.createManualInviteToken({
      initialLobby: { mapId: settings.mapId, playerCount: settings.slots.length },
    });
    const answer = await guest.acceptManualOfferToken(offer, 'Local test');
    await host.completeManualAnswerToken(answer);
    await until(() => guest.getLocalTeam() === 1 && host.getPeers().length === 1, 'local RTC lobby');
    host.launchMatch({ mapId: settings.mapId, seed: settings.seed });
    await until(() => guest.inMatch, 'launch');
    guest.notifyIntroReady();
    host.notifyIntroReady();
    await until(() => host.isIntroStarted() && guest.isIntroStarted(), 'intro');
    const unit = authority.units.find((u) => u.team === 1 && u.type === 'droid');
    const pending = guest.sendCommandAwaitAck('move', { unitIds: [unit.id], x: unit.x + 3, z: unit.z - 5 });
    await until(() => commands > 0, 'guest move');
    const ack = await pending;
    let sent = 0;
    for (let i = 0; i < 120; i++) {
      authority.step();
      if (i % 2 === 1) {
        if (host.broadcastSnapshot(authority, { now: Date.now(), force: true })) sent++;
      }
      for (let f = 0; f < 3; f++) {
        await sleep(1000 / 60);
        replica.stepNetClient(1 / 60, guest.getSnapshotBuffer());
      }
    }
    await until(() => lastTick === authority.tick, 'last snapshot');
    return {
      ack: ack?.status,
      commands,
      binaryFrames,
      binaryBytes,
      peakAtStart,
      sent,
      received,
      lastTick,
      errors,
      rejected,
      deltas: host.stats.deltasSent,
      keyframes: host.stats.keyframesSent,
      hostUnits: authority.units.length,
      guestUnits: replica.units.length,
      tilesMatch: authority.crystalSim.amount.every((n, i) => n === replica.crystalSim.amount[i]),
    };
  } finally {
    guest.close();
    host.close();
  }
}

runToolMain(async () => {
  const jsonHost = process.argv.includes('--json-host');
  const jsonGuest = process.argv.includes('--json-guest');
  const stress = process.argv.includes('--stress');
  const result = await runInLocalPage(localMatch, { jsonHost, jsonGuest, stress });
  console.log(JSON.stringify(result, null, 2));
  if (jsonGuest || jsonHost) assert.equal(result.binaryFrames, 0);
  else assert.ok(result.binaryFrames >= result.received, 'expected binary snapshots on the data channel');
  if (stress) assert.equal(result.peakAtStart, 504);
  assert.equal(result.ack, 'applied');
  assert.equal(result.commands, 1);
  assert.equal(result.sent, 60);
  assert.equal(result.received, result.sent);
  assert.equal(result.rejected, 0);
  assert.equal(result.errors, 0);
  assert.ok(result.deltas > 0 && result.keyframes > 0);
  assert.equal(result.hostUnits, result.guestUnits);
  assert.ok(result.tilesMatch);
});
