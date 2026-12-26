/**
 * node tools/measure-gameplay.mjs [duel|city|battle|ring|fronts|selection] [--frames 390] [--seed 31781] [--live] [--sustain] [--profile] [--trace file.json]
 * selection --quality low|medium|high [--clear] compares the same six-player fight with and without 200 selected droids.
 * Run the actual skirmish loop including live signage, the HUD, minimap and effects.
 * By default, give the main callback 60 Hz timestamps for repeatable simulation progress.
 * --live keeps native RAF timing and automatic graphics relief. Match outcomes may vary.
 * Add --uncapped to --live for a throughput diagnostic without Chrome frame limiting or GPU vsync.
 * wallFrameMs measures intervals between actual callback entries, including browser scheduling delay.
 * --sustain tops up the three fronts every five game seconds as troops are lost.
 * --allocations samples allocations (including reclaimed objects) in a separate run.
 * --profile samples the measured frames and lists the functions with the most self time.
 * --trace saves a Chrome trace of the same frames with style, layout and paint work and what caused it.
 * Both slow the run, so take timings without them.
 * Results measure main-thread work. Use measure-render.mjs for GPU timings.
 */
import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import {
  cleanupSessionResources, findChromeBinary, getFreePort, launchChromeCdp,
  openGame, runToolMain, startViteDevServer,
} from './cdp-browser.mjs';

const scenarios = {
  selection: ['helios_commons',6,0,false,true],
  duel: ['rustbasin', 2, 0],
  city: ['blackout_megaplex', 2, 80],
  battle: ['helios_commons', 6, 80],
  ring: ['six_sector_ring', 6, 80],
  fronts: ['helios_commons', 6, 0, true],
};

// Only the local dev build is used here. Keep other RAF users on the browser
// clock. Hold the next game callback at the boundaries so CDP round trips and
// the end-of-run checksum cannot advance the simulated match.
function installClock(live) {
  localStorage.setItem('malfuture.introSettings.v1', JSON.stringify({ matchIntroMode: 'never' }));
  const raf = window.requestAnimationFrame.bind(window);
  let timestamp, remaining, done, wall, previousEntry;
  const rows = [];
  const changes = [];
  window.playTest = {
    live, changes,
    run(count) {
      rows.length = 0;
      changes.length = 0;
      remaining = count;
      return new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Game frame callback stalled or missing')), 30000 + 150 * count);
        done = () => {
          clearTimeout(timeout);
          resolve(rows);
        };
      });
    },
  };
  window.requestAnimationFrame = (callback) => {
    if (callback.name !== 'frame') return raf(callback);
    return raf((now) => {
      const entry = performance.now();
      const entryInterval = entry - (previousEntry ?? entry);
      previousEntry = entry;
      if (remaining === undefined) {
        timestamp = now;
        return callback(now);
      }
      if (!remaining) return requestAnimationFrame(callback);
      const previous = timestamp ?? now;
      const elapsed = now - (wall ?? now);
      wall = now;
      timestamp = live ? now : previous + 1000 / 60;
      if (window.playTest.watchCenter && rows.length % 30 === 0) window.__MALFUTURE__.jumpCamera(192, 192);
      const injectedMs = window.playTest.reinforce?.() ?? 0;
      const t = performance.now();
      callback(timestamp);
      const duration = performance.now() - t;
      const metrics = window.__MALFUTURE__.getMetrics();
      const relief = metrics.perfGovernor;
      if (live && relief && changes.at(-1)?.level !== relief.level) {
        const { level, source, pressureState, avgFrameMs } = relief;
        changes.push({ frame: rows.length, level, source, pressureState, avgFrameMs });
      }
      rows.push([duration, metrics.simMs, metrics.renderMs, relief?.level, timestamp - previous, injectedMs, elapsed, entryInterval]);
      if (--remaining === 0) done();
    });
  };
}

async function startMatch([mapId, players, extra, fronts, selection], seed, sustain, quality, clear) {
  const { matchConfig, deployArmies, deployBattlefronts } = await import('/tools/bench/scenarios.mjs');
  const api = window.__MALFUTURE__;
  // The 3.2-second opening glide otherwise overrides jumpCamera during sampling.
  // Skip the glide only at startup. Keep normal graphics and motion for the measured battle.
  const motion = api.getSettings().reducedMotionMode;
  api.applySettings({ quality, perfGovernorEnabled: window.playTest.live, ...(selection ? { reducedMotionMode: 'on' } : {}) });
  api.startSkirmish({ ...matchConfig(players, mapId, !fronts), seed, localTeam: fronts ? 2 : 0 });
  api.skipIntro();
  if (selection) api.applySettings({ reducedMotionMode: motion });
  const sim = api.getSim();
  if (sim.teams.length !== players || sim.map.seed !== seed) throw new Error('Unexpected match configuration');
  if (selection) {
    // Put 200 friendly droids in a tight block. The other five factions fight on
    // either side. Select using the real input so HUD, rings and outline are timed.
    const army = sim.units.filter(u=>u.team===0 && u.type === 'droid');
    sim.damageUnit(sim.units.find(u=>u.team===0 && u.type==='scout'),1e6);
    for(let i=0;i<200;i++){
      const x=182+(i%20),z=187+Math.floor(i/20);
      if (army[i]) Object.assign(army[i],{x,z,prevX:x,prevZ:z});
      else army.push(sim.spawnUnit(0,'droid',x,z));
    }
    for(let team=1;team<=5;team++){
      const x = team<3 ? 165 : 219;
      const z = team%2 ? 184 : 200;
      const ids=[];
      for(let i=0;i<56;i++){
        const u=sim.spawnUnit(team,i%2?'tank':'rocket',x+(i%7)-3,z+Math.floor(i/7)-4);
        ids.push(u.id);
      }
      sim.issueMove(ids,x,192,{attackMove:true});
    }
    api.jumpCamera(192,192);
    window.playTest.watchCenter=true;
    if(!clear) {
      const event = {key:'f',code:'KeyF',bubbles:true};
      for (const type of ['keydown','keyup']) document.body.dispatchEvent(new KeyboardEvent(type,event));
    }
  } else if (fronts) {
    if (sim.aiControllers.length !== 6) throw new Error('Expected all six commanders');
    deployBattlefronts(sim);
    window.playTest.watchCenter = true;
    if (sustain) {
      const load = { min: sim.units.length, max: sim.units.length, added: 0, waves: 0 };
      window.playTest.load = load;
      let next = sim.time + 5;
      window.playTest.reinforce = () => {
        load.min = Math.min(load.min, sim.units.length);
        if (sim.time < next || sim.gameOver) return 0;
        const start = performance.now();
        load.added += deployBattlefronts(sim, true);
        load.waves++;
        next += 5;
        load.max = Math.max(load.max, sim.units.length);
        return performance.now() - start;
      };
    }
  } else deployArmies(sim, players, extra);
  if (extra) api.jumpCamera(192, 192);
  const units = sim.units.length;
  await window.playTest.run(65);
  if (api.getStateSummary().paused || sim.gameOver || api.getIntroState().active) throw new Error('Inactive match');
  if(!selection) return { tick: sim.tick, units };
  if (api.getSettings().quality !== quality) throw Error('Unexpected quality preset');
  const { camX, camZ } = api.getMetrics();
  if (!(Math.hypot(camX - 192, camZ - 192) < 1)) throw Error('Camera drifted away from the army ' + [camX, camZ]);
  const ids = api.getStateSummary().selectedIds;
  if(ids.length!==(clear?0:200)||ids.some(id=>sim.unitById.get(id)?.type!=='droid')) throw Error('Selection mismatch '+ids.length);
  const gl = document.createElement('canvas').getContext('webgl2');
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL);
  return {tick:sim.tick,units:sim.units.length,selected:ids.length,camX,camZ,quality,gpu,width:innerWidth,height:innerHeight,dpr:devicePixelRatio};
}

function distribution(values) {
  if (!values.length) return null;
  if (!values.every(Number.isFinite)) throw new Error('Missing frame measurements');
  values.sort((a, b) => a - b);
  return {
    mean: values.reduce((a, b) => a + b, 0) / values.length,
    median: values[Math.ceil(values.length * 0.5) - 1],
    p95: values[Math.ceil(values.length * 0.95) - 1],
    p99: values[Math.ceil(values.length * 0.99) - 1],
    max: values.at(-1),
  };
}

// Share of samples per function, by its own time and including everything it calls.
function summarizeProfile({ nodes, samples, timeDeltas }) {
  const byId = new Map(nodes.map((n) => [n.id, { ...n, self: 0 }]));
  let total = 0;
  samples.forEach((id, i) => {
    byId.get(id).self += timeDeltas[i];
    total += timeDeltas[i];
  });
  const label = ({ callFrame: f }) => `${f.functionName || '(anonymous)'} ${f.url.replace(/^.*?\/(src|@)/, '$1').replace(/\?.*/, '')}:${f.lineNumber + 1}`;
  const own = new Map();
  const inclusive = new Map();
  const visit = (node, stack) => {
    const name = label(node);
    const outermost = !stack.has(name);
    if (outermost) stack.add(name);
    let sum = node.self;
    for (const child of node.children ?? []) sum += visit(byId.get(child), stack);
    own.set(name, (own.get(name) ?? 0) + node.self);
    if (outermost) {
      stack.delete(name);
      inclusive.set(name, (inclusive.get(name) ?? 0) + sum);
    }
    return sum;
  };
  visit(byId.get(nodes[0].id), new Set());
  const top = (map, count) => [...map].sort((a, b) => b[1] - a[1]).slice(0, count)
    .map(([name, us]) => `${(us / 1000).toFixed(1).padStart(8)} ms ${((100 * us) / total).toFixed(1).padStart(5)}%  ${name}`);
  return { self: top(own, 60), inclusive: top(inclusive, 90) };
}

async function stopTrace(cdp) {
  const done = new Promise((resolve) => cdp.ws.addEventListener('message', function listen(event) {
    const message = JSON.parse(event.data);
    if (message.method !== 'Tracing.tracingComplete') return;
    cdp.ws.removeEventListener('message', listen);
    resolve(message.params.stream);
  }));
  await cdp.send('Tracing.end');
  const handle = await done;
  let text = '';
  for (let eof = false; !eof;) {
    const chunk = await cdp.send('IO.read', { handle, size: 4 * 1024 * 1024 });
    text += chunk.data;
    eof = chunk.eof;
  }
  await cdp.send('IO.close', { handle });
  return text;
}

async function browserMetrics(cdp) {
  const { metrics } = await cdp.send('Performance.getMetrics');
  return Object.fromEntries(metrics.map(({ name, value }) => [name, value]));
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      quality: { type:'string', default:'high' },
      clear: { type:'boolean', default:false },
      frames: { type: 'string', default: '390' },
      seed: { type: 'string', default: '31781' },
      live: { type: 'boolean', default: false },
      uncapped: { type: 'boolean', default: false },
      sustain: { type: 'boolean', default: false },
      allocations: { type: 'boolean', default:false },
      profile: { type: 'boolean', default: false },
      trace: { type: 'string' },
    },
  });
  const [scenario = 'battle'] = positionals;
  if (values.uncapped && !values.live) throw new Error('--uncapped requires --live');
  if (!['low','medium','high'].includes(values.quality)) throw Error('Choose low, medium or high');
  if (values.sustain && scenario !== 'fronts') throw new Error('--sustain requires fronts');
  if (positionals.length > 1 || !Object.hasOwn(scenarios, scenario)) throw new Error('Choose duel, city, battle, ring, fronts or selection');
  const frames = Number(values.frames);
  const seed = Number(values.seed);
  if (!Number.isSafeInteger(frames) || frames <= 0 || frames % 3) throw new Error('Frame count must be a positive multiple of three');
  if (!Number.isInteger(seed) || seed < 1 || seed > 0xffffffff) throw new Error('Use a positive 32-bit seed');
  const chromePath = findChromeBinary();
  if (!chromePath) throw new Error('Chrome or Chromium is required. Set CHROME_BIN to its path.');
  const vite = await startViteDevServer(await getFreePort());
  let chrome;
  try {
    chrome = await launchChromeCdp(chromePath, 1920, 1080, 'malfuture-gameplay-', { uncapped: values.uncapped });
    const { cdp } = chrome;
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: '(' + installClock.toString() + ')(' + values.live + ')' });
    await openGame(cdp, vite.url);
    const start = await cdp.eval('(' + startMatch.toString() + ')(...' + JSON.stringify([scenarios[scenario], seed, values.sustain, values.quality, values.clear]) + ')');
    await cdp.send('Performance.enable');
    const before = await browserMetrics(cdp);
    if(values.allocations) await cdp.send('HeapProfiler.enable');
    if(values.allocations) await cdp.send('HeapProfiler.startSampling', {samplingInterval:131072,includeObjectsCollectedByMajorGC:true,includeObjectsCollectedByMinorGC:true});
    if (values.profile) {
      await cdp.send('Profiler.enable');
      await cdp.send('Profiler.setSamplingInterval', { interval: 100 });
      await cdp.send('Profiler.start');
    }
    if (values.trace) {
      await cdp.send('Tracing.start', {
        transferMode: 'ReturnAsStream',
        traceConfig: {
          includedCategories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'blink', 'cc', 'gpu',
            'disabled-by-default-devtools.timeline.invalidationTracking'],
        },
      });
    }
    const rows = await cdp.eval('window.playTest.run(' + frames + ')');
    if (values.trace) writeFileSync(values.trace, await stopTrace(cdp));
    if (values.profile) {
      const { self, inclusive } = summarizeProfile((await cdp.send('Profiler.stop')).profile);
      console.log(['Self time', ...self, '', 'Including callees', ...inclusive, ''].join('\n'));
    }
    const after = await browserMetrics(cdp);
    let sampledBytesPerFrame;
    if(values.allocations) {
      const {profile} = await cdp.send('HeapProfiler.stopSampling');
      sampledBytesPerFrame=profile.samples.reduce((sum,v)=>sum+v.size,0)/frames;
    }
    const reliefChanges = values.live ? await cdp.eval('window.playTest.changes') : undefined;
    const end = await cdp.eval(`(async () => {
      const { computeSimCheckpointHash } = await import('/src/game/replayManager.ts');
      const sim = window.__MALFUTURE__.getSim();
      const {camX, camZ} = window.__MALFUTURE__.getMetrics();
      return {
        tick: sim.tick, units: sim.units.length, replay: computeSimCheckpointHash(sim),
        load: window.playTest.load, selected: window.__MALFUTURE__.getStateSummary().selectedIds.length,
        winner: sim.winner, camX, camZ,
        resources: sim.teams.map(t => [t.credits, t.alloy]),
        remainingHp: sim.teams.map((t, id) => sim.units.filter(u => u.team === id).reduce((sum,u) => sum + u.hp, 0)),
        orders: sim.units.reduce((counts, u) => {
          const key = u.order?.type ?? u.state;
          counts[key] = (counts[key] || 0) + 1;
          return counts;
        }, {}),
      };
    })()`);
    if (scenario === 'selection' && !(Math.hypot(end.camX - 192, end.camZ - 192) < 1)) {
      throw new Error('Measured frames ended outside the battle');
    }
    const fixedMismatch = !values.live && (end.tick !== start.tick + frames / 3 || rows.some((row) => row[3] !== 0));
    if (fixedMismatch || rows.length !== frames || end.tick <= start.tick) {
      throw new Error('Unexpected simulation progress or graphics relief');
    }
    // The first interval crosses CDP boundaries. Compare the browser's frame timestamps
    // to elapsed wall time between callback entries, regardless of the game clock.
    const wallFrameMs = distribution(rows.slice(1).map(row => row[7]));
    console.log(JSON.stringify({
      scenario, seed, frames, start, end, userAgent: chrome.userAgent,
      live: values.live, uncapped: values.uncapped, wallFrameMs, wallFps: 1000 / wallFrameMs.mean,
      ...(scenario === 'selection' && {
        // Chrome's original rAF timestamps are independent of the virtual simulation clock.
        actualFrameMs: distribution(rows.slice(1).map(row=>row[6])),
        fps: 1000/distribution(rows.slice(1).map(row=>row[6])).mean,
        sampledBytesPerFrame,
        heapDeltaBytes: after.JSHeapUsedSize - before.JSHeapUsedSize,
      }),
      ...(values.live && {
        reliefChanges,
        framesByReliefLevel: [0, 1, 2, 3, 4].map((level) => rows.filter((r) => r[3] === level).length),
      }),
      milliseconds: {
        // Exclude the first interval, which includes the CDP round trip between blocks.
        ...(values.live && { frameInterval: distribution(rows.slice(1).map((row) => row[4])) }),
        // A batch is injected before the game callback. Its cost is in the
        // next RAF interval, so report it separately while keeping every frame above.
        ...(values.sustain && {
          reinforcementBatch: distribution(rows.map((r) => r[5]).filter((ms) => ms > 0)),
          ...(values.live && {
            intervalAfterBatch: distribution(rows.slice(1).filter((_, i) => rows[i][5] > 0).map((r) => r[4])),
            intervalBetweenBatches: distribution(rows.slice(1).filter((_, i) => rows[i][5] === 0).map((r) => r[4])),
          }),
        }),
        frameCallback: distribution(rows.map((row) => row[0])),
        simulation: distribution(rows.map((row) => row[1])),
        render: distribution(rows.map((row) => row[2])),
        totalLayout: 1000 * (after.LayoutDuration - before.LayoutDuration),
        totalStyle: 1000 * (after.RecalcStyleDuration - before.RecalcStyleDuration),
        totalTasks: 1000 * (after.TaskDuration - before.TaskDuration),
      },
      layouts: after.LayoutCount - before.LayoutCount,
      styleRecalculations: after.RecalcStyleCount - before.RecalcStyleCount,
    }, null, 2));
  } finally {
    await cleanupSessionResources(chrome, vite);
  }
}

runToolMain(main);
