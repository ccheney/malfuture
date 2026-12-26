/** The Upstash REST commands the store uses, with their expiry. */
export function createFakeRedis() {
  const data = new Map<string, { value: string | Map<string, string>; exp: number }>();
  const live = (key: string) => {
    const e = data.get(key);
    if (e && Date.now() >= e.exp) data.delete(key);
    return data.get(key);
  };
  return (cmd: string[]): unknown => {
    const [name, key, ...args] = cmd;
    const entry = live(key);
    const hash = entry?.value instanceof Map ? entry.value : new Map<string, string>();
    switch (name) {
      case 'TIME': {
        const now = Date.now();
        return [String(Math.floor(now / 1000)), String((now % 1000) * 1000)];
      }
      case 'GET':
        return (entry?.value as string) ?? null;
      case 'SET':
        if (args.includes('NX') && entry) return null;
        data.set(key, { value: args[0], exp: args[1] === 'EX' ? Date.now() + Number(args[2]) * 1000 : Infinity });
        return 'OK';
      case 'INCR': {
        const n = Number(entry?.value || 0) + 1;
        data.set(key, { value: String(n), exp: entry?.exp ?? Infinity });
        return n;
      }
      case 'EXPIRE':
        if (entry && !(args[1] === 'NX' && entry.exp < Infinity)) entry.exp = Date.now() + Number(args[0]) * 1000;
        return entry ? 1 : 0;
      case 'DEL':
        return data.delete(key) ? 1 : 0;
      case 'HSET':
        hash.set(args[0], args[1]);
        data.set(key, { value: hash, exp: entry?.exp ?? Infinity });
        return 1;
      case 'HDEL': {
        const n = args.filter((field) => hash.delete(field)).length;
        if (hash.size === 0) data.delete(key);
        return n;
      }
      case 'HKEYS':
        return [...hash.keys()];
      case 'HGET':
        return hash.get(args[0]) ?? null;
      case 'HGETALL':
        return [...hash].flat();
      case 'HEXISTS':
        return hash.has(args[0]) ? 1 : 0;
      case 'HLEN':
        return hash.size;
      default:
        throw new Error(`Unexpected command ${name}`);
    }
  };
}
