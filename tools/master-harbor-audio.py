"""Render the launch through the Nine's front pane and Sunday's sixth knock.

Run python3 tools/master-harbor-audio.py with NumPy, SciPy, LAME and FFmpeg.
The knock uses the shipped Rustborn master. The harbor is synthesized.
"""

import runpy
import subprocess
from pathlib import Path

import numpy as np
from scipy import signal

TOOLS = Path(__file__).resolve().parent
BANK = TOOLS.parent / "assets/sfx/campaign"
audio = runpy.run_path(str(TOOLS / "master-campaign-bells.py"))
RATE, TAU = audio["RATE"], audio["TAU"]
timeline, field, put = audio["timeline"], audio["field"], audio["put"]
noise, glide, space = audio["noise"], audio["glide"], audio["space"]


def launch(rng):
    # From inside the tram, hear pressure through the glass before the
    # higher frequencies reach the cabin. The ship climbs out of earshot.
    track = field(9.8)
    t = timeline(6.48)
    thrust = np.interp(t, [0, 0.37, 1.7, 2.56, 3.66, 4.85, 6.48], [0, 0.18, 0.57, 0.84, 0.64, 0.24, 0])
    surge = np.tanh(noise(rng, t, 1, 9))
    phase = TAU * np.cumsum(52 + 32 * np.minimum(t / 3, 1) ** 2 + 1.55 * surge) / RATE
    rumble = 0.62 * noise(rng, t, 42, 136) + 0.25 * np.sin(phase) + 0.14 * np.sin(phase * 2.06)
    put(track, 0, thrust * rumble * (1 + 0.15 * surge))
    for side in (-0.71, 0.71):
        exhaust = 0.26 * noise(rng, t, 112, 526) + 0.083 * noise(rng, t, 498, 1830)
        put(track, 0, thrust * exhaust * (1 + 0.21 * np.tanh(noise(rng, t, 3, 17))), side)

    # The pane flexes against its frame. A second, quieter catch on each
    # return gives this the uneven buzz of a loose fitting.
    for i in range(11):
        t = timeline(0.16)
        at = 3.29 + TAU * i / 44.33 + rng.uniform(-0.012, 0.012)
        gain = (0.39 + 0.24 * np.sin(np.pi * i / 11)) * rng.uniform(0.75, 1.16)
        ring = np.sin(TAU * 435 * t) + 0.41 * np.sin(TAU * 1371 * t)
        tap = ring * np.exp(-t / 0.019) + noise(rng, t, 750, 3710) * np.exp(-t / 0.009)
        put(track, at, gain * tap, -0.17)
        put(track, at + rng.uniform(0.022, 0.043), 0.42 * gain * tap, 0.18)
    return space(rng, track, 0.32, 0.23)


def pool(rng):
    # The wave advances as the camera tracks the crest. In prologue.ts
    # spray starts 66.9% into the 4.675 s pool shot, 8.295 s into this cue.
    t = timeline(4.62)
    track = field(4.62)
    pan = np.clip(-0.52 + 0.30 * t, -0.52, 0.45)
    water = noise(rng, t, 108, 326) + 0.37 * noise(rng, t, 353, 825)
    water *= np.interp(t, [0, 0.56, 1.9, 2.86, 3.26, 3.56, 4.48], [0, 0.09, 0.22, 0.34, 0.46, 0.18, 0])
    track += water[:, None] * np.sqrt(np.column_stack((1 - pan, 1 + pan)))
    for side in (-0.65, 0.65):
        foam = noise(rng, t, 552, 3050) + 0.31 * noise(rng, t, 2805, 5310)
        foam *= 1 + 0.28 * np.tanh(noise(rng, t, 4, 24))
        foam *= np.interp(
            t, [0, 1.17, 2.9, 3.12, 3.31, 3.9, 4.55], [0, 0.016, 0.064, 0.13, 0.27, 0.17, 0]
        )
        put(track, 0, foam, side)
    # Air pockets close at different depths as the water hits the tiles.
    for _ in range(134):
        at = rng.triangular(0.8, 3.33, 4.44)
        length = rng.uniform(0.028, 0.077)
        t = timeline(length)
        hz = rng.uniform(269, 1486)
        bubble = glide(t, hz, hz * 1.37, length * 0.42) * np.sin(np.pi * t / length) ** 2
        gain = rng.uniform(0.024, 0.101) * min(1, at / 3.2)
        put(track, at, gain * bubble, rng.uniform(-0.48, 0.87))
    return space(rng, track, 0.19, 0.21)


def last_knock():
    # The first phrase has three knocks, the second only two. Isolate the
    # first knock of that pair, filtering out the higher odometer ticks
    # which are already playing underneath. Keep the source dynamics.
    cmd = [
        "ffmpeg",
        "-v",
        "error",
        "-i",
        str(BANK / "rustborn_closing_knock.mp3"),
        "-ar",
        str(RATE),
        "-ac",
        "2",
        "-f",
        "f32le",
        "pipe:1",
    ]
    raw = subprocess.run(cmd, capture_output=True, check=True).stdout
    source = np.frombuffer(raw, dtype="<f4").reshape(-1, 2)
    section = source[round(3.957 * RATE) : round(4.226 * RATE)]
    knock = signal.sosfilt(signal.butter(5, 1540, fs=RATE, output="sos"), section, axis=0)
    knock = signal.resample_poly(knock, 49, 50, axis=0)
    knock *= np.interp(np.arange(len(knock)) / RATE, [0, 0.004, 0.154, 0.25], [0, 1, 1, 0])[:, None]
    target = BANK / "sunday_last_knock.mp3"
    cmd = [
        "lame",
        "--silent",
        "-r",
        "-s",
        "44.1",
        "--bitwidth",
        "16",
        "--signed",
        "--little-endian",
        "-m",
        "j",
        "-b",
        "128",
        "-",
        str(target),
    ]
    if np.max(np.abs(knock)) > 0.88:
        raise ValueError("Check knock transient")
    subprocess.run(cmd, input=np.rint(knock * 32767).astype("<i2").tobytes(), check=True)


if __name__ == "__main__":
    harbor = launch(np.random.default_rng(9))
    put(harbor, 5.18, pool(np.random.default_rng(517)))
    audio["master"](BANK / "nine_harbor_liftoff.mp3", harbor)
    last_knock()
