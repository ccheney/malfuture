// Sample the player's clock once for both render passes. The hands start at
// twelve and rotate clockwise in the model's local XY plane. Wall time never
// enters a simulation tick, save, replay, or network snapshot.
export class TimeOfficeClock {
  readonly angles = new Float32Array(2);
  private readonly date = new Date(NaN);

  update(nowMs = Date.now()) {
    const second = Math.floor(nowMs / 1000) * 1000;
    if (this.date.getTime() === second) return;
    this.date.setTime(second);
    const minutes = this.date.getMinutes() + this.date.getSeconds() / 60;
    const hours = (this.date.getHours() % 12) + minutes / 60;
    this.angles[0] = (-2 * Math.PI * hours) / 12;
    this.angles[1] = (-2 * Math.PI * minutes) / 60;
  }
}
