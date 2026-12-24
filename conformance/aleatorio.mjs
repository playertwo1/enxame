// Gera diários aleatórios com semente fixa e compara o núcleo JS com o binário `conformidade`.
// Uso: node conformance/aleatorio.mjs [--semente N] [--eventos N] [--autoteste] [-- comando args...]
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { createLineDecoder, createReader, validateEvent } from '../packages/core/src/index.js';
const argv = process.argv.slice(2);
const dash = argv.indexOf('--');
const own = dash < 0 ? argv : argv.slice(0, dash); const command = dash < 0 ? [] : argv.slice(dash + 1);
const selfTest = own.includes('--autoteste');
if (!selfTest && !command.length) { console.error('uso: node conformance/aleatorio.mjs [--semente N] [--eventos N] [--autoteste] [-- comando args...]'); process.exit(1); }
function option(name, fallback) {
  const i = own.indexOf(name);
  const value = i < 0 ? fallback : Number(own[i + 1]); if (!Number.isSafeInteger(value) || value < 1) throw new Error(`${name} pede um inteiro positivo`);
  return value;
}
const seed = option('--semente', 1), total = option('--eventos', 100000);
const words = text => text.split(' ');
const TYPES = words('run.started run.finished decision.recorded plan.set actor.joined actor.presence task.planned task.started '
  + 'task.blocked task.reported task.failed task.cancelled task.retried task.verified evidence.recorded evidence.invalidated review.completed');
const REFUSALS = words('run_already_started run_already_finished unauthorized duplicate_actor unknown_actor duplicate_id unknown_dependency '
  + 'unknown_phase cycle unknown_task invalid_attempt invalid_transition invalid_evidence duplicate_evidence review_failed run_not_started');
const ISSUES = words('gap conflict invalid unsupported_version too_large'), RESTRICTED = words('run.finished plan.set task.planned task.verified evidence.invalidated');
const TASKS = words('t1 t2 t3 t4 t5'), PHASES = words('f1 f2 f3'), WORKERS = words('a1 a2 a3'), ACTORS = ['c', ...WORKERS];
const EVID = words('e1 e2 e3 e4'), REVS = words('abcdef1 1234567'), SOURCES = words('enxame t3-swarm codex');
const REASONS = words('simple coupled high_risk no_subagent user_request independent_parts saves_context parallel independent_review');
const ROLES = words('code review test docs'), PROVIDERS = words('claude codex grok other'), KIND = words('test build diff artifact manual');
const PRESENCE = words('active idle offline unknown'), ACTIVITY = words('starting planning working coding testing resting');
const BLOCK = words('dependency human permission quota environment unknown'); const REASON_INV = words('revision_changed artifact_changed artifact_missing check_failed superseded');
const json = value => JSON.parse(JSON.stringify(value)), pick = (r, list) => list[Math.floor(r() * list.length)];
function mulberry32(a) {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// ---- Gerador: um modelo mínimo do estado escolhe ações válidas ~70% das vezes; o resto é aleatório.
const fresh = () => ({ status: 'planned', attempt: 1, ev: new Map() });
// Ações válidas por estado da tarefa; repetição é peso, para os diários chegarem até a verificação.
const NEXT = {
  planned: words('task.started task.started task.started task.cancelled'),
  working: words('evidence.recorded evidence.recorded evidence.recorded task.reported task.reported task.blocked task.failed review.completed'),
  blocked: words('task.started task.retried task.failed'),
  reported: words('task.verified task.verified task.verified task.verified review.completed evidence.invalidated task.retried'),
  verified: words('evidence.invalidated'), failed: words('task.retried'), cancelled: words('task.retried'),
};
function validTypes(m, r) {
  const out = words('decision.recorded actor.presence actor.joined task.planned');
  if (!m.tasks.size || r() < 0.2) out.push('plan.set'); for (const { status } of m.tasks.values()) out.push(...NEXT[status]);
  return out;
}
function planData(r, plaus) {
  const chosen = TASKS.filter(() => r() < 0.6), phases = PHASES.filter(() => r() < 0.5);
  const pool = plaus ? phases : PHASES;
  const tasks = chosen.map((taskId, i) => ({
    taskId, title: 'Tarefa', role: pick(r, ROLES), required: r() < 0.8, deps: (plaus ? chosen.slice(0, i) : TASKS).filter(() => r() < 0.3), ...(r() < 0.4 && pool.length ? { phaseId: pick(r, pool) } : {}),
  }));
  const tree = phases.map((phaseId, i) => ({ phaseId, title: 'Fase', ...(i && r() < 0.5 ? { parentId: plaus ? phases[0] : pick(r, PHASES) } : {}) }));
  return { open: r() < 0.3, tasks, phases: tree };
}
function body(type, m, r, plaus) {
  const one = list => pick(r, list);
  const maybe = (p, value) => (r() < p ? value : {});
  const live = (...states) => {
    const found = [...m.tasks].filter(([, t]) => states.includes(t.status)).map(([id]) => id); return plaus && found.length ? one(found) : one(TASKS);
  };
  const attempt = id => m.tasks.get(id)?.attempt ?? 1;
  const who = RESTRICTED.includes(type) ? (plaus ? 'c' : one(ACTORS)) : plaus && r() < 0.9 ? one(WORKERS) : one(ACTORS);
  const on = (id, extra) => ({ actorId: who, taskId: id, attempt: attempt(id), ...extra });
  const task = (states, status, extra) => on(live(...states), { status, ...extra });
  const say = data => ({ actorId: who, data });
  switch (type) {
    case 'run.started': return { actorId: 'c', data: { projectName: 'Obra', title: 'Diário', coordinatorId: 'c', ...maybe(0.5, { heartbeatSec: 30, origin: 'lab' }) } };
    case 'run.finished': return say({ outcome: one(['completed', 'failed', 'cancelled']) });
    case 'decision.recorded': return say({ mode: one(['solo', 'delegated']), reason: one(REASONS) });
    case 'plan.set': return say(planData(r, plaus));
    case 'actor.joined': {
      const free = ACTORS.filter(a => !m.joined.has(a));
      return { actorId: plaus && free.length ? one(free) : one(ACTORS), data: { name: 'Agente', role: one(ROLES), provider: one(PROVIDERS), ...maybe(0.5, { modelRequested: 'm1', modelConfirmed: 'm1', threadId: 'th1' }) } };
    }
    case 'actor.presence': return { actorId: plaus && m.joined.size ? one([...m.joined]) : one(ACTORS), data: { presence: one(PRESENCE), ...maybe(0.5, { activity: one(ACTIVITY) }) } };
    case 'task.planned': {
      const free = TASKS.filter(id => !m.tasks.has(id));
      const known = plaus ? [...m.tasks.keys()] : TASKS;
      const phases = plaus ? m.phases : PHASES;
      const data = { title: 'Tarefa', role: one(ROLES), deps: r() < 0.3 && known.length ? [one(known)] : [], required: r() < 0.7, ...(phases.length && r() < 0.4 ? { phaseId: one(phases) } : {}), ...maybe(0.3, { checkpoint: r() < 0.5 }) };
      return { actorId: who, taskId: plaus && free.length ? one(free) : one(TASKS), ...maybe(0.7, { status: 'planned' }), data };
    }
    case 'task.started': return task(['planned', 'blocked'], 'working', maybe(0.5, { data: { activity: one(ACTIVITY) } }));
    case 'task.blocked': return task(['working'], 'blocked', { data: { reason: one(BLOCK), ...maybe(0.5, { waitingOn: one(TASKS) }) } });
    case 'task.reported': return task(['working'], 'reported', maybe(0.4, { evidenceId: one(EVID) }));
    case 'task.failed': return task(['working', 'blocked', 'reported'], 'failed', maybe(0.3, { evidenceId: one(EVID) }));
    case 'task.cancelled': return task(['planned', 'working', 'blocked', 'reported'], 'cancelled');
    case 'task.retried': { const id = live('blocked', 'reported', 'failed', 'cancelled'); return { ...on(id, maybe(0.8, { status: 'planned' })), attempt: attempt(id) + 1 }; }
    case 'task.verified': {
      const id = live('reported');
      const proof = [...(m.tasks.get(id)?.ev ?? [])].find(([, e]) => e.result === 'PASS');
      const [evidenceId, e] = plaus && proof ? proof : [one(EVID), { revision: one(REVS) }];
      return on(id, { status: 'verified', evidenceId, data: { revision: e.revision } });
    }
    case 'evidence.recorded': return on(live('working', 'working', 'reported', 'planned'), { evidenceId: one(EVID), data: {
      kind: one(KIND), result: r() < 0.8 ? 'PASS' : one(['FAIL', 'NOT_RUN']), label: 'Teste ' + one(['a', 'b']), revision: one(REVS), ...maybe(0.4, { exitCode: 0, artifact: 'out/log.txt', artifactSha256: 'a'.repeat(64) }) } });
    case 'evidence.invalidated': return on(live('reported', 'verified'), { evidenceId: one(EVID), data: { reason: one(REASON_INV), ...maybe(0.5, { revision: one(REVS) }) } });
    case 'review.completed': return on(live('reported', 'working'), { data: { verdict: r() < 0.7 ? 'PASS' : one(['FAIL', 'NOT_RUN']), independent: r() < 0.5, ...maybe(0.5, { revision: one(REVS) }) } });
    default: throw new Error('tipo sem gerador: ' + type);
  }
}
function commit(m, ev) {
  const t = m.tasks.get(ev.taskId);
  if (ev.type === 'actor.joined') m.joined.add(ev.actorId);
  else if (ev.type === 'plan.set') {
    m.tasks = new Map(ev.data.tasks.map(p => [p.taskId, m.tasks.get(p.taskId) ?? fresh()]));
    m.phases = ev.data.phases.map(p => p.phaseId);
  } else if (ev.type === 'task.planned') m.tasks.set(ev.taskId, t ?? fresh());
  else if (ev.type === 'task.retried') { if (t) Object.assign(t, fresh(), { attempt: ev.attempt }); }
  else if (ev.type === 'evidence.recorded') t?.ev.set(ev.evidenceId, { result: ev.data.result, revision: ev.data.revision });
  else if (ev.type === 'evidence.invalidated') t?.ev.delete(ev.evidenceId);
  else if (t && ev.status) t.status = ev.status;
}
function build(r, n) {
  const m = { tasks: new Map(), joined: new Set(), phases: [] };
  const projectId = pick(r, ['p1', 'obra-2']), runId = pick(r, ['r1', 'r2']), source = pick(r, SOURCES);
  return Array.from({ length: n }, (_, i) => {
    const seq = i + 1, plaus = r() < 0.7;
    const type = seq === 1 ? (r() < 0.97 ? 'run.started' : pick(r, TYPES)) : plaus ? pick(r, validTypes(m, r)) : pick(r, TYPES);
    const at = new Date(Date.UTC(2026, 11, 20, 10) + seq * 1000).toISOString();
    const ev = { v: 1, projectId, runId, source, seq, at, type, ...body(type, m, r, plaus) };
    if (plaus) commit(m, ev);
    return ev;
  });
}
// ---- Mutações de formato, sobre bytes (cada linha é um Buffer sem LF).
const joinLines = lines => Buffer.concat(lines.flatMap(l => [l, Buffer.from('\n')]));
const at = (r, lines) => Math.floor(r() * lines.length);
const edit = (lines, k, f) => joinLines(lines.map((l, i) => (i === k ? f(l) : l)));
const insert = (lines, k, line) => joinLines([...lines.slice(0, k), line, ...lines.slice(k)]);
const onText = (l, f) => Buffer.from(f(l.toString('utf8')), 'utf8');
const onLine = f => (L, r) => edit(L, at(r, L), l => onText(l, t => f(t, r)));
const titleAs = literal => L => edit(L, 0, l => onText(l, t => t.replace(/"title":"[^"]*"/, '"title":' + literal)));
const replace = (from, to) => onLine(t => t.replace(from, to));
function shuffle(list, r) { for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; } return list; }
const MUT = {
  'ordem-chaves': onLine((t, r) => JSON.stringify(Object.fromEntries(shuffle(Object.entries(JSON.parse(t)), r)))),
  espacos: L => joinLines(L.map(l => onText(l, t => t.replace(/":/g, '": ').replace(/,"/g, ', "')))),
  crlf: L => joinLines(L.map(l => onText(l, t => t + '\r'))),
  'um-ponto-zero': replace(/"seq":(\d+)/, '"seq":$1.0'), 'chave-repetida': replace('{', '{"v":1,'),
  'chave-extra': replace('{', '{"extra":1,'), 'chave-removida': onLine(t => { const o = JSON.parse(t); delete o.at; return JSON.stringify(o); }),
  'tipo-trocado': replace(/"seq":(\d+)/, '"seq":"$1"'),
  emoji: titleAs('"🐝 Obra"'), acento: titleAs('"Missão ação"'), segredo: titleAs('"sk-abcdefghijklmnop"'), caminho: titleAs('"C:\\\\trabalho"'), 'espacos-unicode': titleAs('"a\u00a0b\u2003c"'), controle: titleAs('"a\\u0001b"'), surrogate: titleAs('"\\ud800"'),
  'utf8-invalido': (L, r) => edit(L, at(r, L), l => Buffer.concat([l.subarray(0, 3), Buffer.from([0xff]), l.subarray(3)])),
  'linha-vazia': (L, r) => insert(L, at(r, L), Buffer.alloc(0)),
  'parcial-fim': L => { const full = joinLines(L); return full.subarray(0, full.length - 1 - (L.at(-1).length >> 1)); },
  'linha-grande': (L, r) => insert(L, at(r, L), Buffer.alloc(16400, 0x20)),
  'seq-igual': (L, r) => { const k = at(r, L); return insert(L, k + 1, L[k]); },
  'seq-diferente': (L, r) => { const k = at(r, L); return insert(L, k + 1, onText(L[k], t => t.replace(/"at":"2026/, '"at":"2027'))); },
  lacuna: (L, r) => { const k = 1 + Math.floor(r() * (L.length - 2)); return joinLines(L.filter((_, i) => L.length < 3 || i !== k)); },
  'fora-de-ordem': (L, r) => {
    const k = 1 + Math.floor(r() * (L.length - 2)), next = [...L]; if (L.length >= 3) [next[k], next[k + 1]] = [next[k + 1], next[k]]; return joinLines(next);
  },
  'versao-futura': replace('"v":1', '"v":2'),
  'versao-malformada': onLine(t => t.replace('"v":1', '"v":2').replace('{', '{"extra":1,')),
  'seq-invalido': replace(/"seq":(\d+)/, '"seq":9007199254740992'),
  'json-invalido': (L, r) => insert(L, at(r, L), Buffer.from('{"v":1,')),
};
const KINDS = Object.keys(MUT);
// 5% dos diários (um a cada 20) recebem mutação, em rodízio, para cobrir todas.
function generate() {
  const r = mulberry32(seed), diaries = [];
  for (let left = total, mutated = 0; left > 0;) {
    const n = Math.min(left, 1 + Math.floor(r() * 200));
    left -= n;
    const lines = build(r, n).map(ev => Buffer.from(JSON.stringify(ev)));
    const mutation = diaries.length % 20 === 19 ? KINDS[mutated++ % KINDS.length] : null; diaries.push({ bytes: mutation ? MUT[mutation](lines, r) : joinLines(lines), n });
  }
  return diaries;
}
// ---- Lado JS e comparação
function jsResult(bytes) {
  const decoder = createLineDecoder(), reader = createReader();
  for (const value of decoder.push(bytes)) reader.push([value]);
  const { run, cursor, events, duplicates, pendingSeqs, issue } = reader.state;
  return json({ run, cursor, events, duplicates, pendingSeqs, issue, tail: decoder.tail, meio: reader.at(Math.floor(cursor / 2)) });
}
function versionMalformed(bytes, n) {
  let o;
  try { o = JSON.parse(bytes.toString('utf8').split('\n')[n - 1]); } catch { return false; }
  return typeof o?.v === 'number' && o.v !== 1 && !validateEvent({ ...o, v: 1 }).ok;
}
function firstDiff(a, b, path = '$') {
  if (isDeepStrictEqual(a, b)) return null;
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) { const found = firstDiff(a[key], b[key], path + '.' + key); if (found) return found; }
  }
  return { path, a, b };
}
// Aceitas: line null × número (mesmo cursor) e invalid × unsupported_version em linha de versão futura malformada.
function diff(js, rs, bytes) {
  const a = structuredClone(js), b = structuredClone(rs);
  const x = a.issue, y = b.issue;
  if (x && y) {
    const n = x.line ?? y.line;
    if ([x.code, y.code].sort().join() === 'invalid,unsupported_version' && n && versionMalformed(bytes, n)) {
      x.code = y.code = 'versão'; delete x.foundVersion; delete y.foundVersion;
    }
    const nullAndNumber = (p, q) => p === null && typeof q === 'number';
    if (a.cursor === b.cursor && (nullAndNumber(x.line, y.line) || nullAndNumber(y.line, x.line))) x.line = y.line = null;
  }
  return firstDiff(a, b);
}
// ---- Binário: um processo, um diário em hexadecimal por linha, em blocos, com backpressure.
function runBinary(diaries) {
  return new Promise((resolve, reject) => {
    const child = spawn(command[0], [...command.slice(1), 'conformidade'], { windowsHide: true });
    const closed = new Promise(done => child.on('close', done)); const watchdog = setTimeout(() => child.kill(), 120000);
    let out = '', err = '', broken = false, over = false;
    closed.then(() => { over = true; });
    child.stdout.setEncoding('utf8').on('data', chunk => { out += chunk; });
    child.stderr.on('data', chunk => { err += chunk; }); child.stdin.on('error', () => { broken = true; });
    child.on('error', reject);
    child.on('close', code => {
      clearTimeout(watchdog);
      const lines = out.split('\n').filter(Boolean);
      if (broken || code !== 0) return reject(new Error(`binário terminou antes do fim ou falhou (código ${code}) ${err.trim()}`));
      if (lines.length !== diaries.length) return reject(new Error(`o binário respondeu ${lines.length} linhas para ${diaries.length} diários`));
      try { resolve(lines.map(line => JSON.parse(line))); } catch (e) { reject(new Error('resposta não é JSON: ' + e.message)); }
    });
    (async () => {
      for (let i = 0; i < diaries.length && !over; i += 50) {
        const block = diaries.slice(i, i + 50).map(d => d.toString('hex') + '\n').join('');
        if (!child.stdin.write(block)) await Promise.race([once(child.stdin, 'drain'), closed]);
      }
      child.stdin.end();
    })().catch(() => {});
  });
}
// Reduz removendo blocos de linhas, um processo por rodada; tenta também renumerar os seq, para a lacuna não esconder a divergência.
async function report(bytes, index) {
  const pack = lines => Buffer.from([...lines, tail].join('\n'), 'latin1');
  const compare = async list => { const rs = await runBinary(list); return list.map((d, i) => diff(jsResult(d), rs[i], d)); };
  let cur = bytes.toString('latin1').split('\n');
  const tail = cur.pop();
  for (let size = cur.length >> 1; size >= 1;) {
    const renumber = (line, after) => (after ? line.replace(/"seq":(\d+),/, (_, n) => `"seq":${n - size},`) : line);
    const candidates = [];
    for (let i = 0; i < cur.length; i += size) candidates.push(cur.toSpliced(i, size), cur.toSpliced(i, size).map((l, j) => renumber(l, j >= i)));
    const usable = candidates.filter(lines => pack(lines).length);
    const hit = (await compare(usable.map(pack))).findIndex(Boolean);
    if (hit >= 0) cur = usable[hit]; else size >>= 1;
  }
  const path = join(tmpdir(), `aleatorio-${seed}-${index}.jsonl`);
  writeFileSync(path, pack(cur));
  const [found] = await compare([pack(cur)]);
  console.log(`DIVERGÊNCIA no diário ${index}: ${path}`);
  console.log(`  primeiro campo: ${found?.path}\n  JS:   ${JSON.stringify(found?.a)?.slice(0, 400)}\n  Rust: ${JSON.stringify(found?.b)?.slice(0, 400)}`);
}
function coverage(results) {
  const zero = keys => Object.fromEntries(keys.map(k => [k, 0]));
  const stats = { tipo: zero(TYPES), recusa: zero(REFUSALS), issue: zero(ISSUES) };
  for (const res of results) {
    const rejected = new Set(); for (const { seq, code } of res.run?.rejections ?? []) { rejected.add(seq); stats.recusa[code]++; }
    // Sem run.started o redutor não expõe a recusa; conta pela primeira linha.
    if (res.events.length && res.events[0].type !== 'run.started') stats.recusa.run_not_started++;
    if (res.run) for (const ev of res.events) if (!rejected.has(ev.seq)) stats.tipo[ev.type]++;
    if (res.issue) stats.issue[res.issue.code]++;
  }
  return stats;
}
function selfCheck(diaries, js) {
  const digest = list => createHash('sha256').update(Buffer.concat(list.map(d => d.bytes))).digest('hex');
  const again = generate(), hash = digest(diaries), problems = [];
  if (digest(again) !== hash) problems.push('a mesma semente gerou bytes diferentes');
  const twin = again.map(d => jsResult(d.bytes));
  const clean = js.filter((res, i) => diff(res, twin[i], diaries[i].bytes)).length;
  if (clean) problems.push(`${clean} divergências JS×JS`);
  const copy = json(twin); copy[0].duplicates += 1; const flagged = diff(js[0], copy[0], diaries[0].bytes);
  if (!flagged) problems.push('alteração de campo não foi acusada');
  console.log(`sha256 ${hash}\ndivergências JS×JS: ${clean} · campo alterado acusado: ${flagged?.path ?? 'não'}`);
  return problems;
}
async function main() {
  const diaries = generate(); const js = diaries.map(d => jsResult(d.bytes)); const stats = coverage(js);
  let problems, binary = 'NOT_RUN (autoteste compara JS com JS)';
  if (selfTest) problems = selfCheck(diaries, js);
  else {
    const rs = await runBinary(diaries.map(d => d.bytes));
    const bad = diaries.flatMap((d, i) => (diff(js[i], rs[i], d.bytes) ? [i] : []));
    for (const i of bad.slice(0, 5)) await report(diaries[i].bytes, i); binary = `rodado · divergências ${bad.length}`; problems = bad.length ? [`${bad.length} diários divergentes`] : [];
  }
  console.log(`semente ${seed} · diários ${diaries.length} · eventos ${diaries.reduce((sum, d) => sum + d.n, 0)}`);
  console.log('aceitos por tipo: ' + JSON.stringify(stats.tipo)); console.log('recusas por código: ' + JSON.stringify(stats.recusa)); console.log('issues por código: ' + JSON.stringify(stats.issue)); console.log('binário: ' + binary);
  const gaps = Object.entries(stats).flatMap(([group, counts]) => Object.keys(counts).filter(k => !counts[k]).map(k => `${group} ${k}`));
  if (gaps.length) problems.push('sem cobertura: ' + gaps.join(', '));
  if (problems.length) throw new Error(problems.join('; '));
  console.log('OK');
}
main().catch(e => { console.error('FALHA: ' + e.message); process.exitCode = 1; });
