import * as defaultFs from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { join, relative, resolve, isAbsolute } from 'node:path';
import { canonical, createLineDecoder, createReader, LIMITS, parseJson, validateEvent } from '../index.js';
import { isDiskId } from '../validation.js';
import { withLock } from './lock.js';
import { error } from './errors.js';

const FILE = 'events.jsonl';
const SNAPSHOT = 'snapshot.json';
const envelope = ['v', 'seq', 'at', 'projectId', 'runId', 'source'];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

export function defaultRoot() {
  return process.env.ENXAME_HOME || join(process.env.LOCALAPPDATA || homedir(), 'Enxame', 'diarios');
}

function missing(cause) { return cause.code === 'ENOENT'; }
function samePath(first, second) {
  const normalized = value => process.platform === 'win32' ? value.toLowerCase() : value;
  return normalized(first) === normalized(second);
}

async function directory(fs, path, create = false) {
  const stat = await fs.lstat(path).catch(async cause => {
    if (!create || !missing(cause)) throw cause;
    const parent = resolve(path, '..');
    if (parent === path) throw cause;
    await directory(fs, parent, true);
    await fs.mkdir(path).catch(problem => {
      if (problem.code !== 'EEXIST') throw problem;
    });
    return fs.lstat(path);
  });
  if (!stat.isDirectory() || stat.isSymbolicLink() || !samePath(path, await fs.realpath(path))) throw error('E_PATH');
  return path;
}

async function runDirectory(fs, root, projectId, runId, create = false) {
  if (!isDiskId(projectId) || !isDiskId(runId)) throw error('E_ID');
  const parent = await directory(fs, resolve(root), create);
  const project = await directory(fs, join(parent, projectId), create);
  return directory(fs, join(project, runId), create);
}

async function regular(fs, path) {
  const stat = await fs.lstat(path);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink > 1) throw error('E_PATH');
  return path;
}

async function readJournal(fs, dir) {
  return fs.readFile(await regular(fs, join(dir, FILE)));
}

function readState(bytes, identity) {
  const decoder = createLineDecoder();
  const reader = createReader();
  for (const event of decoder.push(bytes)) {
    if (validateEvent(event).ok && (event.projectId !== identity.projectId || event.runId !== identity.runId)) {
      // First verify directory identity, even when the journal contains only one run.
      const state = reader.state;
      if (!state.issue || state.issue.code === 'gap') {
        state.issue = { code: 'conflict', seq: event.seq, line: null };
      }
      return { reader, state, tail: decoder.tail };
    }
    // Em lista: uma linha que seja um array é um evento inválido, não um lote.
    reader.push([event]);
  }
  return { reader, state: reader.state, tail: decoder.tail };
}

function eventLine(event) {
  const check = validateEvent(event);
  if (!check.ok) throw Object.assign(error('E_INVALID'), { field: check.path });
  const text = canonical(event);
  if (Buffer.byteLength(text) > LIMITS.lineBytes) throw error('E_TOO_LARGE');
  return Buffer.from(text + '\n');
}

/** @param {string | Uint8Array} bytes */
export function parsePayload(bytes) {
  if (Buffer.byteLength(bytes) > LIMITS.lineBytes) throw error('E_TOO_LARGE');
  try {
    return parseJson(typeof bytes === 'string' ? bytes : new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw error('E_INVALID');
  }
}

async function writeSnapshot(fs, dir, state, bytes) {
  const tmp = join(dir, '.snapshot-' + randomUUID());
  const target = join(dir, SNAPSHOT);
  try {
    const handle = await fs.open(tmp, 'wx', 0o600);
    try {
      const { projectId, runId, source } = state.run;
      const snapshot = { v: 1, projectId, runId, source, seq: state.cursor,
        offset: bytes.length, hash: hash(bytes), stateHash: hash(JSON.stringify(state)), state };
      await handle.writeFile(JSON.stringify(snapshot) + '\n');
      await handle.sync();
    } finally {
      await handle.close();
    }
    await fs.rename(tmp, target);
  } catch {
    // The journal is already durable. The previous snapshot is disposable.
  } finally {
    await fs.unlink(tmp).catch(() => {});
  }
}

async function cachedState(fs, dir, bytes, { projectId, runId }) {
  try {
    const snapshot = JSON.parse(await fs.readFile(await regular(fs, join(dir, SNAPSHOT)), 'utf8'));
    const { state } = snapshot;
    if (snapshot.v === 1 && snapshot.projectId === projectId && snapshot.runId === runId &&
        snapshot.seq === state.cursor && state.run.projectId === projectId && state.run.runId === runId &&
        snapshot.source === state.run.source && snapshot.offset === bytes.length && snapshot.hash === hash(bytes) &&
        snapshot.stateHash === hash(JSON.stringify(state)) && state.events.length === state.cursor &&
        !state.issue && bytes.at(-1) === 10) {
      return state;
    }
  } catch {
    // Missing, corrupt or inaccessible caches are ignored.
  }
  return null;
}

async function persist(fs, file, flag, line) {
  const handle = await fs.open(file, flag, 0o600);
  try {
    await handle.writeFile(line);
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/** Create a journal and durably write sequence 1. */
export async function init(options) {
  const { fs = defaultFs, root = defaultRoot(), projectId, runId, source, coordinatorId,
    projectName, title, heartbeatSec, at = new Date().toISOString() } = options;
  if (!isDiskId(projectId) || !isDiskId(runId)) throw error('E_ID');
  const data = { projectName, title, coordinatorId };
  if (heartbeatSec !== undefined) data.heartbeatSec = heartbeatSec;
  const event = { v: 1, seq: 1, at, projectId, runId, source, actorId: coordinatorId, type: 'run.started', data };
  const line = eventLine(event);
  const dir = await runDirectory(fs, root, projectId, runId, true);
  return withLock(fs, dir, async () => {
    try {
      await persist(fs, join(dir, FILE), 'wx', line);
    } catch (cause) {
      if (cause.code === 'EEXIST') throw error('E_EXISTS');
      throw cause;
    }
    const { state } = readState(line, options);
    await writeSnapshot(fs, dir, state, line);
    return { ok: true, seq: 1, event };
  }, options);
}

/** Validate and append a draft event under the run's exclusive lock. */
export async function append(options, input) {
  const { fs = defaultFs, root = defaultRoot(), projectId, runId, expectedSeq,
    at = new Date().toISOString() } = options;
  const draft = typeof input === 'string' || input instanceof Uint8Array ? parsePayload(input) : input;
  if (!draft || typeof draft !== 'object' || Array.isArray(draft) ||
      envelope.some(key => Object.hasOwn(draft, key))) throw error('E_INVALID');
  const dir = await runDirectory(fs, root, projectId, runId);
  return withLock(fs, dir, async () => {
    const bytes = await readJournal(fs, dir);
    const { reader, state, tail } = readState(bytes, options);
    if (tail) throw error('E_TAIL');
    if (state.issue || !state.run) throw error('E_JOURNAL');
    const seq = state.cursor + 1;
    if (expectedSeq !== undefined && expectedSeq !== seq) throw error('E_SEQ');
    const event = { ...draft, v: 1, seq, at, projectId, runId, source: state.run.source };
    const line = eventLine(event);
    reader.push(event);
    const next = reader.state;
    const refused = next.run.rejections.at(-1);
    if (next.issue || refused?.seq === seq) throw Object.assign(error('E_SEMANTIC'), { reason: refused?.code });
    await persist(fs, await regular(fs, join(dir, FILE)), 'a', line);
    await writeSnapshot(fs, dir, next, Buffer.concat([bytes, line]));
    return { ok: true, seq, event };
  }, options);
}

/** Inspect complete lines. A partial final line is exposed as a byte count. */
export async function inspect(options) {
  const { fs = defaultFs, root = defaultRoot(), projectId, runId } = options;
  const dir = await runDirectory(fs, root, projectId, runId);
  const bytes = await readJournal(fs, dir);
  const cached = await cachedState(fs, dir, bytes, options);
  if (cached) return { ...cached, tail: 0 };
  const { state, tail } = readState(bytes, options);
  return { ...state, tail };
}

export async function replay(options) {
  const { fs = defaultFs, root = defaultRoot(), projectId, runId, at } = options;
  const dir = await runDirectory(fs, root, projectId, runId);
  const { reader, state, tail } = readState(await readJournal(fs, dir), options);
  return { ...state, run: at === undefined ? state.run : reader.at(at), tail };
}

/** Preserve an interrupted write before truncating only its incomplete bytes. */
export async function repair(options) {
  const { fs = defaultFs, root = defaultRoot(), projectId, runId } = options;
  const dir = await runDirectory(fs, root, projectId, runId);
  return withLock(fs, dir, async () => {
    const path = await regular(fs, join(dir, FILE));
    const bytes = await fs.readFile(path);
    const offset = bytes.lastIndexOf(10) + 1;
    if (offset === bytes.length) return { ok: true, repaired: false };
    let partial;
    for (let n = 1; ; n++) {
      partial = FILE + '.partial-' + n;
      try {
        await persist(fs, join(dir, partial), 'wx', bytes.subarray(offset));
        break;
      } catch (cause) {
        if (cause.code !== 'EEXIST') throw cause;
      }
    }
    const handle = await fs.open(path, 'r+');
    try {
      await handle.truncate(offset);
      await handle.sync();
    } finally {
      await handle.close();
    }
    return { ok: true, repaired: true, partial, bytes: bytes.length - offset };
  }, options);
}

export async function list({ fs = defaultFs, root = defaultRoot(), projectId } = {}) {
  if (projectId !== undefined && !isDiskId(projectId)) throw error('E_ID');
  let base;
  try {
    base = await directory(fs, resolve(root));
  } catch (cause) {
    if (missing(cause)) return [];
    throw cause;
  }
  const entries = [];
  for (const project of await fs.readdir(base, { withFileTypes: true })) {
    if (!project.isDirectory() || !isDiskId(project.name) || (projectId && projectId !== project.name)) continue;
    const path = await directory(fs, join(base, project.name));
    for (const run of await fs.readdir(path, { withFileTypes: true })) {
      if (!run.isDirectory() || !isDiskId(run.name)) continue;
      const dir = await directory(fs, join(path, run.name));
      try {
        await regular(fs, join(dir, FILE));
        entries.push({ projectId: project.name, runId: run.name });
      } catch (cause) {
        if (!missing(cause)) throw cause;
      }
    }
  }
  return entries.sort((a, b) => a.projectId.localeCompare(b.projectId) || a.runId.localeCompare(b.runId));
}

/** Resolve an artifact strictly inside a repository, including after realpath. */
export async function artifactHash(repo, artifact, fs = defaultFs) {
  const path = await fs.realpath(resolve(repo, artifact));
  const rel = relative(repo, path);
  if (!rel || isAbsolute(rel) || rel.split(/[\\/]/)[0] === '..') throw error('E_PATH');
  return hash(await fs.readFile(await regular(fs, path)));
}
