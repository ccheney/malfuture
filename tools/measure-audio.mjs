// node tools/measure-audio.mjs [stereo-preview.wav]
// Render the same event into separate direct and reflected channels in the browser.
import { writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { runInLocalPage } from "./cdp-browser.mjs";

const preview = process.argv[2];
const rate = 44100;
const result = await runInLocalPage(
  async (sr, capture) => {
    const { WorldMixer } = await import("/src/engine/acoustics/mixer.ts");
    const { SFX_MANIFEST } = await import("/src/engine/audio.ts");
    const decode = new OfflineAudioContext(2, 1, sr);
    const load = async (key) =>
      decode.decodeAudioData(await (await fetch("/assets/sfx/" + key + ".mp3")).arrayBuffer());
    const [blast, tail, middle] = await Promise.all(
      ["explosion_big", "horizon", "canyon"].map(load),
    );
    const rows = [];
    const clips = [];
    for (const x of [7, -42, 110]) {
      const ctx = new OfflineAudioContext(4, sr * 4, sr);
      const merger = ctx.createChannelMerger(4);
      merger.connect(ctx.destination);
      function pair(offset) {
        const split = ctx.createChannelSplitter(2);
        split.connect(merger, 0, offset);
        split.connect(merger, 1, offset + 1);
        return split;
      }
      const mixer = new WorldMixer(ctx, pair(2));
      const ear = { x: 0, z: 0, yaw: 0, height: 30 };
      const sound = mixer.locate(ear, { x, z: -5, range: 196, heavy: true });
      const input = ctx.createGain();
      input.gain.value = 0.8 * sound.initial.gain;
      mixer.connect(sound, input, pair(0));
      const src = ctx.createBufferSource();
      src.buffer = blast;
      src.connect(input);
      src.start(sound.initial.delay);
      mixer.addPerspective("horizon", sound, tail, sound.initial.delay, SFX_MANIFEST.horizon);
      mixer.addPerspective("canyon", sound, middle, sound.initial.delay, SFX_MANIFEST.canyon);
      const buf = await ctx.startRendering();
      const [left, right, wetL, wetR] = Array.from({ length: 4 }, (_, i) => buf.getChannelData(i));
      let dry = 0,
        wet = 0,
        slope = 0,
        peak = 0,
        first = buf.length,
        reflected = buf.length;
      const pcm = new Int16Array(buf.length * 2);
      for (let i = 0; i < buf.length; i++) {
        const l = left[i] + wetL[i],
          r = right[i] + wetR[i];
        if (Math.max(Math.abs(l), Math.abs(r)) > 0.0001) first = Math.min(first, i);
        if (Math.max(Math.abs(wetL[i]), Math.abs(wetR[i])) > 0.0001)
          reflected = Math.min(reflected, i);
        peak = Math.max(peak, Math.abs(l), Math.abs(r));
        dry += left[i] ** 2 + right[i] ** 2;
        wet += wetL[i] ** 2 + wetR[i] ** 2;
        if (i) slope += (left[i] - left[i - 1]) ** 2 + (right[i] - right[i - 1]) ** 2;
        pcm[i * 2] = Math.round(26000 * l);
        pcm[i * 2 + 1] = Math.round(26000 * r);
      }
      const db = (v) => Number((10 * Math.log10(v)).toFixed(2));
      rows.push({
        x,
        onsetMs: Math.round((1000 * first) / sr),
        reflectionMs: Math.round((1000 * reflected) / sr),
        drr: db(dry / wet),
        brightness: db(slope / dry),
        rms: db((dry + wet) / (2 * buf.length)),
        peak,
      });
      if (capture) {
        const bytes = new Uint8Array(pcm.buffer);
        let binary = "";
        for (let i = 0; i < bytes.length; i += 8192)
          binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
        clips.push(btoa(binary));
      }
    }
    return { rows, clips };
  },
  rate,
  Boolean(preview),
);
console.table(result.rows);
const [near, mid, far] = result.rows;
assert.ok(near.onsetMs < 60 && near.onsetMs < mid.onsetMs && mid.onsetMs < far.onsetMs);
assert.ok(near.drr > mid.drr && mid.drr > far.drr && near.drr - far.drr > 10);
assert.ok(far.brightness < near.brightness && far.rms > near.rms - 22);
assert.ok(
  result.rows.every((row) => row.peak > 0 && row.peak < 1 && row.reflectionMs > row.onsetMs),
);
if (preview) {
  const body = Buffer.concat(result.clips.map((c) => Buffer.from(c, "base64")));
  const header = Buffer.alloc(44);
  header.write("RIFF");
  header.writeUInt32LE(body.length + 36, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(2, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 4, 28);
  header.writeUInt16LE(4, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(body.length, 40);
  await writeFile(preview, Buffer.concat([header, body]));
}
