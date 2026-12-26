import type { VocoderProfile } from '../audio.js';

export function createVocoderBus(
  ctx: AudioContext,
  fac: string,
  cfg: VocoderProfile,
  tonal: boolean,
  driveCurve: (amount: number) => Float32Array<ArrayBuffer>
) {
  const speech = ctx.createGain();
  const out = ctx.createGain();
  const t0 = ctx.currentTime;
  const cleanupNodes: AudioNode[] = [];
  const oscs: OscillatorNode[] = [];

  if (fac === 'ironbloom' || fac === 'rustborn') {
    // LEVEL 1: Heavy Industrial / Diesel Tactical Vocoder (Ironbloom & Rustborn)
    // Bandpass comms (180/360 Hz - 2.75/3.1 kHz) + sawtooth ring-mod
    // + metallic comb delay + warm industrial grit waveshaper
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = cfg.hpFreq ?? 240;
    hp.Q.value = 0.9;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = cfg.lpFreq ?? 3000;
    lp.Q.value = 1.1;

    speech.connect(hp);
    hp.connect(lp);

    // Ring modulator (62 Hz / 48 Hz sawtooth carrier)
    const dryGain = ctx.createGain();
    dryGain.gain.value = 1 - cfg.wet;

    const ringMod = ctx.createGain();
    ringMod.gain.value = 0;
    const carrier = ctx.createOscillator();
    carrier.type = cfg.carrierType || 'sawtooth';
    carrier.frequency.setValueAtTime(cfg.carrierFreq || 62, t0);
    carrier.connect(ringMod.gain);
    oscs.push(carrier);

    const wetGain = ctx.createGain();
    wetGain.gain.value = cfg.wet * 1.35;

    const modSum = ctx.createGain();
    lp.connect(dryGain);
    lp.connect(ringMod);
    ringMod.connect(wetGain);
    dryGain.connect(modSum);
    wetGain.connect(modSum);

    // Metallic comb resonator delay
    const combDelay = ctx.createDelay(0.05);
    combDelay.delayTime.value = cfg.combDelaySec ?? 0.0075;
    const combFb = ctx.createGain();
    combFb.gain.value = cfg.combFeedback ?? 0.44;
    const combWet = ctx.createGain();
    combWet.gain.value = 0.52;

    modSum.connect(combDelay);
    combDelay.connect(combFb);
    combFb.connect(combDelay);
    combDelay.connect(combWet);

    // Warm industrial grit waveshaper
    const shaper = ctx.createWaveShaper();
    shaper.curve = driveCurve(cfg.gritAmount ?? 2.35);
    shaper.oversample = '2x';

    const postLp = ctx.createBiquadFilter();
    postLp.type = 'lowpass';
    postLp.frequency.value = Math.max(3500, cfg.lpFreq ?? 3500);
    postLp.Q.value = 0.75;

    const outGain = ctx.createGain();
    outGain.gain.value = 0.88;

    modSum.connect(shaper);
    combWet.connect(shaper);
    shaper.connect(postLp);
    postLp.connect(outGain);
    if (fac === 'rustborn' && cfg.subHarmonicFreq && cfg.subHarmonicGain) {
      const subLp = ctx.createBiquadFilter();
      subLp.type = 'lowpass';
      subLp.frequency.value = Math.max(80, cfg.subHarmonicFreq * 4);
      const subGain = ctx.createGain();
      subGain.gain.value = cfg.subHarmonicGain;
      speech.connect(subLp);
      subLp.connect(subGain);
      subGain.connect(outGain);
      cleanupNodes.push(subLp, subGain);
    }
    if (out) outGain.connect(out);

    cleanupNodes.push(hp, lp, dryGain, ringMod, wetGain, modSum, combDelay, combFb, combWet, shaper, postLp, outGain);
  } else if (fac === 'glassbone' || fac === 'aurelia') {
    // LEVEL 2: Sleek Precision AI Vocoder (Crisp Synthetic)
    // Dual-carrier harmonic vocoder (130 Hz + 260 Hz sine, ~40% wet)
    // + crystalline high shelf (+4 dB @ 3.0 kHz) + glassy comb delay (4.1 ms, fb 0.36)
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = cfg.hpFreq ?? 240;
    hp.Q.value = 0.8;

    const shelf = ctx.createBiquadFilter();
    shelf.type = 'highshelf';
    shelf.frequency.value = cfg.shelfFreq ?? 3000;
    shelf.gain.value = cfg.shelfGain ?? 4.0;

    speech.connect(hp);
    hp.connect(shelf);

    // Dual-carrier harmonic ring-mod (130 Hz + 260 Hz sine)
    const modSum = buildMultiCarrierRingMod(ctx, shelf, cfg, t0, oscs, cleanupNodes);

    // Glassy metallic short-delay comb (4.1 ms, feedback 0.36)
    const combDelay = ctx.createDelay(0.05);
    combDelay.delayTime.value = cfg.combDelaySec ?? 0.0041;
    const combFb = ctx.createGain();
    combFb.gain.value = cfg.combFeedback ?? 0.36;
    const combWet = ctx.createGain();
    combWet.gain.value = 0.46;

    modSum.connect(combDelay);
    combDelay.connect(combFb);
    combFb.connect(combDelay);
    combDelay.connect(combWet);

    const outGain = ctx.createGain();
    outGain.gain.value = 0.9;

    modSum.connect(outGain);
    combWet.connect(outGain);
    if (fac === 'aurelia' && cfg.shimmerMix && cfg.shimmerFreq) {
      const shimFilter = ctx.createBiquadFilter();
      shimFilter.type = 'highpass';
      shimFilter.frequency.value = cfg.shimmerFreq;
      const shimGain = ctx.createGain();
      shimGain.gain.value = cfg.shimmerMix;
      shelf.connect(shimFilter);
      shimFilter.connect(shimGain);
      shimGain.connect(outGain);
      cleanupNodes.push(shimFilter, shimGain);
    }
    if (out) outGain.connect(out);

    cleanupNodes.push(hp, shelf, combDelay, combFb, combWet, outGain);
  } else {
    // LEVEL 3: Chitin Deep Biomechanical Hive Vocoder (Heavy Alien Chorus)
    // Pitch 0.84x + heavy dual-carrier ring-mod (38 Hz + 94 Hz, ~68% wet)
    // + dual resonant bio-formants (460 Hz & 1.45 kHz) + stereo detuned chorus echoes (16 ms & 24 ms)
    const modSum = buildMultiCarrierRingMod(ctx, speech, cfg, t0, oscs, cleanupNodes);

    // Dual resonant bio-formants (460 Hz & 1.45 kHz)
    const formants = cfg.formants ?? [];
    const f1 = ctx.createBiquadFilter();
    f1.type = 'peaking';
    f1.frequency.value = formants[0]?.freq ?? 460;
    f1.Q.value = formants[0]?.q ?? 3.2;
    f1.gain.value = formants[0]?.gain ?? 6.5;

    const f2 = ctx.createBiquadFilter();
    f2.type = 'peaking';
    f2.frequency.value = formants[1]?.freq ?? 1450;
    f2.Q.value = formants[1]?.q ?? 3.6;
    f2.gain.value = formants[1]?.gain ?? 5.8;

    modSum.connect(f1);
    f1.connect(f2);

    const outGain = ctx.createGain();
    outGain.gain.value = 0.86;
    f2.connect(outGain);

    // Stereo detuned chorus echoes (16 ms left & 24 ms right)
    const chorusPans = [-0.65, 0.65];
    const lfoRates = [1.8, 1.3];
    const chorusDelays = cfg.chorusDelaysSec ?? [];
    for (let i = 0; i < chorusDelays.length; i++) {
      const dNode = ctx.createDelay(0.1);
      dNode.delayTime.value = chorusDelays[i];

      const lfo = ctx.createOscillator();
      const lfoDepth = ctx.createGain();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(lfoRates[i], t0);
      lfoDepth.gain.value = 0.0014;
      lfo.connect(lfoDepth);
      lfoDepth.connect(dNode.delayTime);
      oscs.push(lfo);

      const fb = ctx.createGain();
      fb.gain.value = cfg.chorusFeedback ?? 0.28;
      const tapGain = ctx.createGain();
      tapGain.gain.value = 0.44;

      f2.connect(dNode);
      dNode.connect(fb);
      fb.connect(dNode);
      dNode.connect(tapGain);

      if (typeof ctx.createStereoPanner === 'function') {
        const panner = ctx.createStereoPanner();
        panner.pan.value = chorusPans[i];
        tapGain.connect(panner);
        panner.connect(outGain);
        cleanupNodes.push(panner);
      } else {
        tapGain.connect(outGain);
      }
      cleanupNodes.push(dNode, lfoDepth, fb, tapGain);
    }

    if (out) outGain.connect(out);
    cleanupNodes.push(f1, f2, outGain);
  }

  for (const osc of oscs) {
    osc.start(t0);
  }

  return {
    input: speech,
    output: out,
    tonal,
    dispose() {
      speech.disconnect();
      out.disconnect();
      for (const osc of oscs) {
        try {
          osc.stop();
        } catch {}
        try {
          osc.disconnect();
        } catch {}
      }
      for (const node of cleanupNodes) {
        try {
          node.disconnect();
        } catch {}
      }
    },
  };
}

function buildMultiCarrierRingMod(
  ctx: AudioContext,
  input: AudioNode,
  cfg: VocoderProfile,
  t0: number,
  oscs: OscillatorNode[],
  cleanupNodes: AudioNode[]
): GainNode {
  const dryGain = ctx.createGain();
  dryGain.gain.value = 1 - cfg.wet;

  const ringMod = ctx.createGain();
  ringMod.gain.value = 0;

  for (const c of cfg.carriers ?? []) {
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = c.type;
    osc.frequency.setValueAtTime(c.freq, t0);
    amp.gain.value = c.amp;
    osc.connect(amp);
    amp.connect(ringMod.gain);
    oscs.push(osc);
    cleanupNodes.push(amp);
  }

  const wetGain = ctx.createGain();
  wetGain.gain.value = cfg.wet * 1.45;

  const modSum = ctx.createGain();
  input.connect(dryGain);
  input.connect(ringMod);
  ringMod.connect(wetGain);
  dryGain.connect(modSum);
  wetGain.connect(modSum);
  cleanupNodes.push(dryGain, ringMod, wetGain, modSum);
  return modSum;
}

/** A short faction-specific lead-in using at most three reusable tones. */
export class VoiceChirps {
  private readonly _chirps: { osc: OscillatorNode; g: GainNode }[] = [];
  dispose(): void {
    for (const { osc, g } of this._chirps) {
      osc.stop();
      osc.disconnect();
      g.disconnect();
    }
    this._chirps.length = 0;
  }
  play(ctx: AudioContext, out: AudioNode, fac: string, warmNoiseBuffer: AudioBuffer | null): number {
    const t0 = ctx.currentTime;

    let slot = 0;
    const emitChirpTone = (
      type: OscillatorType,
      f0: number,
      f1: number,
      dur: number,
      peak: number,
      delay = 0
    ): void => {
      // Announcements are serial, so the three notes can be shared by all factions.
      if (!this._chirps[slot]) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        g.gain.value = 0;
        osc.connect(g);
        g.connect(out);
        osc.start(t0);
        this._chirps.push({ osc, g });
      }
      const { osc, g } = this._chirps[slot++];
      osc.frequency.cancelScheduledValues?.(t0);
      g.gain.cancelScheduledValues?.(t0);
      g.gain.setValueAtTime(0, t0);
      osc.type = type;
      osc.frequency.setValueAtTime(f0, t0 + delay);
      if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(f1, t0 + delay + dur);
      g.gain.setValueAtTime(0.0001, t0 + delay);
      g.gain.linearRampToValueAtTime(peak, t0 + delay + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + delay + dur);
      g.gain.setValueAtTime(0, t0 + delay + dur + 0.001);
    };

    if (fac === 'ironbloom' || fac === 'rustborn') {
      // Heavy industrial comms squelch + double tactical pip
      emitChirpTone('square', fac === 'rustborn' ? 390 : 460, fac === 'rustborn' ? 350 : 440, 0.032, 0.048, 0);
      emitChirpTone('triangle', fac === 'rustborn' ? 260 : 310, fac === 'rustborn' ? 225 : 290, 0.042, 0.062, 0.038);
      if (warmNoiseBuffer) {
        const n = ctx.createBufferSource();
        n.buffer = warmNoiseBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 1450;
        bp.Q.value = 2.0;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.0001, t0);
        ng.gain.linearRampToValueAtTime(0.035, t0 + 0.006);
        ng.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.055);
        n.onended = () => {
          try {
            n.disconnect();
          } catch {}
          try {
            bp.disconnect();
          } catch {}
          try {
            ng.disconnect();
          } catch {}
        };
        n.connect(bp);
        bp.connect(ng);
        ng.connect(out);
        n.start(t0, Math.random() * 0.5, 0.065);
      }
      return 0.075;
    }

    if (fac === 'glassbone' || fac === 'aurelia') {
      // Sleek crystalline AI ascending tri-pip
      const base = fac === 'aurelia' ? 1040 : 960;
      emitChirpTone('sine', base, base, 0.028, 0.042, 0);
      emitChirpTone('sine', base * 1.5, base * 1.5, 0.03, 0.045, 0.028);
      emitChirpTone('sine', base * 2.0, base * 2.0, 0.04, 0.036, 0.056);
      return 0.085;
    }

    // Chitin: alien biomechanical double-chitter + sub-pulse
    emitChirpTone('sawtooth', 240, 510, 0.035, 0.042, 0);
    emitChirpTone('triangle', 560, 195, 0.048, 0.048, 0.036);
    emitChirpTone('sine', 86, 52, 0.085, 0.068, 0);
    return 0.085;
  }
}
