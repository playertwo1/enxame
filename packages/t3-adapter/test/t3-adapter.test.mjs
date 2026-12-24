import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

import { createReader, validateEvent, PROHIBITED_FIELDS } from '@enxame/core';
import {
  createT3Adapter,
  inferProvider,
  inferRole,
  stableRead,
} from '../src/index.js';

const SWARM_BOARD_PATH = path.join(os.homedir(), '.agents', 'skills', 't3-swarm', 'scripts', 'swarm_board.mjs');

function sha256File(filePath) {
  const bytes = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function runSwarm(dir, ...args) {
  return execFileSync(process.execPath, [SWARM_BOARD_PATH, ...args, '--dir', dir], {
    encoding: 'utf8',
  });
}

function assertAllValidAndAccepted(events, reader = createReader()) {
  for (const ev of events) {
    const res = validateEvent(ev);
    assert.equal(res.ok, true, `validateEvent failed for ${ev.type} seq=${ev.seq}: ${JSON.stringify(res)}`);
    const serialized = JSON.stringify(ev);
    for (const forbidden of PROHIBITED_FIELDS) {
      assert.equal(Object.hasOwn(ev, forbidden), false, `Forbidden field ${forbidden} on event`);
      if (ev.data && typeof ev.data === 'object') {
        assert.equal(Object.hasOwn(ev.data, forbidden), false, `Forbidden field ${forbidden} in data`);
      }
    }
    assert.equal(serialized.includes('SEGREDO_LIVRE'), false);
    assert.equal(serialized.includes('C:\\\\'), false);
  }
  reader.push(events);
  assert.equal(reader.state.issue, null, `Reader issue: ${JSON.stringify(reader.state.issue)}`);
  assert.deepEqual(reader.state.run?.rejections ?? [], []);
  return reader;
}

test('CP3.1 + integração swarm_board.mjs: sequência add -> post [done] -> finish, cancelamento e needs_you sem alterar pasta do swarm', async (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'enxame-t3-cp3-'));
  t.after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

  const adapter = createT3Adapter({
    projectId: 'proj-cp3',
    runId: 'run-cp3-1',
    projectName: 'Projeto CP3',
  });
  const reader = createReader();

  // 1. init + add (worker1 coding, worker2 review, worker3 test)
  runSwarm(tmpDir, 'init', '--title', 'Colmeia CP3', '--goal-line', 'SEGREDO_LIVRE goal livre');
  runSwarm(tmpDir, 'thread', '--id', 'fase-1', '--title', 'Implementação', '--members', 'dev-1,rev-1', '--now', 'SEGREDO_LIVRE thread now');
  runSwarm(tmpDir, 'add', '--name', 'dev-1', '--role', 'Backend Dev', '--model', 'claude-sonnet-4', '--provider', 'claude', '--task-id', 'thr-1', '--brief', 'SEGREDO_LIVRE brief secreto');
  runSwarm(tmpDir, 'add', '--name', 'rev-1', '--role', 'Reviewer', '--model', 'gpt-6.2-sol', '--task-id', 'thr-2', '--now', 'SEGREDO_LIVRE now worker');
  runSwarm(tmpDir, 'add', '--name', 'qa-1', '--role', 'Tester', '--model', 'gemini-4-hydrogen', '--task-id', 'thr-3');

  const snap1 = await stableRead(
    () => fs.readFileSync(path.join(tmpDir, 'state.json'), 'utf8'),
    () => (fs.existsSync(path.join(tmpDir, 'board.jsonl')) ? fs.readFileSync(path.join(tmpDir, 'board.jsonl'), 'utf8') : ''),
  );
  assert.equal(snap1.partial, false);
  const res1 = adapter.ingest({ stateText: snap1.stateText, boardText: snap1.boardText, now: '2026-12-20T10:00:00.000Z' });
  assert.equal(res1.status, 'ok');
  assertAllValidAndAccepted(res1.events, reader);
  assert.equal(reader.state.run.planOpen, true);
  assert.equal(reader.state.run.progress.percent, null);

  // Confirm modelConfirmed is never emitted by adapter
  for (const actor of reader.state.run.actors) {
    assert.equal(actor.modelConfirmed, null);
  }
  assert.equal(reader.state.run.actors.find(a => a.name === 'dev-1').provider, 'claude');
  assert.equal(reader.state.run.actors.find(a => a.name === 'rev-1').provider, 'codex');
  assert.equal(reader.state.run.actors.find(a => a.name === 'qa-1').provider, 'antigravity');

  // 2. post [done] on dev-1, needs_you on rev-1, killed on qa-1
  runSwarm(tmpDir, 'post', '--from', 'dev-1', '--text', '[done] SEGREDO_LIVRE terminei');
  runSwarm(tmpDir, 'update', '--name', 'rev-1', '--status', 'needs_you', '--now', 'SEGREDO_LIVRE pergunta');
  runSwarm(tmpDir, 'update', '--name', 'qa-1', '--status', 'killed');

  // Also add an extra worker that stays working until finish (so it becomes parked WITHOUT [done])
  runSwarm(tmpDir, 'add', '--name', 'docs-1', '--role', 'Docs', '--model', 'grok-4.7');

  const res2 = adapter.ingest({
    stateText: fs.readFileSync(path.join(tmpDir, 'state.json'), 'utf8'),
    boardText: fs.readFileSync(path.join(tmpDir, 'board.jsonl'), 'utf8'),
    now: '2026-12-20T10:05:00.000Z',
  });
  assertAllValidAndAccepted(res2.events, reader);

  // dev-1 posted [done] -> task.reported + idle/resting (using post.ts or monotonic >=)
  const devTask = reader.state.run.tasks.find(x => x.title === 'dev-1');
  const devActor = reader.state.run.actors.find(x => x.name === 'dev-1');
  assert.equal(devTask.status, 'reported');
  assert.equal(devActor.presence, 'idle');
  assert.equal(devActor.activity, 'resting');

  const revTask = reader.state.run.tasks.find(x => x.title === 'rev-1');
  assert.equal(revTask.status, 'blocked');
  assert.equal(revTask.attempts[0].block.reason, 'human');

  const qaTask = reader.state.run.tasks.find(x => x.title === 'qa-1');
  assert.equal(qaTask.status, 'cancelled');

  // 3. finish -> closes plan, sets docs-1 to parked WITHOUT [done] -> docs-1 must NOT become reported!
  runSwarm(tmpDir, 'finish', '--summary', 'SEGREDO_LIVRE resumo final');

  // Capture SHA-256 of state.json, board.jsonl, hive.html BEFORE and AFTER stableRead + ingest.
  const files = ['state.json', 'board.jsonl', 'hive.html'].map(f => path.join(tmpDir, f));
  const hashesBefore = files.map(sha256File);

  const snap3 = await stableRead(
    () => fs.readFileSync(path.join(tmpDir, 'state.json'), 'utf8'),
    () => fs.readFileSync(path.join(tmpDir, 'board.jsonl'), 'utf8'),
  );
  const res3 = adapter.ingest({
    stateText: snap3.stateText,
    boardText: snap3.boardText,
    now: '2026-12-20T10:10:00.000Z',
  });
  const hashesAfter = files.map(sha256File);
  assert.deepEqual(hashesAfter, hashesBefore, 'Adapter ou stableRead modificou arquivos do swarm!');

  assertAllValidAndAccepted(res3.events, reader);
  assert.equal(reader.state.run.outcome, 'completed');
  assert.equal(reader.state.run.planOpen, false);
  // finish does NOT verify anything!
  assert.equal(reader.state.run.progress.verified, 0);
  assert.equal(reader.state.run.progress.percent, 0);
  assert.equal(reader.state.events.some(e => e.type === 'task.verified' || e.type === 'evidence.recorded'), false);

  // docs-1 became parked without [done] -> resting presence ONLY, NOT reported
  const docsTask = reader.state.run.tasks.find(x => x.title === 'docs-1');
  const docsActor = reader.state.run.actors.find(x => x.name === 'docs-1');
  assert.equal(docsTask.status, 'working');
  assert.equal(docsActor.presence, 'idle');
  assert.equal(docsActor.activity, 'resting');
});

test('CP3.2: mesmo nome em thread nova gera task.retried sem prova herdada; preencher taskId vazio não gera retry', () => {
  const adapter = createT3Adapter({ projectId: 'p1', runId: 'r1' });
  const reader = createReader();

  const s1 = JSON.stringify({
    title: 'Teste Retry',
    finished: false,
    members: {
      coordinator: { role: 'Coordinator', status: 'working' },
      dev: { role: 'code', status: 'working', taskId: '' },
    },
    threads: [],
  });

  const r1 = adapter.ingest({ stateText: s1, boardText: '', now: '2026-12-20T11:00:00.000Z' });
  assertAllValidAndAccepted(r1.events, reader);
  assert.equal(reader.state.run.tasks[0].attempt, 1);

  // Fill previously empty taskId '' -> 'thr-1': NOT a retry!
  const s2 = JSON.stringify({
    title: 'Teste Retry',
    finished: false,
    members: {
      coordinator: { role: 'Coordinator', status: 'working' },
      dev: { role: 'code', status: 'done', taskId: 'thr-1' },
    },
    threads: [],
  });
  const r2 = adapter.ingest({ stateText: s2, boardText: '', now: '2026-12-20T11:01:00.000Z' });
  assertAllValidAndAccepted(r2.events, reader);
  assert.equal(r2.events.some(e => e.type === 'task.retried'), false);
  assert.equal(reader.state.run.tasks[0].attempt, 1);
  assert.equal(reader.state.run.tasks[0].status, 'reported');

  // Change non-empty taskId 'thr-1' -> 'thr-2': MUST emit task.retried (attempt 2, no inherited proof)
  const s3 = JSON.stringify({
    title: 'Teste Retry',
    finished: false,
    members: {
      coordinator: { role: 'Coordinator', status: 'working' },
      dev: { role: 'code', status: 'working', taskId: 'thr-2' },
    },
    threads: [],
  });
  const r3 = adapter.ingest({ stateText: s3, boardText: '', now: '2026-12-20T11:02:00.000Z' });
  assertAllValidAndAccepted(r3.events, reader);
  assert.equal(r3.events.some(e => e.type === 'task.retried' && e.attempt === 2), true);
  const task = reader.state.run.tasks[0];
  assert.equal(task.attempt, 2);
  assert.equal(task.status, 'working');
  assert.equal(task.attempts.length, 2);
  assert.equal(task.attempts[0].status, 'reported');
  assert.equal(task.attempts[1].evidence.length, 0);
  assert.equal(task.attempts[1].verifiedBy, null);
});

test('CP3.3: update sem post reflete mudança de estado comparando com ingest anterior', () => {
  const adapter = createT3Adapter({ projectId: 'p2', runId: 'r2' });
  const reader = createReader();

  const state1 = {
    title: 'Sem Post',
    finished: false,
    members: {
      coordinator: { role: 'Coordinator', status: 'working' },
      w1: { role: 'code', status: 'working', taskId: 't1' },
    },
    threads: [],
  };
  const r1 = adapter.ingest({ stateText: JSON.stringify(state1), boardText: '', now: '2026-12-20T12:00:00.000Z' });
  assertAllValidAndAccepted(r1.events, reader);

  // Update status waiting -> waiting_on -> done without any post in board.jsonl
  state1.members.w1.status = 'waiting';
  const r2 = adapter.ingest({ stateText: JSON.stringify(state1), boardText: '', now: '2026-12-20T12:01:00.000Z' });
  assertAllValidAndAccepted(r2.events, reader);
  assert.equal(reader.state.run.tasks[0].status, 'blocked');
  assert.equal(reader.state.run.tasks[0].attempts[0].block.reason, 'dependency');
  assert.equal(reader.state.run.tasks[0].attempts[0].block.waitingOn, undefined);

  state1.members.w1.status = 'done';
  const r3 = adapter.ingest({ stateText: JSON.stringify(state1), boardText: '', now: '2026-12-20T12:02:00.000Z' });
  assertAllValidAndAccepted(r3.events, reader);
  assert.equal(reader.state.run.tasks[0].status, 'reported');
});

test('t3-adapter: cota por post [blocked], linha final incompleta, estado desconhecido, timestamps monotônicos, colisões de actorId e title inválido', async () => {
  const adapter = createT3Adapter({ projectId: 'p3', runId: 'r3' });
  const reader = createReader();

  const stateObj = {
    title: 'sk-proj-secret-leak C:\\Users\\bad', // invalid Label -> fallback "T3 Swarm"
    finished: false,
    members: {
      coordinator: { role: 'Coordinator', status: 'working' },
      'João Silva': { role: 'Segurança', status: 'working', model: 'agy-gemini-4' },
      'Joao Silva': { role: 'Pesquisa', status: 'unknown_magic' },
    },
    threads: [],
  };

  // Board has valid post + incomplete trailing line
  const board1 = [
    JSON.stringify({ seq: 1, ts: '2026-12-20T13:05:00.000Z', from: 'João Silva', text: '[blocked] rate limit atingido' }),
    '{"seq":2,"ts":"2026-12-20T13:06:00.000Z","from":"Joao',
  ].join('\n');

  stateObj.members['João Silva'].status = 'waiting_on';

  const res = adapter.ingest({
    stateText: JSON.stringify(stateObj),
    boardText: board1,
    now: '2026-12-20T13:00:00.000Z',
  });
  assert.equal(res.status, 'partial');
  assert.deepEqual(res.unknownStatuses, ['unknown_magic']);
  assertAllValidAndAccepted(res.events, reader);

  assert.equal(reader.state.run.title, 'T3 Swarm');
  const joaoA = reader.state.run.actors.find(a => a.name === 'João Silva');
  const joaoB = reader.state.run.actors.find(a => a.name === 'Joao Silva');
  assert.notEqual(joaoA.actorId, joaoB.actorId);
  assert.equal(joaoA.role, 'security');
  assert.equal(joaoB.role, 'research');
  assert.equal(joaoA.provider, 'antigravity');

  const taskA = reader.state.run.tasks.find(t => t.actorId === joaoA.actorId);
  assert.equal(taskA.status, 'blocked');
  assert.equal(taskA.attempts[0].block.reason, 'quota');

  // Monotonic timestamps even when a later ingest passes an older `now`
  const res2 = adapter.ingest({
    stateText: JSON.stringify({
      ...stateObj,
      members: {
        ...stateObj.members,
        'Joao Silva': { role: 'Pesquisa', status: 'working' },
      },
    }),
    boardText: '',
    now: '2026-12-20T12:00:00.000Z',
  });
  assertAllValidAndAccepted(res2.events, reader);
  for (let i = 1; i < reader.state.events.length; i++) {
    assert.ok(reader.state.events[i].at >= reader.state.events[i - 1].at, 'Timestamp regressed');
  }

  // stableRead retries and signals partial on continuous mutation
  let count = 0;
  const unstable = await stableRead(
    () => `state-${++count}`,
    () => 'board',
    { tries: 3 },
  );
  assert.equal(unstable.partial, true);
  assert.equal(unstable.tries, 3);

  const states = ['old-1', 'old-2', 'steady', 'steady'];
  let idx = 0;
  const stabilized = await stableRead(
    () => states[idx++],
    () => 'board-steady',
    { tries: 3 },
  );
  assert.equal(stabilized.partial, false);
  assert.equal(stabilized.tries, 2);
  assert.equal(stabilized.stateText, 'steady');
});

test('t3-adapter: inferProvider e inferRole cobrem prefixos e palavras-chave pt/en', () => {
  assert.equal(inferProvider('claude-3-7'), 'claude');
  assert.equal(inferProvider('', 'gpt-6.2-sol'), 'codex');
  assert.equal(inferProvider('codex'), 'codex');
  assert.equal(inferProvider('agy-neon'), 'antigravity');
  assert.equal(inferProvider('', 'gemini-4-hydrogen'), 'antigravity');
  assert.equal(inferProvider('grok-4.7'), 'grok');
  assert.equal(inferProvider('desconhecido'), 'unknown');

  assert.equal(inferRole('Revisora', 'agente'), 'review');
  assert.equal(inferRole('Testes unitários', 'agente'), 'test');
  assert.equal(inferRole('Documentação', 'agente'), 'docs');
  assert.equal(inferRole('Correção de bug', 'agente'), 'bugfix');
  assert.equal(inferRole('', 'release-manager'), 'release');
  assert.equal(inferRole('', 'qualquer-coisa'), 'code');
});

test('CP3.3 regressão: cota permanece cota em leituras sem post novo', () => {
  const a = createT3Adapter({ projectId: 'p', runId: 'r' });
  const state = (status) => JSON.stringify({ title: 'X', createdAt: '2026-12-01T10:00:00.000Z', members: { coordinator: { status: 'working' }, w: { role: 'dev', status } }, threads: [] });
  const board = JSON.stringify({ seq: 1, ts: '2026-12-01T10:05:00.000Z', from: 'w', tag: '[blocked]', text: '[blocked] quota esgotada' }) + '\n';
  const first = a.ingest({ stateText: state('waiting_on'), boardText: board, now: '2026-12-01T10:06:00.000Z' });
  assert.equal(first.events.find((e) => e.type === 'task.blocked').data.reason, 'quota');
  assert.deepEqual(a.ingest({ stateText: state('waiting_on'), boardText: board, now: '2026-12-01T10:07:00.000Z' }).events, []);
});

test('CP3.1 regressão: início usa createdAt e entrega usa a hora do post', () => {
  const a = createT3Adapter({ projectId: 'p', runId: 'r' });
  const { events } = a.ingest({
    stateText: JSON.stringify({ title: 'X', createdAt: '2026-12-01T10:00:00.000Z', members: { coordinator: { status: 'working' }, w: { role: 'dev', status: 'parked' } }, threads: [] }),
    boardText: JSON.stringify({ seq: 1, ts: '2026-12-01T10:05:00.000Z', from: 'w', tag: '[done]', text: '[done] ok' }) + '\n',
    now: '2026-12-09T10:00:00.000Z',
  });
  assert.equal(events[0].at, '2026-12-01T10:00:00.000Z');
  assert.equal(events.find((e) => e.type === 'task.reported').at, '2026-12-01T10:05:00.000Z');
});

test('nomes hostis de membros viram IDs válidos e nunca suspendem a leitura', () => {
  const members = { coordinator: { status: 'working' } };
  for (const name of ['task-runner', 'Ação é!', 'CON', '__proto__', 'sk-abcdefghijklmnop', 'C:\\x', ' ', 'a'.repeat(200)]) {
    Object.defineProperty(members, name, { value: { role: name, model: name, taskId: 'x', status: 'working' }, enumerable: true });
  }
  const { events } = createT3Adapter({ projectId: 'p', runId: 'r' }).ingest({ stateText: JSON.stringify({ title: 'C:\\segredo', members, threads: [] }), boardText: '', now: '2026-12-20T10:00:00.000Z' });
  const reader = createReader();
  reader.push(events);
  assert.equal(reader.state.issue, null);
  assert.deepEqual(reader.state.run.rejections, []);
  assert.equal(reader.state.run.tasks.length, 8);
});
