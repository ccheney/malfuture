#!/usr/bin/env node
// node tools/verify-button-layout.mjs [port of an existing local dev server]
// Real fonts and flex layout are required to detect movement on the first click.
import { findChromeBinary, launchChromeCdp, runInLocalPage, runToolMain, waitFor } from './cdp-browser.mjs';

async function measure() {
  await import('/styles/hud.css');
  const { createCampaignBroadcastStage } = await import('/src/ui/campaignBroadcast.ts');
  const { FrontRoomController } = await import('/src/ui/frontRoom.ts');
  const { ObserverHud } = await import('/src/ui/observerHud.ts');
  const { SUPPORTED_LOCALES, setLocaleForTest, applyDomTranslations } = await import('/src/i18n/index.ts');

  let checks = 0;
  async function check(name, elements, ...actions) {
    let first;
    for (const action of actions) {
      action();
      // Lay out the new text before waiting for its fonts.
      elements[0].getBoundingClientRect();
      await document.fonts.ready;
      const rects = elements.map((element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        if (!width || !height) throw new Error(name + ' has a hidden control');
        return [x, y, width, height];
      });
      const current = JSON.stringify(rects);
      first ??= current;
      if (first !== current) {
        throw new Error(`${document.documentElement.lang} ${name} moved from ${first} to ${current}`);
      }
      checks++;
    }
  }

  document.body.replaceChildren();
  const stage = createCampaignBroadcastStage({ parentEl: document.body, audioPlayer: null, autoTick: false });
  stage.open('opening-film', { commandId: 'ironbloom' });
  const controls = [stage.btnPause, stage.btnSkip, stage.btnReplay, stage.btnSubtitles];
  const toggle = () => stage.btnPause.click();
  await check('campaign', controls, () => {}, toggle, toggle);
  // Exercise a crowded toolbar where the browser tries to shrink both buttons.
  const tightRow = stage.btnPause.parentElement;
  tightRow.style.cssText = 'display:flex;flex-wrap:nowrap;width:120px';
  await check('crowded campaign row', controls, () => {}, toggle, toggle);
  stage.dispose();

  const template = new DOMParser().parseFromString(await (await fetch('/')).text(), 'text/html');
  for (const locale of SUPPORTED_LOCALES) {
    await setLocaleForTest(locale);
    document.documentElement.lang = locale;
    const root = document.createElement('div');
    root.className = 'observer-hud-root';
    document.body.replaceChildren(root);
    const hud = new ObserverHud(root);
    hud.enter('replay');
    const sim = { teams: [{ id: 0 }, { id: 1 }], units: [], buildings: [], time: 1 };
    const play = (paused, ended) => () =>
      hud.update(sim, {
        playing: !ended,
        paused,
        ended,
        speed: 1,
        currentTick: 2,
        totalTicks: 20,
        elapsedSec: 0.1,
        totalSec: 1,
      });
    const stats = root.querySelector('.obs-scoreboard-toggle');
    const transport = root.querySelector('.obs-controls-left > .obs-btn');
    await check(
      'replay',
      [transport, transport.nextElementSibling],
      play(false, false),
      play(true, false),
      play(false, true)
    );
    await check(
      'scoreboard',
      [stats, stats.previousElementSibling],
      ...[false, true, false].map((compact) => () => hud.toggleScoreboardCompact(compact))
    );
    hud.exit();

    const row = document.createElement('div');
    row.className = 'mp-rb';
    row.style.cssText = 'display:flex;justify-content:center;gap:8px';
    const ready = document.importNode(template.getElementById('btn-mp-ready'), true);
    const launch = document.importNode(template.getElementById('btn-mp-launch'), true);
    row.append(ready, launch);
    document.body.replaceChildren(row);
    applyDomTranslations(document);
    const room = new FrontRoomController({});
    const sync = (value) => () =>
      room.syncRoomChrome({
        isOnline: true,
        isHost: true,
        localTeam: 0,
        gameMode: 'skirmish',
        slots: [
          { type: 'human', ready: value },
          { type: 'human', ready: true },
        ],
      });
    await check('room', [ready, ready.querySelector('svg'), launch], sync(false), sync(true), sync(false));
  }
  return { checks, locales: SUPPORTED_LOCALES.length };
}

async function measureRunningGame(port) {
  const chrome = await launchChromeCdp(findChromeBinary(), 1280, 720);
  try {
    const { cdp } = chrome;
    await cdp.send('Page.navigate', { url: `http://127.0.0.1:${Number(port)}/robots.txt` });
    await waitFor(
      cdp,
      "location.pathname === '/robots.txt' && document.readyState === 'complete' && document.contentType === 'text/plain'",
      10000,
      'local test page'
    );
    return await cdp.eval('(' + measure.toString() + ')()');
  } finally {
    await chrome.cleanup();
  }
}

runToolMain(async () => {
  const port = process.argv[2];
  const result = await (port ? measureRunningGame(port) : runInLocalPage(measure));
  console.log(`Verified ${result.checks} button states across ${result.locales} locales.`);
});
