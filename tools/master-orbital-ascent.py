"""Render the Pentad freight arrival and the eighteen-second Concourse lift.

Run python3 tools/master-orbital-ascent.py with NumPy, SciPy, LAME and FFmpeg.
All sources are synthesized. The game mixes the narrator separately.
"""

import runpy
from pathlib import Path

import numpy as np
from scipy import signal

# Use the same bronze modes, street reflections and mastering chain as the
# departure bells. Read the functions without rendering the other sound files.
bells = runpy.run_path(str(Path(__file__).with_name("master-campaign-bells.py")))
RATE, TAU = bells["RATE"], bells["TAU"]
timeline, field, put = bells["timeline"], bells["field"], bells["put"]
noise, glide, space = bells["noise"], bells["glide"], bells["space"]


def envelope(t, *points):
    times, values = zip(*points)
    return np.interp(t, times, values, left=0, right=0)


def socket(track, rng):
    # The ratchet catches, the two jaws lock, then the contactor drops.
    for at, pitch, level, pan in [
        (0.04, 843, 0.46, -0.18),
        (0.18, 627, 0.7, 0.13),
        (0.24, 627, 0.22, 0.13),
        (0.46, 311, 1.1, 0),
    ]:
        t = timeline(0.46)
        click = noise(rng, t, 990, 4800) * np.exp(-t / 0.012)
        click += 0.44 * np.sin(TAU * pitch * t) * np.exp(-t / 0.075)
        click += 0.98 * glide(t, 317, 82, 0.031) * np.exp(-t / 0.069)
        put(track, at, level * click, pan)

    latch = np.random.default_rng(508)
    t = timeline(0.56)
    lock = glide(t, 167, 58, 0.048) + 0.43 * noise(latch, t, 90, 415)
    put(track, 0.47, 0.76 * lock * np.exp(-t / 0.106))

    # The flywheel accelerates against a loaded bearing. Cut the field
    # abruptly so the first fault opens into a momentary pressure drop.
    t = timeline(2.6)
    phase = TAU * (46 * t + 6.1 * t**3)
    motor = np.sin(phase) + 0.47 * np.sin(1.998 * phase) + 0.19 * np.sin(5.007 * phase)
    motor *= 0.83 + 0.17 * np.sin(phase / 7)
    motor += 0.47 * noise(rng, t, 73, 208) + 0.1 * noise(rng, t, 520, 1800)
    put(track, 0.39, motor * envelope(t, (0, 0), (0.29, 0.23), (2.31, 0.47), (2.46, 0)))


def rupture(track, rng):
    # Each span creaks under tension just before it parts. Slip at the
    # supports makes the ringing buckle and judder rather than hold pitch.
    tension = np.random.default_rng(134)
    for at, pitch, pan in [(2.24, 317, -0.61), (4.29, 233, 0.73), (6.13, 165, -0.3)]:
        t = timeline(1.37)
        slip = np.tanh(noise(tension, t, 4, 29))
        phase = TAU * np.cumsum(pitch * (0.82 + t**2 * 0.42 + 0.037 * slip)) / RATE
        beam = np.sin(phase) + 0.32 * np.sin(phase * 2.36) + 0.38 * noise(tension, t, 427, 1480)
        beam *= (0.69 + 0.31 * slip) * envelope(t, (0, 0), (0.51, 0.11), (0.77, 0.38), (1.24, 0))
        put(track, at, beam, pan)

    # Overlapping pressure fronts move down the street, followed by a shower
    # of smaller breaks. Keep the deep load centered as the cracks spread.
    for at, energy, pan in [
        (3, 1, -0.6),
        (3.37, 0.54, 0.6),
        (4.04, 0.46, 0.25),
        (5.2, 0.82, 0.75),
        (6.46, 0.42, -0.4),
        (8.26, 0.65, 0),
    ]:
        t = timeline(2.48)
        blow = glide(t, 149, 39, 0.082) + 0.63 * glide(t, 217, 77, 0.127)
        blow += 0.74 * noise(rng, t, 39, 147)
        put(track, at, energy * blow * (1 - np.exp(-t / 0.007)) * np.exp(-t / 0.54))
        split = noise(rng, t, 275, 3050) * np.exp(-t / 0.065)
        split += noise(rng, t, 105, 615) * np.exp(-t / 0.27)
        put(track, at, energy * 0.58 * split, pan)
        for _ in range(round(32 * energy)):
            delay = rng.uniform(0.08, 1.33)
            length = rng.uniform(0.06, 0.43)
            t = timeline(length)
            pitch = rng.uniform(72, 405)
            chunk = glide(t, 2 * pitch, pitch, length * 0.048)
            chunk += noise(rng, t, pitch, 7 * pitch)
            chunk *= np.exp(-6 * t / length) * (1 - np.exp(-t / 0.002))
            put(track, at + delay, energy * rng.uniform(0.11, 0.39) * chunk, rng.uniform(-0.9, 0.9))


def lift(track, rng):
    t = timeline(8)
    # The lowest octave stays behind as the drive train winds up. Upper
    # harmonics carry its pulse through small speakers and beneath speech.
    speed = envelope(t, (0, 40), (0.85, 52), (3.15, 57), (4.85, 89), (6.75, 117), (8, 168))
    phase = TAU * np.cumsum(speed * (1 + 0.013 * np.sin(TAU * 3.38 * t))) / RATE
    drive = 0.7 * np.sin(phase) + 0.49 * np.sin(2.012 * phase)
    drive += 0.24 * np.sin(3 * phase + np.sin(phase / 4))
    drive += 0.6 * noise(rng, t, 44, 136) + 0.27 * noise(rng, t, 112, 360)
    drive *= 0.86 + 0.14 * np.sin(phase / 6)
    put(
        track,
        3,
        drive
        * envelope(
            t, (0, 0), (0.52, 0.51), (2.45, 0.64), (5, 0.55), (5.31, 0.86), (6.55, 0.65), (7.79, 0)
        ),
    )

    # A passing pressure wave bends down in pitch as the city clears
    # the thick air. The high end drops away first.
    t = timeline(2.1)
    wake = glide(t, 303, 59, 1.08) + 0.51 * glide(t, 437, 105, 1.16)
    wake *= envelope(t, (0, 0), (0.83, 0.18), (1.47, 0.28), (2.04, 0))
    put(track, 8.91, wake, -0.21)

    # Separate gusts on either side. Fast changes of air pressure are most
    # audible as the district clears the skyline and the narrator falls away.
    t = timeline(8)
    for side in (-1, 1):
        gusts = 1 + 0.17 * np.tanh(noise(rng, t, 1, 7))
        air = 0.77 * noise(rng, t, 115, 590) + 0.39 * noise(rng, t, 370, 1390)
        air += 0.15 * noise(rng, t, 1300, 4200)
        air *= envelope(
            t,
            (0, 0),
            (1.65, 0.12),
            (2.34, 0.22),
            (3.63, 0.13),
            (5, 0.25),
            (5.36, 0.51),
            (6.11, 0.41),
            (6.75, 0.53),
            (7.69, 0.08),
            (7.9, 0),
        )
        put(track, 3, gusts * air, side * 0.83)


def orbit(rng):
    # Distant bronze and a long, wide return. The three pitches and the
    # breathing space before the last note mirror the Fracture cue.
    sky = field(6)
    for at, pitch, gain in [
        (0, bells["C5"], 0.47),
        (1.41, bells["G5"], 0.4),
        (3, 2 * bells["C5"], 0.49),
    ]:
        t = timeline(3)
        bell = bells["bell"](rng, 3, pitch, 1.55)
        bell += 0.28 * np.sin(TAU * pitch * t / 4) * np.exp(-t / 1.24)
        put(sky, at, gain * bell * (1 - np.exp(-t / 0.027)))
    sky = space(rng, sky, 0.89, 0.46)
    return sky * envelope(timeline(6), (0, 1), (4.4, 1), (5.96, 0))[:, None]


def render():
    rng = np.random.default_rng(517)
    city = field(11)
    socket(city, rng)
    rupture(city, rng)
    lift(city, rng)
    city = space(rng, city, 0.54, 0.23)
    city *= envelope(timeline(11), (0, 1), (10.37, 1), (10.99, 0))[:, None]
    output = field(18)
    put(output, 0, city)
    put(output, 12, orbit(rng))
    band = signal.butter(3, (31, 4400), btype="bandpass", fs=RATE, output="sos")
    return signal.sosfilt(band, output, axis=0)


def arrival():
    rng = np.random.default_rng(115)
    t = timeline(9.45)
    track = field(9.45)
    # Match pentadTraffic.ts. Three cars 4.8 units apart travel at 11.5
    # units per second until the constant braking phase at 4.5 s.
    left = np.maximum(9 - t, 0)
    speed = np.minimum(left / 4.5, 1)
    distance = 11.5 * (6.75 - np.where(left > 4.5, left - 2.25, left**2 / 9))
    pan = -0.57 + 0.94 * distance / distance[-1]

    # The suspension stays live as the drive winds down. Soft air buffeting
    # and a sweep of regenerative braking follow the same velocity curve.
    drift = np.tanh(noise(rng, t, 0.7, 5))
    phase = TAU * np.cumsum(51 + 38 * speed + 0.64 * drift) / RATE
    hum = 0.46 * np.sin(phase) + 0.24 * np.sin(2.013 * phase)
    hum += 0.14 * np.sin(4 * phase + 0.48 * np.sin(phase / 6))
    hum *= 0.59 + 0.28 * speed + 0.13 * drift
    hum += 0.23 * noise(rng, t, 61, 187) * (0.36 + speed)
    brake = TAU * np.cumsum(122 + 359 * speed**1.5 + drift * 4) / RATE
    hum += 0.27 * np.sin(brake) * envelope(t, (4.43, 0), (5.19, 1), (7.81, 0.56), (8.73, 0))
    for side in (-1, 1):
        air = 0.15 * noise(rng, t, 173, 847) + 0.052 * noise(rng, t, 800, 3020)
        air *= (1 + 0.18 * drift) * speed
        track[:, int(side > 0)] = (hum + air) * np.sqrt(1 + side * pan)

    # Each car passes the same joints. The last group stretches out as
    # the train slows, with the final car stopping short of the last seam.
    for seam in (2, 17, 32, 47, 62, 73):
        for car in range(3):
            i = np.searchsorted(distance, seam + 4.8 * car)
            if i == len(t):
                continue
            u = timeline(0.32)
            joint = glide(u, 248, 82, 0.026) + 0.58 * noise(rng, u, 310, 1560)
            joint *= (1 - np.exp(-u / 0.005)) * np.exp(-u / 0.048)
            put(track, t[i], joint * speed[i] ** 0.5 * (0.82 - car * 0.09), pan[i])

    # Pressure relief, docking shoe and a smaller return from its latch.
    u = timeline(1.22)
    hiss = noise(rng, u, 780, 3080) + 0.49 * noise(rng, u, 392, 990)
    put(track, 8.21, hiss * envelope(u, (0, 0), (0.17, 0.12), (0.69, 0.19), (1.2, 0)), 0.36)
    u = timeline(0.33)
    for at, gain in ((9, 1.23), (9.094, 0.56)):
        lock = glide(u, 245, 79, 0.022) * np.exp(-u / 0.091)
        lock += noise(rng, u, 447, 2500) * np.exp(-u / 0.014)
        put(track, at, gain * lock, 0.34)
    track *= envelope(t, (0, 0), (0.08, 1), (9.23, 1), (9.45, 0))[:, None]
    return space(rng, track, 0.27, 0.24)


if __name__ == "__main__":
    bank = Path(__file__).resolve().parents[1] / "assets/sfx/campaign"
    bells["master"](bank / "orbital_ascent.mp3", render())
    bells["master"](bank / "pentad_arrival.mp3", arrival())
