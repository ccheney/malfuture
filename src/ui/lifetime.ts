/** A controller owns its listeners, observers and the detach callbacks from shared widgets.
 * Keep the aborted signal for late async continuations. They cannot attach handlers after disposal.
 */
interface Lifetime {
  controller: AbortController;
  detach: Set<() => void>;
}

const scopes = new WeakMap<object, Lifetime>();

function scope(owner: object): Lifetime {
  let life = scopes.get(owner);
  if (!life) {
    life = { controller: new AbortController(), detach: new Set() };
    scopes.set(owner, life);
  }
  return life;
}

export function listenerOptions(owner: object, options?: boolean | AddEventListenerOptions): AddEventListenerOptions {
  const signal = scope(owner).controller.signal;
  return typeof options === 'boolean' ? { capture: options, signal } : { ...options, signal };
}

export function ownCleanup(owner: object, detach: () => void): void {
  const life = scope(owner);
  if (life.controller.signal.aborted) detach();
  else life.detach.add(detach);
}

export function ownObserver<T extends { disconnect(): void }>(owner: object, observer: T): T {
  ownCleanup(owner, () => observer.disconnect());
  return observer;
}

export function disposeDom(owner: object | null | undefined): void {
  if (!owner) return;
  const life = scope(owner);
  if (life.controller.signal.aborted) return;
  life.controller.abort();
  for (const detach of life.detach) detach();
  life.detach.clear();
}

/** Deduplicate listeners on reused controls without leaving flags behind on DOM nodes. */
const bindings = new WeakMap<object, WeakMap<EventTarget, Set<string>>>();
export function firstBinding(owner: object, target: EventTarget, key: string): boolean {
  let targets = bindings.get(owner);
  if (!targets) {
    targets = new WeakMap();
    bindings.set(owner, targets);
  }
  let keys = targets.get(target);
  if (!keys) {
    keys = new Set();
    targets.set(target, keys);
  }
  if (keys.has(key)) return false;
  keys.add(key);
  return true;
}
