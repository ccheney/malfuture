// The runtime stays dependency-free. Only the benchmark imports protobufjs.
// Packed scalar streams avoid a separate nested message for each row/column.
// Both binary formats share the frozen field IDs and the same precision rules.
import protobuf from 'protobufjs';
import { FIELD_NAMES, STRING_VALUES, fieldIds, stringIds } from '../../src/net/snapshotSymbols.ts';

const schema = protobuf
  .parse(`
  syntax = "proto3";
  message Snapshot {
    repeated uint32 structure = 1 [packed = true];
    repeated sint32 integers = 2 [packed = true];
    repeated sint32 hundredths = 3 [packed = true];
    repeated double doubles = 4 [packed = true];
    repeated string strings = 5;
  }
`)
  .root.lookupType('Snapshot');

const NIL = 0,
  TRUE = 1,
  FALSE = 2,
  INTEGER = 3,
  DECIMAL = 4,
  DOUBLE = 5,
  TEXT = 6;
const SMALL = 7,
  ARRAY = 72,
  OBJECT = 104,
  SYMBOL = 136,
  LONG_ARRAY = 240,
  LONG_OBJECT = 241;

export function encodeProto(snapshot) {
  const structure = [],
    integers = [],
    hundredths = [],
    doubles = [],
    strings = [];
  function add(v) {
    if (typeof v === 'number') {
      if (v === (v | 0)) {
        if (v >= -1 && v < 64) structure.push(SMALL + v + 1);
        else {
          structure.push(INTEGER);
          integers.push(v);
        }
      } else if (Number.isFinite(v)) {
        const fixed = Math.round(v * 100);
        if ((fixed | 0) === fixed && fixed / 100 === v) {
          structure.push(DECIMAL);
          hundredths.push(fixed);
        } else {
          structure.push(DOUBLE);
          doubles.push(v);
        }
      } else structure.push(NIL);
    } else if (v == null) structure.push(NIL);
    else if (typeof v === 'boolean') structure.push(v ? TRUE : FALSE);
    else if (typeof v === 'string') {
      const code = stringIds.get(v);
      if (code !== undefined) structure.push(SYMBOL + code);
      else {
        structure.push(TEXT);
        strings.push(v);
      }
    } else if (Array.isArray(v)) {
      if (v.length < 32) structure.push(ARRAY + v.length);
      else structure.push(LONG_ARRAY, v.length);
      for (let i = 0; i < v.length; i++) add(v[i]);
    } else {
      const at = structure.length;
      structure.push(OBJECT);
      let count = 0;
      for (const key of Object.keys(v)) {
        if (v[key] === undefined) continue;
        const id = fieldIds.get(key);
        structure.push(id ?? 255);
        if (id === undefined) strings.push(key);
        add(v[key]);
        count++;
      }
      if (count < 32) structure[at] = OBJECT + count;
      else {
        structure[at] = LONG_OBJECT;
        structure.splice(at + 1, 0, count);
      }
    }
  }
  add(snapshot);
  return schema.encode({ structure, integers, hundredths, doubles, strings }).finish();
}

export function decodeProto(bytes) {
  const { structure, integers, hundredths, doubles, strings } = schema.decode(bytes);
  let at = 0,
    i = 0,
    h = 0,
    d = 0,
    s = 0;
  function read() {
    const token = structure[at++];
    switch (token) {
      case NIL:
        return null;
      case TRUE:
        return true;
      case FALSE:
        return false;
      case INTEGER:
        return integers[i++];
      case DECIMAL:
        return hundredths[h++] / 100;
      case DOUBLE:
        return doubles[d++];
      case TEXT:
        return strings[s++];
    }
    if (token < ARRAY) return token - SMALL - 1;
    if (token < OBJECT || token === LONG_ARRAY) {
      const count = token === LONG_ARRAY ? structure[at++] : token - ARRAY;
      const a = new Array(count);
      for (let j = 0; j < count; j++) a[j] = read();
      return a;
    }
    if (token < SYMBOL || token === LONG_OBJECT) {
      const count = token === LONG_OBJECT ? structure[at++] : token - OBJECT;
      const obj = {};
      for (let j = 0; j < count; j++) {
        const key = structure[at++];
        obj[key === 255 ? strings[s++] : FIELD_NAMES[key]] = read();
      }
      return obj;
    }
    return STRING_VALUES[token - SYMBOL];
  }
  return read();
}
