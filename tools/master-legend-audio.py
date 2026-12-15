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

# Derived from the announcer carriers in audio.ts and wave2Audio.ts.
# (fundamental, harmonic falloff, vocoder, ring, delay ms, comb, drive, low pass)
PROFILES = {
    "ironbloom": (62, .66, .30, .18, 7.5, .15, 1.65, 5500),
    "glassbone": (130, .87, .17, .12, 4.1, .12, 1.05, 8500),
    "chitin": (94, .58, .16, .09, 16, .07, .92, 7700),
    "aurelia": (164.81, 1.1, .11, .06, 3.4, .07, .83, 9300),
    "rustborn": (48, .68, .16, .12, 9.2, .09, 1.95, 5700),
}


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


def vocode(voice, phase, falloff):
    # Phase-dispersed harmonics give each analysis band its own carrier.
    # Fricatives and plosives remain in the dry voice for intelligibility.
    carrier = sum(np.sin(phase * n + n * n * 1.79) / n ** falloff for n in range(1, 96))
    output = np.zeros_like(voice)
    edges = np.geomspace(95, 5100, 17)
    for low, high in zip(edges, edges[1:]):
        analysis = eq(voice, (low, high), "bandpass")
        envelope = np.sqrt(np.maximum(0, eq(analysis ** 2, 48)))
        band = eq(carrier, (low, high), "bandpass")
        output += band * (envelope / rms(band))
    return match(output, voice)


def character(voice, faction):
    freq, falloff, wet, ring, ms, comb, drive, cutoff = PROFILES[faction]
    dry = eq(eq(voice, 83, "highpass"), cutoff)
    t = np.arange(len(dry)) / RATE
    phase = 2 * np.pi * t * freq
    mod = np.sin(phase)
    if faction == "ironbloom":
        mod = signal.sawtooth(phase, width=.82)
        dry += .30 * eq(dry, (160, 410), "bandpass")
    elif faction == "glassbone":
        mod = .65 * mod + .35 * np.sin(phase * 2)
        dry += .18 * eq(dry, 3100, "highpass")
    elif faction == "chitin":
        mod = .6 * signal.sawtooth(phase, .5) + .4 * np.sin(2*np.pi*38*t)
        dry += .28 * eq(dry, (1200, 1810), "bandpass")
        ms += .85 * np.sin(2*np.pi*1.8*t)
    elif faction == "aurelia":
        mod = .58 * mod + .28 * np.sin(2*phase) + .14 * np.sin(4*phase)
        dry += .09 * delay(eq(dry, 2000, "highpass"), 11 + .45*np.sin(2*np.pi*1.3*t))
    elif faction == "rustborn":
        mod = .64 * signal.sawtooth(phase, .75) + .36 * np.sin(.5*phase)
        dry += .20 * eq(dry, (190, 520), "bandpass")
    # Keep saturation and modulation on the parallel bus. No held notes in silence.
    radio = np.tanh(dry * drive / (rms(dry) * 3))
    radio = match(radio, dry) * (.25 + ring * mod)
    return dry + radio + comb * delay(radio + dry, ms) + wet * vocode(dry, phase, falloff)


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


def master(source, name, spec, temp):
    raw, rate = sf.read(source / (spec["generationId"] + ".mp3"), always_2d=True)
    x = signal.resample_poly(raw.mean(axis=1), RATE, rate)
    x = x[int(spec.get("inPoint", 0)*RATE):]
    faction, cue = name.split("-")
    fx = cue == "fx"
    # Preserve soft initial consonants while removing pre-roll on generated takes.
    audible = np.flatnonzero(abs(x) > np.max(abs(x)) * .004)
    x = x[max(0, audible[0]-int(.055*RATE)):audible[-1]+int(.10*RATE)]
    x = np.pad(x, (0, int(.038*RATE)))
    x = effect(x, faction) if fx else character(x, faction)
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
    with tempfile.TemporaryDirectory() as scratch:
        for key, row in specs.items():
            master(Path(sys.argv[1]), key, row, Path(scratch)/"take.wav")
