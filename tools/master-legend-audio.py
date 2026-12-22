"""Render the English Legend bank from ElevenLabs originals named <generationId>.mp3.

Run python3 tools/master-legend-audio.py /path/to/originals with NumPy, SciPy,
SoundFile, LAME and FFmpeg. This is an offline authoring tool. The shipped mixes
need only the ordinary in-game voice and effects buses.
"""
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy import signal

RATE = 44100
ROOT = Path(__file__).resolve().parents[1]
BANK = ROOT / "assets/sfx/legends"

# Use the actors from campaign dialogue, including the gate's present-day voice.
SPEAKERS = {
    "ironbloom": "forge-marshal",
    "glassbone": "pell",
    "chitin": "tik",
    "aurelia": "june",
    "rustborn": "aunt-coil",
}


def campaign_profiles(specs):
    ledger = ROOT / "assets/sfx/voices/en/campaign/provenance.json"
    entries = json.loads(ledger.read_text())["files"]
    profiles = {}
    for faction, speaker in SPEAKERS.items():
        roles = [row for row in entries if row["speakerId"] == speaker]
        if not roles:
            raise ValueError("Missing campaign role: " + speaker)
        voice, effect = roles[0]["voiceId"], roles[0].get("machineVoice")
        if any(r["voiceId"] != voice or r.get("machineVoice") != effect for r in roles):
            raise ValueError("Review campaign variants for " + speaker)
        for cue in ("select", "alternate", "awaken", "signature"):
            if specs[f"{faction}-{cue}"]["voiceId"] != voice:
                raise ValueError(f"Wrong actor for {faction}-{cue}")
        profiles[faction] = effect
    return profiles


def eq(audio, cutoff, mode="lowpass", order=2):
    bank = signal.butter(order, cutoff, mode, fs=RATE, output="sos")
    return signal.sosfilt(bank, audio)


def rms(audio):
    return max(1e-8, np.sqrt(np.mean(audio ** 2)))


def match(audio, reference):
    return audio * (rms(reference) / rms(audio))


def delay(audio, milliseconds):
    indices = np.arange(len(audio))
    return np.interp(indices - milliseconds * RATE / 1000, indices, audio, left=0)


def machine_voice(voice, profile):
    # Campaign character chain documented in docs/campaign/voice-casting.md.
    # Analyze the speech and shape two softened saws a fifth apart. Keep the
    # reflection and ring modulation on the return, preserving the dry consonants.
    phase = 2 * np.pi * np.arange(len(voice)) * profile["carrierHz"] / RATE
    carrier = eq(.6 * signal.sawtooth(phase) + .4 * signal.sawtooth(1.5 * phase), 4900)
    output = np.zeros_like(voice)
    edges = np.geomspace(120, 4900, profile["bands"] + 1)
    for low, high in zip(edges, edges[1:]):
        analysis = eq(voice, (low, high), "bandpass")
        envelope = np.sqrt(np.maximum(0, eq(analysis ** 2, 48)))
        band = eq(carrier, (low, high), "bandpass")
        output += band * (envelope / rms(band))
    output = match(output, voice) + .12 * voice * np.sin(phase)
    output += .22 * delay(output, 4.65)
    return voice + profile["send"] * match(output, voice)


def pitched_double(voice, ratio):
    # Compensate for the pitch change before resampling. Pad the end so
    # FFmpeg's overlap window cannot truncate the last syllable.
    cmd = ["ffmpeg", "-loglevel", "error", "-f", "f32le", "-ar", str(RATE),
           "-ac", "1", "-i", "pipe:0", "-af",
           f"atempo={1/ratio},asetrate={round(RATE*ratio)},aresample={RATE}",
           "-f", "f32le", "pipe:1"]
    padded = np.pad(voice, (0, RATE // 5)).astype("<f4")
    data = subprocess.run(cmd, input=padded.tobytes(), capture_output=True, check=True)
    double = np.frombuffer(data.stdout, dtype="<f4")[:len(voice)]
    if len(double) != len(voice):
        raise ValueError("Truncated pitch layer")
    return match(double, voice)


def chitin_chorus(voice, strength):
    # Chitin's approved narration mix. Only the returns change with the Core.
    # Jessica's lead stays at its original pitch and speed in both versions.
    upper = pitched_double(voice, 1.535)
    lower = pitched_double(voice, .825)
    phase = 2 * np.pi * np.arange(len(voice)) / RATE
    envelope = np.sqrt(np.maximum(0, eq(voice ** 2, 12)))
    pulse = np.minimum(1, envelope / rms(voice))
    flutter = voice * np.sin(38 * phase) * pulse
    rasp = match(eq(np.tanh(voice / rms(voice)), 1500, "highpass"), voice)
    ring = voice * np.sin(94 * phase)
    texture = .1185 * upper + .0615 * lower + .061 * flutter + .013 * rasp + .0405 * ring
    return .784 * voice + strength * texture


def effect(audio, name):
    # Move high, brittle textures into the midrange. Add weight beneath the
    # ratchet and shell sounds without lifting the top end.
    ratios = {"glassbone": 4, "chitin": 2, "rustborn": 2}
    audio = signal.resample_poly(audio, ratios.get(name, 1), 1)
    audio = eq(eq(audio, 53, "highpass"), 6700)
    if name == "glassbone":
        # The glass sample is a sustained pure partial. Break it into a
        # quick reflected pair, with a small falling interval.
        audio = audio[:int(1.38 * RATE)]
        echo = signal.resample_poly(audio, 4, 5)
        x = np.arange(len(audio))
        audio *= np.exp(-x/(.31*RATE))
        audio += .52 * np.interp(x-.22*RATE, np.arange(len(echo)), echo, left=0, right=0) * np.exp(-x/(.43*RATE))
    if name in ("rustborn", "chitin", "aurelia"):
        duration = {"rustborn": 1.5, "chitin": 1.3, "aurelia": .88}[name]
        audio = audio[:int(RATE * duration)]
        t = np.arange(len(audio))/RATE
        f = {"rustborn": 72, "chitin": 190, "aurelia": 392}[name]
        phase = 2*np.pi*f*(t-.014*np.exp(-t/.03))
        texture = np.sin(phase) + .55*np.sin(2*phase)
        if name == "rustborn":
            texture *= (1 + .55*np.sin(2*np.pi*18*t)) * np.exp(-t/.38)
        elif name == "chitin":
            texture *= signal.sawtooth(2*np.pi*33*t, .5) * np.sin(np.pi*t/duration)
        else:
            texture *= np.exp(-t/.17)
        audio += match(texture, audio)
    return audio


def measure(path):
    cmd = ["ffmpeg", "-hide_banner", "-i", str(path), "-af",
           "loudnorm=I=-17:TP=-2:LRA=7:print_format=json", "-f", "null", "-"]
    log = subprocess.run(cmd, capture_output=True, text=True, check=True).stderr
    result = json.loads(re.search(r'\{\s*"input_i".*?\}', log, re.S)[0])
    return float(result["input_i"]), float(result["input_tp"])


def master(source, name, spec, temp, profiles):
    raw, rate = sf.read(source / (spec["generationId"] + ".mp3"), always_2d=True)
    x = signal.resample_poly(raw.mean(axis=1), RATE, rate)
    x = x[int(spec.get("inPoint", 0)*RATE):]
    faction, cue = name.split("-", 1)
    fx = cue == "fx"
    # Preserve soft initial consonants while removing pre-roll on generated takes.
    audible = np.flatnonzero(abs(x) > np.max(abs(x)) * .004)
    x = x[max(0, audible[0]-int(.055*RATE)):audible[-1]+int(.10*RATE)]
    x = np.pad(x, (0, int(.038*RATE)))
    if fx:
        x = effect(x, faction)
    elif faction == "chitin":
        x = chitin_chorus(x, .60 if cue in ("select", "alternate") else 1.0)
    else:
        x = machine_voice(x, profiles[faction])
    x = eq(x, 42, "highpass")
    fade = min(len(x)//5, int(RATE * (.19 if fx else .032)))
    x[:180] *= np.linspace(0, 1, 180)
    x[-fade:] *= np.linspace(1, 0, fade)**2
    target, ceiling = (-24, .46) if fx else (-17.5, .68)
    x *= .08/rms(x)
    sf.write(temp, x, RATE, subtype="FLOAT")
    level, _ = measure(temp)
    out = BANK / (name + ".mp3")
    for _ in range(4):
        x *= 10**((target-level)/20)
        # A soft knee catches isolated clicks, with no gain pumping on pauses.
        over = np.maximum(0, abs(x)-.76*ceiling)
        y = np.sign(x)*(np.minimum(abs(x),.76*ceiling) + .24*ceiling*np.tanh(over/(.24*ceiling)))
        sf.write(temp, y, RATE, subtype="PCM_24")
        subprocess.run(["lame", "--silent", "-b", "160", str(temp), str(out)], check=True)
        level, peak = measure(out)
        if abs(level-target)<.35:
            break
    print(name, level, "LUFS", peak, "dBTP", round(len(y)/RATE, 2), "s")
    if abs(level-target) > 1 or peak > -1.5:
        raise ValueError("Check mix for " + name)


if __name__ == "__main__":
    BANK.mkdir(parents=True, exist_ok=True)
    specs = json.loads((ROOT / "tools/voice-scripts/legends.json").read_text())
    profiles = campaign_profiles(specs)
    # These two extra mixes reuse the original performances.
    for cue in ("select", "alternate"):
        specs["chitin-awakened-" + cue] = specs["chitin-" + cue]
    with tempfile.TemporaryDirectory() as scratch:
        for key, row in specs.items():
            master(Path(sys.argv[1]), key, row, Path(scratch)/"take.wav", profiles)
