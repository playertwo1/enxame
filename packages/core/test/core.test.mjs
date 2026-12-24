import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { test } from 'node:test';
import Ajv2020 from 'ajv/dist/2020.js';
import { canonical, createLineDecoder, createReader, validateEvent } from '../src/index.js';
import { eventSchema } from '../src/validation.js';

const fixtures = new URL('../../../contracts/fixtures/', import.meta.url);
const json = async url => JSON.parse(await readFile(url, 'utf8'));
const readFixture = async path => createLineDecoder().push(await readFile(new URL(path + '.jsonl', fixtures)));
const start = (await readFixture('valid/solo'))[0];
const tick = seq => ({ ...start, seq, type: 'decision.recorded', data: { mode: 'solo', reason: 'simple' } });

test('CP0 schema/manual parity and expected fixture projections', async () => {
  const schema = await json(new URL('../../../contracts/event-v1.schema.json', import.meta.url));
  assert.deepEqual(schema, eventSchema);
  const validate = new Ajv2020().compile(schema);
  for (const folder of ['valid', 'invalid']) {
    for (const name of await readdir(new URL(folder + '/', fixtures))) {
      if (!name.endsWith('.jsonl')) continue;
      const path = folder + '/' + name.slice(0, -6);
      const events = await readFixture(path);
      const structural = folder === 'valid' || name === 'ciclo.jsonl';
      for (const event of events) {
        assert.equal(validate(event), structural, path);
        assert.equal(validateEvent(event).ok, structural, path);
      }
      const reader = createReader();
      reader.push(events);
      if (folder === 'valid') assert.deepEqual(reader.state.run, await json(new URL(path + '.expected.json', fixtures)));
      else if (!structural) assert.equal(reader.state.cursor, 0, path);
    }
  }
});

test('CP0.1 gap, canonical duplicate and conflict', () => {
  const reader = createReader();
  reader.push([start, ...Array.from({ length: 7 }, (_, index) => tick(index + 2))]);
  reader.push([JSON.parse(canonical(tick(8))), tick(10)]);
  assert.equal(reader.state.cursor, 8);
  assert.equal(reader.state.duplicates, 1);
  assert.deepEqual(reader.state.pendingSeqs, [10]);
  assert.equal(reader.state.issue.code, 'gap');
  reader.push(tick(9));
  assert.equal(reader.state.cursor, 10);
  reader.push({ ...tick(10), data: { mode: 'solo', reason: 'coupled' } });
  reader.push(tick(11));
  assert.equal(reader.state.issue.code, 'conflict');
  assert.equal(reader.state.cursor, 10);
});

test('CP0.2 semantic cycle advances cursor and preserves previous plan', async () => {
  const reader = createReader();
  const events = await readFixture('invalid/ciclo');
  reader.push(events.slice(0, 2));
  const before = reader.state.run;
  reader.push(events[2]);
  assert.deepEqual(reader.state.run, { ...before, rejections: [{ seq: 3, code: 'cycle' }] });
  assert.equal(reader.state.cursor, 3);
});

test('CP0.3 reported alone gives 0/4 and valid proof gives 1/4', async () => {
  const events = await readFixture('valid/solo');
  const plan = events.find(event => event.type === 'plan.set');
  const [first] = plan.data.tasks;
  plan.data.tasks.push(...['b', 'c', 'd'].map(taskId => ({ ...first, taskId })));
  const reader = createReader();
  reader.push(events);
  const reported = events.find(event => event.type === 'task.reported').seq;
  assert.equal(reader.at(reported).progress.verified, 0);
  assert.equal(reader.at(reported).progress.required, 4);
  assert.equal(reader.state.run.progress.percent, 25);
});

test('CP0 deterministic replay twice with the same duplicates', async () => {
  const events = await readFixture('valid/paralelo');
  const reader = createReader();
  const repeated = createReader();
  reader.push(events.flatMap(event => [event, event]));
  repeated.push([...events, ...events]);
  assert.deepEqual(reader.state, repeated.state);
  assert.deepEqual(reader.at(8), repeated.at(8));
  assert.equal(reader.state.duplicates, events.length);
});

test('CP0 incremental load of 10,000 events and one subsequent push', t => {
  const events = [start, ...Array.from({ length: 9999 }, (_, index) => tick(index + 2))];
  const reader = createReader();
  const began = performance.now();
  reader.push(events);
  assert.equal(reader.state.cursor, 10_000);
  const elapsed = performance.now() - began;
  const incremental = performance.now();
  reader.push(tick(10_001));
  const pushMs = performance.now() - incremental;
  assert.ok(pushMs < 50);
  assert.equal(reader.state.cursor, 10_001);
  assert.ok(elapsed < 1000, '10,000 events in ' + elapsed.toFixed(1) + ' ms');
  t.diagnostic('10,000 events with state read: ' + elapsed.toFixed(1) + ' ms; single push: ' + pushMs.toFixed(3) + ' ms');
});

test('CP1.1 incomplete UTF-8 is retained until LF and oversize lines suspend', () => {
  const decoder = createLineDecoder();
  const bytes = Buffer.from(JSON.stringify({ ...start, data: { ...start.data, title: 'Teste 🐝' } }) + '\n');
  const split = bytes.indexOf(Buffer.from('🐝')) + 2;
  assert.deepEqual(decoder.push(bytes.subarray(0, split)), []);
  assert.equal(decoder.tail, split);
  const [event] = decoder.push(bytes.subarray(split));
  assert.equal(event.data.title, 'Teste 🐝');
  assert.equal(decoder.tail, 0);
  const reader = createReader();
  reader.push(event);
  reader.push(decoder.push(Buffer.from('x'.repeat(16 * 1024 + 1) + '\n')));
  assert.deepEqual(reader.state.issue, { code: 'too_large', seq: null, line: 2 });
});
