/**
 * A copy of the object itself, not of what it refers to. Copying all fields at once keeps it as quick
 * to use as the original: V8 turns an object that gets many fields one by one, as many as a unit has,
 * into a slow hash table.
 */
export function copyObject(v: Record<string, unknown>): Record<string, unknown> {
  const c = { ...v };
  const proto = Object.getPrototypeOf(v) as object | null;
  return proto === Object.prototype ? c : Object.setPrototypeOf(c, proto);
}
