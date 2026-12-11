// Compare the same authoritative packets over a real local RTCDataChannel.
// node tools/measure-wire.mjs [measured snapshot count per map] [--late]
import { runInLocalPage, runToolMain } from './cdp-browser.mjs';

runToolMain(async () => {
  const late = process.argv.includes('--late');
  const count = Number(process.argv.slice(2).find((arg) => arg !== '--late') || 360);
  if (!Number.isSafeInteger(count) || count < 20) throw new Error('At least 20 snapshots are required');
  const run = async (settings) => (await import('/tools/bench/wire.mjs')).measureWire(settings);
  const results = [];
  const cases = late
    ? [
        [2, 'blackout_megaplex', 0],
        [6, 'six_sector_ring', 0],
      ]
    : [
        [2, 'rustbasin', 0],
        [6, 'helios_commons', 0],
        [6, 'helios_commons', 80],
      ];
  for (const [players, mapId, army] of cases) {
    const result = await runInLocalPage(run, { players, mapId, army, count, burnIn: late ? 3600 : 0 });
    console.error(mapId, result.maxUnits, 'units');
    results.push(result);
  }
  console.log(JSON.stringify(results, null, 2));
});
