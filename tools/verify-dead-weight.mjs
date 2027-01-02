/**
 * node tools/verify-dead-weight.mjs [http://127.0.0.1:PORT] [I G C A R] [--plan=A|B]
 *
 * With --shared instead of route flags, win both final plans of every faction
 * in one disposable profile, reload, check all ten recorded outcomes and start
 * an ordinary Skirmish for each command with its first victory's Legend.
 * Otherwise each route owns a disposable Chrome profile. The game handles menus,
 * deployment, simulation, checkpoints, unlocks, archives and skirmish.
 * Only the battle clock and player orders are automated inside the field.
 * For every pending loadout try both cards before committing. A visits the
 * district, B deploys from orders and --shared takes standard forces.
 * I --plan=B also verifies muted checkpoint, defeat, retry and victory reload.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  ROOT,
  cleanupSessionResources,
  findChromeBinary,
  getFreePort,
  launchChromeCdp,
  openGame,
  pressKey,
  startViteDevServer,
  waitFor,
} from './cdp-browser.mjs';

const command = { I: 'ironbloom', G: 'glassbone', C: 'chitin', A: 'aurelia', R: 'rustborn' };
const args = process.argv.slice(2);
const url = args.find((option) => /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(option));
const shared = args.includes('--shared');
const flags = args.filter((option) => option.startsWith('--plan='));
const codes = args.filter((option) => Object.hasOwn(command, option));
assert.ok(flags.length <= 1 && flags.every((option) => /^--plan=[AB]$/.test(option)));
assert.ok(!shared || (!codes.length && !flags.length), '--shared always runs all five commands');
assert.equal(
  args.length,
  codes.length + Number(!!url) + flags.length + Number(shared),
  'Invalid campaign verification options'
);
const plans = flags.length ? [flags[0].at(-1)] : ['A', 'B'];
const pilot = execFileSync(
  'bun',
  ['build', 'tools/deadWeightBrowser.ts', '--target=browser', '--format=iife', '--minify'],
  { cwd: ROOT, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }
);
const chrome = findChromeBinary();
assert.ok(chrome, 'Set CHROME_BIN to a Chrome or Chromium executable');
const sim = 'window.__MALFUTURE__.getSim()';

async function run(base, routes) {
  const tab = await launchChromeCdp(chrome, 1280, 720, 'malfuture-war-');
  try {
    const { cdp } = tab;
    const failures = [];
    const endings = new Map();
    const reports = new Map();
    cdp.ws.addEventListener('message', ({ data }) => {
      const { method, params } = JSON.parse(data);
      // The recovery test intentionally leaves a running match in this
      // disposable tab. Accept its navigation prompt just like Reload.
      if (method === 'Page.javascriptDialogOpening' && params.type === 'beforeunload') {
        void cdp.send('Page.handleJavaScriptDialog', { accept: true }).catch((err) => failures.push(String(err)));
      }
      if (method === 'Runtime.exceptionThrown') {
        failures.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
      }
      if (method === 'Runtime.consoleAPICalled' && params.type === 'error') {
        failures.push(params.args.map((arg) => arg.description ?? arg.value).join(' '));
      }
    });
    const element = (sel) =>
      `[...document.querySelectorAll(${JSON.stringify(sel)})].find(el=>el.checkVisibility() && !el.disabled && !el.closest('[inert]'))`;
    const ready = (sel) => waitFor(cdp, `Boolean(${element(sel)})`, 20000, sel);
    async function click(sel) {
      await ready(sel);
      await cdp.eval(`${element(sel)}.click()`);
    }
    const assertFieldOnly = async () => {
      assert.equal(await cdp.eval("document.querySelector('.cb-story,.dw-film,[data-war-film]') === null"), true);
      assert.equal(
        await cdp.eval(
          "performance.getEntriesByType('resource').some(e=>/assets\\/(campaign\\/broadcasts|music\\/campaign|sfx\\/(voices\\/[^/]+\\/)?campaign)\\//.test(e.name))"
        ),
        false
      );
    };
    async function enterDesk(faction, reload = false) {
      if (reload) {
        await cdp.send('Page.navigate', { url: 'about:blank' });
        await waitFor(cdp, "location.href==='about:blank'", 10000, 'leaving the old campaign page');
      }
      await openGame(cdp, base);
      await cdp.eval(pilot);
      // The QA API is available before the splash has necessarily closed.
      const deadline = Date.now() + 25000;
      while (!(await cdp.eval(`Boolean(${element('#btn-front-campaign')})`))) {
        if (Date.now() > deadline) throw new Error('Campaign button missing from the front menu');
        if (await cdp.eval(`Boolean(${element('#btn-setup-back')})`)) {
          await click('#btn-setup-back');
          continue;
        }
        if (await cdp.eval(`Boolean(${element('#btn-modes-back')})`)) {
          await click('#btn-modes-back');
          continue;
        }
        if (await cdp.eval(`Boolean(${element('#boot-start-btn')})`)) await pressKey(cdp, 'Enter', 'Enter', 13);
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      assert.equal(await cdp.eval("document.getElementById('front-modes').checkVisibility()"), false);
      if (shared && !reload) {
        await cdp.eval("document.querySelector('#btn-front-campaign').focus()");
        await pressKey(cdp, 'Enter', 'Enter', 13);
      } else {
        await click('#btn-front-campaign');
      }
      await click(`[data-campaign-command="${faction}"]`);
    }
    // Check the actual browser frame loop. A frozen splash behind an early
    // result or a continued battle would both pass a simple victory check.
    async function watchImpact(tick) {
      await ready('.dwf.is-settling');
      const live = await cdp.eval('window.__MALFUTURE__.getStateSummary()');
      assert.ok(live.gameOver && !live.paused && live.tick === tick);
      assert.equal(await cdp.eval("document.querySelector('.dwf-card.is-result') === null"), true);
    }
    async function openRefit(id) {
      await click('#btn-campaign-primary');
      await ready('[data-war-layer="refit"] .dwf-terrain');
      assert.ok(await cdp.eval(`checkRefitPanel('${id}')`));
    }
    async function choose(key) {
      await click(`[data-war-home="${key}"]`);
      await ready(`[data-war-selected="${key}"][data-war-preview="${key}"] [aria-pressed="true"][data-war-home="${key}"]`);
      await ready('[data-war-commit]');
      if (key !== 'skip') await ready('.dw-showcase img');
    }
    async function prepare(faction, id, gear) {
      // Approach the decision the same way as a new player, without looking
      // for a district button. Inspecting and then cancelling must spend nothing.
      await openRefit(id);
      await choose('A');
      if (id === 'ironbloom-02') await ready('[data-war-cell="C4"]');
      await choose('B');
      if (id === 'ironbloom-02') await ready('[data-war-cell="B3"]');
      await pressKey(cdp, 'Escape', 'Escape', 27);
      await ready(`[data-war-deploy="${id}"]`);
      assert.equal(await cdp.eval('document.activeElement.id'), 'btn-campaign-primary');
      if (id === 'ironbloom-02' && gear === 'B') {
        await enterDesk(faction, true);
        // The model on the desk is a preview shortcut. Visiting it must not
        // preselect equipment, even when it is the standard option.
        await click('[data-war-inspect="skip"]');
        await ready('[data-war-preview="skip"]');
        assert.ok(await cdp.eval(`checkRefitPanel('${id}')`));
        await click('#btn-war-dismiss');
      }
      if (gear !== 'A') {
        await openRefit(id);
        await choose(gear);
        return;
      }
      await click('#btn-campaign-visit');
      await ready('.dwh');
      if (id === 'ironbloom-02') {
        await choose('B');
        await pressKey(cdp, 'Escape', 'Escape', 27);
        await ready('#btn-campaign-visit');
        await click('#btn-campaign-visit');
        await ready('.dwh');
      }
      assert.ok(await cdp.eval(`checkRefitPanel('${id}')`));
      for (const i of [1, 2]) {
        const spot = '.dwh-sites button:nth-child(' + i + ')';
        await click(spot);
        await cdp.eval(`{const s=${sim}; for(let j=0;j<1040;j++) s.step(0.05)}`);
        await ready(spot + '[data-visited="true"]');
      }
      await choose(gear);
      await click('[data-war-commit]');
      await ready(`[data-war-deploy="${id}"]`);
      if (id === 'ironbloom-02') await enterDesk(faction, true);
      await ready(`[data-war-equipped="${gear}"]`);
      await click('#btn-campaign-primary');
      await ready(`.dwf-card [data-war-equipped="${gear}"]`);
    }
    async function fight(code, plan, index) {
      const faction = command[code];
      const id = faction + '-0' + index;
      const equip = [2, 5, 8].includes(index);
      await ready(`[data-war-deploy="${id}"]`);
      const context = await cdp.eval("document.querySelector('.dwd-context')?.textContent.trim()");
      assert.ok(context, id + ' desk');
      assert.equal(await cdp.eval("!!document.querySelector('.dwd-legend')"), index === 4, id + ' Legend introduction');
      const gear = shared ? 'skip' : plan;
      if (equip) await prepare(faction, id, gear);
      else await click('#btn-campaign-primary');
      await ready('.chud-btn-deploy');
      const briefing = await cdp.eval("document.querySelector('.dwf-brief .dwf-account')?.textContent.trim()");
      assert.ok(briefing, id + ' field briefing');
      const guest = await cdp.eval("!!document.querySelector('.dwf-legend')?.textContent.trim()");
      assert.equal(guest, index >= 4, id + ' Legend availability');
      if (index === 1) assert.ok(await cdp.eval("document.querySelector('.dwf-context')?.textContent.trim()"));
      else assert.equal(briefing, context, id + ' desk and field disagree');
      await assertFieldOnly();
      if (equip && gear !== 'A') {
        await cdp.eval(`{const button=${element('[data-war-commit]')}; button.click(); button.click()}`);
      } else await click('.chud-btn-deploy');
      await ready('.dwf-rail');
      if (equip) {
        await waitFor(cdp, `${sim}.tick > 0`, 10000, id + ' field deployment');
        if (id === 'ironbloom-02') assert.ok(await cdp.eval(`checkFoundryLoadout(${sim}, '${gear}')`));
        await click('.dwf-rail .dwf-top button:first-of-type');
        await ready(`[data-war-view="orders"] [data-war-equipped="${gear}"]`);
        assert.ok(await cdp.eval('window.__MALFUTURE__.getStateSummary().paused'));
        await pressKey(cdp, 'Escape', 'Escape', 27);
        await ready('.dwf-rail');
        assert.equal(await cdp.eval('window.__MALFUTURE__.getStateSummary().paused'), false);
      }
      if (index === 4) {
        // Select the new arrival and issue an immediate order through the
        // actual HUD. Check acceptance before handing the army to the pilot.
        await ready('.legend-select[aria-keyshortcuts="0"]');
        await pressKey(cdp, '0', 'Digit0', 48);
        const ability = code === 'C' || code === 'A' ? 2 : 0;
        await click(`.legend-action[data-action="${ability}"]`);
        await waitFor(cdp, `${sim}.legends.get(0).ready[${ability}] > ${sim}.time`, 5000, id + ' Legend order');
      }
      const recovery = code === 'I' && index === 1 && plan === 'B';
      if (recovery) {
        await click('#btn-mute');
        await click('#btn-music');
        await ready('#btn-mute[aria-pressed="true"]');
        await ready('#btn-music[aria-pressed="true"]');
        const checkpoint = await cdp.eval(`playFoundryRecovery(${sim}, false)`);
        await waitFor(cdp, '!!document.querySelector(".dwf-signal")?.textContent', 10000, 'first contact saved');
        await enterDesk(faction, true);
        await click('[data-war-deploy="ironbloom-01"]');
        await ready('.dwf-rail');
        assert.ok((await cdp.eval(sim + '.tick')) >= checkpoint, 'Cold load returned to deployment');
        const lostAt = await cdp.eval(`playFoundryRecovery(${sim}, true)`);
        await watchImpact(lostAt);
        await ready('.dwf-card.is-result .dwf-deploy');
        assert.ok(await cdp.eval("!document.querySelector('.dwf-card.is-result .dwf-account')"), 'Revealed ending on defeat');
        await click('.dwf-card.is-result .dwf-deploy');
        await ready('.dwf-rail');
        const retry = await cdp.eval(sim + '.tick');
        assert.ok(retry >= checkpoint && retry < lostAt, 'Retry must restore the first contact checkpoint');
        console.log('Muted checkpoint, cold resume, bunker defeat and retry passed');
      }
      const offscreen = code === 'I' && index === 1 && plan === 'A';
      if (offscreen) await cdp.eval('window.__MALFUTURE__.jumpCamera(50, 50)');
      if (code === 'I' && index === 5 && shared) {
        // Leave the final shot to the real HUD, game clock and camera.
        assert.equal(await cdp.eval(`playDeployedMission(${sim}, '${id}', '${plan}', true)`), 'bombard');
        const btn = '[data-war-order="bombard"]';
        await ready(btn);
        assert.match(await cdp.eval(`${element(btn)}.textContent`), /→ E5/);
        await click(btn);
        const watching = `(landed => {
          const s = ${sim};
          const raw = s.campaignRuntime.getFlag('dw:fireView');
          if (!raw || s.gameOver) return false;
          const {x,z,tx,tz} = JSON.parse(raw);
          const {camX,camZ}=window.__MALFUTURE__.getMetrics();
          return Math.hypot(camX-(landed?tx:x),camZ-(landed?tz:z)) < 1 &&
            JSON.parse(s.campaignRuntime.getFlag('dw:visuals')||'[]').some(v=>v.kind==='shell');
        })`;
        await waitFor(cdp, watching+'(false)', 3000, 'gun firing');
        await waitFor(cdp, watching+'(true)', 3500, 'incoming round over E5');
        await ready('.dwf.is-settling');
        assert.ok(await cdp.eval(`${sim}.effects.some(v=>v.type==='explosion')`));
        console.log('Four Bridges HUD order, muzzle, flight, target camera and impact passed');
      }
      const outcome = await cdp.eval(`playDeployedMission(${sim}, '${id}', '${plan}')`);
      assert.equal(outcome.command, code + index + plan);
      assert.equal(outcome.guest, guest, id + ' briefing must identify the deployed Legend');
      assert.ok(outcome.saves > 0);
      if (equip) assert.equal(outcome.home, gear === 'skip' ? undefined : gear, id + ' applied the wrong refit');
      if (code === 'I' && [1, 2, 7].includes(index)) await watchImpact(outcome.tick);
      if (offscreen) {
        await waitFor(
          cdp,
          `(() => {
            const game = ${sim};
            const last = game._recentLosses.at(-1);
            const {camX, camZ} = window.__MALFUTURE__.getMetrics();
            return last && Math.hypot(camX-last.x, camZ-last.z) < 0.2 && !!document.querySelector('.dwf.is-settling');
          })()`,
          3000,
          'camera on the offscreen crawler before results'
        );
      }
      await ready('.dwf-card.is-result .dwf-deploy');
      assert.equal(await cdp.eval(sim + '.tick'), outcome.tick, id + ' advanced past its winning shot');
      const account = await cdp.eval("document.querySelector('.dwf-card.is-result .dwf-account')?.textContent.trim()");
      assert.ok(account && account !== briefing, id + ' field result');
      const report = await cdp.eval("document.querySelector('.dwf-card.is-result .dwf-objective')?.textContent.trim()");
      assert.ok(report && report !== account, id + ' victory needs its own report');
      assert.equal(
        await cdp.eval("document.querySelector('.dw-result-record')?.getAttribute('aria-label')"),
        index === 9 ? 'The Fracture' : 'Battle report',
        id + ' finale reveal'
      );
      if (index === 9) reports.set(faction + plan, report);
      const reward = await cdp.eval("document.querySelector('.dwf-card.is-result .legend-badge')?.textContent");
      if (index === 9 && !victories.some(([id]) => id === faction)) {
        assert.match(reward, /Legend unlocked for Skirmish/);
        assert.match(await cdp.eval("document.querySelector('.dwf-awaken')?.textContent"), /Singularity Core/);
      } else assert.ok(!reward, id + ' duplicate or premature Legend unlock');
      if (index === 9) endings.set(faction + plan, account);
      await assertFieldOnly();
      if (recovery) {
        await enterDesk(faction, true);
        await ready('[data-war-deploy="ironbloom-02"]');
        console.log('Victory survived a reload on the result screen');
      } else {
        await click('.dwf-card.is-result .dwf-deploy');
      }
      await ready(`[data-war-mission="${id}"][data-won="true"]`);
      console.log(outcome.command, 'won at tick', outcome.tick, 'with', outcome.saves, 'checkpoints');
    }
    const firstFaction = command[routes[0][0]];
    await enterDesk(firstFaction);
    const victories = [];
    for (const [position, [code, plan]] of routes.entries()) {
      const faction = command[code];
      if (position) await click(`[data-campaign-command="${faction}"]`);
      for (let index = 1; index <= 9; index++) {
        await fight(code, plan, index);
      }
      victories.push([faction, plan]);
      if (shared) {
        const alternate = plan === 'A' ? 'B' : 'A';
        await click(`[data-war-mission="${faction}-09"]`);
        await fight(code, alternate, 9);
        victories.push([faction, alternate]);
      }
    }
    if (shared) await enterDesk(firstFaction, true);
    await click('#btn-campaign-archive');
    await click('[data-war-tab="results"]');
    await ready('[data-war-outcome]');
    await assertFieldOnly();
    assert.equal(await cdp.eval("document.querySelectorAll('[data-war-outcome]').length"), victories.length);
    for (const [faction, plan] of victories) {
      const result = `[data-war-outcome="${faction}-09-${plan}"]`;
      assert.ok(await cdp.eval(`document.querySelector('${result}')?.textContent.includes('${plan} · ')`));
      assert.equal(await cdp.eval(`document.querySelector('${result} .dwd-account')?.textContent.trim()`), endings.get(faction + plan));
      assert.equal(await cdp.eval(`document.querySelector('${result} .dwd-copy')?.textContent.trim()`), reports.get(faction + plan));
      if (shared) assert.notEqual(endings.get(faction + 'A'), endings.get(faction + 'B'));
    }
    await pressKey(cdp, 'Escape', 'Escape', 27);
    const checkLegend = async (faction, plan) => {
      const reward = await cdp.eval(`(() => {
        const s = ${sim};
        const hero = s.legends.get(0);
        return hero && [hero.faction, hero.style, s.legends.unit(hero.id)?.team];
      })()`);
      assert.deepEqual(reward, [faction, plan === 'A' ? 'first' : 'second', 0], 'Starting Legend for ' + faction);
    };
    if (shared) {
      await click('#btn-campaign-back');
      await ready('#btn-front-modes');
      for (const [code, firstWin] of routes) {
        const faction = command[code];
        const options = { gameMode: 'skirmish', mapId: 'rustbasin', faction, seed: 433 };
        await cdp.eval(`window.__MALFUTURE__.startSkirmish(${JSON.stringify(options)});window.__MALFUTURE__.skipIntro()`);
        await waitFor(cdp, `${sim}?.tick > 0 && ${sim}.teams.length === 2 && !${sim}.campaignRuntime`, 20000, faction);
        await checkLegend(faction, firstWin);
        console.log(faction, 'kept its first memento in a new Skirmish');
      }
    } else {
      await click('#btn-war-pentad');
      await click('#btn-war-pentad-start');
      await waitFor(cdp, `! ${sim}?.campaignRuntime && ${sim}?.teams.length === 5`, 20000, 'The Fifth Claim');
      await checkLegend(firstFaction, routes[0][1]);
    }
    assert.deepEqual(failures, []);
    if (shared) console.log('Five commands on one profile, ten final victories after reload passed');
    else console.log(firstFaction, routes[0][1], 'archive and The Fifth Claim passed');
  } finally {
    await cleanupSessionResources(tab);
  }
}

const server = url ? null : await startViteDevServer(await getFreePort());
try {
  const base = url ?? server.url;
  if (shared)
    await run(base, [
      ['I', 'A'],
      ['C', 'B'],
      ['A', 'B'],
      ['G', 'A'],
      ['R', 'B'],
    ]);
  else
    for (const code of codes.length ? codes : Object.keys(command))
      for (const plan of plans) await run(base, [[code, plan]]);
} finally {
  await cleanupSessionResources(null, server);
}
