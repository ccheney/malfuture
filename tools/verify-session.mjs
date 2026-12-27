// Exercise the actual clock and graphics pipeline. With a local preview URL,
// validate the optimized bundle. Without one, also intercept development draws.
import assert from "node:assert/strict";
import {
  cleanupSessionResources,
  findChromeBinary,
  getFreePort,
  launchChromeCdp,
  openGame,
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
const url = process.argv[2];
if (url) assert.ok(/^http:\/\/(?:localhost|127\.0\.0\.1):\d+$/.test(url));
let tab, server;
try {
  if (!url) server = await startViteDevServer(await getFreePort());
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
  await openGame(cdp, url ?? server.url);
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
  await verifySoloDefeat(cdp);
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
