import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { join } from 'node:path';
import { error } from './errors.js';

// No Windows, arquivo em exclusão pendente ou aberto por antivírus responde assim por instantes.
const transient = cause => ['EPERM', 'EACCES', 'EBUSY'].includes(cause.code);

async function owner(fs, file) {
  try {
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.isSymbolicLink()) throw error('E_PATH');
    const value = JSON.parse(await fs.readFile(file, 'utf8'));
    if (Number.isSafeInteger(value?.pid) && value.pid > 0 &&
        typeof value.token === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(value.token)) return value;
    if (Number.isSafeInteger(value?.pid) && value.pid > 0) return { pid: value.pid };
  } catch (cause) {
    if (cause.code === 'ENOENT') return null;
    // Desconhecido não é abandonado: quem chama deve esperar, nunca remover.
    if (transient(cause)) return { busy: true };
    if (!(cause instanceof SyntaxError)) throw cause;
  }
  return {};
}

function dead(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return false;
  } catch (cause) {
    return cause.code === 'ESRCH';
  }
}

async function unlink(fs, file) {
  for (let left = 100; ; left--) {
    try {
      return await fs.unlink(file);
    } catch (cause) {
      if (cause.code === 'ENOENT') return;
      if (!transient(cause) || !left) throw cause;
      await delay(10);
    }
  }
}

export async function withLock(fs, directory, operation, { lockWaitMs = 5000, lockRetryMs = 15 } = {}) {
  const token = randomUUID();
  const record = JSON.stringify({ pid: process.pid, token });
  const candidate = join(directory, '.lock-candidate-' + token);
  const gate = join(directory, '.lock-owner');
  const file = join(directory, 'lock');
  const deadline = Date.now() + lockWaitMs;

  // Publish an initialized owner record atomically. The public wx lock is
  // created under this gate, so even a crash during its initialization is recoverable.
  async function acquire(target) {
    try {
      await fs.link(candidate, target);
      return true;
    } catch (cause) {
      if (transient(cause)) return false;
      if (cause.code !== 'EEXIST') throw cause;
    }
    const stale = await owner(fs, target);
    if (!stale?.token || !dead(stale.pid)) return false;
    // Every reaper of this exact owner competes for the same recovery gate.
    // Recovery gates themselves can be reclaimed if their process dies.
    const recovery = join(directory, '.lock-recover-' + stale.token);
    if (!await acquire(recovery)) return false;
    try {
      const latest = await owner(fs, target);
      if (latest?.token !== stale.token || !dead(latest.pid)) return false;
      await unlink(fs, target);
      await unlink(fs, join(directory, '.lock-candidate-' + stale.token));
      try {
        await fs.link(candidate, target);
        return true;
      } catch (cause) {
        if (cause.code !== 'EEXIST' && !transient(cause)) throw cause;
        return false;
      }
    } finally {
      await unlink(fs, recovery);
    }
  }

  await fs.writeFile(candidate, record, { flag: 'wx', mode: 0o600 });
  try {
    do {
      if (await acquire(gate)) {
        try {
          const old = await owner(fs, file);
          if (!old || (!old.busy && (!old.pid || dead(old.pid)))) {
            if (old) await unlink(fs, file);
            let handle;
            let created = false;
            try {
              try {
                handle = await fs.open(file, 'wx', 0o600);
              } catch (cause) {
                if (transient(cause)) throw error('E_BUSY');
                throw cause;
              }
              created = true;
              await handle.writeFile(record);
              await handle.close();
              handle = undefined;
              return await operation();
            } finally {
              if (handle) await handle.close();
              // Só este processo cria ou remove o lock enquanto detém o portão.
              if (created) await unlink(fs, file);
            }
          }
        } finally {
          await unlink(fs, gate);
        }
      }
      if (Date.now() >= deadline) break;
      await delay(lockRetryMs);
    } while (true);
    throw error('E_BUSY');
  } finally {
    await unlink(fs, candidate);
  }
}
