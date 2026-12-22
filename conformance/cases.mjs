// Casos declarativos. O número entre colchetes é o item de docs/qa/P1R.md.
import { readdirSync, readFileSync } from 'node:fs';

const fixtures = new URL('../contracts/fixtures/', import.meta.url);
const AT = '2026-12-20T10:00:00.000Z';
const JOURNAL = 'p/r/events.jsonl';
const ids = ['--project', 'p', '--run', 'r'];
export const cases = [];

const event = (seq, type, fields = {}) => ({ v: 1, projectId: 'p', runId: 'r', source: 'enxame', seq, at: AT, type, actorId: 'c', ...fields });
const start = event(1, 'run.started', { data: { projectName: 'P', title: 'T', coordinatorId: 'c' } });
const lines = (...items) => items.map(item => (typeof item === 'string' ? item : JSON.stringify(item)) + '\n').join('');
const journal = (...tail) => lines(start, ...tail.map((item, index) => event(index + 2, ...item)));
const titled = title => JSON.stringify(start).replace('"title":"T"', '"title":' + title);
const inspect = expected => ({ args: ['inspect', ...ids], ...expected });
const oneOf = (...values) => value => values.includes(value);
const add = (stage, id, item) => cases.push({ stage, id, ...item });
const read = (id, content, json, extra) =>
  add('leitura', id, { files: { [JOURNAL]: content }, steps: [inspect({ json: { ok: true, ...json }, ...extra })], after: { [JOURNAL]: content } });
const accepted = (id, line, json = {}) => read(id, line + '\n', { cursor: 1, issue: null, ...json });
const refused = (id, line, issue = {}) => read(id, line + '\n', { cursor: 0, run: null, issue: { code: 'invalid', line: 1, ...issue } });

// Fixtures do contrato
for (const folder of ['valid', 'invalid']) {
  for (const file of readdirSync(new URL(folder + '/', fixtures)).filter(name => name.endsWith('.jsonl'))) {
    const name = file.slice(0, -6);
    const content = readFileSync(new URL(folder + '/' + file, fixtures));
    const { projectId, runId } = JSON.parse(content.subarray(0, content.indexOf(10)));
    const json = folder === 'valid'
      ? { issue: null, tail: 0, run: JSON.parse(readFileSync(new URL('valid/' + name + '.expected.json', fixtures), 'utf8')) }
      : name === 'ciclo' ? { issue: null, cursor: 3, run: { rejections: [{ seq: 3, code: 'cycle' }] } }
        : { cursor: 0, run: null, issue: { code: name === 'versao-2' ? 'unsupported_version' : 'invalid', seq: 1, line: 1 } };
    add('leitura', 'fixture ' + folder + '/' + name, {
      files: { [projectId + '/' + runId + '/events.jsonl']: content },
      steps: [{ args: ['inspect', '--project', projectId, '--run', runId], json }],
    });
  }
}

// Sequência
const decision = ['decision.recorded', { data: { mode: 'solo', reason: 'simple' } }];
const tick = seq => event(seq, ...decision);
read('lacuna para o cursor', lines(start, tick(2), tick(4)), { cursor: 2, pendingSeqs: [4], issue: { code: 'gap', seq: 3, line: null } });
read('fora de ordem fecha a lacuna', lines(start, tick(3), tick(2)), { cursor: 3, pendingSeqs: [], issue: null });
read('duplicata canônica não conta', lines(start, tick(2), JSON.stringify(Object.fromEntries(Object.entries(tick(2)).reverse()))), { cursor: 2, duplicates: 1, issue: null });
read('mesmo seq com outro conteúdo é conflito', lines(start, tick(2), event(2, 'decision.recorded', { data: { mode: 'solo', reason: 'coupled' } }), tick(3)),
  { cursor: 2, issue: { code: 'conflict', seq: 2, line: 3 } });
read('[7] duplicata com 1 e 1.0', lines(start, ...['1', '1.0'].map(code => '{"v":1,"projectId":"p","runId":"r","source":"enxame","seq":2,"at":"' + AT
  + '","type":"evidence.recorded","actorId":"c","taskId":"t","attempt":1,"evidenceId":"e","data":{"kind":"test","result":"PASS","label":"L","exitCode":' + code + '}}')),
{ cursor: 2, duplicates: 1, issue: null });
read('linha parcial fica na cauda', Buffer.concat([Buffer.from(lines(start)), Buffer.from('{"title":"🐝').subarray(0, -2)]), { cursor: 1, issue: null, tail: 12 });
read('diário vazio', '', { cursor: 0, run: null, issue: null, tail: 0 });

// Recusas do redutor: o cursor avança e o motivo fica registrado.
const plan = (taskId, data) => ['task.planned', { taskId, data: { title: 'T', role: 'code', deps: [], required: true, ...data } }];
const on = (type, fields) => [type, { taskId: 't', attempt: 1, ...fields }];
const started = on('task.started');
const reported = on('task.reported');
const proof = (result = 'PASS') => on('evidence.recorded', { evidenceId: 'e', data: { kind: 'test', result, label: 'L', revision: 'abcdef1' } });
const verified = on('task.verified', { evidenceId: 'e', data: { revision: 'abcdef1' } });
const joined = ['actor.joined', { data: { name: 'A', role: 'code', provider: 'claude' } }];
const planSet = (tasks, phases) => ['plan.set', { data: { open: false, tasks: tasks.map(([taskId, more]) => ({ taskId, title: 'T', role: 'code', deps: [], required: true, ...more })), ...(phases && { phases }) } }];
for (const [name, code, ...events] of [
  ['início repetido', 'run_already_started', ['run.started', { data: start.data }]],
  ['fim repetido', 'run_already_finished', ['run.finished', { data: { outcome: 'completed' } }], ['run.finished', { data: { outcome: 'failed' } }]],
  ['só o coordenador planeja', 'unauthorized', ['task.planned', { ...plan('t')[1], actorId: 'x' }]],
  ['ator repetido', 'duplicate_actor', joined, joined],
  ['presença de ator ausente', 'unknown_actor', ['actor.presence', { data: { presence: 'active' } }]],
  ['tarefa repetida', 'duplicate_id', plan('t'), plan('t')],
  ['dependência ausente', 'unknown_dependency', plan('t', { deps: ['x'] })],
  ['fase ausente', 'unknown_phase', plan('t', { phaseId: 'f' })],
  ['ciclo entre fases', 'cycle', planSet([], [{ phaseId: 'a', title: 'A', parentId: 'b' }, { phaseId: 'b', title: 'B', parentId: 'a' }])],
  ['id repetido no plano', 'duplicate_id', planSet([['a'], ['a']])],
  ['dependência ausente no plano', 'unknown_dependency', planSet([['a', { deps: ['x'] }]])],
  ['fase ausente no plano', 'unknown_phase', planSet([['a', { phaseId: 'x' }]])],
  ['tarefa ausente', 'unknown_task', started],
  ['tarefa removida do plano', 'unknown_task', plan('t'), planSet([]), started],
  ['tentativa errada', 'invalid_attempt', plan('t'), on('task.started', { attempt: 2 })],
  ['retentativa fora de ordem', 'invalid_attempt', plan('t'), started, on('task.failed'), on('task.retried', { attempt: 3 })],
  ['retentativa sem parada', 'invalid_transition', plan('t'), started, on('task.retried', { attempt: 2 })],
  ['relato sem início', 'invalid_transition', plan('t'), reported],
  ['evidência repetida', 'duplicate_evidence', plan('t'), started, proof(), proof()],
  ['relato com evidência ausente', 'invalid_evidence', plan('t'), started, on('task.reported', { evidenceId: 'e' })],
  ['verificação com FAIL', 'invalid_evidence', plan('t'), started, proof('FAIL'), reported, verified],
  ['verificação após revisão reprovada', 'review_failed', plan('t'), started, proof(), reported, on('review.completed', { data: { verdict: 'FAIL', independent: true } }), verified],
]) {
  read('recusa: ' + name, journal(...events), { cursor: events.length + 1, issue: null, run: { rejections: [{ seq: events.length + 1, code }] } });
}
read('execução sem início', lines(tick(1)), { cursor: 1, run: null, issue: null });
read('verificação válida', journal(plan('t'), started, proof(), reported, verified), { run: { rejections: [], tasks: [{ status: 'verified' }], progress: { verified: 1, required: 1, percent: 100 } } });

// [8] Percentual: inteiro sem fração e divisão na ordem 100 * v / r.
for (const [total, done, text] of [[4, 1, '25'], [3, 1, '33.333333333333336'], [3, 2, '66.66666666666667'], [7, 3, '42.857142857142854'], [25, 7, '28'], [1, 0, '0']]) {
  const names = Array.from({ length: total }, (_, index) => 't' + index);
  const events = [planSet(names.map(name => [name]))];
  for (const taskId of names.slice(0, done)) {
    const evidenceId = 'e-' + taskId;
    for (const [type, fields] of [started, proof(), reported, verified]) events.push([type, { ...fields, taskId, ...(fields.evidenceId && { evidenceId }) }]);
  }
  read('[8] percentual ' + done + '/' + total, journal(...events), { issue: null, run: { rejections: [] } }, { text: new RegExp('"percent":' + text.replace('.', '\\.') + ',') });
}

// Texto e segredo
for (const title of ['task-abcdefghijklmnop', 'sk-abcdefghijk', 'senha\u200b=x', '🐝'.repeat(80)]) accepted('[1,2,18] título aceito ' + JSON.stringify(title.slice(0, 24)), titled(JSON.stringify(title)), { run: { title } });
for (const title of ['_sk-abcdefghijkl', 'ação-sk-abcdefghijkl', 'sk-abcdefghijkl', 'SK-abcdefghijkl', 'senha\ufeff=x', 'senha\u0085=x', 'senha\u00a0=x', 'Token =x', 'Bearer x', 'ghp_x', 'a C:\\x', 'ver /etc', 'a\tb', '🐝'.repeat(81), '']) {
  refused('[1,2,18] título recusado ' + JSON.stringify(title.slice(0, 24)), titled(JSON.stringify(title)), { seq: 1 });
}
for (const id of ['CON', 'com1', 'a.b', '-a']) refused('projeto reservado ' + id, JSON.stringify({ ...start, projectId: id }), { seq: 1 });

// Números
const numeric = value => JSON.stringify(start).replace('"seq":1', '"seq":' + value);
for (const value of ['1.0', '1e0', '10e-1', '1.0000000000000001']) accepted('[3] seq ' + value, numeric(value), { run: { title: 'T' } });
for (const value of ['-0', '0', '-1', '1.5', '"1"', '9007199254740992']) refused('[4,5] seq ' + value, numeric(value), { seq: null });
read('[5] seq máximo fica pendente', lines(numeric('9007199254740991')), { cursor: 0, pendingSeqs: [9007199254740991], issue: { code: 'gap', seq: 1 } });
const version = value => JSON.stringify(start).replace('"v":1', '"v":' + value);
accepted('[6] v 1.0', version('1.0'));
refused('[6] v 2', version('2'), { code: 'unsupported_version', foundVersion: 2, seq: 1 });
refused('[6] v texto', version('"1"'), { seq: 1 });
// Diferença de diagnóstico aceita: a entrada é recusada nos dois.
const either = { code: oneOf('invalid', 'unsupported_version'), seq: () => true };
refused('[6] v 1e400', version('1e400'), either);
refused('[11] v 2 com 200 níveis', '{"v":2,"x":' + '['.repeat(200) + ']'.repeat(200) + '}', either);
refused('[11] v 2 com surrogate isolado', '{"v":2,"x":"\\ud800"}', either);
refused('[24] 8.000 níveis', '{"v":1,"x":' + '['.repeat(8000) + ']'.repeat(8000) + '}', either);
for (const line of ['null', '1', '"x"', 'true', '[]']) refused('[21] linha ' + line, line, { seq: null, line: oneOf(null, 1) });

refused('[21] linha com lista de eventos', JSON.stringify([start]), { seq: null });

// Forma do JSON
accepted('[9] chave repetida vale a última', titled('"A","title":"T"'), { run: { title: 'T' } });
accepted('[9] versão repetida vale a última', version('2,"v":1'));
for (const [name, title] of [['alto', '"\\ud800"'], ['baixo', '"a\\udc00"'], ['invertido', '"\\udc00\\ud800"']]) refused('[10] D1 surrogate isolado ' + name, titled(title), { seq: null });
accepted('[10] par de surrogates escapado', titled('"\\ud83d\\udc1d"'), { run: { title: '🐝' } });
refused('[12] __proto__ em data', titled('"T","__proto__":{}'), { seq: 1 });
refused('[12] tipo __proto__', JSON.stringify(start).replace('run.started', '__proto__'), { seq: 1 });
refused('[19] BOM no diário', '\ufeff' + JSON.stringify(start), { seq: null });
accepted('[20] CRLF no diário', JSON.stringify(start) + '\r');
read('[20] linha vazia', lines(start, '', tick(2)), { cursor: 1, issue: { code: 'invalid', seq: null, line: 2 } });
read('UTF-8 inválido', Buffer.concat([Buffer.from(lines(start)), Buffer.from([0x22, 0xff, 0x22, 10])]), { cursor: 1, issue: { code: 'invalid', seq: null, line: 2 } });

// Tamanho: bytes da linha crua
const padded = size => JSON.stringify(start).padEnd(size, ' ');
accepted('[17] linha de 16.384 bytes', padded(16384));
refused('[17] linha de 16.385 bytes', padded(16385), { code: 'too_large', seq: null });
read('[16] limite conta bytes, não caracteres', journal(planSet(Array.from({ length: 80 }, (_, index) => ['t' + index, { title: 'é'.repeat(80) }]))),
  { cursor: 1, issue: { code: 'too_large', seq: null, line: 2 } });

// Pasta e identidade
for (const [name, project, run] of [['[28] caixa diferente', 'P', 'r'], ['CP1R.3 pasta renomeada', 'outro', 'r']]) {
  // Com caixa diferente, só o Windows encontra a pasta.
  if (name.startsWith('[28]') && process.platform !== 'win32') continue;
  add('leitura', name, {
    files: { [(project === 'P' ? 'p' : project) + '/' + run + '/events.jsonl']: lines(start) },
    steps: [{ args: ['inspect', '--project', project, '--run', run], json: { cursor: 0, run: null, issue: { code: 'conflict', seq: 1, line: null } } }],
  });
}
add('leitura', '[22] ordem de list', {
  files: Object.fromEntries(['Z', 'C', 'b1', 'B', 'ab', 'a2', 'a10', 'A1', 'a-b', 'a_b', 'a', '1'].map(id => [id + '/r/events.jsonl', '']).concat([['a/s/events.jsonl', ''], ['a/vazia/nota.txt', ''], ['nome ruim/r/events.jsonl', '']])),
  steps: [
    { args: ['list'], exact: { ok: true, runs: ['1', 'a', 'a', 'a_b', 'a-b', 'A1', 'a10', 'a2', 'ab', 'B', 'b1', 'C', 'Z'].map((projectId, index) => ({ projectId, runId: index === 2 ? 's' : 'r' })) } },
    { args: ['list', '--project', 'a'], exact: { ok: true, runs: [{ projectId: 'a', runId: 'r' }, { projectId: 'a', runId: 's' }] } },
  ],
});
add('leitura', 'leitura não cria pasta', {
  steps: [
    { args: ['list'], exact: { ok: true, runs: [] } },
    inspect({ code: 1, exact: { ok: false, code: 'ENOENT' } }),
    { args: ['replay', ...ids], code: 1, exact: { ok: false, code: 'ENOENT' } },
    { args: ['inspect', '--project', 'CON', '--run', 'r'], code: 1, exact: { ok: false, code: 'E_ID' } },
    { args: ['list', '--project', '../x'], code: 1, exact: { ok: false, code: 'E_ID' } },
  ],
  after: {},
});
const three = journal(plan('t'), started);
add('leitura', 'replay corta só a projeção', {
  files: { [JOURNAL]: three },
  steps: [
    { args: ['replay', ...ids, '--at', '2'], json: { cursor: 3, events: [{ seq: 1 }, { seq: 2 }, { seq: 3 }], run: { tasks: [{ status: 'planned' }] } } },
    { args: ['replay', ...ids, '--at', '0'], json: { cursor: 3, run: null } },
    { args: ['replay', ...ids], json: { cursor: 3, run: { tasks: [{ status: 'working' }] } } },
  ],
});
const usage = args => ({ args, code: 1, exact: { ok: false, code: 'E_USAGE' } });
add('leitura', 'ajuda, versão e uso', {
  steps: [
    { args: [], text: /^enxame <comando>/ }, { args: ['--help'], text: /inspect/ }, { args: ['-h'], text: /inspect/ },
    { args: ['version'], json: { ok: true, version: value => /^\d+\.\d+\.\d+/.test(value) } },
    usage(['nada']), usage(['inspect']), usage(['inspect', '--project', 'p']), usage(['inspect', ...ids, '--x', '1']),
    usage(['inspect', ...ids, '--run', 'r']), usage(['inspect', '--project', '--run', 'r']), usage(['replay', ...ids, '--at', '-1']), usage(['replay', ...ids, '--at', '1.0']),
  ],
  after: {},
});

// Escrita
const init = { args: ['init', ...ids, '--name', 'P', '--title', 'T', '--coordinator', 'c', '--source', 'enxame'], json: { ok: true, seq: 1, event: { v: 1, type: 'run.started', actorId: 'c' } } };
const emit = (type, flags, expected) => ({ args: ['emit', type, ...ids, '--actor', 'c', ...flags], ...expected });
const task = ['--task', 't', '--attempt', '1'];
/** Chaves ordenadas, sem espaço e LF ao fim, em cada linha. */
const canonicalLines = count => bytes => {
  const sorted = value => value === null || typeof value !== 'object' ? JSON.stringify(value)
    : Array.isArray(value) ? '[' + value.map(sorted).join(',') + ']'
      : '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + sorted(value[key])).join(',') + '}';
  const found = bytes.toString('utf8').split('\n');
  return found.length === count + 1 && found[count] === '' && found.slice(0, count).every(line => sorted(JSON.parse(line)) === line);
};
add('escrita', 'fluxo completo com --set', {
  steps: [
    init, { ...init, json: undefined, code: 1, exact: { ok: false, code: 'E_EXISTS' } },
    emit('task.planned', ['--task', 't', '--set', 'title=Um = dois', '--set', 'role=code'], { json: { seq: 2, event: { data: { title: 'Um = dois', role: 'code', deps: [], required: true } } } }),
    emit('task.planned', ['--task', 'u', '--set', 'title=--x', '--set', 'role=code', '--set', 'deps=t', '--set', 'required=false'], { json: { seq: 3, event: { data: { title: '--x', deps: ['t'], required: false } } } }),
    emit('task.started', ['--task', 't', '--attempt', '001'], { json: { seq: 4, event: { attempt: 1 } } }),
    emit('evidence.recorded', [...task, '--evidence', 'e', '--set', 'kind=test', '--set', 'result=PASS', '--set', 'label=L', '--set', 'revision=abcdef1', '--set', 'exitCode=-0'], { json: { seq: 5, event: { evidenceId: 'e' } } }),
    emit('task.reported', task, { json: { seq: 6 } }),
    emit('task.verified', [...task, '--evidence', 'e', '--data', '{"revision":"abcdef1"}'], { json: { seq: 7 } }),
    { args: ['append', ...ids, 'emit', 'run.finished', '--actor', 'c', '--set', 'outcome=completed'], json: { seq: 8 } },
    inspect({ json: { cursor: 8, issue: null, tail: 0, run: { outcome: 'completed', rejections: [], progress: { verified: 1, required: 1, percent: 100 } } } }),
  ],
  after: { [JOURNAL]: canonicalLines(8) },
});
const failure = (code, more) => ({ code: 1, exact: { ok: false, code, ...more } });
const append = (stdin, expected, flags = []) => ({ args: ['append', ...ids, ...flags], stdin, ...expected });
const draft = { type: 'decision.recorded', actorId: 'c', data: { mode: 'solo', reason: 'simple' } };
add('escrita', 'recusas não gravam', {
  files: { [JOURNAL]: lines(start) },
  steps: [
    emit('task.planned', ['--task', 'u', '--set', 'title=x'], failure('E_INVALID', { field: '$.data.role' })),
    emit('task.reported', task, failure('E_SEMANTIC', { reason: 'unknown_task' })),
    emit('task.started', ['--task', 't', '--attempt', '0'], failure('E_USAGE')),
    emit('task.planned', ['--task', 't', '--set', 'title=a', '--set', 'title=b'], failure('E_USAGE')),
    emit('task.planned', ['--task', 't', '--set', 'required=sim'], failure('E_USAGE')),
    emit('decision.recorded', ['--set', 'mode=solo', '--data', '{}'], failure('E_USAGE')),
    emit('decision.recorded', ['--data', '{'], failure('E_INVALID')),
    append(JSON.stringify({ ...draft, seq: 2 }), failure('E_INVALID')),
    append('[]', failure('E_INVALID')),
    append(JSON.stringify({ ...draft, data: { ...draft.data, reason: '\ud800' } }), failure('E_INVALID')),
    append('x'.repeat(16385), failure('E_TOO_LARGE')),
    append(JSON.stringify(draft), failure('E_SEQ'), ['--expected-seq', '1']),
    // [14] field segue a ordem da entrada
    append('{"type":"decision.recorded","actorId":"c","data":{"reason":"x","mode":"y"}}', failure('E_INVALID', { field: '$.data.reason' })),
    append('{"type":"decision.recorded","actorId":"c","data":{"mode":"y","reason":"x"}}', failure('E_INVALID', { field: '$.data.mode' })),
  ],
  after: { [JOURNAL]: lines(start) },
});
add('escrita', '[19] BOM na entrada padrão', { files: { [JOURNAL]: lines(start) }, steps: [append('\ufeff' + JSON.stringify(draft), { json: { ok: true, seq: 2 } }, ['--expected-seq', '2'])] });
const cutLine = Buffer.from('{"title":"🐝').subarray(0, -2);
const broken = Buffer.concat([Buffer.from(lines(start)), cutLine]);
add('escrita', 'repair guarda a cauda', {
  files: { [JOURNAL]: broken },
  steps: [
    append(JSON.stringify(draft), failure('E_TAIL')),
    { args: ['repair', ...ids], exact: { ok: true, repaired: true, partial: 'events.jsonl.partial-1', bytes: cutLine.length } },
    { args: ['repair', ...ids], exact: { ok: true, repaired: false } },
  ],
  after: { [JOURNAL]: lines(start), [JOURNAL + '.partial-1']: cutLine },
});
add('escrita', 'diário com problema não recebe evento', { files: { [JOURNAL]: lines(start, tick(3)) }, steps: [append(JSON.stringify(draft), failure('E_JOURNAL'))], after: { [JOURNAL]: lines(start, tick(3)) } });

// Lock em disco. O PID do próprio executor está vivo; PID do Windows é múltiplo de 4 e nunca chega a este valor.
const holder = (pid, token = 'x') => JSON.stringify({ pid, token });
const DEAD = 2147483645;
for (const [name, files, ok, left = {}] of [
  ['lock vazio é recuperado', { lock: '' }, true],
  ['lock de processo morto é recuperado', { lock: holder(DEAD) }, true],
  ['portão de processo morto é recuperado', { '.lock-owner': holder(DEAD), '.lock-candidate-x': holder(DEAD) }, true],
  ['lock de processo vivo espera e recusa', { lock: holder(process.pid) }, false, { lock: holder(process.pid) }],
  ['portão ilegível espera e recusa', { '.lock-owner': '' }, false, { '.lock-owner': '' }],
]) {
  const inside = items => Object.fromEntries(Object.entries(items).map(([file, content]) => ['p/r/' + file, content]));
  add('escrita', name, {
    files: { [JOURNAL]: lines(start), ...inside(files) },
    steps: [append(JSON.stringify(draft), ok ? { json: { ok: true, seq: 2 } } : failure('E_BUSY'))],
    after: { [JOURNAL]: ok ? bytes => bytes.toString().split('\n').length === 3 : lines(start), ...inside(left) },
  });
}
