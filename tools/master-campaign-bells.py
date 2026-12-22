"""Rebuild The Last District's diegetic bell cues without source samples.

Run python3 tools/master-campaign-bells.py [output-directory] with NumPy,
SciPy, LAME and FFmpeg. Times are in seconds and pitches in Hz.
"""

import json
import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy import signal

RATE = 44100
BANK = Path(__file__).resolve().parents[1] / "assets/sfx/campaign/bells"
C5, G5 = 523.251, 783.991
TAU = 2 * np.pi


def timeline(duration):
    return np.arange(round(duration * RATE)) / RATE


def field(duration):
    return np.zeros((round(duration * RATE), 2))


def put(track, at, sound, pan=0):
    start = round(at * RATE)
    dest = track[start : start + len(sound)]
    if sound.ndim == 1:
        sound = sound[:, None] * np.sqrt([1 - pan, 1 + pan])
    dest += sound[: len(dest)]


def noise(rng, t, low, high):
    band = signal.butter(3, (low, high), "bandpass", fs=RATE, output="sos")
    wave = signal.sosfilt(band, rng.standard_normal(len(t)))
    return wave / np.std(wave)


def glide(t, start, end, decay):
    return np.sin(TAU * (end * t + (start - end) * decay * (1 - np.exp(-t / decay))))


def space(rng, track, decay, wet):
    # Separate early returns from either side of the street, followed by a
    # diffuse tail. The direct sound remains centered and sums cleanly to mono.
    t = timeline(decay * 5)
    dry = track.mean(axis=1)
    for side, hits in enumerate(((0.042, 0.112, 0.196), (0.061, 0.126, 0.209))):
        impulse = noise(rng, t, 100, 3500) * np.exp(-t / decay) * np.minimum(t / 0.12, 1) ** 3
        impulse /= np.linalg.norm(impulse)
        for delay, level in zip(hits, (0.56, -0.34, 0.23)):
            impulse[round(delay * RATE)] += level
        track[:, side] += wet * signal.fftconvolve(dry, impulse)[: len(dry)]
    return track


def bell(rng, duration, pitch, scale=1):
    # A split prime makes the bronze beat gently as it decays. Match the
    # existing Fracture recording's strong 2.24x rim mode, avoiding a bright
    # C6 overtone from the first bell before the reveal.
    t = timeline(duration)
    body = np.zeros_like(t)
    for ratio, amplitude, decay in [
        (0.499, 0.30, 0.82),
        (1, 1, 0.74),
        (1.0032, 0.22, 0.47),
        (1.186, 0.10, 0.30),
        (1.516, 0.12, 0.22),
        (2.24, 0.36, 0.43),
        (2.247, 0.07, 0.20),
        (3.11, 0.19, 0.19),
        (4.24, 0.09, 0.14),
        (5.32, 0.085, 0.08),
    ]:
        phase = TAU * pitch * ratio * t + rng.uniform(-0.7, 0.7)
        body += amplitude * np.sin(phase) * np.exp(-t / (scale * decay))
    body *= 1 - np.exp(-t / 0.002)
    body += 0.28 * noise(rng, t, 520, 5500) * np.exp(-t / 0.009)
    body += 0.26 * glide(t, 394, 124, 0.009) * np.exp(-t / 0.035)
    return body


def nine(rng):
    track = field(3.25)
    # The light tram hammer snaps back against its stop on each pull.
    for at, pitch, pan in ((0.018, C5, -0.08), (1.428, G5, 0.08)):
        put(track, at, bell(rng, 1.8, pitch, 0.52), pan)
        t = timeline(0.12)
        put(track, at - 0.018, 0.15 * noise(rng, t, 2300, 5100) * np.exp(-t / 0.014), pan)
        put(track, at + 0.093, 0.19 * noise(rng, t, 520, 2380) * np.exp(-t / 0.012), pan)
    return space(rng, track, 0.42, 0.29)


def tower(rng, pitch, duration):
    track = field(duration)
    put(track, 0.009, bell(rng, duration, pitch))
    return space(rng, track, 0.58, 0.33)


def answer(rng):
    # A muffled ring rides a falling pressure wave. It swells
    # under the last word, then breaks into bubbles after the narrator stops.
    track = field(1.04)
    t = timeline(1.04)
    put(track, 0, 0.14 * noise(rng, t, 76, 205) * np.exp(-(((t - 0.5) / 0.21) ** 2)))
    t = timeline(0.56)
    boom = glide(t, 191, 93, 0.082) + 0.53 * glide(t, 379, 194, 0.14)
    boom += 0.38 * noise(rng, t, 105, 540)
    put(track, 0.476, boom * (1 - np.exp(-t / 0.013)) * np.exp(-t / 0.19))
    put(track, 0.46, 0.82 * bell(rng, 0.56, 325, 0.56))
    for i in range(14):
        t = timeline(0.1)
        pitch = rng.uniform(290, 810)
        drop = glide(t, pitch, pitch * 1.39, 0.022) * np.sin(np.pi * t / 0.1) ** 2
        put(track, 0.536 + 0.023 * i, 0.12 * drop, rng.uniform(-0.65, 0.65))
    return space(rng, track, 0.16, 0.27)


def actuator(rng):
    # A latch releases, the hammer hits the brass, then the lever falls back.
    track = field(2.45)
    t = timeline(0.28)
    for at, level in ((0.003, 0.57), (0.062, 1), (0.203, 0.38), (0.252, 0.105)):
        click = noise(rng, t, 450, 3050) * np.exp(-t / 0.011)
        thud = glide(t, 240, 71, 0.021) * np.exp(-t / 0.085)
        put(track, at, level * (0.46 * click + 0.91 * thud))
    put(track, 0.062, bell(rng, 2.38, 349.23, 0.92))
    return space(rng, track, 0.32, 0.23)


def third(rng):
    # Layer under the existing steel C6 attack at 3.250 in the Fracture cue.
    # Give the last note a foundation without doubling the bright transient.
    track = field(1.60)
    t = timeline(1.6)
    body = np.zeros_like(t)
    for hz, level, decay in [
        (C5 / 4, 0.73, 0.49),
        (C5 / 2, 1, 0.61),
        (C5, 0.88, 0.68),
        (C5 * 2, 0.66, 0.82),
        (C5 * 2 + 0.96, 0.26, 0.51),
        (1881, 0.14, 0.20),
        (2826, 0.07, 0.15),
    ]:
        body += level * np.sin(TAU * hz * t) * np.exp(-t / decay)
    put(track, 0, body * (1 - np.exp(-t / 0.034)))
    put(track, 0.009, 0.8 * glide(t, 139, 66, 0.057) * np.exp(-t / 0.171))
    return space(rng, track, 0.49, 0.38)


def hum(rng, length, hz, scoop, formants, motor):
    # A voiced glissando through a moving pair of vowel resonances, with
    # gearbox flutter and sidebands. The singers have different motor speeds.
    t = timeline(length)
    wobble = np.sin(TAU * rng.uniform(4, 6) * t)
    steps = np.arange(0, length + 0.22, 0.22)
    drift = np.interp(t, steps, rng.normal(0, 0.007, len(steps)))
    pitch = hz * (1 + scoop * np.exp(-t / 0.070) + 0.007 * wobble + drift - 0.012 * (t / length) ** 9)
    phase = TAU * np.cumsum(pitch) / RATE + 0.11 * np.sin(TAU * motor * t)
    mouth = np.sin(np.pi * t / length)
    voice = 0.84 * np.sin(phase) + 0.48 * np.sin(2 * phase)
    voice += 0.29 * np.sin(3 * phase + 0.81 * np.sin(phase)) + 0.18 * np.sin(4 * phase)
    voice += 0.11 * signal.sawtooth(phase, 0.13)
    f1, f2 = formants
    for partial in range(2, 17):
        f = partial * hz
        tone = np.exp(-(((f - f1 * (0.79 + 0.21 * mouth)) / 146) ** 2))
        tone += 0.58 * np.exp(-(((f - f2) / 245) ** 2))
        voice += (tone + 0.16) * np.sin(partial * phase) / partial**0.45
    voice *= 1 + 0.26 * np.sin(TAU * motor * t) + 0.05 * wobble
    voice += 0.028 * noise(rng, t, 500, 1800)
    envelope = np.minimum(1, np.minimum(t / 0.15, (length - t) / 0.23))
    shutters = 1 - 0.57 * np.exp(-(((t - length * 0.42) / 0.047) ** 2))
    return voice / np.std(voice) * mouth**0.24 * envelope * shutters


def queue(rng):
    # Start at 23.280 in b1-03. Six different guesses, with
    # interruptions from the first pair. No one finds the answering C.
    track = field(10.72)
    singers = [
        (155, (312, 1090), 48, -0.23),
        (197, (620, 1480), 72, 0.34),
        (231, (410, 970), 68, 0.07),
        (116, (370, 880), 39, -0.62),
        (293, (690, 1270), 57, 0.54),
        (175, (438, 1500), 42, -0.38),
    ]
    for singer, at, duration, level, scoop in [
        (0, 0.036, 1.54, 1, -0.2),
        (1, 3.87, 1.87, 1, -0.16),
        (0, 5.04, 1.68, 0.65, 0.09),
        (2, 6.19, 2.24, 0.83, -0.21),
        (3, 6.93, 2.82, 0.63, 0.13),
        (4, 7.58, 2.97, 0.48, -0.12),
        (5, 8.07, 2.19, 0.58, 0.25),
        (1, 8.73, 1.47, 0.56, -0.12),
        (0, 9.21, 1.24, 0.59, 0.07),
    ]:
        hz, vowel, motor, pan = singers[singer]
        put(track, at, level * hum(rng, duration, hz, scoop, vowel, motor), pan)
    return space(rng, track, 0.25, 0.21)


def school(rng):
    # The school and Coil keep passing this same E-flat back and forth.
    track = field(3.2)
    t = timeline(0.08)
    put(track, 0, 0.14 * noise(rng, t, 390, 1560) * np.sin(np.pi * t / 0.08) ** 2)
    put(track, 0.06, bell(rng, 3.14, 622.254, 1.35))
    return space(rng, track, 0.42, 0.29)


def pan(rng):
    # A shallower, brighter version of the same pitch. The loose handle
    # rattles a few times after the pliers strike the metal.
    track = field(1.6)
    t = timeline(1.6)
    ring = np.zeros_like(t)
    for hz, level, decay in [
        (622, 1, 0.39),
        (629, 0.38, 0.23),
        (967, 0.24, 0.26),
        (1532, 0.49, 0.12),
        (1960, 0.35, 0.31),
        (3211, 0.24, 0.16),
        (3709, 0.2, 0.08),
        (4418, 0.24, 0.044),
    ]:
        ring += level * np.sin(TAU * hz * t) * np.exp(-t / decay)
    put(track, 0.008, ring)
    t = timeline(0.08)
    for at, level in ((0.0, 0.45), (0.049, 0.12), (0.082, 0.061)):
        put(track, at + 0.008, level * noise(rng, t, 800, 5800) * np.exp(-t / 0.009))
    return space(rng, track, 0.22, 0.19)


def keyboard(rng, lesson):
    # Pell's little lap keyboard. An electric piano patch with a quick tine
    # attack, a quiet plastic keybed, and audible damping when she lets go.
    track = field(7 if lesson else 3.60)
    if lesson:
        notes = [(0, 932.33, 0.50, 0.85), (3.08, 1174.66, 0.32, 0.74), (5.27, 2 * C5, 1.49, 1)]
    else:
        notes = [(0.02, C5, 1.04, 1), (1.43, G5, 1.66, 0.95)]
    for at, pitch, hold, velocity in notes:
        t = timeline(hold + 0.25)
        phase = TAU * pitch * t
        tine = np.sin(phase + velocity * np.sin(2 * phase) * np.exp(-t / 0.08))
        tine += 0.29 * np.sin(2.001 * phase) * np.exp(-t / 0.28)
        tine += 0.49 * np.sin(1.002 * phase) * np.exp(-t / 0.49)
        tine += 0.13 * np.sin(3.007 * phase) * np.exp(-t / 0.14)
        tine *= (1 - np.exp(-t / 0.005)) * np.exp(-t / 0.67 - np.maximum(t - hold, 0) / 0.04)
        put(track, at, velocity * tine)
        t = timeline(0.12)
        key = noise(rng, t, 270, 1250) * np.exp(-t / 0.018)
        put(track, at, 0.14 * key)
        put(track, at + hold, 0.056 * key)
    return space(rng, track, 0.28, 0.19)


def measure(path):
    cmd = [
        "ffmpeg",
        "-hide_banner",
        "-i",
        str(path),
        "-af",
        "loudnorm=print_format=json",
        "-f",
        "null",
        "-",
    ]
    log = subprocess.run(cmd, capture_output=True, text=True, check=True).stderr
    result = json.loads(log[log.rindex("{") : log.rindex("}") + 1])
    return float(result["input_i"]), float(result["input_tp"])


def master(path, track, target=-18):
    track[:128] *= np.linspace(0, 1, 128)[:, None]
    fade = min(len(track) // 7, round(0.25 * RATE))
    track[-fade:] *= np.cos(np.linspace(0, np.pi / 2, fade))[:, None] ** 2
    track *= 0.61 / abs(track).max()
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
        str(path),
    ]
    for _ in range(3):
        # Hold the isolated metal-on-metal transients below clipping.
        over = np.maximum(0, abs(track) - 0.56)
        take = np.sign(track) * (np.minimum(abs(track), 0.56) + 0.18 * np.tanh(over / 0.18))
        subprocess.run(cmd, input=np.rint(32767 * take).astype("<i2").tobytes(), check=True)
        level, peak = measure(path)
        if abs(level - target) < 0.2:
            break
        track *= 10 ** ((target - level) / 20)
    print(f"{path.name:18s} {len(track) / RATE:5.2f}s {level:.2f} LUFS {peak:.2f} dBTP")
    if abs(level - target) > 0.5 or peak > -1.5:
        raise ValueError(f"Check mix of {path}")


if __name__ == "__main__":
    out = Path(sys.argv[1]) if len(sys.argv) > 1 else BANK
    out.mkdir(parents=True, exist_ok=True)
    rand = np.random.default_rng
    master(out / "nine.mp3", nine(rand(9)))
    master(out / "tower-first.mp3", tower(rand(81), C5, 3.62))
    master(out / "tower-second.mp3", tower(rand(82), G5, 2.70))
    master(out / "answer.mp3", answer(rand(83)))
    master(out / "queue.mp3", queue(rand(6)))
    master(out / "third.mp3", third(rand(3)))
    master(out / "actuator.mp3", actuator(rand(5)))
    master(out / "school.mp3", school(rand(4)))
    master(out / "pan.mp3", pan(rand(18)))
    master(out / "keys.mp3", keyboard(rand(86), False))
    master(out / "lesson.mp3", keyboard(rand(87), True))
