/** Any node: every property is another node, and every call returns one. */
export function anyNode<T = unknown>(own: Record<string, unknown> = {}): T {
  const props = new Map<string | symbol, unknown>(Object.entries(own));
  return new Proxy(() => {}, {
    get(_t, key) {
      if (key === Symbol.toPrimitive) return () => 0;
      if (!props.has(key)) props.set(key, anyNode());
      return props.get(key);
    },
    set(_t, key, value) {
      props.set(key, value);
      return true;
    },
    apply: () => anyNode(),
  }) as T;
}

/** What the ambience reads: a dusty map with one emitter of this sound, seen from far off. */
export const viewOf = (sound: string) => ({
  map: { mapTheme: { ambience: 'wind_dust' }, ambientEmitters: [{ x: 9, z: 9, kind: 'mist', sound }] },
  camera: { targetX: 180, targetZ: 180, height: 40, yaw: 0 },
});
