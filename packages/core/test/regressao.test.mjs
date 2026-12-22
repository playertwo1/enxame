import assert from 'node:assert/strict';
import test from 'node:test';
import { createReader, isId, isLabel } from '../src/index.js';

const at = '2026-12-20T10:00:00.000Z';
const base = { v: 1, projectId: 'p', runId: 'r', at, source: 'enxame', actorId: 'coord' };

test('nomes comuns com "sk-" no meio não são segredo', () => {
  for (const name of ['task-1', 'desk-ui', 'risk-log', 'task-runner']) assert.ok(isId(name) && isLabel(name), name);
  for (const secret of ['sk-abcdefghijklmnop1234', 'chave sk-ant-abcdefghijklmnop']) assert.ok(!isLabel(secret));
});

test('entrega reprovada pode falhar e abrir nova tentativa', () => {
  const reader = createReader();
  reader.push([
    { type: 'run.started', data: { projectName: 'A', title: 'B', coordinatorId: 'coord' } },
    { type: 'task.planned', taskId: 't', data: { title: 'T', role: 'code', deps: [], required: true } },
    { type: 'task.started', taskId: 't', attempt: 1 }, { type: 'task.reported', taskId: 't', attempt: 1 },
    { type: 'review.completed', taskId: 't', attempt: 1, data: { verdict: 'FAIL', independent: true } },
    { type: 'task.failed', taskId: 't', attempt: 1 }, { type: 'task.retried', taskId: 't', attempt: 2 },
  ].map((event, index) => ({ ...base, seq: index + 1, ...event })));
  const { run, issue } = reader.state;
  assert.equal(issue, null);
  assert.deepEqual(run.rejections, []);
  assert.deepEqual(run.tasks[0].attempts.map(item => item.status), ['failed', 'planned']);
});

test('CLI: --set dispensa JSON e o erro aponta campo e regra', async () => {
  const { spawnSync } = await import('node:child_process');
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'enxame-set-'));
  const cli = (...args) => JSON.parse(spawnSync(process.execPath, [fileURLToPath(new URL('../../../bin/enxame.mjs', import.meta.url)), ...args],
    { env: { ...process.env, ENXAME_HOME: home }, encoding: 'utf8' }).stdout);
  const id = ['--project', 'p', '--run', 'r', '--actor', 'coord'];
  const task = [...id, '--task', 't', '--attempt', '1'];
  try {
    cli('init', '--project', 'p', '--run', 'r', '--name', 'A', '--title', 'B', '--coordinator', 'coord', '--source', 'codex');
    assert.equal(cli('emit', 'task.planned', ...id, '--task', 't', '--set', 'title=Um = dois', '--set', 'role=code').ok, true);
    assert.deepEqual(cli('emit', 'task.planned', ...id, '--task', 'u', '--set', 'title=x'), { ok: false, code: 'E_INVALID', field: '$.data.role' });
    assert.deepEqual(cli('emit', 'task.reported', ...task), { ok: false, code: 'E_SEMANTIC', reason: 'invalid_transition' });
    cli('emit', 'task.started', ...task);
    cli('emit', 'task.reported', ...task);
    cli('emit', 'evidence.recorded', ...task, '--evidence', 'e', '--set', 'kind=test', '--set', 'result=PASS', '--set', 'label=ok', '--set', 'revision=abcdef1', '--set', 'exitCode=0');
    assert.equal(cli('emit', 'task.verified', ...task, '--evidence', 'e', '--set', 'revision=abcdef1').ok, true);
    assert.equal(cli('inspect', '--project', 'p', '--run', 'r').run.progress.verified, 1);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});
