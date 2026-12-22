#!/usr/bin/env node
// Suíte de conformidade da CLI. Testa qualquer implementação só pela interface pública.
//   node conformance/run.mjs [--etapa leitura|escrita] [--filtro texto] [-- comando args...]
// Sem comando, testa a CLI Node deste repositório.
import { spawn } from 'node:child_process';
import * as fs from 'node:fs/promises';
import { availableParallelism, tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { cases } from './cases.mjs';

const argv = process.argv.slice(2);
const cut = argv.indexOf('--');
const own = cut < 0 ? argv : argv.slice(0, cut);
const target = cut < 0 ? [process.execPath, fileURLToPath(new URL('../bin/enxame.mjs', import.meta.url))] : argv.slice(cut + 1);
const options = {};
for (let i = 0; i < own.length; i += 2) {
  if (!['--etapa', '--filtro'].includes(own[i]) || !own[i + 1]) throw new Error('Uso: run.mjs [--etapa leitura|escrita] [--filtro texto] [-- comando]');
  options[own[i].slice(2)] = own[i + 1];
}

/** Objeto esperado é subconjunto, lista tem tamanho exato e função é predicado. */
function difference(expected, actual, path = '$') {
  if (typeof expected === 'function') return expected(actual) ? null : path + ': recusado pelo predicado, veio ' + JSON.stringify(actual);
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual) || actual.length !== expected.length) return path + ': esperava ' + expected.length + ' itens, veio ' + JSON.stringify(actual)?.slice(0, 200);
  } else if (expected === null || typeof expected !== 'object') {
    return isDeepStrictEqual(expected, actual) ? null : path + ': esperava ' + JSON.stringify(expected) + ', veio ' + JSON.stringify(actual);
  } else if (actual === null || typeof actual !== 'object') {
    return path + ': esperava objeto, veio ' + JSON.stringify(actual);
  }
  for (const key of Object.keys(expected)) {
    const problem = difference(expected[key], actual[key], path + '.' + key);
    if (problem) return problem;
  }
  return null;
}

function execute(args, input, home) {
  return new Promise((resolve, reject) => {
    const child = spawn(target[0], [...target.slice(1), ...args], { env: { ...process.env, ENXAME_HOME: home }, windowsHide: true });
    const out = [];
    const err = [];
    const timer = setTimeout(() => child.kill(), 60_000);
    child.stdout.on('data', chunk => out.push(chunk));
    child.stderr.on('data', chunk => err.push(chunk));
    child.stdin.on('error', () => {}); // A CLI pode recusar antes de ler tudo.
    child.on('error', reject);
    child.on('close', code => {
      clearTimeout(timer);
      resolve({ code, out: Buffer.concat(out).toString('utf8'), err: Buffer.concat(err).toString('utf8') });
    });
    child.stdin.end(input);
  });
}

async function check(item) {
  const work = await fs.mkdtemp(join(tmpdir(), 'enxame-conf-'));
  const home = join(work, 'root');
  try {
    for (const [name, content] of Object.entries(item.files ?? {})) {
      await fs.mkdir(dirname(join(home, name)), { recursive: true });
      await fs.writeFile(join(home, name), content);
    }
    for (const [index, step] of item.steps.entries()) {
      const label = 'passo ' + (index + 1) + ' (' + step.args.join(' ').slice(0, 80) + ')';
      const { code, out, err } = await execute(step.args, step.stdin, home);
      if (code !== (step.code ?? 0)) return label + ': saída ' + code + ', ' + (out || err).slice(0, 300);
      if (err) return label + ': stderr deveria ficar vazio, veio ' + err.slice(0, 300);
      if (step.text) {
        if (!step.text.test(out)) return label + ': texto não casa com ' + step.text + ', veio ' + out.slice(0, 300);
        if (!step.json) continue;
      }
      if (!out.endsWith('\n') || out.indexOf('\n') !== out.length - 1) return label + ': esperava uma única linha com LF';
      const value = JSON.parse(out);
      const problem = step.exact && !isDeepStrictEqual(value, step.exact)
        ? 'esperava exatamente ' + JSON.stringify(step.exact) + ', veio ' + out.slice(0, 300)
        : difference(step.json ?? {}, value);
      if (problem) return label + ': ' + problem;
    }
    if (item.after) {
      const found = {};
      const entries = await fs.readdir(home, { recursive: true, withFileTypes: true }).catch(cause => {
        if (cause.code === 'ENOENT') return [];
        throw cause;
      });
      for (const entry of entries) {
        const path = join(entry.parentPath, entry.name);
        // snapshot.json é cache e sai por D2: nunca faz parte do contrato.
        if (entry.isFile() && entry.name !== 'snapshot.json') found[relative(home, path).replaceAll('\\', '/')] = await fs.readFile(path);
      }
      const names = Object.keys(found).sort();
      const wanted = Object.keys(item.after).sort();
      if (!isDeepStrictEqual(names, wanted)) return 'arquivos: esperava ' + wanted + ', veio ' + names;
      for (const name of wanted) {
        const expected = item.after[name];
        const ok = typeof expected === 'function' ? expected(found[name]) : found[name].equals(Buffer.from(expected));
        if (!ok) return 'arquivo ' + name + ' difere: ' + found[name].toString('utf8').slice(0, 300);
      }
    }
    return null;
  } catch (cause) {
    return cause.stack;
  } finally {
    await fs.rm(work, { recursive: true, force: true, maxRetries: 5 });
  }
}

const selected = cases.filter(item => (!options.etapa || item.stage === options.etapa) && (!options.filtro || item.id.includes(options.filtro)));
if (!selected.length) throw new Error('Nenhum caso selecionado');
if (new Set(cases.map(item => item.id)).size !== cases.length) throw new Error('Há casos com o mesmo id');
const failures = [];
const queue = [...selected];
await Promise.all(Array.from({ length: Math.max(1, Math.min(6, availableParallelism() >> 1)) }, async () => {
  for (let item; (item = queue.shift());) {
    const problem = await check(item);
    if (problem) failures.push(item.id + '\n    ' + problem);
  }
}));
for (const failure of failures.sort()) console.log('FAIL ' + failure);
console.log(selected.length - failures.length + '/' + selected.length + ' casos aprovados em ' + target.join(' '));
process.exitCode = failures.length ? 1 : 0;
