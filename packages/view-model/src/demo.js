/**
 * Deterministic in-memory demo journal generator ("Aurora", source 'demo').
 * Pure functions, zero Node built-ins, browser-compatible.
 */

const ALL_ROLES = [
  'coordination',
  'code',
  'review',
  'test',
  'design',
  'build',
  'handoff',
  'research',
  'docs',
  'security',
  'bugfix',
  'release',
];

const PROVIDERS = ['claude', 'codex', 'antigravity', 'grok'];

/**
 * Generate a contiguous v1 demo event stream for the "Aurora" project.
 * Default (no `actors` option): 5 actors, dependencies, human block, failed review, retry, and 1/4 verified.
 * With `{ actors: n }`: generates exact `n` actors covering all 12 roles when `n >= 12`.
 *
 * @param {{ actors?: number }} [options]
 * @returns {Array<Record<string, any>>}
 */
export function demoEvents(options = {}) {
  const hasActorCount = typeof options?.actors === 'number' && Number.isFinite(options.actors);
  const actorCount = hasActorCount ? Math.max(1, Math.trunc(options.actors)) : 5;

  const projectId = 'aurora';
  const runId = hasActorCount ? `demo-aurora-${actorCount}` : 'demo-aurora';
  const projectName = 'Aurora';
  const title = 'Painel Aurora';
  const coordinatorId = 'coordinator';

  let seq = 1;
  let tsMs = Date.parse('2026-12-20T14:00:00.000Z');
  const events = [];

  /**
   * @param {string} actorId
   * @param {string} type
   * @param {Record<string, any>} [extra]
   */
  function push(actorId, type, extra = {}) {
    tsMs += 1000;
    events.push({
      v: 1,
      projectId,
      runId,
      seq: seq++,
      at: new Date(tsMs).toISOString(),
      source: 'demo',
      actorId,
      type,
      ...extra,
    });
  }

  push(coordinatorId, 'run.started', {
    data: {
      projectName,
      title,
      coordinatorId,
      heartbeatSec: 30,
    },
  });

  if (actorCount === 1) {
    push(coordinatorId, 'decision.recorded', {
      data: { mode: 'solo', reason: 'simple' },
    });
    push(coordinatorId, 'actor.joined', {
      data: { name: 'Maestrina', role: 'coordination', provider: 'claude', modelRequested: 'claude-sonnet' },
    });
    push(coordinatorId, 'plan.set', {
      data: {
        open: false,
        phases: [{ phaseId: 'p-solo', title: 'Entrega única' }],
        tasks: [
          { taskId: 't-solo', title: 'Configurar núcleo Aurora', role: 'coordination', deps: [], required: true, phaseId: 'p-solo' },
        ],
      },
    });
    push(coordinatorId, 'task.started', {
      taskId: 't-solo',
      attempt: 1,
      data: { activity: 'planning' },
    });
    push(coordinatorId, 'actor.presence', {
      data: { presence: 'active', activity: 'planning' },
    });
    return events;
  }

  push(coordinatorId, 'decision.recorded', {
    data: { mode: 'delegated', reason: 'parallel' },
  });

  push(coordinatorId, 'actor.joined', {
    data: { name: 'Maestrina', role: 'coordination', provider: 'claude', modelRequested: 'claude-opus' },
  });

  // Default Aurora cast (5 actors total = coordinator + 4 workers) or scaled cast up to `actorCount`.
  const defaultWorkers = [
    { actorId: 'ana', name: 'Ana', role: 'code', provider: 'codex', modelRequested: 'gpt-6.2-sol' },
    { actorId: 'bruno', name: 'Bruno', role: 'review', provider: 'claude', modelRequested: 'claude-sonnet' },
    { actorId: 'carla', name: 'Carla', role: 'test', provider: 'antigravity', modelRequested: 'gemini-4-hydrogen' },
    { actorId: 'diego', name: 'Diego', role: 'docs', provider: 'grok', modelRequested: 'grok-4.7' },
  ];

  const workers = [];
  for (let i = 1; i < actorCount; i++) {
    if (!hasActorCount && i - 1 < defaultWorkers.length) {
      workers.push(defaultWorkers[i - 1]);
    } else {
      const role = ALL_ROLES[i % ALL_ROLES.length];
      const provider = PROVIDERS[i % PROVIDERS.length];
      workers.push({
        actorId: `worker-${i}`,
        name: `Agente ${i}`,
        role,
        provider,
        modelRequested: `${provider}-demo`,
      });
    }
  }

  for (const w of workers) {
    push(w.actorId, 'actor.joined', {
      data: {
        name: w.name,
        role: w.role,
        provider: w.provider,
        modelRequested: w.modelRequested,
      },
    });
  }

  const phases = [
    { phaseId: 'p-base', title: 'Base Aurora' },
    { phaseId: 'p-validacao', title: 'Validação e Entrega' },
  ];

  // Rich Aurora plan when actorCount >= 4 (covers 1/4 verified, dependencies, human block, failed review + retry).
  if (actorCount >= 4) {
    const codeActor = workers[0].actorId;
    const reviewActor = workers[1].actorId;
    const testActor = workers[2].actorId;
    const docsActor = workers[3]?.actorId ?? workers[0].actorId;

    const tasks = [
      { taskId: 't-api', title: 'Implementar API Aurora', role: 'code', deps: [], required: true, phaseId: 'p-base', checkpoint: true },
      { taskId: 't-ui', title: 'Painel de estado Aurora', role: 'design', deps: ['t-api'], required: true, phaseId: 'p-base' },
      { taskId: 't-tests', title: 'Suíte de verificação', role: 'test', deps: ['t-ui'], required: true, phaseId: 'p-validacao', checkpoint: true },
      { taskId: 't-docs', title: 'Guia operacional', role: 'docs', deps: ['t-api'], required: true, phaseId: 'p-validacao' },
    ];

    for (let i = 4; i < workers.length; i++) {
      tasks.push({
        taskId: `t-extra-${i + 1}`,
        title: `Frente ${workers[i].role} ${i + 1}`,
        role: workers[i].role,
        deps: ['t-api'],
        required: false,
        phaseId: 'p-validacao',
      });
    }

    push(coordinatorId, 'plan.set', {
      data: { open: false, phases, tasks },
    });

    // 1. t-api -> verified (1/4)
    push(codeActor, 'task.started', { taskId: 't-api', attempt: 1, data: { activity: 'coding' } });
    push(codeActor, 'evidence.recorded', {
      taskId: 't-api',
      attempt: 1,
      evidenceId: 'ev-api-1',
      data: { kind: 'test', result: 'PASS', label: 'Testes da API', revision: 'a1b2c3d' },
    });
    push(reviewActor, 'review.completed', {
      taskId: 't-api',
      attempt: 1,
      data: { verdict: 'PASS', independent: true, revision: 'a1b2c3d' },
    });
    push(codeActor, 'task.reported', { taskId: 't-api', attempt: 1, evidenceId: 'ev-api-1' });
    push(coordinatorId, 'task.verified', {
      taskId: 't-api',
      attempt: 1,
      evidenceId: 'ev-api-1',
      data: { revision: 'a1b2c3d' },
    });

    // 2. t-ui -> reported -> failed review -> retried -> working (attempt 2)
    push(codeActor, 'task.started', { taskId: 't-ui', attempt: 1, data: { activity: 'coding' } });
    push(codeActor, 'evidence.recorded', {
      taskId: 't-ui',
      attempt: 1,
      evidenceId: 'ev-ui-1',
      data: { kind: 'build', result: 'PASS', label: 'Build inicial UI', revision: 'b2c3d4e' },
    });
    push(codeActor, 'task.reported', { taskId: 't-ui', attempt: 1, evidenceId: 'ev-ui-1' });
    push(reviewActor, 'review.completed', {
      taskId: 't-ui',
      attempt: 1,
      data: { verdict: 'FAIL', independent: true, revision: 'b2c3d4e' },
    });
    push(coordinatorId, 'task.retried', { taskId: 't-ui', attempt: 2 });
    push(codeActor, 'task.started', { taskId: 't-ui', attempt: 2, data: { activity: 'coding' } });
    push(codeActor, 'actor.presence', { data: { presence: 'active', activity: 'coding' } });

    // 3. t-tests -> blocked by human
    push(testActor, 'task.started', { taskId: 't-tests', attempt: 1, data: { activity: 'testing' } });
    push(testActor, 'task.blocked', { taskId: 't-tests', attempt: 1, data: { reason: 'human' } });
    push(testActor, 'actor.presence', { data: { presence: 'idle' } });

    // 4. t-docs -> reported (unverified)
    push(docsActor, 'task.started', { taskId: 't-docs', attempt: 1, data: { activity: 'working' } });
    push(docsActor, 'task.reported', { taskId: 't-docs', attempt: 1 });
    push(docsActor, 'actor.presence', { data: { presence: 'idle', activity: 'resting' } });

    // Extra workers when actors > 5 (e.g. 6, 12, 20): start their tasks and set presence.
    for (let i = 4; i < workers.length; i++) {
      const w = workers[i];
      push(w.actorId, 'task.started', { taskId: `t-extra-${i + 1}`, attempt: 1, data: { activity: 'working' } });
      push(w.actorId, 'actor.presence', { data: { presence: 'active', activity: 'working' } });
    }
  } else {
    // actorCount === 2 or 3
    const tasks = workers.map((w, idx) => ({
      taskId: `t-${idx + 1}`,
      title: `Tarefa ${w.role}`,
      role: w.role,
      deps: idx > 0 ? ['t-1'] : [],
      required: true,
      phaseId: idx === 0 ? 'p-base' : 'p-validacao',
    }));
    push(coordinatorId, 'plan.set', {
      data: { open: false, phases, tasks },
    });
    for (let idx = 0; idx < workers.length; idx++) {
      push(workers[idx].actorId, 'task.started', {
        taskId: `t-${idx + 1}`,
        attempt: 1,
        data: { activity: 'working' },
      });
      push(workers[idx].actorId, 'actor.presence', {
        data: { presence: 'active', activity: 'working' },
      });
    }
  }

  return events;
}
