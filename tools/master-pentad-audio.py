"""Master Pentad's call and narration from ElevenLabs <generationId>.mp3 takes.

Run python3 tools/master-pentad-audio.py /path/to/originals with the dependencies
of master-legend-audio.py plus praat-parselmouth 0.4.7. No speech is requested.
"""

import importlib.util
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
import parselmouth as pm
import soundfile as sf

TOOLS = Path(__file__).resolve().parent
BANK = TOOLS.parent / "assets/sfx/voices/en/campaign/pentad"
WORLD = ("arrival", "ascent")


def world_voice(audio, source, line):
    # Shared prologue signal chain in docs/campaign/voice-casting.md. Keep Erin's
    # formants on both the lead and lower fourth. Seed Praat's unvoiced grains.
    raw, rate = sf.read(source / (line["generationId"] + ".mp3"))
    if rate != audio.RATE or raw.ndim != 1:
        raise ValueError("Expected original 44.1 kHz mono narration")
    sound = pm.Sound(raw, rate)
    setting = line["narrationMaster"]

    def layer(ratio):
        pm.praat.run("random_initializeWithSeedUnsafelyButPredictably (47)")
        shifted = pm.praat.call(
            sound, "Change gender", 95, 350, 1.0,
            setting["medianHz"] * ratio, 1.0, setting["ratio"]
        )
        return shifted.values[0]

    lead = layer(1.0)
    low = audio.match(layer(.75), lead)
    band = audio.eq(lead, (380, 2800), "bandpass")
    envelope = np.sqrt(np.maximum(0, audio.eq(band ** 2, 18)))
    hiss = np.random.default_rng(47).normal(size=len(lead)) * envelope
    phase = 2 * np.pi * 67 * np.arange(len(lead)) / rate
    radio = band * (1 + .18 * np.sin(phase)) + .018 * hiss
    radio = audio.delay(audio.match(radio, lead), 5.26)
    # The vocoder includes the dry lead. Its two carriers are a fifth apart.
    voice = audio.machine_voice(lead, {"bands": 12, "carrierHz": 97, "send": .084})
    return audio.eq(voice + .145 * low + .09 * radio, 42, "highpass")


def master_world(audio, source, name, line, temp):
    voice = world_voice(audio, source, line)
    voice[:180] *= np.linspace(0, 1, 180)
    voice[-1400:] *= np.linspace(1, 0, 1400) ** 2
    out = audio.BANK / f"{name}.mp3"
    sf.write(temp, voice, audio.RATE, subtype="FLOAT")
    level, _ = audio.measure(temp)
    for _ in range(4):
        voice *= 10 ** ((-17.5 - level) / 20)
        sf.write(temp, .76 * np.tanh(voice / .76), audio.RATE, subtype="PCM_24")
        subprocess.run(["lame", "--silent", "-b", "160", str(temp), str(out)], check=True)
        level, peak = audio.measure(out)
        if abs(level + 17.5) <= .15 and peak <= -2.07:
            print(name, level, "LUFS", peak, "dBTP", len(voice) / audio.RATE, "s")
            return
    raise ValueError("Check narrator mix for " + name)


def render(source):
    module = importlib.util.spec_from_file_location("legend_audio", TOOLS / "master-legend-audio.py")
    audio = importlib.util.module_from_spec(module)
    module.loader.exec_module(audio)
    legends = json.loads((TOOLS / "voice-scripts/legends.json").read_text())
    lines = json.loads((TOOLS / "voice-scripts/pentad.json").read_text())
    profiles = audio.campaign_profiles(legends)
    if lines.keys() != profiles.keys() | set(WORLD):
        raise ValueError("Expected two narrator passages and one line from each Legend")
    opening = json.loads((BANK.parent / "broadcasts/provenance.json").read_text())
    erin = next(row["voiceId"] for row in opening["takes"] if row["key"] == "chime")

    with tempfile.TemporaryDirectory() as scratch:
        # Keep all intermediate files out of the live Legend bank.
        audio.BANK = Path(scratch)
        wav = audio.BANK / "take.wav"
        for name, line in lines.items():
            if name in WORLD:
                if line["voiceId"] != erin:
                    raise ValueError("Wrong shared narrator")
                master_world(audio, source, name, line, wav)
                continue
            # The select mix uses each ordinary voice, including Tik's 60% chorus.
            cue = name + "-select"
            if line["voiceId"] != legends[cue]["voiceId"]:
                raise ValueError("Wrong actor for " + name)
            audio.master(source, cue, line, wav, profiles)
            (audio.BANK / f"{cue}.mp3").rename(audio.BANK / f"{name}.mp3")

        BANK.mkdir(parents=True, exist_ok=True)
        for name in lines:
            shutil.copyfile(audio.BANK / f"{name}.mp3", BANK / f"{name}.mp3")


if __name__ == "__main__":
    render(Path(sys.argv[1]))
