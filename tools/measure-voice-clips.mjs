// node tools/measure-voice-clips.mjs
// Decode every announcer clip in the browser and write its length to src/engine/voiceClipLengths.json,
// which times captions for players who have not loaded the clips. Run after changing a recording.
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { ROOT, runInLocalAudioPage } from "./cdp-browser.mjs";

const lengths = await runInLocalAudioPage(async () => {
  const { VOICE_CUES, FACTION_AUDIO_PROFILES } = await import("/src/engine/audio.ts");
  const { SUPPORTED_LOCALES } = await import("/src/i18n/types.ts");
  const ctx = new OfflineAudioContext(1, 1, 48000);
  const factions = {};
  for (const locale of SUPPORTED_LOCALES)
    for (const faction of Object.keys(FACTION_AUDIO_PROFILES)) {
      const hundredths = [];
      for (const cue of VOICE_CUES) {
        const res = await fetch(`/assets/sfx/voices/${locale}/${faction}/${cue}.mp3`);
        if (!res.ok) throw new Error(`${locale}/${faction}/${cue}: ${res.status}`);
        const clip = await ctx.decodeAudioData(await res.arrayBuffer());
        hundredths.push(Math.round(clip.duration * 100));
      }
      factions[`${locale}/${faction}`] = hundredths.join(" ");
    }
  return { cues: VOICE_CUES.join(" "), hundredths: factions };
});
const file = path.join(ROOT, "src/engine/voiceClipLengths.json");
await writeFile(file, JSON.stringify(lengths, null, 2) + "\n");
console.log(`${Object.keys(lengths.hundredths).length} announcers -> ${file}`);
