interface SpeechPlayback {
  getBroadcastTimeMs?(): number | null;
  stopBroadcast(): void;
}

// The media clock freezes through loading and pause. Use the authored timeline
// only once the recording has finished, is missing, or has failed to start.
export class CampaignSpeechClock {
  private previous = 0;
  private stall = 0;
  private barDelayMs = 0;

  progressRatio(positionMs: number, durationMs: number): number {
    if (durationMs <= 0) return 0;
    if (positionMs >= durationMs) return 1;
    return Math.max(0, positionMs - this.barDelayMs) / durationMs;
  }

  advance(audio: SpeechPlayback | null, position: number, duration: number, dtMs: number): number {
    const clock = audio?.getBroadcastTimeMs?.();
    if (clock == null || !Number.isFinite(clock)) {
      this.barDelayMs = 0;
      return dtMs;
    }
    this.stall = clock > this.previous ? 0 : this.stall + Math.min(250, Math.max(0, dtMs));
    this.previous = clock;
    if (this.stall >= 15000) {
      audio?.stopBroadcast();
      return dtMs;
    }
    // Never cross the end of a scene while its audio is still in flight.
    const delta = Math.max(0, Math.min(duration - 1, clock) - position);
    // Some media clocks report 40–50 ms at once. Spread the excess over
    // subsequent frames without ever predicting speech or delaying a seek.
    const pending = this.barDelayMs + delta;
    this.barDelayMs = dtMs > 0 && pending <= 100 ? Math.max(0, pending - dtMs) : 0;
    return delta;
  }
}
