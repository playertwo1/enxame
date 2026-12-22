#!/usr/bin/env node
import { execFile } from 'node:child_process';
import { realpath } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { LIMITS } from '../packages/core/src/index.js';
import { append, artifactHash, init, inspect, list, parsePayload, repair, replay } from '../packages/core/src/node/index.js';
import { error } from '../packages/core/src/node/errors.js';

const flags = {
  version: [], init: ['project', 'run', 'name', 'title', 'coordinator', 'source', 'heartbeat'],
  append: ['project', 'run', 'expected-seq'], emit: ['project', 'run', 'expected-seq', 'actor', 'task', 'attempt', 'evidence', 'data', 'set'],
  inspect: ['project', 'run'], replay: ['project', 'run', 'at'], list: ['project'],
  repair: ['project', 'run'], resume: ['project', 'run', 'repo', 'invalidate'],
};

function argumentsFor(argv) {
  let [command, ...args] = argv;
  let type;
  if (command === 'append') {
    const emitIndex = args.findIndex((arg, index) => index % 2 === 0 && arg === 'emit');
    if (emitIndex !== -1) {
      type = args[emitIndex + 1];
      args.splice(emitIndex, 2);
      command = 'emit';
    }
  } else if (command === 'emit') {
    [type, ...args] = args;
  }
  if (!Object.hasOwn(flags, command) || (command === 'emit' && !type)) throw error('E_USAGE');
  const options = Object.create(null);
  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    const name = flag.slice(2);
    if (!flag.startsWith('--') || !flags[command].includes(name) || (name !== 'set' && Object.hasOwn(options, name))) throw error('E_USAGE');
    if (name === 'invalidate') options[name] = true;
    else {
      const value = args[++i];
      if (value === undefined || value.startsWith('--')) throw error('E_USAGE');
      if (name === 'set') (options.set ??= []).push(value);
      else options[name] = value;
    }
  }
  return { command, type, options };
}

/** --set campo=valor evita JSON entre aspas, que PowerShell e .cmd corrompem. */
function fields(pairs) {
  const data = {};
  for (const pair of pairs) {
    const at = pair.indexOf('=');
    const key = pair.slice(0, at);
    const value = pair.slice(at + 1);
    if (at < 1 || Object.hasOwn(data, key) || key === '__proto__') throw error('E_USAGE');
    if (key === 'deps') data[key] = value ? value.split(',') : [];
    else if (['required', 'checkpoint', 'independent', 'open'].includes(key)) {
      if (value !== 'true' && value !== 'false') throw error('E_USAGE');
      data[key] = value === 'true';
    } else if (key === 'exitCode') data[key] = /^-?[0-9]+$/.test(value) ? Number(value) : value;
    else data[key] = value;
  }
  return data;
}

function number(value, minimum = 1) {
  if (value === undefined) return undefined;
  if (!/^[0-9]+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < minimum) throw error('E_USAGE');
  return Number(value);
}

async function stdin() {
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > LIMITS.lineBytes) throw error('E_TOO_LARGE');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function resume(ids, repoArg, invalidate) {
  if (!repoArg) throw error('E_USAGE');
  const state = await inspect(ids);
  if (state.tail) throw error('E_TAIL');
  if (state.issue || !state.run) throw error('E_JOURNAL');
  const repo = await realpath(repoArg);
  let head;
  try {
    const { stdout } = await promisify(execFile)('git', ['rev-parse', 'HEAD'], { cwd: repo, windowsHide: true });
    head = stdout.trim();
    if (!/^[0-9a-f]{40,64}$/.test(head)) throw error('E_GIT');
  } catch {
    throw error('E_GIT');
  }

  const divergences = [];
  for (const task of state.run.tasks) {
    if (task.removed || task.status !== 'verified') continue;
    const attempt = task.attempts[task.attempt - 1];
    const proof = attempt.evidence.find(item => item.evidenceId === attempt.verifiedBy);
    if (!proof) throw error('E_JOURNAL');
    const reasons = [];
    if (!head.startsWith(proof.revision)) reasons.push('revision_changed');
    if (proof.artifact) {
      try {
        const digest = await artifactHash(repo, proof.artifact);
        if (proof.artifactSha256 && digest !== proof.artifactSha256) reasons.push('artifact_changed');
      } catch (cause) {
        if (cause.code === 'ENOENT' || cause.code === 'ENOTDIR') reasons.push('artifact_missing');
        else if (cause.code === 'E_PATH') reasons.push('artifact_changed');
        else throw cause;
      }
    }
    if (reasons.length) divergences.push({ taskId: task.taskId, attempt: task.attempt, evidenceId: proof.evidenceId, reasons });
  }

  let seq = state.cursor;
  if (invalidate) {
    for (const { taskId, attempt, evidenceId, reasons } of divergences) {
      const result = await append({ ...ids, expectedSeq: seq + 1 }, {
        type: 'evidence.invalidated', actorId: state.run.coordinatorId, taskId, attempt, evidenceId,
        data: { reason: reasons[0], revision: head },
      });
      seq = result.seq;
    }
  }
  return { ok: true, head, divergences, invalidated: seq - state.cursor };
}

const HELP = `enxame <comando> --project P --run R [opções]

  init     --name N --title T --coordinator ID --source FONTE [--heartbeat S]
  emit     TIPO --actor ID [--task ID] [--attempt N] [--evidence ID] [--set campo=valor ...]
  append   evento JSON pela entrada padrão
  inspect  estado atual          replay   [--at SEQ]
  list     execuções             repair   recupera escrita interrompida
  resume   --repo PASTA [--invalidate]    version

Exemplo: enxame emit task.planned --project P --run R --actor coord --task t-1 --set "title=Leitor" --set role=code
Saída em JSON. Em recusa, "field" aponta o campo e "reason" a regra.
`;

async function main() {
  const { command, type, options } = argumentsFor(process.argv.slice(2));
  if (command === 'version') {
    const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    return { ok: true, version };
  }
  const ids = { projectId: options.project, runId: options.run };
  if (command === 'list') return { ok: true, runs: await list(ids) };
  if (!ids.projectId || !ids.runId) throw error('E_USAGE');
  switch (command) {
    case 'init':
      return init({ ...ids, projectName: options.name, title: options.title, coordinatorId: options.coordinator,
        source: options.source, heartbeatSec: number(options.heartbeat) });
    case 'append':
      return append({ ...ids, expectedSeq: number(options['expected-seq']) }, await stdin());
    case 'emit': {
      const draft = { type, actorId: options.actor };
      if (options.task !== undefined) draft.taskId = options.task;
      if (options.attempt !== undefined) draft.attempt = number(options.attempt);
      if (options.evidence !== undefined) draft.evidenceId = options.evidence;
      if (options.data !== undefined && options.set) throw error('E_USAGE');
      if (options.data !== undefined) draft.data = parsePayload(options.data);
      if (options.set) draft.data = fields(options.set);
      if (type === 'task.planned' && options.set) draft.data = { deps: [], required: true, ...draft.data };
      return append({ ...ids, expectedSeq: number(options['expected-seq']) }, draft);
    }
    case 'inspect': return { ok: true, ...await inspect(ids) };
    case 'replay': return { ok: true, ...await replay({ ...ids, at: number(options.at, 0) }) };
    case 'repair': return repair(ids);
    case 'resume': return resume(ids, options.repo, options.invalidate);
  }
}

try {
  const help = process.argv.length < 3 || ['help', '--help', '-h'].includes(process.argv[2]);
  process.stdout.write(help ? HELP : JSON.stringify(await main()) + '\n');
} catch (cause) {
  const code = typeof cause?.code === 'string' && /^(?:E_[A-Z_]+|E[A-Z0-9]+)$/.test(cause.code)
    ? cause.code : 'E_INTERNAL';
  process.stdout.write(JSON.stringify({ ok: false, code, field: cause?.field, reason: cause?.reason }) + '\n');
  process.exitCode = 1;
}
