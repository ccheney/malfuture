import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import middleware, { resolveMiddlewareTarget } from '../middleware.js';
import { shouldCopyStaticAsset } from '../vite.config.js';
import { MAPS, SIM_DT } from '../src/game/config.js';
import { FACTION_LORE, PLAYABLE_FACTIONS } from '../src/game/factionLore.js';
import { parseVoiceCommand } from '../src/game/voiceCommander.js';
import { ARCHETYPE_THEMES } from '../src/game/map/mapThemes.js';
import { localizeHtmlDocument, localizeManifest } from '../src/i18n/buildHtml.js';
import { getVoiceGrammar } from '../src/i18n/voiceGrammar.js';
import { generateMap } from '../src/game/mapGen.js';
import { computeSimCheckpointHash, type ReplaySimLike } from '../src/game/replayManager.js';
import { formatSimTextFallback, popupText, SIM_TEXT_TEMPLATES, simText } from '../src/game/simTextKeys.js';
import { emitWorldPopup } from '../src/game/worldSystemHelpers.js';
import { Simulation } from '../src/game/simulation.js';
import { MAPGEN_VERSION, type Place } from '../src/game/types.js';
import { NetSession, type NetChatMessage, type NetKickCode, type NetRoomLike } from '../src/net/netSync.js';
import {
  SUPPORTED_LOCALES,
  formatCredits,
  formatDisasterLabel,
  formatDisasterSubtitle,
  formatDoomsdayAnnouncement,
  formatList,
  formatNetKickReason,
  formatNetSystemChat,
  formatNumber,
  formatPathBlockedReason,
  formatPlaceName,
  formatSimAlert,
  formatSimPopup,
  getLocale,
  getLocalizedMapIntro,
  initI18n,
  loadLocaleCatalog,
  negotiateLocale,
  normalizeLocaleTag,
  parseAcceptLanguage,
  pseudoLocalize,
  resolveClientLocale,
  resolveQueryLocale,
  resolveRequestLocale,
  setActiveCatalog,
  setLocaleForTest,
  t,
  tPlural,
  type SupportedLocale,
} from '../src/i18n/index.js';

function extractPlaceholders(str: string): string[] {
  return [...new Set([...str.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]))].sort();
}

test('normalizeLocaleTag handles BCP-47, POSIX, script-aware Chinese, and qps pseudo-locale', () => {
  assert.equal(normalizeLocaleTag('en-US'), 'en');
  assert.equal(normalizeLocaleTag('en_GB.UTF-8'), 'en');
  assert.equal(normalizeLocaleTag('zh-Hans-CN'), 'zh-CN');
  assert.equal(normalizeLocaleTag('zh-Hant-TW'), 'zh-CN');
  assert.equal(normalizeLocaleTag('zh_SG'), 'zh-CN');
  assert.equal(normalizeLocaleTag('ru_RU.UTF-8'), 'ru');
  assert.equal(normalizeLocaleTag('de-AT@euro'), 'de');
  assert.equal(normalizeLocaleTag('es-419'), 'es');
  assert.equal(normalizeLocaleTag('ko-KR'), 'ko');
  assert.equal(normalizeLocaleTag('ja-JP'), 'ja');
  assert.equal(normalizeLocaleTag('uk-UA'), 'uk');
  assert.equal(normalizeLocaleTag('uk_UA.UTF-8'), 'uk');
  assert.equal(normalizeLocaleTag('C.UTF-8'), null);
  assert.equal(normalizeLocaleTag('fr-FR'), null);
  assert.equal(normalizeLocaleTag('qps'), null);
  assert.equal(normalizeLocaleTag('qps', { allowPseudo: true }), 'qps');
  assert.equal(normalizeLocaleTag('en-XA', { allowPseudo: true }), 'qps');
});

test('parseAcceptLanguage respects RFC 9110 q-weights and excludes q=0', () => {
  assert.deepEqual(parseAcceptLanguage('fr-FR, ko-KR;q=0.9, en;q=0.5, de;q=0'), ['fr-FR', 'ko-KR', 'en']);
  assert.equal(
    resolveRequestLocale({
      url: 'https://malfuture.com/',
      acceptLanguage: 'fr-FR, ja-JP;q=0.7, ru-RU;q=0.9, en;q=0.5',
    }),
    'ru'
  );
  assert.equal(
    resolveRequestLocale({
      url: 'https://malfuture.com/?lang=ko',
      acceptLanguage: 'de-DE, de;q=0.9',
    }),
    'ko'
  );
  assert.equal(
    resolveRequestLocale({
      url: 'https://malfuture.com/?lang=qps',
      acceptLanguage: 'ja-JP',
    }),
    'qps'
  );
  assert.equal(negotiateLocale(['pt-BR', 'es-MX']), 'es');
});

test('resolveClientLocale precedence: ?lang > Tauri OS locale > navigator.languages > navigator.language > en', () => {
  assert.equal(resolveQueryLocale('?replay=abc&lang=ja'), 'ja');
  assert.equal(
    resolveClientLocale({
      search: '?lang=de',
      systemLocale: 'ko-KR',
      navigatorLanguages: ['zh-CN'],
    }),
    'de'
  );
  assert.equal(
    resolveClientLocale({
      search: '',
      systemLocale: 'ko_KR.UTF-8',
      navigatorLanguages: ['en-US'],
    }),
    'ko'
  );
  assert.equal(
    resolveClientLocale({
      search: '',
      systemLocale: null,
      navigatorLanguages: ['fr-FR', 'zh-Hans'],
      navigatorLanguage: 'en-US',
    }),
    'zh-CN'
  );
  assert.equal(resolveClientLocale({}), 'en');
});

test('pseudoLocalize preserves placeholders and wraps strings in brackets with expansion', () => {
  const out = pseudoLocalize('Hello {name}, build {count} tanks');
  assert.ok(out.startsWith('[') && out.endsWith(']'));
  assert.ok(out.includes('{name}'));
  assert.ok(out.includes('{count}'));
  assert.ok(out.length > 'Hello {name}, build {count} tanks'.length + 5);
});

test('CLDR plural rules and Intl formatters work across English, Russian, and Korean', async () => {
  try {
    setActiveCatalog(
      'ru',
      {
        'test.units_one': '{count} юнит',
        'test.units_few': '{count} юнита',
        'test.units_many': '{count} юнитов',
        'test.units_other': '{count} юнита',
      },
      {
        'test.units_one': '{count} unit',
        'test.units_other': '{count} units',
      }
    );
    assert.equal(tPlural('test.units', 1), '1 юнит');
    assert.equal(tPlural('test.units', 2), '2 юнита');
    assert.equal(tPlural('test.units', 5), '5 юнитов');
    assert.equal(tPlural('test.units', 21), '21 юнит');
    assert.ok(formatNumber(12500).includes('12'));
    assert.ok(formatCredits(2500).startsWith('$'));
    assert.ok(formatList(['A', 'B', 'C']).includes('A'));

    await setLocaleForTest('ko');
    assert.equal(getLocale(), 'ko');
    assert.equal(t('updateNotice.updateBtn'), '업데이트');

    await setLocaleForTest('qps');
    assert.ok(t('updateNotice.updateBtn').startsWith('['));
  } finally {
    await initI18n({ locale: 'en', applyDom: false });
  }
});

test('world rewards, launch messages and faction names follow the viewer locale without mutating events', async () => {
  const world = { popups: [] as Record<string, unknown>[] };
  emitWorldPopup(world, popupText('economy.rawScrapPopup', { amount: 18 }), 3, 4);
  emitWorldPopup(world, popupText('popup.socketed', { count: 2, cap: 3 }), 3, 4);
  emitWorldPopup(world, popupText('popup.stageSeparation'), 3, 4);
  const yard = popupText('popup.popCap', { name: 'BROOD HUB', buildingId: 'yard', faction: 'chitin' });
  const initial = JSON.stringify([world, yard]);
  const en = await loadLocaleCatalog('en');
  for (const [key, template] of Object.entries(SIM_TEXT_TEMPLATES)) {
    if (key.startsWith('popup.')) assert.equal(en[`sim.${key}`], template, key);
  }
  try {
    for (const locale of SUPPORTED_LOCALES) {
      await setLocaleForTest(locale);
      const [reward, socket, stage] = world.popups.map(formatSimPopup);
      assert.ok(reward.includes('18') && socket.includes('2/3'));
      assert.equal(stage, t('sim.popup.stageSeparation'));
      assert.ok(formatSimPopup(yard).includes(t('lore.chitin.building.yard.short').toUpperCase()), locale);
      if (locale !== 'en') {
        assert.notEqual(reward, '+18 SCRAP');
        assert.notEqual(stage, 'STAGE SEPARATION');
      }
      assert.equal(JSON.stringify([world, yard]), initial);
    }
  } finally {
    await initI18n({ locale: 'en', applyDom: false });
  }
});

test('every preset and procedural theme has its own localized story for the opening card', async () => {
  const presets = Object.keys(MAPS).filter((id) => id !== 'procedural');
  const themes = Object.keys(ARCHETYPE_THEMES);
  try {
    for (const locale of SUPPORTED_LOCALES) {
      await setLocaleForTest(locale);
      const catalog = await loadLocaleCatalog(locale);
      const stories = new Set<string>();
      for (const id of [...presets, ...themes]) {
        const line = themes.includes(id) ? getLocalizedMapIntro('procedural', id) : getLocalizedMapIntro(id);
        const key = `maps.theme.${id}`;
        assert.equal(line, catalog[`${key}.intro`], `${locale} / ${id}`);
        assert.notEqual(line, catalog[`${key}.desc`], 'the card should not repeat the map browser');
        assert.ok(line.trim().length > 0 && !stories.has(line), `${locale} / ${id}`);
        stories.add(line);
      }
      assert.equal(getLocalizedMapIntro('procedural'), getLocalizedMapIntro('procedural', 'wasteland'));
    }
  } finally {
    await initI18n({ locale: 'en', applyDom: false });
  }
});

test('all 8 launch locale catalogs have exact key parity and placeholder parity with English', async () => {
  const en = await loadLocaleCatalog('en');
  const enKeys = Object.keys(en).sort();
  assert.ok(enKeys.length > 0, 'English catalog must not be empty');

  for (const loc of SUPPORTED_LOCALES) {
    const cat = await loadLocaleCatalog(loc);
    const keys = Object.keys(cat).sort();
    const missing = enKeys.filter((k) => !(k in cat));
    const extra = keys.filter((k) => !(k in en));
    assert.deepEqual(missing, [], `Locale ${loc} is missing keys: ${missing.slice(0, 10).join(', ')}`);
    assert.deepEqual(extra, [], `Locale ${loc} has orphan keys: ${extra.slice(0, 10).join(', ')}`);

    for (const k of enKeys) {
      const enVal = en[k];
      const locVal = cat[k];
      assert.ok(typeof locVal === 'string' && locVal.trim().length > 0, `Empty value for ${loc}:${k}`);
      assert.deepEqual(
        extractPlaceholders(locVal),
        extractPlaceholders(enVal),
        `Placeholder mismatch for ${loc}:${k} (en="${enVal}", ${loc}="${locVal}")`
      );
    }
  }
});

const NON_EN_LOCALES: readonly SupportedLocale[] = ['ko', 'zh-CN', 'ru', 'de', 'es', 'ja', 'uk'];

function createLinkedPairRooms(): {
  hostRoom: NetRoomLike;
  guestRoom: NetRoomLike;
  kicksSent: Array<{ peerId: string; msg: Record<string, unknown> }>;
} {
  const kicksSent: Array<{ peerId: string; msg: Record<string, unknown> }> = [];
  let guestRoomRef: NetRoomLike | null = null;
  const hostRoom: NetRoomLike = {
    localPeerId: 'host-0',
    roomCode: 'I18N1',
    peers: new Map(),
    async hostRoom() {
      return { roomCode: 'I18N1', peerId: 'host-0' };
    },
    send(peerId, msg) {
      if (msg.t === 'kicked') kicksSent.push({ peerId, msg });
      if (peerId === 'guest-1') {
        guestRoomRef?.onMessage?.('host-0', JSON.parse(JSON.stringify(msg)) as Record<string, unknown>);
      }
      return true;
    },
    broadcast(msg) {
      guestRoomRef?.onMessage?.('host-0', JSON.parse(JSON.stringify(msg)) as Record<string, unknown>);
      return 1;
    },
    sendToHost() {
      return true;
    },
    getPeers() {
      return [];
    },
    getRttMs() {
      return 12;
    },
  };
  const guestRoom: NetRoomLike = {
    localPeerId: 'guest-1',
    roomCode: 'I18N1',
    peers: new Map(),
    async joinRoom() {
      return { roomCode: 'I18N1', peerId: 'guest-1' };
    },
    send() {
      return true;
    },
    broadcast() {
      return 0;
    },
    sendToHost(msg) {
      hostRoom.onMessage?.('guest-1', JSON.parse(JSON.stringify(msg)) as Record<string, unknown>);
      return true;
    },
    getPeers() {
      return [];
    },
    getRttMs() {
      return 12;
    },
  };
  guestRoomRef = guestRoom;
  return { hostRoom, guestRoom, kicksSent };
}

function runDoomsdayAndDisasterScenario(seed: number): Simulation {
  const map = generateMap('rustbasin', seed);
  const sim = new Simulation(map as never, {
    seed,
    enableAI: false,
    gameMode: 'superweapon_race',
    superweaponConfig: {
      economyPace: 'fast',
      catalystCap: 2,
      catalystCooldownSec: 45,
      wonderCountdownSec: 180,
      globalTelemetry: true,
    },
  });
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard, 'Expected team 0 yard');
  sim.placeBuilding(0, 'power', yard.tx + 4, yard.tz, { free: true, instant: true, ignoreInfluence: true });
  sim.placeBuilding(0, 'power', yard.tx + 7, yard.tz, { free: true, instant: true, ignoreInfluence: true });
  sim.placeBuilding(0, 'superweapon', yard.tx + 4, yard.tz + 4, { free: true, instant: true, ignoreInfluence: true });
  sim.recalculateEconomy();
  for (let i = 0; i < 4; i++) sim.step(SIM_DT);
  assert.equal(sim.doomsday?.launchCatalystStrike(0, 120, 120), true, 'Expected Doomsday launch');
  sim.disasters.triggerDisaster?.('ion_storm', { wx: 100, wz: 100 });
  for (let i = 0; i < 6; i++) sim.step(SIM_DT);
  return sim;
}

test('cross-locale multiplayer determinism: Host (en) & Guests (ko/zh-CN/ru/de/es/ja) share identical checkpoint hashes and localize structured wire events', async () => {
  try {
    await setLocaleForTest('en');
    const hostSim = runDoomsdayAndDisasterScenario(4242);
    const hostHash = computeSimCheckpointHash(hostSim as unknown as ReplaySimLike);
    const hostSnap = JSON.parse(JSON.stringify(hostSim.packNetSnapshot(0)));

    // Wire hygiene: Doomsday announcements & Disasters transmit structured keys/metadata, not raw English labels
    const wireAnns = (hostSnap.doomsday as { announcements?: unknown[][] })?.announcements ?? [];
    assert.ok(wireAnns.length >= 2, 'Expected structured Doomsday wire announcements');
    for (const row of wireAnns) {
      assert.equal(row[7], '', 'Doomsday wire tuple must not force host English label onto guests');
    }
    const launchWireRow = wireAnns.find((r) => r[1] === 'doomsday_launch');
    assert.ok(launchWireRow && typeof launchWireRow[10] === 'number', 'doomsday_launch wire row must carry windupSec');

    const wireDisaster = (hostSnap.disasters as { activeDisaster?: Record<string, unknown> })?.activeDisaster;
    assert.equal(wireDisaster?.type, 'ion_storm');
    assert.equal(wireDisaster?.textKey, 'disaster.ion_storm.label');
    assert.equal('label' in (wireDisaster || {}), false, 'Disaster wire snapshot must not force host English label');

    const enBuilt = formatDoomsdayAnnouncement({ kind: 'doomsday_built', teamId: 0, faction: 'ironbloom' });
    const enLaunch = formatDoomsdayAnnouncement({
      kind: 'doomsday_launch',
      teamId: 0,
      faction: 'ironbloom',
      windupSec: 2.5,
    });
    const enDisaster = formatDisasterLabel('ion_storm');
    const enSubtitle = formatDisasterSubtitle('ion_storm');
    const enBlocked = formatPathBlockedReason('no_path');

    // Verify deterministic Place.nameParts metadata without altering English place names
    const worldPlaces = ((hostSim.map.worldGraph as { places?: Place[] } | undefined)?.places ?? []) as Place[];
    const portalPlace = worldPlaces.find((p) => p.nameParts?.cardinal);
    assert.ok(portalPlace && portalPlace.nameParts?.tokenKey, 'Expected seeded Place.nameParts metadata');
    assert.equal(formatPlaceName(portalPlace), portalPlace.name, 'English formatPlaceName preserves canonical name');
    const northWestPortal: Place = {
      id: 999,
      kind: 'portal',
      tx: 10,
      tz: 10,
      name: 'North-West Gate',
      nameParts: { tokenKey: 'portal.cardinal_noun', cardinal: 'North-West', nounIdx: 0, isSolarpunk: false },
    };
    assert.equal(formatPlaceName(northWestPortal), 'North-West Gate');

    for (const loc of NON_EN_LOCALES) {
      await setLocaleForTest(loc);
      assert.equal(getLocale(), loc);

      // 1. Independent peer simulation in non-English locale produces bit-identical checkpoint hash
      const peerSim = runDoomsdayAndDisasterScenario(4242);
      assert.equal(
        computeSimCheckpointHash(peerSim as unknown as ReplaySimLike),
        hostHash,
        `Simulation checkpoint hash drifted in locale ${loc}`
      );

      // 2. Guest applying host snapshot receives structured events and formats them in its own locale
      const guestSim = new Simulation(generateMap('rustbasin', 4242) as never, {
        seed: 4242,
        enableAI: false,
        isNetClient: true,
        gameMode: 'superweapon_race',
      });
      assert.equal(guestSim.applyNetSnapshot(JSON.parse(JSON.stringify(hostSnap))), true);

      const guestDoom = guestSim.doomsday?.getState(1);
      const guestLaunch = guestDoom?.announcements.find((a) => a.kind === 'doomsday_launch');
      assert.ok(guestLaunch, `Guest in ${loc} must reconstruct doomsday_launch announcement`);
      assert.equal(guestLaunch.teamId, 0);
      assert.equal(guestLaunch.windupSec, 2.5);

      const locLaunch = formatDoomsdayAnnouncement(guestLaunch);
      assert.notEqual(locLaunch, enLaunch, `doomsday_launch must localize in ${loc}`);
      assert.ok(locLaunch.includes('2.5'), `doomsday_launch in ${loc} must interpolate windup`);

      const guestBuilt = guestDoom?.announcements.find((a) => a.kind === 'doomsday_built');
      assert.ok(guestBuilt);
      if (loc !== 'de') {
        assert.notEqual(formatDoomsdayAnnouncement(guestBuilt), enBuilt, `doomsday_built must localize in ${loc}`);
      }

      assert.ok(guestSim.disasters.activeDisaster);
      assert.equal(guestSim.disasters.activeDisaster.type, 'ion_storm');
      assert.notEqual(formatDisasterLabel(guestSim.disasters.activeDisaster), enDisaster);
      assert.notEqual(formatDisasterSubtitle(guestSim.disasters.cinematic!), enSubtitle);
      assert.notEqual(formatPathBlockedReason('no_path'), enBlocked);

      const locPopup = formatSimPopup({ textKey: 'worker.pathBlockedPopup', text: 'PATH BLOCKED!' });
      assert.notEqual(locPopup, 'PATH BLOCKED!', `Popup must localize in ${loc}`);
      const locAlert = formatSimAlert({ textKey: 'alert.baseUnderAttack', message: 'BASE UNDER ATTACK!' });
      assert.notEqual(locAlert, 'BASE UNDER ATTACK!', `Alert must localize in ${loc}`);
      assert.notEqual(
        formatPlaceName(northWestPortal),
        northWestPortal.name,
        `Cardinal place name must localize in ${loc}`
      );
    }

    // 3. Tactical Gauntlet net snapshots serialize sectorId, objectiveId, and checkpointId alongside labels
    await setLocaleForTest('en');
    const gSim = new Simulation(generateMap('gauntlet_blackout', 707) as never, {
      seed: 707,
      enableAI: false,
      gameMode: 'tactical_gauntlet',
    });
    const gSnap = JSON.parse(JSON.stringify(gSim.packNetSnapshot(0)));
    const gWire = gSnap.tacticalGauntlet as {
      objectives?: Array<{ id?: string; objectiveId?: string }>;
      checkpoints?: Array<{ id?: string; checkpointId?: string }>;
      sectors?: Array<{ id?: string; sectorId?: string }>;
    };
    assert.ok(gWire?.objectives?.length && gWire.objectives.every((o) => o.objectiveId === o.id));
    assert.ok(gWire?.checkpoints?.length && gWire.checkpoints.every((c) => c.checkpointId === c.id));
    assert.ok(gWire?.sectors?.length && gWire.sectors.every((s) => s.sectorId === s.id));

    const gRestored = new Simulation(generateMap('gauntlet_blackout', 707) as never, {
      seed: 707,
      enableAI: false,
      gameMode: 'tactical_gauntlet',
    });
    assert.equal(gRestored.restoreState(JSON.parse(JSON.stringify(gSim.serializeState()))), true);
    assert.equal(
      computeSimCheckpointHash(gRestored as unknown as ReplaySimLike),
      computeSimCheckpointHash(gSim as unknown as ReplaySimLike)
    );

    // 4. NetSession structured systemEvent chat & structured kick codes localize across all 6 non-English locales
    const { hostRoom, guestRoom, kicksSent } = createLinkedPairRooms();
    const guestChats: NetChatMessage[] = [];
    const guestKickCodes: Array<NetKickCode | undefined> = [];

    const hostNet = new NetSession({ room: hostRoom, callsign: 'HostCmd' });
    const guestNet = new NetSession({
      room: guestRoom,
      callsign: 'GuestAlpha',
      onChat: (m) => guestChats.push(m),
      onHostDisconnected: (_reason, code) => guestKickCodes.push(code),
    });

    await hostNet.host('HostCmd');
    await guestNet.join('I18N1', 'GuestAlpha');
    hostNet._handleGuestHello('guest-1', { t: 'hello', name: 'GuestAlpha', mapgenVersion: MAPGEN_VERSION });
    const joinMsg = guestChats.find((m) => m.systemEvent?.kind === 'peer_joined');
    assert.ok(joinMsg && joinMsg.systemEvent, 'Join system chat must carry structured systemEvent');
    assert.equal(joinMsg.systemEvent.name, 'GuestAlpha');
    assert.equal(joinMsg.systemEvent.slotIndex, 1);

    // Kick guest by replacing human slot with AI
    hostNet.updateHostSlot(1, { type: 'ai' });
    assert.equal(kicksSent.length, 1);
    assert.equal(kicksSent[0].msg.code, 'REMOVED_BY_HOST');
    assert.equal(guestNet.lastKickCode, 'REMOVED_BY_HOST');
    assert.equal(guestKickCodes[0], 'REMOVED_BY_HOST');

    const sampleEvents: NetChatMessage[] = [
      joinMsg,
      {
        ...joinMsg,
        systemEvent: { kind: 'peer_left', name: 'GuestAlpha', slotIndex: 1 },
        text: 'GuestAlpha left the lobby.',
      },
      {
        ...joinMsg,
        systemEvent: { kind: 'peer_reconnected', name: 'GuestAlpha', slotIndex: 1 },
        text: 'GuestAlpha reconnected — reclaimed Slot 2.',
      },
      {
        ...joinMsg,
        systemEvent: { kind: 'ai_takeover', name: 'GuestAlpha', slotIndex: 1 },
        text: 'GuestAlpha disconnected — AI Commander (Normal) took over Slot 2.',
      },
    ];
    const kickCodes: NetKickCode[] = ['HOST_RECLAIMED_SLOT', 'PLAYER_COUNT_REDUCED', 'REMOVED_BY_HOST', 'REMOVED'];

    assert.equal(formatSimTextFallback(simText('net.kick.REMOVED_BY_HOST')), 'Removed by host');
    for (const loc of NON_EN_LOCALES) {
      await setLocaleForTest(loc);
      for (const evMsg of sampleEvents) {
        const localized = formatNetSystemChat(evMsg);
        assert.notEqual(localized, evMsg.text, `System chat ${evMsg.systemEvent?.kind} must localize in ${loc}`);
        assert.ok(localized.includes('GuestAlpha'), `Localized system chat in ${loc} must keep player name`);
      }
      for (const code of kickCodes) {
        const enFallback = formatSimTextFallback(simText(`net.kick.${code}`));
        const localized = formatNetKickReason(code);
        assert.notEqual(localized, enFallback, `Kick code ${code} must localize in ${loc}`);
      }
    }
  } finally {
    await initI18n({ locale: 'en', applyDom: false });
  }
});

test('Vercel Edge middleware rewrites / and /manifest.webmanifest by ?lang= and Accept-Language with Vary', () => {
  const jaReq = new Request('https://malfuture.com/', {
    headers: { 'accept-language': 'fr-FR, ja-JP;q=0.9, en;q=0.5' },
  });
  const jaTarget = resolveMiddlewareTarget(jaReq);
  assert.equal(jaTarget.locale, 'ja');
  assert.equal(jaTarget.targetPath, '/_i18n/ja/index.html');
  const jaRes = middleware(jaReq);
  assert.equal(jaRes.headers.get('x-malfuture-locale'), 'ja');
  assert.equal(jaRes.headers.get('vary'), 'Accept-Language');
  assert.equal(jaRes.headers.get('x-middleware-rewrite'), 'https://malfuture.com/_i18n/ja/index.html');

  const overrideReq = new Request('https://malfuture.com/manifest.webmanifest?lang=ko', {
    headers: { 'accept-language': 'de-DE, de;q=0.9' },
  });
  const overrideRes = middleware(overrideReq);
  assert.equal(overrideRes.headers.get('x-malfuture-locale'), 'ko');
  assert.equal(
    overrideRes.headers.get('x-middleware-rewrite'),
    'https://malfuture.com/_i18n/ko/manifest.webmanifest?lang=ko'
  );

  const qpsReq = new Request('https://malfuture.com/?lang=qps');
  assert.equal(resolveMiddlewareTarget(qpsReq).locale, 'en');
});

test('build-time HTML/manifest localizer and slim per-locale Tauri asset filter work across all 8 locales', async () => {
  const rootDir = resolve(import.meta.dirname, '..');
  const rawHtml = readFileSync(join(rootDir, 'index.html'), 'utf8');
  const rawManifest = readFileSync(join(rootDir, 'manifest.webmanifest'), 'utf8');
  const assetsDir = join(rootDir, 'assets');

  for (const loc of SUPPORTED_LOCALES) {
    const cat = await loadLocaleCatalog(loc);
    const localizedHtml = localizeHtmlDocument(rawHtml, loc, cat, {
      rootRelativeAssets: true,
      manifestHref: `/_i18n/${loc}/manifest.webmanifest`,
    });
    assert.ok(localizedHtml.includes(`<html lang="${loc}"`), `Localized HTML must set lang="${loc}"`);
    assert.ok(
      localizedHtml.includes(`https://malfuture.com/assets/og/og-image-${loc}.png`),
      `Localized HTML must reference og-image-${loc}.png`
    );
    assert.ok(localizedHtml.includes(`"inLanguage": "${loc}"`), `Localized HTML JSON-LD must set inLanguage="${loc}"`);
    assert.ok(
      localizedHtml.includes(`href="/_i18n/${loc}/manifest.webmanifest"`),
      `Localized HTML must point manifest to /_i18n/${loc}/manifest.webmanifest`
    );

    const manifest = JSON.parse(localizeManifest(rawManifest, loc, cat)) as { lang?: string; name?: string };
    assert.equal(manifest.lang, loc);
    assert.ok(manifest.name && manifest.name.includes('MALFUTURE'));

    const voice = join(assetsDir, `sfx/voices/${loc}/ironbloom/unit_ready.mp3`);
    const preview = join(assetsDir, `og/og-image-${loc}.png`);
    assert.equal(shouldCopyStaticAsset(voice, assetsDir, null, true), true);
    assert.equal(shouldCopyStaticAsset(preview, assetsDir, null, true), false);
    assert.equal(shouldCopyStaticAsset(preview, assetsDir, null), true);
    // Slim Tauri build filter: keeps target locale's voices & OG card, prunes other locales
    assert.equal(
      shouldCopyStaticAsset(join(assetsDir, `sfx/voices/${loc}/ironbloom/unit_ready.mp3`), assetsDir, loc),
      true
    );
    assert.equal(shouldCopyStaticAsset(join(assetsDir, `og/og-image-${loc}.png`), assetsDir, loc), true);
    const other = SUPPORTED_LOCALES.find((l) => l !== loc)!;
    assert.equal(
      shouldCopyStaticAsset(join(assetsDir, `sfx/voices/${other}/ironbloom/unit_ready.mp3`), assetsDir, loc),
      false
    );
    assert.equal(shouldCopyStaticAsset(join(assetsDir, `og/og-image-${other}.png`), assetsDir, loc), false);
    // Web build (bundleLocale = null) keeps every locale
    assert.equal(
      shouldCopyStaticAsset(join(assetsDir, `sfx/voices/${other}/ironbloom/unit_ready.mp3`), assetsDir, null),
      true
    );
  }
});

test('all locales distinguish the five logistics rigs and drones and show the fleet command bonuses', async () => {
  for (const locale of SUPPORTED_LOCALES) {
    const catalog = await loadLocaleCatalog(locale);
    const rigs = new Set<string>();
    const drones = new Set<string>();
    for (const faction of PLAYABLE_FACTIONS) {
      const prefix = `lore.${faction}.unit`;
      rigs.add(catalog[`${prefix}.logistics.name`]);
      drones.add(catalog[`${prefix}.logistics.drone`]);
      const desc = catalog[`${prefix}.leviathan.desc`];
      for (const value of ['15', '30', '25', '20']) {
        assert.ok(desc.includes(value), `${locale} ${faction} missing command value ${value}`);
      }
      if (locale === 'en') {
        const units = FACTION_LORE[faction].units;
        assert.equal(catalog[`${prefix}.logistics.desc`], units.logistics.desc);
        assert.equal(desc, units.leviathan.desc);
      }
    }
    assert.equal(rigs.size, PLAYABLE_FACTIONS.length, locale);
    assert.equal(drones.size, PLAYABLE_FACTIONS.length, locale);
  }
});

test('localized spoken production orders recognize support roles and faction names', async () => {
  try {
    for (const locale of SUPPORTED_LOCALES) {
      await setLocaleForTest(locale);
      const grammar = getVoiceGrammar(locale);
      for (const type of ['logistics', 'leviathan']) {
        const aliases = grammar.unitAliases.filter(([, id]) => id === type).map(([alias]) => alias);
        assert.ok(aliases.length > 0, `${locale} ${type} lacks a voice alias`);
        const names = PLAYABLE_FACTIONS.map((f) => t(`lore.${f}.unit.${type}.name`));
        for (const name of [...aliases, ...names]) {
          const command = `${grammar.verbs.train[0]} ${name}`;
          assert.equal(parseVoiceCommand(command)?.params.unitType, type, `${locale} ${command}`);
        }
      }
    }
  } finally {
    await initI18n({ locale: 'en', applyDom: false });
  }
});

test('hard lore invariants stay verbatim across all 8 launch locales', async () => {
  for (const loc of SUPPORTED_LOCALES) {
    const cat = await loadLocaleCatalog(loc);
    assert.equal(cat['lore.ironbloom.unit.scout.name'], 'Cybertruck', `${loc} Ironbloom scout must stay Cybertruck`);
    assert.equal(
      cat['lore.ironbloom.unit.scout.short'],
      'CYBERTRUCK',
      `${loc} Ironbloom scout short must stay CYBERTRUCK`
    );
    assert.ok(cat['meta.title'].includes('MALFUTURE'), `${loc} meta.title must include MALFUTURE`);
  }
});

test('OS-specific desktop download labels and tooltips preserve exact platform brand names across all 8 locales', async () => {
  for (const loc of SUPPORTED_LOCALES) {
    const cat = await loadLocaleCatalog(loc);
    assert.ok(cat['html.splash.downloadDesktopBtn'].trim().length > 0, `${loc} missing generic desktop download label`);
    assert.ok(
      cat['html.splash.downloadDesktopBtnMacos'].includes('macOS'),
      `${loc} macOS download label must include macOS`
    );
    assert.ok(
      cat['html.splash.downloadDesktopBtnWindows'].includes('Windows'),
      `${loc} Windows download label must include Windows`
    );
    assert.ok(
      cat['html.splash.downloadDesktopBtnLinux'].includes('Linux'),
      `${loc} Linux download label must include Linux`
    );
    assert.ok(
      cat['html.splash.downloadDesktopTitleMacos'].includes('macOS'),
      `${loc} macOS download tooltip must include macOS`
    );
    assert.ok(
      cat['html.splash.downloadDesktopTitleWindows'].includes('Windows'),
      `${loc} Windows download tooltip must include Windows`
    );
    assert.ok(
      cat['html.splash.downloadDesktopTitleLinux'].includes('Linux'),
      `${loc} Linux download tooltip must include Linux`
    );
    assert.ok(
      cat['html.splash.downloadDesktopTitleGeneric'].includes('MALFUTURE'),
      `${loc} generic download tooltip must include MALFUTURE`
    );
  }
});

test('voice batch splitter resets PTS via atrim+asetpts before afade and all 8 locales ship audible voice clips', () => {
  const rootDir = resolve(import.meta.dirname, '..');
  const splitSrc = readFileSync(join(rootDir, 'tools/split-voice-batch.mjs'), 'utf8');
  assert.ok(splitSrc.includes('atrim=start='), 'split-voice-batch must trim inside filtergraph with atrim');
  assert.ok(splitSrc.includes('asetpts=PTS-STARTPTS'), 'split-voice-batch must reset PTS before afade');
  assert.ok(splitSrc.includes('volumedetect'), 'split-voice-batch must verify output peak volume');

  const ffmpegProbe = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' });
  const hasFfmpeg = ffmpegProbe.status === 0;
  for (const loc of SUPPORTED_LOCALES) {
    for (const cue of ['construction_complete', 'unit_ready', 'under_attack']) {
      const clipPath = join(rootDir, `assets/sfx/voices/${loc}/ironbloom/${cue}.mp3`);
      assert.ok(existsSync(clipPath), `missing localized voice clip: ${clipPath}`);
      if (hasFfmpeg) {
        const vol = spawnSync('ffmpeg', ['-v', 'info', '-i', clipPath, '-af', 'volumedetect', '-f', 'null', '-'], {
          encoding: 'utf8',
        });
        const match = /max_volume:\s*(-?\d+(?:\.\d+)?)\s*dB/.exec(vol.stderr || '');
        const peakDb = match ? Number(match[1]) : -91;
        assert.ok(
          Number.isFinite(peakDb) && peakDb > -30,
          `Localized voice clip ${loc}/ironbloom/${cue}.mp3 must be audible (got peak ${peakDb} dB)`
        );
      }
    }
  }
});
