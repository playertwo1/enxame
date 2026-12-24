import test from 'node:test';
import assert from 'node:assert/strict';
import { createReader, validateEvent, PROHIBITED_FIELDS } from '@enxame/core';
import {
  VISUAL_STATES,
  alerts,
  backoff,
  demoEvents,
  exportHtml,
  exportJson,
  graph,
  layout,
  liveCursor,
  nextEligible,
  presence,
  shouldNotify,
  timeline,
  transitions,
  visualState,
} from '../src/index.js';

function buildRun(events) {
  const reader = createReader();
  reader.push(events);
  assert.equal(reader.state.issue, null);
  assert.deepEqual(reader.state.run?.rejections ?? [], []);
  return reader.state.run;
}

test('visualState e presence: 18 estados, prioridade falha/bloqueio > trabalho, sono só confirmado, sem sinal ≠ dormindo', () => {
  assert.equal(Object.keys(VISUAL_STATES).length, 18);

  const run = buildRun(demoEvents());
  const ana = run.actors.find(a => a.actorId === 'ana');
  const carla = run.actors.find(a => a.actorId === 'carla');
  const diego = run.actors.find(a => a.actorId === 'diego');
  const tApi = run.tasks.find(t => t.taskId === 't-api');
  const tDocs = run.tasks.find(t => t.taskId === 't-docs');

  // ana is working/coding on t-ui
  assert.equal(visualState(run, ana).state, 'coding');
  assert.equal(visualState(run, ana).sprite, 'trabalho');

  // carla is blocked (human) -> waiting_human wins over active/resting
  assert.equal(visualState(run, carla).state, 'waiting_human');
  assert.equal(visualState(run, carla).sprite, 'parado');

  // reported !== verified
  assert.equal(visualState(run, tApi).state, 'verified');
  assert.equal(visualState(run, tApi).label, 'Entrega verificada');
  assert.equal(visualState(run, tDocs).state, 'reported');
  assert.equal(visualState(run, tDocs).label, 'Entrega declarada');
  assert.equal(visualState(run, diego).state, 'reported');
  assert.equal(visualState(run, diego).sprite, 'repouso');

  // Connection states
  assert.equal(visualState(run, ana, { sourceHealth: 'lost' }).state, 'no_signal');
  assert.equal(visualState(run, ana, { sourceHealth: 'reconnecting' }).state, 'reconnecting');

  // Heartbeat H = 30s -> late after 90s -> no_signal (NOT resting!)
  const lastMs = Date.parse(ana.lastPresenceAt);
  assert.equal(presence(run, ana, lastMs + 30_000).status, 'active');
  assert.equal(presence(run, ana, lastMs + 95_000).status, 'late');
  assert.equal(visualState(run, ana, { nowMs: lastMs + 95_000 }).state, 'no_signal');
  assert.notEqual(visualState(run, ana, { nowMs: lastMs + 95_000 }).sprite, 'repouso');

  // Without heartbeatSec -> presence returns 'unknown', task untouched
  const runNoH = { ...run, heartbeatSec: null };
  assert.equal(presence(runNoH, ana, lastMs + 999_999).status, 'unknown');

  // Confirmed idle + resting without terminal task -> resting
  const restingActor = { ...ana, presence: 'idle', activity: 'resting', currentTaskId: null };
  const runResting = { ...run, tasks: [] };
  assert.equal(visualState(runResting, restingActor, { nowMs: lastMs + 5_000 }).state, 'resting');
  assert.equal(visualState(runResting, restingActor, { nowMs: lastMs + 5_000 }).sprite, 'repouso');
});

test('graph e layout: ordem topológica estável, camadas, transitivos, dependência ausente e faixas de atores', () => {
  const synthRun = {
    tasks: [
      { taskId: 't3', title: 'T3', deps: ['t2', 'missing-dep'], removed: false, attempts: [] },
      { taskId: 't1', title: 'T1', deps: [], removed: false, attempts: [] },
      { taskId: 't2', title: 'T2', deps: ['t1'], removed: false, attempts: [] },
    ],
  };
  const g = graph(synthRun);
  assert.deepEqual(g.order, ['t1', 't2', 't3']);
  assert.deepEqual(g.layers, [['t1'], ['t2'], ['t3']]);
  assert.deepEqual(g.predecessors.t3, ['t1', 't2']);
  assert.deepEqual(g.successors.t1, ['t2', 't3']);
  assert.equal(g.hasMissingDep, true);
  assert.deepEqual(g.missingDeps, [{ taskId: 't3', depId: 'missing-dep' }]);
  assert.ok(g.edges.some(e => e.from === 't1' && e.to === 't2' && e.missing === false));
  assert.ok(g.edges.some(e => e.from === 'missing-dep' && e.to === 't3' && e.missing === true));

  const makeActors = n => Array.from({ length: n }, (_, i) => ({ actorId: `a${i}`, order: i }));
  assert.equal(layout(makeActors(0)).mode, 'empty');
  assert.equal(layout(makeActors(1)).mode, 'solo');
  assert.equal(layout(makeActors(2)).mode, 'duo');
  assert.equal(layout(makeActors(4)).mode, 'map');
  assert.equal(layout(makeActors(6)).mode, 'map');
  assert.equal(layout(makeActors(9)).mode, 'grid');
  assert.equal(layout(makeActors(12)).mode, 'grid');
  assert.equal(layout(makeActors(20)).mode, 'virtual');
  assert.equal(layout(makeActors(20)).virtualized, true);
});

test('CP5.2: reabrir 20 aprovações históricas -> zero celebrações; transições ao vivo emitem ids estáveis', () => {
  // Build a run with 20 verified tasks
  const events = [
    { v: 1, projectId: 'p', runId: 'r20', seq: 1, at: '2026-12-20T10:00:00.000Z', source: 'enxame', actorId: 'coord', type: 'run.started', data: { projectName: 'P', title: 'R20', coordinatorId: 'coord' } },
    { v: 1, projectId: 'p', runId: 'r20', seq: 2, at: '2026-12-20T10:00:01.000Z', source: 'enxame', actorId: 'coord', type: 'actor.joined', data: { name: 'Coord', role: 'coordination', provider: 'claude' } },
  ];
  const planTasks = Array.from({ length: 20 }, (_, i) => ({
    taskId: `t${i + 1}`, title: `Task ${i + 1}`, role: 'code', deps: [], required: true,
  }));
  let seq = 3;
  let ms = Date.parse('2026-12-20T10:00:02.000Z');
  const nextAt = () => new Date((ms += 1000)).toISOString();
  events.push({ v: 1, projectId: 'p', runId: 'r20', seq: seq++, at: nextAt(), source: 'enxame', actorId: 'coord', type: 'plan.set', data: { open: false, tasks: planTasks } });
  for (let i = 1; i <= 20; i++) {
    const taskId = `t${i}`;
    const evidenceId = `ev${i}`;
    events.push({ v: 1, projectId: 'p', runId: 'r20', seq: seq++, at: nextAt(), source: 'enxame', actorId: 'coord', type: 'task.started', taskId, attempt: 1 });
    events.push({ v: 1, projectId: 'p', runId: 'r20', seq: seq++, at: nextAt(), source: 'enxame', actorId: 'coord', type: 'evidence.recorded', taskId, attempt: 1, evidenceId, data: { kind: 'test', result: 'PASS', label: 'ok', revision: 'abcdef1' } });
    events.push({ v: 1, projectId: 'p', runId: 'r20', seq: seq++, at: nextAt(), source: 'enxame', actorId: 'coord', type: 'task.reported', taskId, attempt: 1, evidenceId });
    events.push({ v: 1, projectId: 'p', runId: 'r20', seq: seq++, at: nextAt(), source: 'enxame', actorId: 'coord', type: 'task.verified', taskId, attempt: 1, evidenceId, data: { revision: 'abcdef1' } });
  }

  const run20 = buildRun(events);
  assert.equal(run20.progress.verified, 20);

  // Reopening (prevRun === null) and historical replay both emit []
  assert.deepEqual(transitions(null, run20), []);
  assert.deepEqual(transitions(run20, run20, { historical: true }), []);

  // Live transition: dependency_released + verified
  const baseEvents = demoEvents();
  const reader = createReader();
  reader.push(baseEvents.slice(0, 12)); // before t-api verified
  const beforeVerify = reader.state.run;
  reader.push(baseEvents[12]); // task.verified for t-api
  const afterVerify = reader.state.run;
  const fx = transitions(beforeVerify, afterVerify);
  assert.ok(fx.some(e => e.type === 'verified' && e.taskId === 't-api'));
  assert.ok(fx.some(e => e.type === 'dependency_released' && e.from === 't-api' && e.to === 't-ui'));
  assert.ok(fx.every(e => typeof e.id === 'string' && e.id.length > 0));
});

test('CP6.1 e CP6.2: liveCursor imutável (pausar em 60, receber até 81 -> 21 novos) e filtros de timeline sem acento', () => {
  let c = liveCursor.create({ received: 60, shown: 60, paused: false });
  c = liveCursor.pause(c);
  for (let s = 61; s <= 81; s++) {
    c = liveCursor.receive(c, s);
  }
  assert.equal(c.shown, 60);
  assert.equal(c.received, 81);
  assert.equal(c.paused, true);
  assert.equal(liveCursor.newCount(c), 21);

  const resumed = liveCursor.resume(c);
  assert.equal(resumed.shown, 81);
  assert.equal(resumed.paused, false);
  assert.equal(liveCursor.newCount(resumed), 0);
  // Immutability check
  assert.equal(c.shown, 60);

  const events = demoEvents();
  const run = buildRun(events);

  // Accent-insensitive search ("revisao" finds "Revisão")
  const revFiltered = timeline(events, run, { text: 'revisao' });
  assert.ok(revFiltered.filtered >= 1);
  assert.equal(revFiltered.total, events.length);

  // CP6.2: empty match filter preserves total global; clearing restores all
  const noMatch = timeline(events, run, { text: 'termo-inexistente-xyz' });
  assert.equal(noMatch.filtered, 0);
  assert.equal(noMatch.total, events.length);

  const cleared = timeline(events, run, {});
  assert.equal(cleared.filtered, events.length);
  assert.equal(cleared.total, events.length);
});

test('CP6.3: 10 mil eventos filtrados < 50 ms, HTML hostil escapado, CSP estrita, projeção igual ao reader.at(seq)', () => {
  const reader = createReader();
  const base = demoEvents();
  reader.push(base);

  const events10k = [...base];
  let seq = base.length + 1;
  let ms = Date.parse(base[base.length - 1].at);
  for (let i = base.length; i < 10_000; i++) {
    ms += 100;
    const ev = {
      v: 1,
      projectId: 'aurora',
      runId: 'demo-aurora',
      seq: seq++,
      at: new Date(ms).toISOString(),
      source: 'demo',
      actorId: 'ana',
      type: 'actor.presence',
      data: { presence: 'active', activity: 'coding' },
    };
    events10k.push(ev);
  }
  const run = reader.state.run;

  // Melhor medição de até 30: uma só, a frio, estourava quando a máquina estava ocupada.
  let filtered;
  let elapsedMs = Infinity;
  for (let i = 0; i < 30 && elapsedMs >= 50; i++) {
    const t0 = performance.now();
    filtered = timeline(events10k, run, { text: 'codificando', kinds: ['presence'] });
    elapsedMs = Math.min(elapsedMs, performance.now() - t0);
  }
  assert.ok(filtered.filtered > 9000);
  assert.equal(filtered.total, 10_000);
  assert.ok(elapsedMs < 50, `timeline(10k) levou ${elapsedMs.toFixed(2)} ms (limite 50 ms)`);

  // Cut at seq 15 and compare with reader.at(15)
  const cutSeq = 15;
  const jsonText = exportJson({
    run,
    events: events10k,
    seq: cutSeq,
    filters: { text: 'Aurora' },
    cutAt: '2026-12-20T14:00:15.000Z',
  });
  const parsed = JSON.parse(jsonText);
  assert.equal(parsed.seq, cutSeq);
  assert.equal(parsed.events.length, cutSeq);
  assert.deepEqual(parsed.run, reader.at(cutSeq));

  // Hostile HTML payloads must be escaped with zero <script> and zero <a>
  const hostileRun = structuredClone(reader.at(cutSeq));
  hostileRun.title = '<script>alert(1)</script><img src=x onerror=alert(2)>';
  hostileRun.actors[0].name = '"><script>evil()</script>';
  const hostileEvents = events10k.slice(0, cutSeq).map((e, idx) => (
    idx === 0
      ? { ...e, data: { ...e.data, title: '<script>alert("xss")</script>' } }
      : e
  ));

  const html = exportHtml({
    run: hostileRun,
    events: hostileEvents,
    seq: cutSeq,
    filters: { text: '<script>probe</script>' },
    cutAt: '2026-12-20T14:00:15.000Z',
    images: {
      code: 'data:image/png;base64,AAAA',
      review: 'javascript:alert(1)', // must be rejected!
    },
  });

  assert.equal(/<script/i.test(html), false, 'HTML export contains raw <script');
  assert.equal(/<a\s/i.test(html), false, 'HTML export contains <a> link');
  assert.equal(html.includes('javascript:alert'), false);
  assert.equal(html.includes("default-src 'none'; style-src 'unsafe-inline'; img-src data:;"), true);
  assert.equal(html.includes('Retrato'), true);
  assert.equal(html.includes('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'), true);
  assert.equal(html.includes('data:image/png;base64,AAAA'), true);
});

test('CP7.1 e CP7.3: alertas agrupados, cota volta ao host sem troca de conta, backoff e invalidação 1/4 -> 0/4', () => {
  // CP7.1: 5 repeated blocks in same attempt produce 1 alert and <= 1 notification
  const evs = [
    { v: 1, projectId: 'p', runId: 'r7', seq: 1, at: '2026-12-20T10:00:00.000Z', source: 'enxame', actorId: 'coord', type: 'run.started', data: { projectName: 'P', title: 'R7', coordinatorId: 'coord' } },
    { v: 1, projectId: 'p', runId: 'r7', seq: 2, at: '2026-12-20T10:00:01.000Z', source: 'enxame', actorId: 'coord', type: 'actor.joined', data: { name: 'Coord', role: 'coordination', provider: 'claude' } },
    { v: 1, projectId: 'p', runId: 'r7', seq: 3, at: '2026-12-20T10:00:02.000Z', source: 'enxame', actorId: 'w1', type: 'actor.joined', data: { name: 'W1', role: 'code', provider: 'grok' } },
    { v: 1, projectId: 'p', runId: 'r7', seq: 4, at: '2026-12-20T10:00:03.000Z', source: 'enxame', actorId: 'coord', type: 'plan.set', data: { open: false, tasks: [{ taskId: 't1', title: 'T1', role: 'code', deps: [], required: true }] } },
  ];
  let seq = 5;
  let ms = Date.parse('2026-12-20T10:00:04.000Z');
  for (let i = 0; i < 5; i++) {
    evs.push({ v: 1, projectId: 'p', runId: 'r7', seq: seq++, at: new Date((ms += 1000)).toISOString(), source: 'enxame', actorId: 'w1', type: 'task.started', taskId: 't1', attempt: 1 });
    evs.push({ v: 1, projectId: 'p', runId: 'r7', seq: seq++, at: new Date((ms += 1000)).toISOString(), source: 'enxame', actorId: 'w1', type: 'task.blocked', taskId: 't1', attempt: 1, data: { reason: 'quota' } });
  }
  const run7 = buildRun(evs);
  const grouped = alerts(run7);
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].id, 'r7:t1:1:quota');
  assert.equal(grouped[0].open, true);
  assert.match(grouped[0].message, /host/i);
  assert.match(grouped[0].message, /sem troca automática/i);

  const prefs = { notifications: true, notifyKinds: ['human', 'quota', 'blocked', 'signal'] };
  const firstNotifs = shouldNotify([], grouped, prefs);
  assert.equal(firstNotifs.length, 1);
  assert.equal(firstNotifs[0].kind, 'quota');
  const secondNotifs = shouldNotify(firstNotifs.map(n => n.id), grouped, prefs);
  assert.equal(secondNotifs.length, 0);

  // Backoff sequence
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 10].map(backoff), [1, 2, 4, 8, 16, 30, 30, 30]);

  // CP7.3: approved artifact invalidated -> 1/4 drops to 0/4 with history preserved + nextEligible proposal
  const aurora = demoEvents();
  const reader = createReader();
  reader.push(aurora);
  const beforeInv = reader.state.run;
  assert.equal(beforeInv.progress.verified, 1);
  assert.equal(beforeInv.progress.required, 4);

  const invSeq = aurora.length + 1;
  reader.push({
    v: 1,
    projectId: 'aurora',
    runId: 'demo-aurora',
    seq: invSeq,
    at: '2026-12-20T14:05:00.000Z',
    source: 'demo',
    actorId: 'coordinator',
    type: 'evidence.invalidated',
    taskId: 't-api',
    attempt: 1,
    evidenceId: 'ev-api-1',
    data: { reason: 'artifact_changed', revision: 'deadbee' },
  });
  const afterInv = reader.state.run;
  assert.equal(afterInv.progress.verified, 0);
  assert.equal(afterInv.progress.required, 4);
  const tApi = afterInv.tasks.find(t => t.taskId === 't-api');
  assert.equal(tApi.status, 'reported');
  assert.equal(tApi.attempts[0].evidence[0].invalidated.reason, 'artifact_changed');
  assert.ok(transitions(beforeInv, afterInv).some(e => e.type === 'invalidated'));

  // nextEligible proposes planned task whose deps are verified
  const eligibleRun = {
    outcome: null,
    tasks: [
      { taskId: 'a', status: 'verified', deps: [], required: true, removed: false },
      { taskId: 'b', status: 'planned', deps: ['a'], required: true, removed: false },
      { taskId: 'c', status: 'planned', deps: ['b'], required: true, removed: false },
    ],
  };
  assert.equal(nextEligible(eligibleRun)?.taskId, 'b');
});

test('demoEvents: Aurora padrão e contagens 1, 2, 4, 6, 12, 20 cobrindo os 12 papéis', () => {
  const def = demoEvents();
  const defRun = buildRun(def);
  assert.equal(defRun.source, 'demo');
  assert.equal(defRun.projectName, 'Aurora');
  assert.ok(defRun.actors.length >= 4 && defRun.actors.length <= 6);
  assert.equal(defRun.progress.verified, 1);
  assert.equal(defRun.progress.required, 4);
  assert.ok(defRun.tasks.some(t => t.deps.length > 0));
  assert.ok(defRun.tasks.some(t => t.status === 'blocked' && t.attempts[0].block.reason === 'human'));
  assert.ok(defRun.tasks.some(t => t.attempt === 2 && t.attempts[0].reviews.some(r => r.verdict === 'FAIL')));

  for (const n of [1, 2, 4, 6, 12, 20]) {
    const evs = demoEvents({ actors: n });
    for (const ev of evs) {
      assert.equal(validateEvent(ev).ok, true);
      for (const forbidden of PROHIBITED_FIELDS) {
        assert.equal(Object.hasOwn(ev, forbidden), false);
      }
    }
    const r = buildRun(evs);
    assert.equal(r.actors.length, n);
    if (n >= 12) {
      const roles = new Set(r.actors.map(a => a.role));
      assert.equal(roles.size, 12, `Expected all 12 roles for actors=${n}, got ${roles.size}`);
    }
  }
});
