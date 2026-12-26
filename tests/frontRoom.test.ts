import { uiSources } from './uiSource.js';
import { describe, test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { getTeamColor } from '../src/assets/palette.js';
import { DialogsController } from '../src/ui/dialogs.js';
import { computeRoomReadySummary, formatFastLinkBadge, formatRoomStatusPill } from '../src/ui/frontRoom.js';
import {
  buildModeToggleNav,
  installFrontHarness,
  overrideGlobals,
  readRepoFile,
  type FrontFakeElement,
} from './uiBatchHelpers.js';

function installRoomHarness() {
  const copiedTexts: string[] = [];
  const harness = installFrontHarness({
    elementOpts: { width: 240, height: 240, canvasCtx: 'null' },
    extraWindow: { location: { href: 'https://malfuture.test/', search: '' } },
  });
  const restoreNav = overrideGlobals({
    navigator: {
      clipboard: {
        writeText: (txt: string) => {
          copiedTexts.push(txt);
          return Promise.resolve();
        },
      },
    },
  });
  const { byId, reg, skirmishDialog } = harness;
  const get = (id: string): FrontFakeElement => byId.get(id)!;

  const frontMenu = reg('front-menu', 'section');
  frontMenu.append(
    reg('front-mode-list', 'div'),
    reg('front-menu-top-chrome'),
    reg('btn-front-multiplayer', 'button'),
    reg('btn-front-guided', 'button')
  );

  const matchSetup = reg('match-setup', 'div');
  const setupMpBarSlot = reg('setup-mp-bar-slot');
  const mpBar = reg('mp-bar', 'section');
  mpBar.hidden = true;
  const mpLiveBar = reg('mp-live-bar', 'div', 'mp-row mp-rb');
  mpLiveBar.hidden = true;

  const labeledBtn = (id: string, cls: string, label: string) => {
    const btn = reg(id, 'button', cls);
    const lbl = reg('', 'span', 'mp-btn-label');
    lbl.textContent = label;
    btn.appendChild(lbl);
    return btn;
  };
  const mpRoomCodeBadge = labeledBtn('mp-room-code-badge', 'mp-room-badge nm', 'MALF-XXXX');
  const btnMpCopyCode = labeledBtn('btn-mp-copy-code', 'bt mp-mini-btn', 'COPY CODE');
  const btnMpCopyLink = labeledBtn('btn-mp-copy-link', 'bt mp-mini-btn', 'COPY INVITE LINK');

  const mpStatusPill = reg('mp-status-pill', 'span', 'mp-status-pill mp-pill');
  const mpSnapBadge = reg('mp-snap-badge', 'span', 'mp-pill mp-snap-badge');
  mpSnapBadge.hidden = true;
  const mpBarDivider = reg('mp-bar-divider', 'span', 'mp-vr');
  mpBarDivider.hidden = true;
  const mpPublicGroup = reg('mp-public-group', 'div', 'seg mp-rb-seg');
  mpPublicGroup.hidden = true;
  const btnMpPublicToggle = reg('btn-mp-public-toggle', 'button', 'bt mp-public-toggle');
  btnMpPublicToggle.textContent = 'PUBLIC';
  const btnMpPrivateToggle = reg('btn-mp-private-toggle', 'button', 'bt on');
  btnMpPrivateToggle.textContent = 'PRIVATE';
  mpPublicGroup.append(btnMpPublicToggle, btnMpPrivateToggle);

  const mpSpectatorHostLabel = reg('mp-spectator-host-label', 'span', 'fs-rl3 mp-obs-label');
  mpSpectatorHostLabel.hidden = true;
  const btnMpSpectatorHost = reg('btn-mp-spectator-host', 'button', 'mp-sw', {
    role: 'switch',
    'aria-checked': 'false',
  });
  btnMpSpectatorHost.hidden = true;
  const btnMpSdpToggleLive = reg('btn-mp-sdp-toggle-live', 'button', 'bt mp-manual-btn', {
    'aria-expanded': 'false',
  });
  const btnMpLeave = reg('btn-mp-leave', 'button', 'bt dg mp-leave-btn');

  mpLiveBar.append(
    mpRoomCodeBadge,
    btnMpCopyCode,
    btnMpCopyLink,
    mpStatusPill,
    mpSnapBadge,
    mpBarDivider,
    mpPublicGroup,
    mpSpectatorHostLabel,
    btnMpSpectatorHost,
    btnMpSdpToggleLive,
    btnMpLeave
  );

  const mpCallsignLiveDock = reg('mp-callsign-live-dock');
  mpCallsignLiveDock.hidden = true;
  const mpCallsignLive = reg('mp-callsign-live', 'input', 'fc-cin mp-callsign-live-input');
  mpCallsignLive.value = 'Commander';
  mpCallsignLiveDock.appendChild(mpCallsignLive);

  const setupMpSdpSlot = reg('setup-mp-sdp-slot');
  const mpSdpDrawer = reg('mp-sdp-drawer');
  mpSdpDrawer.hidden = true;
  setupMpSdpSlot.appendChild(mpSdpDrawer);
  mpBar.append(mpLiveBar, mpCallsignLiveDock, setupMpSdpSlot);
  setupMpBarSlot.appendChild(mpBar);

  const modeToggle = buildModeToggleNav(reg, { navCls: '', btnCls: 'fs-mtab' });

  const mapCol = reg('', 'section', 'fs-col-battlefield lobby-theater-panel');
  mapCol.append(
    reg('lobby-siege-include-skirmish', 'input'),
    reg('btn-map-prev', 'button'),
    reg('btn-change-map', 'button'),
    reg('btn-map-next', 'button')
  );

  const mpChatPanel = reg('mp-chat-panel', 'section', 'lobby-panel mp-chat-panel fc-chat');
  mpChatPanel.hidden = true;
  mpChatPanel.append(
    reg('btn-mp-chat-translate', 'button', 'mp-sw on', { role: 'switch', 'aria-checked': 'true' }),
    reg('mp-chat-log', 'div', 'mp-chat-log'),
    reg('mp-chat-input', 'input', 'mp-in mp-chat-input'),
    reg('btn-mp-chat-send', 'button', 'bt mp-chat-send-btn')
  );

  const addSegGroup = (id: string, attr: string, vals: readonly string[]) => {
    const grp = reg(id, 'div');
    for (const v of vals) {
      grp.appendChild(reg('', 'button', 'lobby-seg-btn', { [attr]: v }));
    }
    return grp;
  };
  const optionsPanel = reg('', 'section', 'lobby-panel lobby-options-panel');
  optionsPanel.appendChild(addSegGroup('lobby-credits-group', 'data-credits', ['1000', '1500', '3000', '7500']));

  const siegePanel = reg('lobby-siege-panel', 'section', 'lobby-panel');
  siegePanel.appendChild(
    addSegGroup('siege-variant-group', 'data-siege-variant', ['endless', 'holdout_15', 'holdout_20'])
  );

  const doomsdayPanel = reg('lobby-doomsday-panel', 'section', 'lobby-panel');
  doomsdayPanel.appendChild(addSegGroup('doomsday-cap-group', 'data-doomsday-cap', ['1', '2', 'unlimited']));

  const monolithPanel = reg('lobby-monolith-panel', 'section', 'lobby-panel');
  monolithPanel.append(
    addSegGroup('monolith-role-group', 'data-monolith-role', ['defender', 'attacker']),
    addSegGroup('monolith-duration-group', 'data-monolith-duration', ['900', '1200', '1500'])
  );

  const mutatorsHost = reg('lobby-mutators-host', 'div');
  const mutPanel = reg('', 'div', 'mutator-panel');
  const mutSwitch = reg('mut-relics', 'input', 'mutator-switch', { 'data-mutator': 'relics' });
  mutSwitch.checked = true;
  const mutSeg = reg('', 'button', 'mutator-seg-btn', { 'data-mutator': 'caches', 'data-value': 'standard' });
  mutPanel.append(mutSwitch, mutSeg);
  mutatorsHost.appendChild(mutPanel);

  const mpReadyCount = reg('mp-ready-count', 'span', 'nm mp-ready-count');
  mpReadyCount.hidden = true;
  const mpGuestWaitLabel = reg('mp-guest-wait-label', 'span', 'mp-footer-hint');
  mpGuestWaitLabel.hidden = true;
  const btnMpReady = labeledBtn('btn-mp-ready', 'bt mp-ready-btn', 'READY UP');
  btnMpReady.hidden = true;
  const btnMpLaunch = reg('btn-mp-launch', 'button', 'bt pr fs-dep');
  btnMpLaunch.hidden = true;

  matchSetup.append(
    setupMpBarSlot,
    modeToggle,
    reg('setup-top-chrome'),
    reg('btn-setup-back', 'button'),
    mapCol,
    reg('lobby-roster-count', 'span', 'lb fc-roster-line'),
    reg('lobby-team-presets', 'div', 'seg fc-hdr-seg'),
    reg('lobby-roster-list', 'div', 'fc-roster'),
    reg('lobby-faction-brief', 'section', 'fc-fb'),
    mpChatPanel,
    siegePanel,
    doomsdayPanel,
    monolithPanel,
    optionsPanel,
    mutatorsHost,
    reg('lobby-summary-pill', 'div'),
    mpReadyCount,
    mpGuestWaitLabel,
    btnMpReady,
    btnMpLaunch,
    reg('btn-deploy-skirmish', 'button', 'bt pr fs-dep')
  );

  const frontMp = reg('front-multiplayer', 'section');
  frontMp.append(
    reg('btn-mp-back', 'button'),
    reg('front-mp-top-chrome'),
    reg('mp-callsign', 'input'),
    reg('mp-qm-size'),
    reg('btn-mp-quickmatch', 'button'),
    reg('btn-mp-host', 'button'),
    reg('mp-room-input', 'input'),
    reg('btn-mp-join', 'button'),
    reg('btn-mp-sdp-toggle', 'button'),
    reg('front-mp-sdp-slot'),
    reg('mp-lobby-mode-filters'),
    reg('mp-open-lobbies-list')
  );

  const frontMaps = reg('front-maps', 'section');
  frontMaps.append(reg('front-maps-top-chrome'));

  skirmishDialog.append(
    frontMenu,
    matchSetup,
    frontMaps,
    frontMp,
    reg('lobby-history-badge'),
    reg('btn-lobby-settings', 'button')
  );

  return {
    byId,
    get,
    copiedTexts,
    restore() {
      restoreNav();
      harness.restore();
    },
  };
}

describe('Issue #286: Front-end room setup with room bar, ready states and lobby comms', () => {
  test('index.html and CSS enforce #286 markup, remove #mp-offline-hint, size 1440x900 cleanly, and gate reduced motion', () => {
    const html = readRepoFile('index.html');
    const mpCss = readRepoFile('styles', 'hud', 'multiplayer.css');
    const setupCss = readRepoFile('styles', 'hud', 'frontSetup.css');

    assert.ok(!html.includes('id="mp-offline-hint"'), '#mp-offline-hint removed from index.html');
    assert.ok(!uiSources('dialogs').includes('mpOfflineHint'), 'mpOfflineHint removed from dialogs.ts');

    for (const id of [
      'mp-bar',
      'mp-live-bar',
      'mp-room-code-badge',
      'btn-mp-copy-code',
      'btn-mp-copy-link',
      'mp-status-pill',
      'mp-snap-badge',
      'mp-bar-divider',
      'mp-public-group',
      'btn-mp-public-toggle',
      'btn-mp-private-toggle',
      'mp-spectator-host-label',
      'btn-mp-spectator-host',
      'btn-mp-sdp-toggle-live',
      'btn-mp-leave',
      'mp-callsign-live-dock',
      'mp-callsign-live',
      'mp-chat-panel',
      'mp-chat-log',
      'btn-mp-chat-translate',
      'mp-chat-input',
      'btn-mp-chat-send',
      'mp-ready-count',
      'mp-guest-wait-label',
      'btn-mp-ready',
      'btn-mp-launch',
    ]) {
      assert.equal(html.match(new RegExp(`id="${id}"`, 'g'))?.length, 1, `exactly one #${id} in index.html`);
    }

    // #mp-callsign-live is outside #mp-live-bar (parked in #mp-callsign-live-dock)
    const liveBarStart = html.indexOf('id="mp-live-bar"');
    const dockStart = html.indexOf('id="mp-callsign-live-dock"');
    const callsignLiveAt = html.indexOf('id="mp-callsign-live"');
    assert.ok(liveBarStart > 0 && dockStart > liveBarStart && callsignLiveAt > dockStart);

    // 48px room bar (47px #mp-live-bar + 1px border), 308px preview in room mode, 92px chat log
    assert.match(setupCss, /#setup-mp-bar-slot \.mp-bar \{[\s\S]*?padding:\s*0;/);
    assert.match(mpCss, /#setup-mp-bar-slot \.mp-rb \{[\s\S]*?height:\s*47px;/);
    assert.match(mpCss, /#match-setup\[data-room='true'\] \.fs-pv[\s\S]*?height:\s*308px;/);
    assert.match(mpCss, /#mp-chat-log\.mp-chat-log \{[\s\S]*?height:\s*92px;/);

    // Reduced motion gates in multiplayer.css
    const rmHead = '@media (prefers-reduced-motion: reduce) {';
    const rmStart = mpCss.indexOf(rmHead);
    assert.ok(rmStart >= 0);
    const rmBlock = mpCss.slice(rmStart, mpCss.indexOf('\n}\n', rmStart));
    assert.match(rmBlock, /:where\(:root:not\(\[data-reduced-motion='false'\]\)\) #mp-bar \.mp-sw/);
    assert.match(mpCss, /:root\[data-reduced-motion='true'\] #mp-bar \.mp-sw/);
  });

  test('pure room helpers format status pill, fast link badge, and ready counts', () => {
    assert.deepEqual(
      formatRoomStatusPill({
        isHost: true,
        peerCount: 3,
        humanCount: 4,
        maxSlots: 6,
        rttMs: 38,
        connectionPhase: 'connected',
      }),
      { text: 'CONNECTED · 4/6 · 38MS', isPending: false }
    );
    assert.deepEqual(
      formatRoomStatusPill({
        isHost: true,
        peerCount: 0,
        humanCount: 1,
        maxSlots: 6,
        rttMs: 0,
        connectionPhase: 'hosting',
      }),
      { text: 'HOSTING · 1/6', isPending: false }
    );
    assert.deepEqual(formatFastLinkBadge({ snapNegotiated: true, dataChannelOpenMs: 24 }), {
      text: 'FAST LINK: ON · OPEN 24MS',
      active: true,
    });
    assert.deepEqual(
      computeRoomReadySummary([
        { type: 'human', ready: true },
        { type: 'human', ready: true },
        { type: 'human', ready: false },
        { type: 'ai', ready: true },
        { type: 'human', ready: true },
      ]),
      { readyCount: 3, totalHumans: 4, allReady: false, label: '3 / 4 READY' }
    );
  });

  test('host view: room bar actions, callsign row placement, spectator dock, ready launch gate, and comms XSS safety', () => {
    const dom = installRoomHarness();
    try {
      let publicCalls = 0;
      let spectatorCalls = 0;
      let leaveCalls = 0;
      let launchCalls = 0;
      const mySlotChanges: Array<Record<string, unknown>> = [];
      const hostSlotChanges: Array<{ idx: number; p: Record<string, unknown> }> = [];
      const sentChats: Array<{ text: string; scope?: string }> = [];
      const translateToggles: boolean[] = [];

      const dialogs = new DialogsController({
        onTogglePublicLobby: () => {
          publicCalls++;
        },
        onToggleSpectatorHost: () => {
          spectatorCalls++;
        },
        onLeaveMultiplayer: () => {
          leaveCalls++;
        },
        onMultiplayerLaunch: () => {
          launchCalls++;
        },
        onMultiplayerMySlotChange: (p) => {
          mySlotChanges.push(p as Record<string, unknown>);
        },
        onMultiplayerHostSlotChange: (idx, p) => {
          hostSlotChanges.push({ idx, p: p as Record<string, unknown> });
        },
        onMultiplayerChat: (text, scope) => {
          sentChats.push({ text, scope });
        },
        onToggleChatTranslation: (v) => {
          translateToggles.push(v);
        },
      });

      const make6pSlots = (hostReady = true, guest2Ready = false) => [
        {
          slotIndex: 0,
          type: 'human',
          peerId: 'h',
          name: 'VANTA-7',
          faction: 'ironbloom',
          allianceTeam: 1,
          ready: hostReady,
          colorIndex: 0,
        },
        {
          slotIndex: 1,
          type: 'human',
          peerId: 'g1',
          name: 'KESTREL',
          faction: 'glassbone',
          allianceTeam: 1,
          ready: true,
          colorIndex: 1,
        },
        {
          slotIndex: 2,
          type: 'human',
          peerId: 'g2',
          name: 'ORBWEAVER',
          faction: 'chitin',
          allianceTeam: 1,
          ready: guest2Ready,
          colorIndex: 2,
        },
        {
          slotIndex: 3,
          type: 'ai',
          name: 'AI 4',
          faction: 'aurelia',
          aiDifficulty: 'hard',
          allianceTeam: 2,
          ready: true,
          colorIndex: 3,
        },
        {
          slotIndex: 4,
          type: 'human',
          peerId: 'g3',
          name: 'NULLSET',
          faction: 'rustborn',
          allianceTeam: 2,
          ready: true,
          colorIndex: 4,
        },
        {
          slotIndex: 5,
          type: 'ai',
          name: 'AI 6',
          faction: 'random',
          aiDifficulty: 'brutal',
          allianceTeam: 2,
          ready: true,
          colorIndex: 5,
        },
      ];

      dialogs.syncMultiplayerState({
        role: 'host',
        roomCode: 'MALF-7Q2K',
        localTeam: 0,
        peerCount: 3,
        rttMs: 38,
        connectionPhase: 'connected',
        snapNegotiated: false,
        publicMode: false,
        isSpectatorHost: false,
        gameMode: 'skirmish',
        mapId: 'six_sector_ring',
        slots: make6pSlots(true, false),
      });

      // Layout flags & room bar visibility
      assert.equal(dom.get('match-setup').dataset.room, 'true');
      assert.equal(dom.get('mp-bar').hidden, false);
      assert.equal(dom.get('mp-live-bar').hidden, false);
      assert.equal(dom.get('lobby-faction-brief').hidden, true);
      assert.equal(dom.get('mp-chat-panel').hidden, false);
      assert.equal(dom.get('mp-room-code-badge').textContent, 'MALF-7Q2K');
      assert.equal(dom.get('mp-status-pill').textContent, 'CONNECTED · 4/6 · 38MS');
      assert.equal(dom.get('mp-snap-badge').textContent, 'FAST LINK: OFF');

      // #mp-callsign-live moved into host's own roster row (row 0) and out of #mp-live-bar
      const rosterRows = dom.get('lobby-roster-list').children;
      assert.equal(dom.get('lobby-roster-list').dataset.room, 'true');
      assert.equal(rosterRows.length, 6);
      assert.equal(dom.get('mp-live-bar').querySelector('#mp-callsign-live'), null);
      assert.equal(rosterRows[0].querySelector('#mp-callsign-live'), dom.get('mp-callsign-live'));
      assert.equal(dom.get('skirmish-dialog').querySelectorAll('#mp-callsign-live').length, 1);

      // Edit live callsign inside roster row
      const liveInput = dom.get('mp-callsign-live');
      liveInput.value = 'VANTA-PRIME';
      liveInput.dispatchEvent({ type: 'change', target: liveInput });
      assert.deepEqual(mySlotChanges.pop(), { name: 'VANTA-PRIME' });

      // Other human rows lock faction stepper (with tooltip) and show READY / NOT READY
      assert.equal(rosterRows[1].querySelector('[data-slot-control="faction"]'), null);
      assert.ok(rosterRows[1].querySelector('.fc-fx')?.title.includes('Glassbone'));
      assert.equal(rosterRows[1].querySelector('.fc-rdy')?.textContent, 'READY');
      assert.equal(rosterRows[2].querySelector('.fc-rdy')?.textContent, 'NOT READY');

      // AI rows show faction stepper (with tooltip) and difficulty stepper
      assert.ok(rosterRows[3].querySelector('[data-slot-control="faction"]'));
      assert.ok(rosterRows[3].querySelector('[data-slot-control="faction"]')?.title.includes('Aurelia'));
      assert.ok(rosterRows[3].querySelector('[data-slot-control="diff"]'));
      rosterRows[3].querySelector('[data-slot-control="diff"]')?.querySelector('[data-step="1"]')?.click();
      assert.equal(hostSlotChanges.at(-1)?.idx, 3);

      // Footer ready count & Launch disabled until every human is ready
      assert.equal(dom.get('mp-ready-count').textContent, '3 / 4 READY');
      assert.equal(dom.get('btn-mp-ready').hidden, false);
      assert.equal(dom.get('btn-mp-launch').hidden, false);
      assert.equal(dom.get('btn-mp-launch').disabled, true);
      dom.get('btn-mp-launch').click();
      assert.equal(launchCalls, 0);

      // Once all 4 humans are ready, Launch unlocks
      dialogs.syncMultiplayerState({ role: 'host', localTeam: 0, slots: make6pSlots(true, true) });
      assert.equal(dom.get('mp-ready-count').textContent, '4 / 4 READY');
      assert.equal(dom.get('btn-mp-launch').disabled, false);
      dom.get('btn-mp-launch').click();
      assert.equal(launchCalls, 1);

      // Room bar buttons
      dom.get('btn-mp-copy-code').click();
      assert.equal(dom.copiedTexts.at(-1), 'MALF-7Q2K');
      dom.get('btn-mp-copy-link').click();
      assert.match(dom.copiedTexts.at(-1) ?? '', /\?room=MALF-7Q2K$/);
      dom.get('btn-mp-public-toggle').click();
      assert.equal(publicCalls, 1);
      dom.get('btn-mp-spectator-host').click();
      assert.equal(spectatorCalls, 1);
      dom.get('btn-mp-sdp-toggle-live').click();
      assert.equal(dom.get('mp-sdp-drawer').hidden, false);
      assert.equal(dom.get('btn-mp-sdp-toggle-live').getAttribute('aria-expanded'), 'true');
      dom.get('btn-mp-leave').click();
      assert.equal(leaveCalls, 1);

      // Spectator host parks #mp-callsign-live safely in hidden dock with zero duplicate IDs
      dialogs.syncMultiplayerState({
        role: 'host',
        localTeam: -1,
        isSpectatorHost: true,
        slots: make6pSlots(true, true),
      });
      assert.equal(dom.get('mp-callsign-live').parentNode, dom.get('mp-callsign-live-dock'));
      assert.equal(dom.get('skirmish-dialog').querySelectorAll('#mp-callsign-live').length, 1);
      assert.equal(dom.get('btn-mp-ready').hidden, true);

      // Lobby comms: untrusted chat text + translation badge + toggle
      dialogs.appendMultiplayerChat({
        senderName: '<b>NULLSET</b>',
        senderTeam: 4,
        text: '<img src=x onerror=alert(1)> listos',
        translatedText: 'ready when you are',
        sourceLang: 'es',
      });
      const chatLine = dom.get('mp-chat-log').children[0];
      assert.equal(chatLine.innerHTML, '');
      assert.equal(chatLine.querySelector('.mp-chat-sender')?.textContent, '<b>NULLSET</b>');
      assert.equal(chatLine.querySelector('.mp-chat-text')?.textContent, 'ready when you are');
      assert.equal(chatLine.querySelector('.mp-chat-trans-pill')?.textContent, 'ES → EN');

      dom.get('btn-mp-chat-translate').click();
      assert.equal(translateToggles.at(-1), false);
      assert.equal(chatLine.querySelector('.mp-chat-text')?.textContent, '<img src=x onerror=alert(1)> listos');
      assert.equal(chatLine.querySelector('.mp-chat-trans-pill')?.textContent, 'ES · ORIG');

      dom.get('mp-chat-input').value = '  gl hf  ';
      dom.get('btn-mp-chat-send').click();
      assert.deepEqual(sentChats, [{ text: 'gl hf', scope: 'all' }]);
    } finally {
      dom.restore();
    }
  });

  test('typing a callsign: the field keeps its focus, text and place while the room redraws around it', () => {
    const dom = installRoomHarness();
    try {
      const doc = globalThis.document as unknown as { activeElement: unknown };
      const dialogs = new DialogsController({});
      const human = (slotIndex: number, name: string, ready: boolean, colorIndex = slotIndex) => ({
        slotIndex,
        type: 'human',
        peerId: `p${slotIndex}`,
        name,
        faction: 'ironbloom',
        allianceTeam: slotIndex + 1,
        ready,
        colorIndex,
      });
      const guests = (...slots: ReturnType<typeof human>[]) => ({ role: 'guest', roomCode: 'MALF-7Q2K', slots });
      dialogs.syncMultiplayerState({
        ...guests(human(0, 'HOST', true), human(1, 'Commander', false), human(2, 'KESTREL', false)),
        localTeam: 1,
      });
      const list = dom.get('lobby-roster-list');
      const input = dom.get('mp-callsign-live');
      const ready = (row: number) => list.children[row].querySelector('.fc-rdy')?.textContent;
      const layout = () => list.children.map((row) => row.children.map((cell) => cell.className.split(' ')[0]));
      assert.equal(list.children[1].querySelector('#mp-callsign-live'), input);
      const drawn = layout();

      // The room answers every few letters with the name so far, and other players come and go.
      input.focus();
      input.value = 'Red ';
      dialogs.syncMultiplayerState(guests(human(0, 'HOST', true), human(1, 'Red', true), human(2, 'KESTREL', true)));
      assert.equal(doc.activeElement, input);
      assert.equal(input.value, 'Red ', 'the space being typed is not trimmed away');
      assert.deepEqual(layout(), drawn);
      assert.equal(ready(2), 'READY');
      assert.equal(ready(1), 'READY', 'the rest of the own row is new too');
      assert.equal(list.querySelectorAll('#mp-callsign-live').length, 1);

      // Moving to another seat takes the field along.
      dialogs.syncMultiplayerState({ ...guests(human(0, 'Red', true, 4), human(1, 'HOST', true)), localTeam: 0 });
      assert.equal(doc.activeElement, input);
      assert.equal(list.children.length, 2);
      assert.equal(list.children[0].querySelector('#mp-callsign-live'), input);
      assert.equal(list.children[0].dataset.slotIndex, '0');
      assert.equal(list.children[0].querySelector('.fc-no')?.textContent, '1');
      assert.equal(list.children[0].style.getPropertyValue('--pc'), getTeamColor(4).primaryHex);

      // Once the player is done, the room's name for them shows.
      input.blur();
      dialogs.syncMultiplayerState(guests(human(0, 'Red Baron', true), human(1, 'HOST', true)));
      assert.equal(input.value, 'Red Baron');
      assert.equal(list.children[0].querySelector('#mp-callsign-live'), input);

      // Without a seat there is no row to type in.
      input.focus();
      dialogs.syncMultiplayerState({ ...guests(human(0, 'HOST', true), human(1, 'KESTREL', true)), localTeam: -1 });
      assert.equal(input.parentNode, dom.get('mp-callsign-live-dock'));
      assert.equal(list.children.length, 2);
    } finally {
      dom.restore();
    }
  });

  test('guest view: locks mode tabs/setup controls, moves callsign into guest row, and swaps Launch for wait label', () => {
    const dom = installRoomHarness();
    try {
      const readyCalls: Array<Record<string, unknown>> = [];
      const dialogs = new DialogsController({
        onMultiplayerMySlotChange: (p) => {
          readyCalls.push(p as Record<string, unknown>);
        },
      });

      dialogs.syncMultiplayerState({
        role: 'guest',
        roomCode: 'MALF-G286',
        localTeam: 1,
        peerCount: 1,
        rttMs: 22,
        connectionPhase: 'connected',
        gameMode: 'superweapon_race',
        superweaponConfig: { catalystCap: '2', economyPace: 'fast', wonderCountdownSec: 150 },
        mapId: 'six_sector_ring',
        slots: [
          {
            slotIndex: 0,
            type: 'human',
            peerId: 'h',
            name: 'HostCmd',
            faction: 'ironbloom',
            allianceTeam: 1,
            ready: true,
            colorIndex: 0,
          },
          {
            slotIndex: 1,
            type: 'human',
            peerId: 'g',
            name: 'GuestCmd',
            faction: 'glassbone',
            allianceTeam: 2,
            ready: false,
            colorIndex: 1,
          },
          {
            slotIndex: 2,
            type: 'ai',
            name: 'AI 3',
            faction: 'chitin',
            aiDifficulty: 'hard',
            allianceTeam: 3,
            ready: true,
            colorIndex: 2,
          },
          {
            slotIndex: 3,
            type: 'open',
            name: 'Open Slot',
            faction: 'aurelia',
            allianceTeam: 4,
            ready: true,
            colorIndex: 3,
          },
        ],
      });

      // Host-only room bar controls hidden; room bar & status visible
      assert.equal(dom.get('mp-bar').hidden, false);
      assert.equal(dom.get('mp-public-group').hidden, true);
      assert.equal(dom.get('btn-mp-public-toggle').hidden, true);
      assert.equal(dom.get('btn-mp-spectator-host').hidden, true);
      assert.equal(dom.get('mp-bar-divider').hidden, true);

      // Mode tabs show room mode and stay disabled/locked
      const doomsdayTab = dom.get('btn-gamemode-doomsday');
      const skirmishTab = dom.get('btn-gamemode-skirmish');
      assert.equal(doomsdayTab.classList.contains('on'), true);
      assert.equal(doomsdayTab.disabled, true);
      assert.equal(skirmishTab.disabled, true);
      skirmishTab.click();
      assert.equal(dialogs._getLobbyGameMode(), 'superweapon_race');

      // Battlefield, Rules, Credits, and Mutators are read-only / disabled for guests
      assert.equal(dom.get('btn-map-prev').disabled, true);
      assert.equal(dom.get('btn-map-next').disabled, true);
      assert.equal(dom.get('btn-change-map').disabled, true);
      assert.equal(dom.get('lobby-siege-include-skirmish').disabled, true);
      assert.equal(dom.get('lobby-doomsday-panel').classList.contains('is-readonly'), true);
      assert.equal(
        dom.get('lobby-mutators-host').querySelector('.mutator-panel')?.classList.contains('is-readonly'),
        true
      );
      for (const chk of dom.get('lobby-mutators-host').querySelectorAll('.mutator-switch')) {
        assert.equal(chk.disabled, true);
      }
      for (const btn of dom.get('lobby-credits-group').children) {
        assert.equal(btn.disabled, true);
      }
      const prevCredits = dialogs.lobbyState.startingCredits;
      dom.get('lobby-credits-group').children[3].click();
      assert.equal(dialogs.lobbyState.startingCredits, prevCredits);

      // Guest callsign input moves into guest's own roster row (row 1); other rows locked
      const rows = dom.get('lobby-roster-list').children;
      assert.equal(rows[1].querySelector('#mp-callsign-live'), dom.get('mp-callsign-live'));
      assert.equal(rows[0].querySelector('[data-slot-control="faction"]'), null);
      assert.equal(rows[2].querySelector('[data-slot-control="diff"]'), null);

      // Footer shows ready count, READY UP, and guest wait label instead of Launch
      assert.equal(dom.get('mp-ready-count').textContent, '1 / 2 READY');
      const ready = dom.get('btn-mp-ready');
      assert.equal(ready.hasAttribute('data-button-labels'), false, 'keep the ready icon outside the label grid');
      assert.deepEqual(ready.querySelector('.mp-btn-label')?.getAttribute('data-button-labels')?.split('\n'), [
        'READY',
        'READY UP',
      ]);
      assert.equal(dom.get('btn-mp-launch').hidden, true);
      assert.equal(dom.get('mp-guest-wait-label').hidden, false);
      assert.equal(dom.get('btn-mp-ready').hidden, false);
      dom.get('btn-mp-ready').click();
      assert.deepEqual(readyCalls.pop(), { ready: true });

      // openMultiplayerJoin lands cleanly on Room setup ('setup' view)
      dialogs.openMultiplayerJoin('MALF-9999');
      assert.equal(dialogs.frontViewHost.currentView, 'setup');
      assert.equal(dialogs.mpRoomInput?.value, 'MALF-9999');
    } finally {
      dom.restore();
    }
  });
});
