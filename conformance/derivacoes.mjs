// Compara as derivações de packages/view-model com `<comando> derivacoes`, em diários aleatórios com semente fixa.
// Uso: node conformance/derivacoes.mjs [--semente N] [--diarios N] -- comando args...
import { spawnSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';
import { createReader } from '../packages/core/src/index.js';
import {
  alerts, demoEvents, graph, nextEligible, presence, reviewStatus, shouldNotify, timeline, visualState,
} from '../packages/view-model/src/index.js';

const argv = process.argv.slice(2);
const dash = argv.indexOf('--');
const command = dash < 0 ? [] : argv.slice(dash + 1);
const option = (name, fallback) => { const i = argv.indexOf(name); return i < 0 || (dash >= 0 && i > dash) ? fallback : Number(argv[i + 1]); };
if (!command.length) { console.error('uso: node conformance/derivacoes.mjs [--semente N] [--diarios N] -- comando args...'); process.exit(1); }
let state = option('--semente', 1) | 0;
const total = option('--diarios', 1500);
const r = () => {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const int = n => Math.floor(r() * n);
const pick = list => list[int(list.length)];
const some = (list, p) => list.filter(() => r() < p);
const maybe = (p, value) => (r() < p ? value : {});
const words = text => text.split(' ');

const ACTORS = ['c', 'a1', 'a2', 'a3'], PHASES = ['f1', 'f2', 'f3'], REVS = ['abcdef1', 'deadbeefcafe'];
const TITLES = ['Revisão ÇÃO', 'İstanbul ß', 'ΑΣ ΟΔΟΣ', '🐝 Obra', 'Ação', 'cafe\u0301', '한글 K', 'x', '"aspas" <b>', 'ǅ ﬁ Å'];
const ROLES = words('coordination code review test design build handoff research docs security bugfix release');
const ACTIVITIES = words('starting planning working researching coding reviewing testing resting');
const KINDS = words('failure evidence intervention block plan lifecycle presence');
const BLOCK = words('dependency human permission quota environment unknown');
const QUERIES = ['revisao', 'ACAO', 'ação', 'i', 'ß', 'ας', 'ΟΔΟΣ', '🐝', 't1', 'tentativa 2', 'zzz', ' \ufeffobra\u00a0', '\u0085', ' ', 'task.', 'café', 'K', 'å', 'fi', '한', '"', '(abcdef1'];

/** Diário plausível: um modelo mínimo mantém a maioria das transições aceitas pelo redutor. */
function journal() {
  const events = [], tasks = new Map();
  let ms = Date.parse(pick(['2026-12-20T10:00:00.000Z', '1999-12-31T23:59:50.000Z', '2000-02-28T23:59:50.000Z', '0000-02-29T00:00:00.000Z', '0099-03-01T00:00:00.000Z', '9999-12-31T00:00:00.000Z']));
  const push = (type, actorId, extra) => {
    ms += pick([0, 1, 999, 1000, 30000, 95000]);
    events.push({ v: 1, projectId: 'p', runId: 'r', source: 'enxame', seq: events.length + 1, at: new Date(ms).toISOString().slice(-24), type, actorId, ...extra });
  };
  push('run.started', 'c', { data: { projectName: 'Obra', title: pick(TITLES), coordinatorId: 'c', ...maybe(0.7, { heartbeatSec: pick([1, 30, 60]) }) } });
  for (const id of some(ACTORS, 0.8)) push('actor.joined', id, { data: { name: pick(TITLES), role: pick(ROLES), provider: 'claude' } });
  const names = Array.from({ length: 1 + int(9) }, (_, i) => 't' + (i + 1));
  const plan = () => {
    const chosen = some(names, 0.8), phases = some(PHASES, 0.6);
    // Ordem do plano embaralhada: a do grafo depende dela.
    const list = chosen.map((taskId, i) => ({
      taskId, title: pick(TITLES), role: pick(ROLES), required: r() < 0.7, deps: some(chosen.slice(0, i), 0.35), ...(phases.length ? maybe(0.6, { phaseId: pick(phases) }) : {}), ...maybe(0.2, { checkpoint: true }),
    })).map(t => [r(), t]).sort((a, b) => a[0] - b[0]).map(pair => pair[1]);
    push('plan.set', 'c', { data: { open: r() < 0.3, tasks: list, ...(phases.length ? { phases: phases.map(phaseId => ({ phaseId, title: pick(TITLES) })) } : {}) } });
    for (const { taskId } of list) if (!tasks.has(taskId)) tasks.set(taskId, { status: 'planned', attempt: 1, proof: null });
  };
  if (r() < 0.95) plan();
  for (let left = int(60); left > 0; left--) {
    const [taskId, t] = pick([...tasks, ['t9', { status: 'planned', attempt: 1 }]]);
    const on = extra => ({ taskId, attempt: t.attempt, ...extra });
    const go = (type, status, extra = {}, who = pick(ACTORS)) => { push(type, who, on({ status, ...extra })); t.status = status; };
    const roll = r();
    if (roll < 0.15) push('actor.presence', pick(ACTORS), { data: { presence: pick(words('active idle idle offline unknown')), ...maybe(0.8, { activity: pick([...ACTIVITIES, 'resting', 'resting']) }) } });
    else if (roll < 0.2) push('decision.recorded', 'c', { data: { mode: pick(['solo', 'delegated']), reason: pick(words('simple coupled high_risk no_subagent user_request independent_parts saves_context parallel independent_review')) } });
    else if (roll < 0.23) plan();
    else if (roll < 0.26) push('task.planned', 'c', { taskId: 'n' + left, data: { title: pick(TITLES), role: pick(ROLES), deps: some([...tasks.keys()], 0.2), required: r() < 0.5 } });
    else if (roll < 0.34) push('review.completed', pick(ACTORS), on({ data: { verdict: pick(['PASS', 'PASS', 'FAIL', 'NOT_RUN']), independent: r() < 0.5 } }));
    else if (roll < 0.36 && t.proof) push('evidence.invalidated', 'c', on({ evidenceId: t.proof.id, data: { reason: pick(words('revision_changed artifact_changed artifact_missing check_failed superseded')) } }));
    else if (t.status === 'planned') go('task.started', 'working', maybe(0.6, { data: { activity: pick(ACTIVITIES) } }));
    else if (t.status === 'working') {
      if (r() < 0.35) go('task.blocked', 'blocked', { data: { reason: pick(BLOCK), ...maybe(0.4, { waitingOn: pick(names) }) } });
      else if (r() < 0.15) go('task.failed', 'failed');
      else if (r() < 0.1) go('task.cancelled', 'cancelled');
      else {
        const proof = { id: 'e' + events.length, revision: pick(REVS) };
        push('evidence.recorded', pick(ACTORS), on({ evidenceId: proof.id, data: { kind: pick(words('test build diff artifact manual')), result: 'PASS', label: pick(TITLES), revision: proof.revision } }));
        t.proof = proof;
        go('task.reported', 'reported', { evidenceId: proof.id });
      }
    } else if (t.status === 'blocked') go('task.started', 'working');
    else if (t.status === 'reported' && r() < 0.7) go('task.verified', 'verified', { evidenceId: t.proof.id, data: { revision: t.proof.revision } }, 'c');
    else if (t.status !== 'verified') { push('task.retried', 'c', { taskId, attempt: t.attempt + 1, status: 'planned' }); Object.assign(t, { status: 'planned', attempt: t.attempt + 1, proof: null }); }
  }
  if (r() < 0.2) push('run.finished', 'c', { data: { outcome: pick(words('completed failed cancelled')) } });
  return events;
}

function request(events) {
  const last = Date.parse(events.at(-1).at), n = events.length;
  const ids = some(words('t1 t2 t3 t4').flatMap(t => [1, 2].flatMap(a => [...BLOCK, 'failed'].map(x => `r:${t}:${a}:${x}`))), 0.2);
  return {
    agora: pick([null, last, last + 2999, last + 3000, last + 3001, last + 90000, last + 90001, last - 5000, last + 1e9]),
    resolvidos: some(ids, 0.4), lidos: some(ids, 0.4), avisados: some(ids, 0.4),
    prefs: { notifications: r() < 0.9, ...maybe(0.5, { notifyKinds: some(words('human quota blocked signal'), 0.6) }) },
    filtros: { ...maybe(0.5, { text: pick(QUERIES) }), ...maybe(0.3, { actorId: pick([...ACTORS, '', 'zz']) }), ...maybe(0.3, { phaseId: pick([...PHASES, '']) }), ...maybe(0.4, { kinds: some(KINDS, 0.4) }) },
    pagina: { ...maybe(0.4, { until: int(n + 3) }), ...maybe(0.4, { before: int(n + 3) }), ...maybe(0.6, { limit: int(20) }) },
  };
}

function expected(events, q) {
  const reader = createReader();
  reader.push(events);
  const { run, events: seen, issue } = reader.state;
  if (issue) throw new Error('gerador produziu diário inválido: ' + JSON.stringify(issue));
  if (!run) return null;
  const now = q.agora ?? Date.parse(run.updatedAt);
  const states = item => ['ok', 'reconnecting', 'lost'].map(sourceHealth => visualState(run, item, { sourceHealth, nowMs: q.agora ?? undefined }));
  const { until = Infinity, before = Infinity, limit = Infinity } = q.pagina;
  const history = timeline(seen.filter(e => e.seq <= until), run, q.filtros);
  const older = history.items.filter(i => i.seq < before);
  const found = alerts(run, { resolvedIds: q.resolvidos, readIds: q.lidos });
  const g = graph(run);
  return {
    presencas: run.actors.map(a => presence(run, a, now)), atores: run.actors.map(states), tarefas: run.tasks.map(states), revisoes: run.tasks.map(reviewStatus),
    grafo: { ...g, nodes: g.nodes.map(({ task, ...node }) => node) },
    proxima: nextEligible(run)?.taskId ?? null, alertas: found, notificar: shouldNotify(q.avisados, found, q.prefs),
    historico: { ...history, items: older.slice(Math.max(0, older.length - limit)) },
  };
}

function firstDiff(a, b, path = '$') {
  if (isDeepStrictEqual(a, b)) return null;
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) { const found = firstDiff(a[key], b[key], path + '.' + key); if (found) return found; }
  }
  return `${path}\n  JS:   ${JSON.stringify(a)}\n  Rust: ${JSON.stringify(b)}`;
}

const cases = [1, 2, 4, 5, 6, 12, 20].map(actors => demoEvents({ actors })).concat([demoEvents()], Array.from({ length: total }, journal))
  .map(events => ({ events, q: request(events) }));
const input = cases.map(({ events, q }) => JSON.stringify({ diario: Buffer.from(events.map(e => JSON.stringify(e) + '\n').join('')).toString('hex'), ...q }) + '\n').join('');
const wanted = cases.map(({ events, q }) => JSON.parse(JSON.stringify(expected(events, q))));

const seenStates = new Set(), count = { alertas: 0, notificar: 0, itens: 0, atrasos: 0, propostas: 0 };
for (const w of wanted.filter(Boolean)) {
  for (const s of [...w.atores, ...w.tarefas].flat()) seenStates.add(s.state);
  count.alertas += w.alertas.length; count.notificar += w.notificar.length; count.itens += w.historico.items.length;
  count.atrasos += w.presencas.filter(p => p.late).length; count.propostas += w.proxima ? 1 : 0;
}
console.log(`diários ${cases.length} · estados visuais ${seenStates.size}/18 · ${JSON.stringify(count)}`);

const child = spawnSync(command[0], [...command.slice(1), 'derivacoes'], { input, maxBuffer: 2 ** 30, timeout: 120000 });
const lines = String(child.stdout ?? '').split('\n').filter(Boolean);
if (child.error || child.status !== 0 || lines.length !== cases.length) {
  console.error(`FALHA: saída ${child.status}, ${lines.length} respostas para ${cases.length} diários ${child.error ?? ''} ${lines.at(-1)?.slice(0, 200) ?? ''}`);
  process.exit(1);
}
let bad = 0;
lines.forEach((text, i) => {
  const found = firstDiff(wanted[i], JSON.parse(text));
  if (found && bad++ < 5) console.log(`DIVERGÊNCIA no diário ${i}: ${found.slice(0, 900)}\n  consulta: ${JSON.stringify(cases[i].q)}`);
});
if (seenStates.size < 18 || Object.values(count).some(n => !n)) { console.error('FALHA: cobertura incompleta'); process.exitCode = 1; }
if (bad) { console.error(`FALHA: ${bad} diários divergentes`); process.exitCode = 1; } else console.log('OK: 0 divergências');
