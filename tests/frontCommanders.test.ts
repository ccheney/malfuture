import { describe, test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { SIM_DT, getSiegeCoopMultiplier } from '../src/game/config.js';
import { generateMap } from '../src/game/mapGen.js';
import { Simulation } from '../src/game/simulation.js';
import { getTeamColor } from '../src/assets/palette.js';
import { DialogsController } from '../src/ui/dialogs.js';
import type { LegendRoster } from '../src/game/legendRoster.js';
import type { CampaignProfileStorageLike } from '../src/ui/frontCampaign.js';
import { formatCommanderRosterLine, getMapSupportedPlayerCounts } from '../src/ui/frontCommanders.js';
import {
  buildMapCategoryTabs,
  buildModeToggleNav,
  installFrontHarness,
  readRepoFile,
  type FrontFakeElement,
} from './uiBatchHelpers.js';

function installCommandersHarness() {
  const harness = installFrontHarness({ elementOpts: { width: 240, height: 240, canvasCtx: 'null' } });
  const { byId, reg, skirmishDialog } = harness;
  const get = (id: string): FrontFakeElement => {
    const el = byId.get(id);
    if (!el) throw new Error(`Missing element #${id}`);
    return el;
  };

  const matchSetup = reg('match-setup', 'div');
  const modeToggle = buildModeToggleNav(reg, { navCls: '', btnCls: 'fs-mtab' });

  const rosterCount = reg('lobby-roster-count', 'span', 'lb fc-roster-line');
  const mapCounts = reg('lobby-map-player-counts', 'div', 'seg fc-hdr-seg');
  mapCounts.hidden = true;
  const teamPresets = reg('lobby-team-presets', 'div', 'seg fc-hdr-seg');
  const btnSwap = reg('btn-monolith-swap-sides', 'button', 'bt');
  btnSwap.hidden = true;
  const gauntletCoop = reg('gauntlet-coop-group', 'div', 'seg fc-hdr-seg');
  gauntletCoop.hidden = true;
  gauntletCoop.append(
    reg('', 'button', 'bt', { 'data-gauntlet-players': '1' }),
    reg('', 'button', 'bt', { 'data-gauntlet-players': '2' })
  );
  const rosterList = reg('lobby-roster-list', 'div', 'fc-roster');
  const factionBrief = reg('lobby-faction-brief', 'section', 'fc-fb');
  const mpChatPanel = reg('mp-chat-panel', 'section', 'fc-chat');
  mpChatPanel.hidden = true;

  const siegePanel = reg('lobby-siege-panel', 'section');
  const monolithPanel = reg('lobby-monolith-panel', 'section');
  const doomsdayPanel = reg('lobby-doomsday-panel', 'section');
  const nomadicPanel = reg('lobby-nomadic-panel', 'section');
  const gauntletPanel = reg('lobby-gauntlet-panel', 'section');
  const includeWrap = reg('lobby-siege-include-wrap', 'label');
  const includeCheck = reg('lobby-siege-include-skirmish', 'input');
  includeWrap.appendChild(includeCheck);

  const mapTabs = buildMapCategoryTabs(reg);
  const summaryPill = reg('lobby-summary-pill', 'div');
  matchSetup.append(
    modeToggle,
    rosterCount,
    mapCounts,
    teamPresets,
    btnSwap,
    gauntletCoop,
    rosterList,
    factionBrief,
    mpChatPanel,
    siegePanel,
    monolithPanel,
    doomsdayPanel,
    nomadicPanel,
    gauntletPanel,
    includeWrap,
    mapTabs,
    summaryPill
  );
  skirmishDialog.appendChild(matchSetup);

  return { byId, get, restore: harness.restore };
}

describe('Front Commanders column & Monolith/Nomadic 2P-6P (#283)', () => {
  test('index.html and lobbyRosterSettings.css match non-scrolling 44px header + 56px/50px row geometry and remove #lobby-spawn-legend', () => {
    const html = readRepoFile('index.html');
    const css = readRepoFile('styles', 'hud', 'lobbyRosterSettings.css');

    assert.equal(html.includes('id="lobby-spawn-legend"'), false, '#lobby-spawn-legend removed');
    assert.equal(html.includes('id="lobby-map-player-counts"'), true);
    assert.equal(html.includes('id="gauntlet-coop-group"'), true);
    assert.equal(html.includes('id="btn-monolith-swap-sides"'), true);

    const cmdStart = html.indexOf('fs-col-commanders');
    const rulesStart = html.indexOf('fs-col-rules');
    const cmdSlice = html.slice(cmdStart, rulesStart);
    assert.ok(cmdSlice.includes('id="lobby-map-player-counts"'));
    assert.ok(cmdSlice.includes('id="lobby-team-presets"'));
    assert.ok(cmdSlice.includes('id="btn-monolith-swap-sides"'));
    assert.ok(cmdSlice.includes('id="gauntlet-coop-group"'));
    assert.equal(html.slice(rulesStart).includes('id="btn-monolith-swap-sides"'), false);
    assert.equal(html.slice(rulesStart).includes('id="gauntlet-coop-group"'), false);

    assert.match(css, /\.fs-col-commanders \.fc-ph\s*\{[\s\S]*?height:\s*44px;/);
    assert.match(
      css,
      /\.fs-col-commanders #lobby-roster-list\.fc-roster\s*\{[\s\S]*?gap:\s*6px;[\s\S]*?overflow:\s*visible;/
    );
    assert.match(css, /\.fs-col-commanders #lobby-roster-list\.fc-roster\[data-room='true'\]\s*\{[\s\S]*?gap:\s*5px;/);
    assert.match(
      css,
      /\.fs-col-commanders \.lobby-slot-row\.fc-rr\s*\{[\s\S]*?grid-template-columns:\s*3px 22px minmax\(0,\s*1fr\) 172px 118px 128px;[\s\S]*?height:\s*56px;/
    );
    assert.match(
      css,
      /\.fs-col-commanders #lobby-roster-list\.fc-roster\[data-room='true'\] \.lobby-slot-row\.fc-rr\s*\{[\s\S]*?height:\s*50px;/
    );
    assert.match(css, /:where\(:root:not\(\[data-reduced-motion='false'\]\)\) \.fs-col-commanders \.fc-stp-btn/);
    assert.match(css, /:root\[data-reduced-motion='true'\] \.fs-col-commanders \.fc-stp-btn/);
  });

  test('formatCommanderRosterLine and getMapSupportedPlayerCounts cover every mode', () => {
    assert.equal(
      formatCommanderRosterLine({ mode: 'siege_protocol', playerCount: 4 }),
      `4 DEFENDERS · WAVES ×${getSiegeCoopMultiplier(4).toFixed(2)}`
    );
    assert.equal(formatCommanderRosterLine({ mode: 'siege_protocol', playerCount: 1 }), '1 DEFENDER · WAVES ×1.00');
    assert.equal(
      formatCommanderRosterLine({
        mode: 'monolith_siege',
        playerCount: 4,
        defenderCount: 1,
        attackerCount: 3,
      }),
      '1 DEFENDER vs 3 ATTACKERS'
    );
    assert.equal(formatCommanderRosterLine({ mode: 'tactical_gauntlet', playerCount: 1 }), 'SOLO · STRIKE SQUAD');
    assert.equal(formatCommanderRosterLine({ mode: 'tactical_gauntlet', playerCount: 2 }), '2P CO-OP · STRIKE SQUAD');
    assert.equal(formatCommanderRosterLine({ mode: 'skirmish', playerCount: 6 }), '6 COMMANDERS');

    assert.deepEqual(getMapSupportedPlayerCounts('monolith_citadel', 'monolith_siege', false), [2, 3, 4]);
    assert.deepEqual(getMapSupportedPlayerCounts('iron_bastion', 'monolith_siege', false), [2, 3, 4]);
    assert.deepEqual(getMapSupportedPlayerCounts('caravan_wastes', 'nomadic_mcv', false), [2, 4, 5, 6]);
    assert.equal(getMapSupportedPlayerCounts('caravan_wastes', 'nomadic_mcv', true), null);
    assert.equal(getMapSupportedPlayerCounts('rustbasin', 'skirmish', false), null);
  });

  test('The faction brief names a Legend only when players can have one', () => {
    const dom = installCommandersHarness();
    try {
      const badges = (campaignEnabled: boolean, legends: LegendRoster = {}) => {
        const dialogs = new DialogsController({ campaignEnabled });
        dialogs.campaignStorage = { legends } as CampaignProfileStorageLike;
        dialogs._selectMapCategory('6');
        const brief = dom.get('lobby-faction-brief');
        return ['chitin', 'glassbone'].map((faction) => {
          brief.querySelector(`[data-faction="${faction}"]`)?.click();
          assert.equal(dialogs.lobbyState.slots[0].faction, faction);
          return brief.querySelectorAll('.legend-badge').length;
        });
      };
      assert.deepEqual(badges(false), [0, 0]);
      assert.deepEqual(badges(false, { glassbone: 'first' }), [0, 1]);
      assert.deepEqual(badges(true), [1, 1]);
    } finally {
      dom.restore();
    }
  });

  test('Commanders header selectors, steppers, solo faction brief, and room rows sync cleanly across modes', () => {
    const dom = installCommandersHarness();
    try {
      const dialogs = new DialogsController();

      // 6P Skirmish: 6 rows with steppers (no <select>), team presets FFA / 3v3 / 2v2v2, solo faction brief
      dialogs._selectMapCategory('6');
      assert.equal(dom.get('lobby-roster-count').textContent, '6 COMMANDERS');
      const presetBtns = dom.get('lobby-team-presets').children.map((b) => b.textContent);
      assert.deepEqual(presetBtns, ['FFA', '3v3', '2v2v2']);
      const rows = dom.get('lobby-roster-list').children;
      assert.equal(rows.length, 6);
      assert.equal(dom.get('lobby-roster-list').querySelectorAll('select').length, 0);
      assert.equal(rows[0].style.getPropertyValue('--pc'), getTeamColor(0).primaryHex);
      assert.equal(rows[0].querySelector('.lobby-slot-sub')?.textContent, 'YOU');
      assert.equal(rows[1].querySelector('.lobby-slot-sub')?.textContent, 'RIVAL · AI');

      // Step faction on slot 0 -> updates stepper, tooltip, and #lobby-faction-brief (3 chips + 1 desc)
      const facStepper = rows[0].querySelector('[data-slot-control="faction"]');
      assert.ok(facStepper?.title.includes('Ironbloom Syndicate'));
      facStepper?.querySelector('[data-step="1"]')?.click();
      assert.equal(dialogs.lobbyState.slots[0].faction, 'glassbone');
      const brief = dom.get('lobby-faction-brief');
      assert.ok(brief.querySelector('.faction-brief-name')?.textContent.includes('Glassbone'));
      assert.equal(brief.querySelectorAll('.faction-brief-chip').length, 3);

      // Inspect and change a rival from its portrait without replacing the local faction.
      const rival = dom.get('lobby-roster-list').children[1];
      rival.querySelector('.fc-who')?.click();
      assert.ok(brief.querySelector('.fc-owner')?.textContent.includes('AI 2'));
      assert.equal(brief.querySelectorAll('[data-faction]').length, 6);
      const history = brief.querySelector('.faction-brief-desc')?.textContent;
      brief.querySelector('[data-faction="chitin"]')?.click();
      assert.equal(dialogs.lobbyState.slots[1].faction, 'chitin');
      assert.equal(dialogs.lobbyState.slots[0].faction, 'glassbone');
      assert.notEqual(brief.querySelector('.faction-brief-desc')?.textContent, history);

      // Step AI difficulty & team on slot 1
      const diffStepper = dom.get('lobby-roster-list').children[1].querySelector('[data-slot-control="diff"]');
      diffStepper?.querySelector('[data-step="1"]')?.click();
      assert.equal(dialogs.lobbyState.slots[1].difficulty, 'hard');
      const teamStepper = dom.get('lobby-roster-list').children[1].querySelector('[data-slot-control="team"]');
      teamStepper?.querySelector('[data-step="-1"]')?.click();
      assert.equal(dialogs.lobbyState.slots[1].allianceTeam, 1);
      assert.equal(dom.get('lobby-roster-list').children[1].querySelector('.lobby-slot-sub')?.textContent, 'ALLY · AI');

      // Siege Protocol 4P: accent roster line + 1P..4P counts + fixed DEFENDER team labels
      dom.get('btn-gamemode-siege').click();
      dialogs._setSiegeDefenderCount(4);
      assert.equal(
        dom.get('lobby-roster-count').textContent,
        `4 DEFENDERS · WAVES ×${getSiegeCoopMultiplier(4).toFixed(2)}`
      );
      assert.deepEqual(
        dom.get('lobby-team-presets').children.map((b) => b.textContent),
        ['1P Solo', '2P Co-op', '3P Co-op', '4P Co-op']
      );
      assert.equal(dom.get('lobby-roster-list').children[0].querySelector('.fc-tx2')?.textContent, 'DEFENDER');

      // Nomadic on caravan_wastes: player-count selector (2P / 4P / 6P) replaces team presets
      dom.get('btn-gamemode-nomadic').click();
      assert.equal(dialogs.lobbyState.mapId, 'caravan_wastes');
      assert.equal(dom.get('lobby-map-player-counts').hidden, false);
      assert.deepEqual(
        dom.get('lobby-map-player-counts').children.map((b) => b.textContent),
        ['2P', '4P', '5P', '6P']
      );
      assert.equal(dom.get('lobby-team-presets').hidden, true);
      dom
        .get('lobby-map-player-counts')
        .children.find((b) => b.dataset.mapPlayers === '6')
        ?.click();
      assert.equal(dom.get('lobby-roster-count').textContent, '6 COMMANDERS');
      assert.equal(dom.get('lobby-roster-list').children.length, 6);

      // Monolith on monolith_citadel: keeps player-count selector (2P / 3P / 4P) beside split selector + swap
      dom.get('btn-gamemode-monolith').click();
      dialogs._selectMapCategory('4');
      assert.equal(dialogs.lobbyState.mapId, 'monolith_citadel');
      assert.equal(dom.get('lobby-map-player-counts').hidden, false);
      assert.deepEqual(
        dom.get('lobby-map-player-counts').children.map((b) => b.textContent),
        ['2P', '3P', '4P']
      );
      assert.equal(dom.get('lobby-team-presets').hidden, false);
      assert.deepEqual(
        dom.get('lobby-team-presets').children.map((b) => b.textContent),
        ['1v3', '2v2']
      );
      assert.equal(dom.get('btn-monolith-swap-sides').hidden, false);
      assert.equal(dom.get('lobby-roster-count').textContent, '1 DEFENDER vs 3 ATTACKERS');

      // Tactical Gauntlet: #gauntlet-coop-group in header, locked 2P solo / unlocked online
      dom.get('btn-gamemode-gauntlet').click();
      assert.equal(dom.get('gauntlet-coop-group').hidden, false);
      assert.equal(dom.get('lobby-roster-count').textContent, 'SOLO · STRIKE SQUAD');
      const g2Btn = dom.get('gauntlet-coop-group').children.find((b) => b.dataset.gauntletPlayers === '2');
      assert.equal(g2Btn?.disabled, true);
      dialogs.setLobbyMode('multiplayer');
      assert.equal(g2Btn?.disabled, false);
      assert.equal(dom.get('lobby-roster-count').textContent, '2P CO-OP · STRIKE SQUAD');

      // Room roster: data-room="true", host callsign input + READY badge
      dialogs.syncMultiplayerState({
        roomCode: 'CMD-283',
        role: 'host',
        localTeam: 0,
        gameMode: 'skirmish',
        mapId: 'six_sector_ring',
        slots: Array.from({ length: 6 }, (_, i) => ({
          slotIndex: i,
          type: i === 0 ? 'human' : 'ai',
          name: i === 0 ? 'VANTA-7' : `AI ${i + 1}`,
          faction: 'ironbloom',
          allianceTeam: i < 3 ? 1 : 2,
          aiDifficulty: 'normal',
          colorIndex: i,
        })),
      });
      assert.equal(dom.get('lobby-roster-list').dataset.room, 'true');
      assert.equal(dom.get('lobby-roster-list').children.length, 6);
      assert.ok(dom.get('lobby-roster-list').children[0].querySelector('.fc-cin'));
      assert.equal(dom.get('lobby-roster-list').children[0].querySelector('.fc-rdy')?.textContent, 'HOST');
    } finally {
      dom.restore();
    }
  });

  test('Monolith Siege and Nomadic Protocol accept 2P-6P without narrowing in _selectGameMode or _buildQuickMatchLobbyConfig', () => {
    const dom = installCommandersHarness();
    try {
      const dialogs = new DialogsController();

      // 6P Skirmish -> Monolith Siege stays 6P on six_sector_ring
      dialogs._selectMapCategory('6');
      assert.equal(dialogs.lobbyState.mapId, 'six_sector_ring');
      dom.get('btn-gamemode-monolith').click();
      assert.equal(dialogs.lobbyState.category, '6');
      assert.equal(dialogs.lobbyState.mapId, 'six_sector_ring');
      const mono6Opts = dialogs.getSkirmishOptions();
      assert.equal(mono6Opts.slots.length, 6);
      assert.ok(mono6Opts.slots.some((s) => 'siegeRole' in s && s.siegeRole === 'defender'));
      assert.ok(mono6Opts.slots.some((s) => 'siegeRole' in s && s.siegeRole === 'attacker'));

      // Quick Match 6P in Monolith Siege keeps 6 players
      const monoQm = dialogs._buildQuickMatchLobbyConfig(6);
      assert.equal(monoQm.playerCount, 6);
      assert.equal(monoQm.slots.length, 6);

      // 3P Skirmish -> Nomadic Protocol stays 3P on triad_foundry
      dom.get('btn-gamemode-skirmish').click();
      dialogs._selectMapCategory('3');
      assert.equal(dialogs.lobbyState.mapId, 'triad_foundry');
      dom.get('btn-gamemode-nomadic').click();
      assert.equal(dialogs.lobbyState.category, '3');
      assert.equal(dialogs.lobbyState.mapId, 'triad_foundry');
      assert.equal(dialogs.getSkirmishOptions().slots.length, 3);

      // Quick Match 3P in Nomadic Protocol keeps 3 players
      const nomadQm = dialogs._buildQuickMatchLobbyConfig(3);
      assert.equal(nomadQm.playerCount, 3);
      assert.equal(nomadQm.slots.length, 3);
    } finally {
      dom.restore();
    }
  });

  test('6P Monolith Siege runs 600 ticks on a 6P catalog map without error', () => {
    const map = generateMap('six_sector_ring', 28301);
    const slots = [
      {
        isHuman: true,
        faction: 'ironbloom',
        difficulty: 'normal',
        siegeRole: 'defender' as const,
        allianceTeam: 1,
        colorIndex: 0,
      },
      {
        isHuman: false,
        faction: 'glassbone',
        difficulty: 'normal',
        siegeRole: 'attacker' as const,
        allianceTeam: 2,
        colorIndex: 1,
      },
      {
        isHuman: false,
        faction: 'chitin',
        difficulty: 'normal',
        siegeRole: 'attacker' as const,
        allianceTeam: 2,
        colorIndex: 2,
      },
      {
        isHuman: false,
        faction: 'aurelia',
        difficulty: 'normal',
        siegeRole: 'attacker' as const,
        allianceTeam: 2,
        colorIndex: 3,
      },
      {
        isHuman: false,
        faction: 'rustborn',
        difficulty: 'normal',
        siegeRole: 'attacker' as const,
        allianceTeam: 2,
        colorIndex: 4,
      },
      {
        isHuman: false,
        faction: 'ironbloom',
        difficulty: 'normal',
        siegeRole: 'attacker' as const,
        allianceTeam: 2,
        colorIndex: 5,
      },
    ];
    const sim = new Simulation(map, {
      enableAI: true,
      seed: 28301,
      dayNightEnabled: false,
      weatherEnabled: false,
      gameMode: 'monolith_siege',
      monolithSiegeConfig: {
        siegeDurationSec: 1200,
        citadelTier: 'standard',
        defenderResources: 'boosted',
      },
      slots,
    });
    for (let i = 0; i < 600; i++) {
      sim.step(SIM_DT);
    }
    assert.equal(sim.teams.length, 6);
    assert.equal(sim.tick, 600);
  });

  test('3P Nomadic Protocol runs 600 ticks on a 3P catalog map without error', () => {
    const map = generateMap('triad_foundry', 28302);
    const slots = [
      { isHuman: true, faction: 'rustborn', difficulty: 'normal', allianceTeam: 1, colorIndex: 0 },
      {
        isHuman: false,
        faction: 'glassbone',
        difficulty: 'normal',
        allianceTeam: 2,
        colorIndex: 1,
      },
      { isHuman: false, faction: 'chitin', difficulty: 'normal', allianceTeam: 3, colorIndex: 2 },
    ];
    const sim = new Simulation(map, {
      enableAI: true,
      seed: 28302,
      dayNightEnabled: false,
      weatherEnabled: false,
      gameMode: 'nomadic_mcv',
      nomadicConfig: {
        depletionRate: 'fast',
        suddenDeathMcv: true,
        maxYardCount: 1,
        buildingCap: 14,
        packDurationSec: 4.0,
        salvageRefundMult: 0.85,
      },
      slots,
    });
    for (let i = 0; i < 600; i++) {
      sim.step(SIM_DT);
    }
    assert.equal(sim.teams.length, 3);
    assert.equal(sim.tick, 600);
  });
});
