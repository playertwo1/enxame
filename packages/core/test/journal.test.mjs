import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs/promises';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { append, init, inspect, repair, replay } from '../src/node/index.js';
import { LIMITS } from '../src/index.js';

const cli = fileURLToPath(new URL('../../../bin/enxame.mjs', import.meta.url));
const moduleUrl = new URL('../src/node/index.js', import.meta.url).href;
const args = ['--project', 'project', '--run', 'run'];
const draft = { type: 'decision.recorded', actorId: 'lead', data: { mode: 'solo', reason: 'simple' } };

async function setup(t) {
  const work = await fs.mkdtemp(join(tmpdir(), 'enxame-test-'));
  t.after(() => fs.rm(work, { recursive: true, force: true }));
  const root = join(work, 'root');
  const options = { root, projectId: 'project', runId: 'run', projectName: 'Enxame', title: 'Diário',
    coordinatorId: 'lead', source: 'enxame', at: '2026-12-20T00:00:00.000Z' };
  const directory = join(root, 'project', 'run');
  return { work, options, directory, file: join(directory, 'events.jsonl'), snapshot: join(directory, 'snapshot.json') };
}

function run(command, argv, { input, env, cwd } = {}) {
  const child = spawn(command, argv, { cwd, env: { ...process.env, ...env }, windowsHide: true, stdio: 'pipe' });
  let output = '';
  let stderr = '';
  child.stdout.setEncoding('utf8').on('data', chunk => { output += chunk; });
  child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
  child.stdin.on('error', cause => { if (cause.code !== 'EPIPE') child.emit('error', cause); });
  child.stdin.end(input);
  return { child, done: once(child, 'close').then(([code, signal]) => ({ code, signal, output, stderr })) };
}

test('CP1.2 two real writers, 100 unique IDs each, retry E_BUSY without dropping events', async t => {
  const { options } = await setup(t);
  await init(options);
  const writer = prefix => run(process.execPath, ['--input-type=module', '-e',
    'import {append} from ' + JSON.stringify(moduleUrl) + ';\n' +
    'const options=' + JSON.stringify({ ...options, lockWaitMs: 0 }) + ';\n' +
    'for(let i=0;i<100;i++){for(;;){try{' +
    'const ack=await append(options,{...'+JSON.stringify(draft)+',actorId:'+JSON.stringify(prefix)+'+i});' +
    'console.log(ack.seq);break;}catch(e){if(e.code!=="E_BUSY")throw e;await new Promise(resolve=>setTimeout(resolve,10));}}}'
  ]);
  const writers = [writer('a'), writer('b')];
  const results = await Promise.all(writers.map(writer => writer.done));
  for (const result of results) assert.equal(result.code, 0, result.stderr);
  const acks = results.flatMap(result => result.output.trim().split(/\s+/).map(Number)).sort((a, b) => a - b);
  assert.deepEqual(acks, Array.from({ length: 200 }, (_, i) => i + 2));
  const state = await inspect(options);
  assert.equal(state.cursor, 201);
  assert.equal(new Set(state.events.slice(1).map(event => event.actorId)).size, 200);
});

test('CP1.3 injected ENOSPC preserves earlier snapshot and durable append', async t => {
  const { options, snapshot } = await setup(t);
  await init(options);
  const prior = await fs.readFile(snapshot);
  const injected = { ...fs, async open(path, ...args) {
    if (path.includes('.snapshot-')) throw Object.assign(new Error(), { code: 'ENOSPC' });
    return fs.open(path, ...args);
  } };
  const result = await append({ ...options, fs: injected }, draft);
  assert.equal(result.seq, 2);
  assert.deepEqual(await fs.readFile(snapshot), prior);
  assert.deepEqual(await inspect(options), await replay(options));
  assert.equal((await inspect(options)).cursor, 2);
  const bytes = await fs.readFile(join(options.root, 'project', 'run', 'events.jsonl'));
  await fs.writeFile(join(options.root, 'project', 'run', 'events.jsonl'), bytes.subarray(0, bytes.indexOf(10) + 1));
  assert.equal((await inspect(options)).cursor, 1);
});

test('CP1.1 CP1 OS kill during partial write, live lock, recovery race, repair and replay', async t => {
  const { options, directory, file, snapshot } = await setup(t);
  await init(options);
  const writer = run(process.execPath, ['--input-type=module', '-e',
    'import * as fs from "node:fs/promises"; import {append} from ' + JSON.stringify(moduleUrl) + ';\n' +
    'const injected={...fs,async open(path,flag,...args){const handle=await fs.open(path,flag,...args);' +
    'if(flag!=="a")return handle;return {close:()=>handle.close(),sync:()=>handle.sync(),async writeFile(line){' +
    'const split=line.indexOf(Buffer.from("🐝"))+2;await handle.writeFile(line.subarray(0,split));await handle.sync();' +
    'console.log("partial");await new Promise(()=>setInterval(()=>{},1000));}};}};' +
    'await append({...'+JSON.stringify(options)+',fs:injected},{type:"actor.joined",actorId:"bee",' +
    'data:{name:"Equipe 🐝",role:"test",provider:"codex"}});'
  ]);
  t.after(() => writer.child.kill());
  const ready = await Promise.race([
    once(writer.child.stdout, 'data').then(([chunk]) => chunk.trim()),
    writer.done.then(result => result.stderr),
  ]);
  assert.equal(ready, 'partial');
  await assert.rejects(append({ ...options, lockWaitMs: 0 }, draft), { code: 'E_BUSY' });
  writer.child.kill('SIGKILL');
  const killed = await writer.done;
  assert.ok(killed.signal || killed.code !== 0);
  const previous = await fs.readFile(file);
  const partial = previous.subarray(previous.lastIndexOf(10) + 1);
  assert.deepEqual([...partial.subarray(-2)], [0xf0, 0x9f]);
  await fs.unlink(snapshot);
  const state = await inspect(options);
  assert.equal(state.tail, partial.length);
  assert.equal(state.cursor, 1);
  const contenders = await Promise.allSettled([append(options, draft), append(options, draft)]);
  for (const contender of contenders) assert.equal(contender.reason?.code, 'E_TAIL');
  assert.deepEqual(await fs.readFile(file), previous);
  const result = await repair(options);
  assert.equal(result.bytes, partial.length);
  assert.deepEqual(await fs.readFile(join(directory, result.partial)), partial);
  assert.equal((await append(options, draft)).seq, 2);
  assert.deepEqual(await inspect(options), await replay(options));
});

test('CP1 rejection of junctions and inspect has no mkdir side effects', async t => {
  const { work, options } = await setup(t);
  await assert.rejects(inspect(options), { code: 'ENOENT' });
  assert.deepEqual(await fs.readdir(work), []);
  await assert.rejects(init({ ...options, runId: 'CON' }), { code: 'E_ID' });
  const outside = join(work, 'outside');
  await fs.mkdir(outside);
  await fs.symlink(outside, options.root, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(init(options), { code: 'E_PATH' });
  await assert.rejects(init({ ...options, root: join(options.root, 'absent') }), { code: 'E_PATH' });
  await fs.unlink(options.root);
  await fs.mkdir(options.root);
  await fs.symlink(outside, join(options.root, 'project'), process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(init(options), { code: 'E_PATH' });
  assert.deepEqual(await fs.readdir(outside), []);
  await fs.unlink(join(options.root, 'project'));
  await fs.mkdir(join(options.root, 'project'));
  await fs.symlink(outside, join(options.root, 'project', 'run'), process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(init(options), { code: 'E_PATH' });
});

test('CP1 restart without snapshot, complete interrupted line and compare replay', async t => {
  const { options, file, snapshot } = await setup(t);
  const { event } = await init(options);
  await fs.unlink(snapshot);
  const line = Buffer.from(JSON.stringify({ ...event, seq: 2, type: 'actor.joined', actorId: 'bee',
    data: { name: 'Equipe 🐝', role: 'test', provider: 'codex' } }) + '\n');
  const split = line.indexOf(Buffer.from('🐝')) + 2;
  await fs.appendFile(file, line.subarray(0, split));
  assert.equal((await replay(options)).cursor, 1);
  await fs.appendFile(file, line.subarray(split));
  const state = await inspect(options);
  assert.equal(state.cursor, 2);
  assert.equal(state.run.actors[0].name, 'Equipe 🐝');
  assert.deepEqual(state, await replay(options));
});

test('CP1 CLI privacy, size before parse, sequence collision and semantic refusal', async t => {
  const { options, file, snapshot } = await setup(t);
  const env = { ENXAME_HOME: options.root };
  const invoke = (command, flags = [], input) => run(process.execPath, [cli, command, ...args, ...flags], { env, input }).done;
  const initialized = await invoke('init', ['--name', 'Enxame', '--title', 'Diário', '--coordinator', 'lead', '--source', 'enxame']);
  assert.equal(initialized.code, 0, initialized.output);
  const secret = 'ghp_SINTETICO_FAZER_TESTE_DE_VAZAMENTO';
  const bad = await invoke('append', [], JSON.stringify({ type: 'actor.joined', actorId: 'invalid',
    data: { name: secret, role: 'code', provider: 'codex' } }));
  assert.notEqual(bad.code, 0);
  assert.deepEqual(JSON.parse(bad.output), { ok: false, code: 'E_INVALID', field: '$.data.name' });
  for (const contents of [bad.output, bad.stderr, await fs.readFile(file, 'utf8'), await fs.readFile(snapshot, 'utf8')]) {
    assert.ok(!contents.includes(secret));
  }
  const large = await invoke('append', [], 'x'.repeat(LIMITS.lineBytes + 1));
  assert.equal(JSON.parse(large.output).code, 'E_TOO_LARGE');
  const collision = await invoke('append', ['--expected-seq', '1'], JSON.stringify(draft));
  assert.equal(JSON.parse(collision.output).code, 'E_SEQ');
  await assert.rejects(append(options, { type: 'task.started', actorId: 'lead', taskId: 'unknown', attempt: 1 }), { code: 'E_SEMANTIC' });
  assert.equal((await inspect(options)).cursor, 1);
  const emitted = await run(process.execPath, [cli, 'append', ...args, 'emit', draft.type, '--actor',
    draft.actorId, '--data', JSON.stringify(draft.data)], { env }).done;
  assert.equal(JSON.parse(emitted.output).seq, 2);
});

test('CP1 resume compares Git and artifact hashes and invalidates only when requested', async t => {
  const { options, work } = await setup(t);
  const repo = join(work, 'repo');
  await fs.mkdir(repo);
  const git = async (...argv) => {
    const result = await run('git', argv, { cwd: repo }).done;
    assert.equal(result.code, 0, result.stderr);
    return result.output.trim();
  };
  await git('init', '-q');
  await git('-c', 'user.name=Tests', '-c', 'user.email=tests@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'Initial', '--allow-empty');
  const revision = await git('rev-parse', 'HEAD');
  const artifact = 'proof.txt';
  await fs.writeFile(join(repo, artifact), 'first');
  await init(options);
  const send = (type, fields) => append(options, { type, actorId: 'lead', ...fields });
  const onTask = { taskId: 'a', attempt: 1 };
  await send('task.planned', { taskId: 'a', data: { title: 'Teste', role: 'test', deps: [], required: true } });
  await send('task.started', onTask);
  await send('task.reported', onTask);
  await send('evidence.recorded', { ...onTask, evidenceId: 'proof', data: {
    kind: 'artifact', result: 'PASS', label: 'Prova', revision, artifact,
    artifactSha256: createHash('sha256').update('first').digest('hex'),
  } });
  await send('task.verified', { ...onTask, evidenceId: 'proof', data: { revision } });
  const resume = async (...flags) => {
    const result = await run(process.execPath, [cli, 'resume', ...args, '--repo', repo, ...flags],
      { env: { ENXAME_HOME: options.root } }).done;
    assert.equal(result.code, 0, result.output);
    return JSON.parse(result.output);
  };
  assert.deepEqual((await resume()).divergences, []);
  await fs.writeFile(join(repo, artifact), 'second');
  assert.deepEqual((await resume()).divergences[0].reasons, ['artifact_changed']);
  assert.equal((await inspect(options)).run.progress.verified, 1);
  assert.equal((await resume('--invalidate')).invalidated, 1);
  assert.equal((await inspect(options)).run.progress.verified, 0);
});
