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
