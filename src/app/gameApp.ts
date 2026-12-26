/** Owns resources for a browser session, including resources created after a
 * deferred initialization finishes. Disposal is idempotent. */
export class GameApp {
  private readonly lifetime = new AbortController();
  private readonly teardown = new Set<() => void>();
  private frameId: number | undefined;
  get signal() {
    return this.lifetime.signal;
  }
  get disposed() {
    return this.lifetime.signal.aborted;
  }
  events(options?: boolean | AddEventListenerOptions): AddEventListenerOptions {
    return { ...(typeof options === 'boolean' ? { capture: options } : options), signal: this.lifetime.signal };
  }
  own(dispose: () => void) {
    if (this.disposed) dispose();
    else this.teardown.add(dispose);
  }
  watch<T extends { disconnect: () => void }>(observer: T): T {
    this.own(() => observer.disconnect());
    return observer;
  }
  frame(render: FrameRequestCallback) {
    if (!this.disposed) this.frameId = requestAnimationFrame(render);
  }
  dispose() {
    if (this.disposed) return;
    this.lifetime.abort();
    if (this.frameId !== undefined) cancelAnimationFrame(this.frameId);
    for (const release of [...this.teardown].reverse()) {
      try {
        release();
      } catch (error) {
        console.warn('Game teardown failed', error);
      }
    }
    this.teardown.clear();
  }
}
