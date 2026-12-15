interface SpeechPlayback {
  getBroadcastTimeMs?(): number | null;
  stopBroadcast(): void;
}

// The media clock freezes through loading and pause. Use the authored timeline
// only once the recording has finished, is missing, or has failed to start.
export class CampaignSpeechClock {
  private previous = 0;
  private stall = 0;

  advance(audio: SpeechPlayback | null, position: number, duration: number, dtMs: number): number {
    const clock = audio?.getBroadcastTimeMs?.();
    if (clock == null || !Number.isFinite(clock)) return dtMs;
    this.stall = clock > this.previous ? 0 : this.stall + Math.min(250, Math.max(0, dtMs));
    this.previous = clock;
    if (this.stall >= 15000) {
      audio?.stopBroadcast();
      return dtMs;
    }
    // Never cross the end of a scene while its audio is still in flight.
    return Math.max(0, Math.min(duration - 1, clock) - position);
  }
}
