// Exercise the actual clock and graphics pipeline. With --built (serves dist) or a local preview URL,
// validate the optimized bundle. Without either, also intercept development draws.
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import {
  ROOT,
  cleanupSessionResources,
  findChromeBinary,
  getFreePort,
  launchChromeCdp,
  pressKey,
  startViteDevServer,
  waitFor,
} from "./cdp-browser.mjs";

function monitor() {
  Object.defineProperty(navigator, "modelContext", { value: undefined });
  Object.defineProperty(document, "modelContext", { value: undefined });
  const active = new Set();
  window.observerCount = () => active.size;
  window.MutationObserver = class extends MutationObserver {
    observe(...args) {
      super.observe(...args);
      active.add(this);
    }
    disconnect() {
      active.delete(this);
      super.disconnect();
    }
  };
}
async function guardDraw() {
  const { ComicRenderer } = await import("/src/engine/renderer.ts");
  const original = ComicRenderer.prototype.render;
  window.guard = { draws: 0, writes: [] };
  const cache = new WeakMap();
  function readOnly(object, path) {
    if (
      object === null ||
      typeof object !== "object" ||
      ArrayBuffer.isView(object) ||
      object instanceof Map ||
      object instanceof Set
    )
      return object;
    if (cache.has(object)) return cache.get(object);
    const reject = (_, key) => {
      window.guard.writes.push(path + "." + String(key));
      return false;
    };
    const proxy = new Proxy(object, {
      set: reject,
      deleteProperty: reject,
      defineProperty: reject,
      get(target, key, receiver) {
        const value = Reflect.get(target, key, receiver);
        if (key === "units" || key === "buildings" || key === "teams" || Array.isArray(target)) {
          if (Object.getOwnPropertyDescriptor(target, key)?.writable === false) return value;
          return readOnly(value, path + "." + String(key));
        }
        return value;
      },
    });
    cache.set(object, proxy);
    return proxy;
  }
  ComicRenderer.prototype.render = function (sim, ...args) {
    const result = original.call(this, readOnly(sim, "sim"), ...args);
    if (sim) window.guard.draws++;
    return result;
  };
}
async function verifyBrowserEntry(cdp, base) {
  const visible = (id) => `document.getElementById('${id}')?.checkVisibility()`;
  const home = `${visible("btn-front-modes")} && window.__MALFUTURE__?.startSkirmish != null`;
  await cdp.send("Page.navigate", { url: base + "/" });
  await waitFor(cdp, visible("boot-desktop-download"), 30000, "first visit installer");
  const installer = await cdp.eval('document.getElementById("boot-desktop-download").download');
  assert.match(installer, /^MALFUTURE-.+\.(dmg|exe|AppImage)$/);
  assert.equal(await cdp.eval('document.querySelector(".boot-browser-label").checkVisibility()'), true);
  const reel = 'document.querySelector(".menu-reel.has-frame")';
  await waitFor(cdp, `${reel}?.currentTime > 0`, 10000, "first gameplay frame");
  assert.equal(await cdp.eval(`(() => {
    const v = window.entryReel = ${reel};
    return v.muted && v.loop && v.playsInline && v.closest('#boot-splash') !== null && v.duration > 121 && v.duration < 122;
  })()`), true);
  // Space on a playback control must never start the game.
  await cdp.eval('document.getElementById("menu-reel-toggle").focus()');
  await pressKey(cdp, " ", "Space", 32);
  await waitFor(cdp, "entryReel.paused", 3000, "paused background");
  assert.equal(await cdp.eval(visible("boot-desktop-download")), true);
  await cdp.eval('document.getElementById("boot-start-btn").focus()');
  await pressKey(cdp, "Enter", "Enter", 13);
  await waitFor(cdp, home, 30000, "play in browser");
  assert.equal(await cdp.eval(`entryReel === ${reel} && entryReel.paused && !!entryReel.closest('#front-home')`), true);
  await click(cdp, "#menu-reel-toggle");
  await waitFor(cdp, "!entryReel.paused", 3000, "resumed footage");
  assert.equal(await cdp.eval(visible("lobby-desktop-download")), true);
  assert.equal(await cdp.eval('document.getElementById("lobby-desktop-download").download'), installer);
  // No click or Enter on a subsequent visit, even before the first battle.
  await cdp.send("Page.navigate", { url: "about:blank" });
  await waitFor(cdp, "location.href==='about:blank'", 10000, "leaving home");
  await cdp.send("Page.navigate", { url: base + "/" });
  await waitFor(cdp, home, 30000, "return straight to home");
  assert.equal(await cdp.eval('document.getElementById("boot-start-wrap").hidden'), true);
  assert.equal(await cdp.eval(visible("lobby-desktop-download")), true);
  await waitFor(cdp, `${reel}?.currentTime > 0`, 10000, "returning player footage");
  assert.equal(
    await cdp.eval('performance.getEntriesByType("resource").some(r => r.name.includes("/assets/posters/"))'),
    false,
    "the battlefield behind Home should not compete with the video for images",
  );
  await cdp.eval(`window.lastReel = ${reel}; true`);
  await click(cdp, "#btn-front-modes");
  await waitFor(cdp, "lastReel.paused", 3000, "model previews suspend the video");
  assert.equal(await cdp.eval(visible("menu-reel-toggle")), false);
  await click(cdp, "#btn-modes-back");
  await waitFor(cdp, "!lastReel.paused", 3000, "back to Home");
}

async function verifySoloDefeat(cdp) {
  const factions = ["ironbloom", "glassbone", "chitin", "aurelia", "rustborn", "ironbloom"];
  const get = "window.__MALFUTURE__.getSim()";
  for (const option of ["spectate", "restart", "exit"]) {
    const slots = factions.map((faction, i) => ({
      isHuman: i === 0,
      faction,
      allianceTeam: i + 1,
      difficulty: "normal",
    }));
    if (option === "restart") [slots[1], slots[3]] = [slots[3], slots[1]];
    const setup = JSON.stringify({ slots, mapId: "helios_commons", seed: 1337, enableAI: true });
    await cdp.eval(
      `window.__MALFUTURE__.startSkirmish(${setup}); window.__MALFUTURE__.skipIntro()`,
    );
    await waitFor(cdp, `(${get}).tick>1`, 20000, "match start");
    assert.equal(
      await cdp.eval(`window.lost=${get}; lost.executeNetCommand(0,'surrender',{})`),
      true,
    );
    await waitFor(
      cdp,
      `document.querySelectorAll('#solo-defeat[open]').length===1`,
      15000,
      "defeat options",
    );
    const loss = await cdp.eval(
      `({winner:lost.winner,over:lost.gameOver,tick:lost.tick,survivors:lost.teams.filter(t=>!t.defeated).length,choices:[...document.querySelectorAll('#solo-defeat button')].map(b=>b.textContent.toLowerCase())})`,
    );
    assert.equal(loss.over, false);
    assert.equal(loss.survivors, 5);
    assert.equal(loss.winner ?? null, null);
    assert.deepEqual(loss.choices, ["spectate", "restart", "exit"]);
    await cdp.eval(
      `document.querySelectorAll('#solo-defeat button')[${loss.choices.indexOf(option)}].click()`,
    );
    assert.equal(await cdp.eval("!!document.getElementById('solo-defeat')"), false);
    if (option === "spectate") {
      await waitFor(cdp, `lost.tick>${loss.tick + 3}`, 20000, "spectator clock");
      assert.equal(await cdp.eval(`${get}===lost`), true);
    } else if (option === "restart") {
      assert.equal(
        await cdp.eval(
          `${get}!==lost && !${get}.teams[0].defeated && ${get}.teams[1].faction===lost.teams[1].faction && ${get}.teams.length===6`,
        ),
        true,
      );
    } else {
      await waitFor(
        cdp,
        `!${get} && document.querySelector('#skirmish-dialog[open]')!==null`,
        10000,
        "exit to menu",
      );
    }
    console.log("Solo defeat", option);
  }
}
async function click(cdp, selector) {
  await waitFor(cdp, `document.querySelector('${selector}')?.checkVisibility()`, 5000, selector);
  const at = await cdp.eval(
    `(r=>({x:r.x+r.width/2,y:r.y+r.height/2}))(document.querySelector('${selector}').getBoundingClientRect())`,
  );
  for (const type of ["mousePressed", "mouseReleased"])
    await cdp.send("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
}
// The setup screen is first shown here, with the choices of the match before it already filled in.
async function verifyRememberedSetup(cdp) {
  await click(cdp, "#btn-front-modes");
  await waitFor(
    cdp,
    "document.querySelector('#front-modes')?.checkVisibility() && !document.querySelector('#front-home').checkVisibility()",
    5000,
    "Game Modes",
  );
  await click(cdp, "#btn-front-match-setup");
  await waitFor(cdp, "document.getElementById('match-setup')?.checkVisibility()", 5000, "setup");
  const shown = await cdp.eval(
    "['lobby-preview-name','lobby-preview-badge','lobby-summary-pill'].map(id=>document.getElementById(id).textContent)",
  );
  assert.equal(shown[0], "Helios Commons");
  assert.match(shown[1], /^6P/);
  assert.match(shown[2], /Helios Commons/);
  console.log("Remembered setup", shown[2]);
}
// A production build goes from the command desk straight to tactical orders.
async function verifyCampaign(cdp) {
  await click(cdp, "#btn-setup-back");
  await waitFor(cdp, "document.activeElement.matches('#front-mode-list [data-front-mode].on')", 5000, "selected mode");
  await pressKey(cdp, "Escape", "Escape", 27);
  await waitFor(cdp, "document.activeElement.id === 'btn-front-modes'", 5000, "Home");
  assert.equal(await cdp.eval("document.querySelector('#command-menu-dialog[open]') === null"), true);
  await click(cdp, "#btn-front-campaign");
  await waitFor(cdp, "document.activeElement.matches('[data-campaign-command]')", 5000, "Command Desk");
  assert.equal(await cdp.eval("document.querySelectorAll('#campaign-command-rail button:enabled').length"), 5);
  await click(cdp, '[data-campaign-command="ironbloom"]');
  await click(cdp, "#btn-campaign-primary");
  await waitFor(cdp, "document.querySelector('.chud-btn-deploy')?.checkVisibility()", 20000, "tactical orders");
  assert.equal(await cdp.eval("document.querySelector('.cb-story, .dw-film') === null"), true);
  await click(cdp, ".chud-btn-deploy");
  const sim = "window.__MALFUTURE__.getSim()";
  await waitFor(cdp, `${sim}?.tick > 5`, 10000, "campaign clock");
  assert.equal(await cdp.eval(`${sim}.campaignRuntime?.scenarioId`), "ironbloom-01");
  assert.equal(await cdp.eval("document.getElementById('campaign-hud-root')?.checkVisibility()"), true);
  console.log("Campaign deployed from the Command Desk");
}
// Esc must not close the result of a match: nothing would be left on screen to restart or exit with.
async function verifyResultStays(cdp, result) {
  const open = "[...document.querySelectorAll('dialog[open]')].map(d=>d.id)";
  assert.deepEqual(await cdp.eval(open), [result]);
  for (let i = 0; i < 3; i++) await pressKey(cdp, "Escape", "Escape", 27);
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.deepEqual(await cdp.eval(open), [result]);
}
// Leave during the opening with the keys and buttons a player has.
async function verifySurrenderFromIntro(cdp) {
  for (const [rivals, result] of [
    [1, "endgame-dialog"],
    [2, "solo-defeat"],
  ]) {
    const slots = ["ironbloom", "glassbone", "chitin"].slice(0, rivals + 1).map((faction, i) => ({
      isHuman: i === 0,
      faction,
      allianceTeam: i + 1,
      difficulty: "normal",
    }));
    const setup = { slots, mapId: "helios_commons", seed: 1337, enableAI: true, matchIntroMode: "always" };
    await cdp.eval(`window.__MALFUTURE__.startSkirmish(${JSON.stringify(setup)})`);
    await waitFor(cdp, `window.__MALFUTURE__.getIntroState().elapsed>1`, 20000, "intro");
    await pressKey(cdp, "Escape", "Escape", 27);
    await click(cdp, "#btn-surrender");
    await click(cdp, "#btn-surrender");
    await waitFor(cdp, `document.getElementById('${result}')?.open`, 10000, result);
    assert.equal(await cdp.eval("window.__MALFUTURE__.getIntroState().active"), false);
    await verifyResultStays(cdp, result);
    console.log("Surrender from intro", result);
  }
}
// The base falls with the player's hands still on the keys: T opens the tech tree while the signal is lost.
async function verifyLostBase(cdp) {
  await cdp.eval(
    "window.__MALFUTURE__.startSkirmish({mapId:'rustbasin',enableAI:true,seed:433});window.__MALFUTURE__.skipIntro()",
  );
  await cdp.eval(
    "(()=>{const s=window.__MALFUTURE__.getSim();for(const e of [...s.buildings,...s.units])if(e.team===s.localTeam)e.hp=0})()",
  );
  await waitFor(cdp, "window.__MALFUTURE__.getSim().gameOver", 5000, "lost base");
  await pressKey(cdp, "t", "KeyT", 84);
  await waitFor(cdp, "document.getElementById('tech-dialog')?.open", 2000, "tech tree");
  await waitFor(cdp, "document.getElementById('endgame-dialog')?.open", 10000, "debrief");
  await verifyResultStays(cdp, "endgame-dialog");
  console.log("Lost base endgame-dialog");
}
const TYPES = { mp4: "video/mp4", html: "text/html", js: "text/javascript", css: "text/css", json: "application/json", svg: "image/svg+xml", wasm: "application/wasm" };
async function serveDist() {
  const dist = path.join(ROOT, "dist");
  const assets = path.join(dist, "assets");
  const entries = await readdir(assets, { recursive: true });
  for (const entry of entries) {
    const name = entry.split(path.sep).join("/");
    assert.doesNotMatch(name, /^(campaign\/broadcasts|music\/campaign|sfx\/(voices\/[^/]+\/)?campaign)(\/|$)/);
    if (name.endsWith(".js") || name.endsWith(".css")) {
      const source = await readFile(path.join(assets, entry), "utf8");
      assert.ok(!/campaign-broadcast-stage|dw-film|dw-end-IA|dw-open-I1\b|of-01-red-bathing-cap/.test(source),
        "Archived campaign material in " + entry);
    }
  }
  const built = createServer(async (request, response) => {
    const { pathname } = new URL(request.url, "http://localhost");
    const file = path.join(dist, pathname === "/" ? "index.html" : decodeURIComponent(pathname));
    try {
      const body = await readFile(file);
      response.setHeader("content-type", TYPES[path.extname(file).slice(1)] ?? "application/octet-stream");
      response.end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  // Leaves with this process
  built.unref();
  await new Promise((resolve) => built.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${built.address().port}`;
}
let url = process.argv[2];
const serveBuilt = url === "--built";
if (url && !serveBuilt) assert.ok(/^http:\/\/(?:localhost|127\.0\.0\.1):\d+$/.test(url));
let tab, server;
try {
  if (!url) server = await startViteDevServer(await getFreePort());
  if (serveBuilt) url = await serveDist();
  tab = await launchChromeCdp(findChromeBinary(), 1440, 900);
  const { cdp } = tab;
  const errors = [];
  cdp.ws.addEventListener("message", (event) => {
    const { method, params } = JSON.parse(event.data);
    if (method === "Runtime.exceptionThrown")
      errors.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
    if (method === "Runtime.consoleAPICalled" && params.type === "error")
      errors.push(params.args.map((a) => a.description ?? a.value).join(" "));
  });
  await cdp.send("Runtime.enable");
  await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
    source: "(" + monitor.toString() + ")()",
  });
  await cdp.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
  await verifyBrowserEntry(cdp, url ?? server.url);
  if (!url) await cdp.eval("(" + guardDraw.toString() + ")()");
  await cdp.eval(
    `window.__MALFUTURE__.startSkirmish({mapId:'rustbasin', enableAI:true, startPaused:false, seed:433});window.__MALFUTURE__.skipIntro();`,
  );
  await waitFor(cdp, `window.__MALFUTURE__.getSim().tick >= 50`, 30000, "skirmish");
  assert.equal(
    await cdp.eval(
      `performance.getEntriesByType("resource").some(r=>/\\bwebmcp(?:[-.])/i.test(r.name))`,
    ),
    false,
  );
  assert.equal(await cdp.eval("lastReel.paused && !lastReel.isConnected && !lastReel.hasAttribute('src')"), true);
  await verifySoloDefeat(cdp);
  await verifyRememberedSetup(cdp);
  await verifyCampaign(cdp);
  await verifySurrenderFromIntro(cdp);
  await verifyLostBase(cdp);
  const before = await cdp.eval("observerCount()");
  assert.ok(before > 0);
  if (!url) {
    const guard = await cdp.eval("window.guard");
    assert.deepEqual(guard.writes, []);
    assert.ok(guard.draws > 0, "No guarded render");
    console.log("Guarded draws", guard.draws);
  }
  await cdp.eval('window.dispatchEvent(new PageTransitionEvent("pagehide",{persisted:false}))');
  await cdp.eval(
    "new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))",
  );
  assert.equal(await cdp.eval("observerCount()"), 0);
  assert.equal(await cdp.eval("Boolean(window.__MALFUTURE__)"), false);
  // Exclude the dev server's own unload and error hooks. The game owns the rest.
  const { result } = await cdp.send("Runtime.evaluate", {
    expression: `[window, document, document.fonts, document.documentElement, document.getElementById('game-canvas'), document.getElementById('minimap-canvas')].flatMap(o=>Object.keys(getEventListeners(o)))`,
    includeCommandLineAPI: true,
    returnByValue: true,
  });
  assert.deepEqual(
    result.value.filter((type) => !["beforeunload", "error", "unhandledrejection"].includes(type)),
    [],
  );
  console.log("Released observers", before);
  assert.deepEqual(errors, []);
} finally {
  await cleanupSessionResources(tab, server);
}
