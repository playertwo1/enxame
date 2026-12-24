import { LIMITS, validateEvent } from './validation.js';
import { createReducer } from './reducer.js';

export { LIMITS, PROHIBITED_FIELDS, isDiskId, isId, isLabel, validateEvent } from './validation.js';

const encoder = new TextEncoder();
const locations = new WeakMap();
const readFailure = Symbol('readFailure');

/** @param {unknown} value JSON value */
export function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
}

function wellFormed(value) {
  if (typeof value === 'string') return value.isWellFormed();
  if (value === null || typeof value !== 'object') return true;
  return Object.entries(value).every(([key, item]) => key.isWellFormed() && wellFormed(item));
}

/** JSON.parse que recusa surrogate isolado: UTF-8 não o representa e o núcleo Rust também recusa. */
export function parseJson(text) {
  const value = JSON.parse(text);
  // Sem escape de surrogate no texto não há o que procurar.
  if (/\\u[dD][89a-fA-F]/.test(text) && !wellFormed(value)) throw new SyntaxError('Surrogate isolado');
  return value;
}

/** Decode complete LF-delimited JSON values, retaining only one bounded partial line. */
export function createLineDecoder() {
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  const buffer = new Uint8Array(LIMITS.lineBytes);
  let bytes = 0;
  let line = 0;
  return {
    get tail() { return bytes; },
    /** @param {Uint8Array} chunk */
    push(chunk) {
      const results = [];
      let start = 0;
      for (let i = 0; i <= chunk.length; i++) {
        if (i < chunk.length && chunk[i] !== 10) continue;
        const length = i - start;
        if (bytes + length <= buffer.length) buffer.set(chunk.subarray(start, i), bytes);
        bytes += length;
        if (i === chunk.length) break;
        line++;
        let value;
        try {
          value = bytes > buffer.length ? { [readFailure]: 'too_large' } : parseJson(decoder.decode(buffer.subarray(0, bytes)));
        } catch {
          value = { [readFailure]: 'invalid' };
        }
        if (value !== null && typeof value === 'object') locations.set(value, line);
        results.push(value);
        bytes = 0;
        start = i + 1;
      }
      return results;
    },
  };
}

/** Create an independent, incrementally reduced journal reader. */
export function createReader() {
  const reducer = createReducer();
  const events = [];
  const seen = new Map();
  const pending = new Map();
  let identity;
  let cursor = 0;
  let duplicates = 0;
  let suspended = null;
  let conflict = null;

  function drain() {
    while (pending.has(cursor + 1) && (!conflict || cursor + 1 < conflict.seq)) {
      const event = pending.get(++cursor);
      pending.delete(cursor);
      reducer.apply(event);
      events.push(event);
    }
  }

  function accept(value) {
    const line = value && typeof value === 'object' ? locations.get(value) ?? null : null;
    const seq = Number.isSafeInteger(value?.seq) && value.seq > 0 ? value.seq : null;
    const validation = validateEvent(value);
    if (!validation.ok || value?.[readFailure]) {
      const code = value?.[readFailure] ?? validation.code;
      suspended = { code, seq, line };
      if (code === 'unsupported_version') suspended.foundVersion = value.v;
      return;
    }
    const encoded = canonical(value);
    if (encoded.length > LIMITS.lineBytes || encoder.encode(encoded).length > LIMITS.lineBytes) {
      suspended = { code: 'too_large', seq, line };
      return;
    }
    const key = JSON.stringify([value.projectId, value.source, value.runId]);
    if (identity !== undefined && key !== identity) {
      suspended = { code: 'conflict', seq, line };
      return;
    }
    identity = key;
    if (seen.has(seq)) {
      if (seen.get(seq) === encoded) duplicates++;
      else {
        conflict ??= { code: 'conflict', seq, line };
        if (seq <= cursor) suspended = conflict;
      }
      return;
    }
    seen.set(seq, encoded);
    pending.set(seq, structuredClone(value));
    drain();
  }

  return {
    get state() {
      return structuredClone({
        run: reducer.run, cursor, events, duplicates,
        pendingSeqs: [...pending.keys()].sort((a, b) => a - b),
        issue: suspended ?? conflict ?? (pending.size ? { code: 'gap', seq: cursor + 1, line: null } : null),
      });
    },
    /** @param {unknown} input An event or an array of events. */
    push(input) {
      for (const event of Array.isArray(input) ? input : [input]) {
        if (suspended) break;
        accept(event);
      }
    },
    /** @param {number} seq Inclusive sequence bound. */
    at(seq) {
      const replay = createReducer();
      for (const event of events) {
        if (event.seq > seq) break;
        replay.apply(event);
      }
      return structuredClone(replay.run);
    },
  };
}
