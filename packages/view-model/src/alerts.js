/**
 * Animation transitions, grouped alerts, notification gating, and reconnect backoff.
 * Pure functions, zero Node built-ins, browser-compatible.
 */

const BLOCK_REASON_PT = {
  dependency: 'dependência pendente',
  human: 'intervenção humana necessária',
  permission: 'aprovação de permissão necessária',
  quota: 'cota esgotada — volte ao host para continuar (sem troca automática de conta)',
  environment: 'problema de ambiente',
  unknown: 'motivo desconhecido',
};

/**
 * Compute live UI transition effects between two consecutive RunView snapshots.
 * Returns [] when `historical` is true or when reopening / switching runs (`prevRun` missing or different runId).
 * Each effect carries a deterministic stable `id` so the UI plays each effect at most once.
 *
 * @param {any} prevRun
 * @param {any} nextRun
 * @param {{ historical?: boolean }} [options]
 * @returns {Array<Record<string, any>>}
 */
export function transitions(prevRun, nextRun, options = {}) {
  if (options?.historical === true) return [];
  if (!prevRun || !nextRun) return [];
  if (prevRun.projectId !== nextRun.projectId || prevRun.runId !== nextRun.runId) return [];

  const effects = [];
  const runId = nextRun.runId;

  const prevActors = new Set((prevRun.actors ?? []).map(a => a.actorId));
  for (const actor of nextRun.actors ?? []) {
    if (!prevActors.has(actor.actorId)) {
      effects.push({
        id: `joined:${runId}:${actor.actorId}`,
        type: 'joined',
        actorId: actor.actorId,
      });
    }
  }

  const prevTasks = new Map((prevRun.tasks ?? []).map(t => [t.taskId, t]));
  const newlyVerifiedIds = new Map();

  for (const task of nextRun.tasks ?? []) {
    const prev = prevTasks.get(task.taskId);
    if (!prev) continue;

    if (task.attempt > prev.attempt) {
      effects.push({
        id: `retried:${runId}:${task.taskId}:${task.attempt}`,
        type: 'retried',
        taskId: task.taskId,
        attempt: task.attempt,
      });
    }

    const sameAttempt = task.attempt === prev.attempt;
    if (task.status === 'verified' && (!sameAttempt || prev.status !== 'verified')) {
      newlyVerifiedIds.set(task.taskId, task.attempt);
      effects.push({
        id: `verified:${runId}:${task.taskId}:${task.attempt}`,
        type: 'verified',
        taskId: task.taskId,
        attempt: task.attempt,
      });
    }

    if (task.status === 'failed' && (!sameAttempt || prev.status !== 'failed')) {
      effects.push({
        id: `failed:${runId}:${task.taskId}:${task.attempt}`,
        type: 'failed',
        taskId: task.taskId,
        attempt: task.attempt,
      });
    }

    if (task.status === 'blocked' && (!sameAttempt || prev.status !== 'blocked')) {
      const curAttempt = (task.attempts ?? []).find(a => a.attempt === task.attempt);
      const reason = curAttempt?.block?.reason ?? 'unknown';
      effects.push({
        id: `blocked:${runId}:${task.taskId}:${task.attempt}:${reason}`,
        type: 'blocked',
        taskId: task.taskId,
        attempt: task.attempt,
        reason,
      });
    }

    // Check newly invalidated evidence across all attempts of this task.
    const prevAttemptMap = new Map((prev.attempts ?? []).map(a => [a.attempt, a]));
    for (const att of task.attempts ?? []) {
      const prevAtt = prevAttemptMap.get(att.attempt);
      const prevEvMap = new Map((prevAtt?.evidence ?? []).map(e => [e.evidenceId, e]));
      for (const ev of att.evidence ?? []) {
        const prevEv = prevEvMap.get(ev.evidenceId);
        if (ev.invalidated && !prevEv?.invalidated) {
          effects.push({
            id: `invalidated:${runId}:${task.taskId}:${att.attempt}:${ev.evidenceId}`,
            type: 'invalidated',
            taskId: task.taskId,
            attempt: att.attempt,
            evidenceId: ev.evidenceId,
          });
        }
      }
    }
  }

  // Dependency released: when a prerequisite task just transitioned to 'verified'.
  if (newlyVerifiedIds.size > 0) {
    for (const toTask of nextRun.tasks ?? []) {
      if (toTask.removed) continue;
      for (const depId of toTask.deps ?? []) {
        if (newlyVerifiedIds.has(depId)) {
          const att = newlyVerifiedIds.get(depId);
          effects.push({
            id: `dependency_released:${runId}:${depId}->${toTask.taskId}:${att}`,
            type: 'dependency_released',
            from: depId,
            to: toTask.taskId,
          });
        }
      }
    }
  }

  // Phase completion: all active tasks in a phase are verified in nextRun and were not all verified in prevRun.
  const prevActiveTasks = (prevRun.tasks ?? []).filter(t => !t.removed);
  const nextActiveTasks = (nextRun.tasks ?? []).filter(t => !t.removed);
  for (const phase of nextRun.phases ?? []) {
    const nextInPhase = nextActiveTasks.filter(t => t.phaseId === phase.phaseId);
    if (nextInPhase.length === 0) continue;
    const allNextVerified = nextInPhase.every(t => t.status === 'verified');
    if (!allNextVerified) continue;

    const prevInPhase = prevActiveTasks.filter(t => t.phaseId === phase.phaseId);
    const allPrevVerified = prevInPhase.length > 0 && prevInPhase.every(t => t.status === 'verified');
    if (!allPrevVerified) {
      effects.push({
        id: `phase_done:${runId}:${phase.phaseId}`,
        type: 'phase_done',
        phaseId: phase.phaseId,
      });
    }
  }

  if (prevRun.outcome !== 'completed' && nextRun.outcome === 'completed') {
    effects.push({
      id: `run_done:${runId}`,
      type: 'run_done',
      outcome: nextRun.outcome,
    });
  }

  return effects;
}

/**
 * Group alerts by runId + taskId + attempt + reason, tracking open/resolved and read state.
 * Quota alerts instruct returning to the host without automatic account switching.
 *
 * @param {any} run
 * @param {{ resolvedIds?: Iterable<string>, readIds?: Iterable<string> }} [options]
 * @returns {Array<{
 *   id: string,
 *   runId: string,
 *   taskId: string,
 *   taskTitle: string,
 *   attempt: number,
 *   reason: string,
 *   notifyKind: 'human' | 'quota' | 'blocked',
 *   status: 'open' | 'resolved',
 *   open: boolean,
 *   resolved: boolean,
 *   read: boolean,
 *   message: string,
 *   actionHint: string | null,
 *   since: string,
 * }>}
 */
export function alerts(run, options = {}) {
  if (!run) return [];
  const resolvedSet = options?.resolvedIds instanceof Set
    ? options.resolvedIds
    : new Set(options?.resolvedIds ?? []);
  const readSet = options?.readIds instanceof Set
    ? options.readIds
    : new Set(options?.readIds ?? []);

  const byId = new Map();
  const runId = run.runId;

  for (const task of run.tasks ?? []) {
    if (task.removed) continue;
    for (const att of task.attempts ?? []) {
      const isCurrentAttempt = att.attempt === task.attempt;

      if (att.block) {
        const reason = att.block.reason ?? 'unknown';
        const id = `${runId}:${task.taskId}:${att.attempt}:${reason}`;
        const stillBlocked = isCurrentAttempt && task.status === 'blocked' && !resolvedSet.has(id);
        const notifyKind = reason === 'human' ? 'human' : (reason === 'quota' ? 'quota' : 'blocked');
        const message = reason === 'quota'
          ? `Cota esgotada em "${task.title}". Volte ao host para continuar; sem troca automática de conta.`
          : `Tarefa "${task.title}" bloqueada: ${BLOCK_REASON_PT[reason] ?? reason}.`;

        byId.set(id, {
          id,
          runId,
          taskId: task.taskId,
          taskTitle: task.title,
          attempt: att.attempt,
          reason,
          notifyKind,
          status: stillBlocked ? 'open' : 'resolved',
          open: stillBlocked,
          resolved: !stillBlocked,
          read: readSet.has(id),
          message,
          actionHint: reason === 'quota' ? 'return_to_host' : null,
          since: att.block.since ?? att.updatedAt ?? run.updatedAt,
        });
      }

      if (att.status === 'failed') {
        const id = `${runId}:${task.taskId}:${att.attempt}:failed`;
        const stillFailed = isCurrentAttempt && task.status === 'failed' && !resolvedSet.has(id);
        byId.set(id, {
          id,
          runId,
          taskId: task.taskId,
          taskTitle: task.title,
          attempt: att.attempt,
          reason: 'failed',
          notifyKind: 'blocked',
          status: stillFailed ? 'open' : 'resolved',
          open: stillFailed,
          resolved: !stillFailed,
          read: readSet.has(id),
          message: `Tarefa "${task.title}" falhou na tentativa ${att.attempt}.`,
          actionHint: null,
          since: att.updatedAt ?? run.updatedAt,
        });
      }
    }
  }

  return [...byId.values()];
}

/**
 * Determine which newly opened alerts should fire a local notification (at most once per transition).
 * Omits project names and file paths from notification kinds per privacy rules.
 *
 * @param {Iterable<string> | null | undefined} prevIds
 * @param {Array<{ id: string, open: boolean, read?: boolean, notifyKind: 'human'|'quota'|'blocked'|'signal' }>} alertsList
 * @param {{ notifications?: boolean, notifyKinds?: string[] } | null | undefined} prefs
 * @returns {Array<{ id: string, kind: 'human' | 'quota' | 'blocked' | 'signal', alert: any }>}
 */
export function shouldNotify(prevIds, alertsList, prefs) {
  if (!prefs || prefs.notifications === false) return [];
  const prevSet = prevIds instanceof Set ? prevIds : new Set(prevIds ?? []);
  const allowed = new Set(Array.isArray(prefs.notifyKinds) ? prefs.notifyKinds : ['human', 'quota', 'blocked', 'signal']);
  const out = [];

  for (const alert of alertsList ?? []) {
    if (!alert?.open || alert.read) continue;
    if (prevSet.has(alert.id)) continue;
    if (!allowed.has(alert.notifyKind)) continue;
    out.push({
      id: alert.id,
      kind: alert.notifyKind,
      alert,
    });
  }

  return out;
}

/**
 * Reconnection backoff in seconds: 1, 2, 4, 8, 16, 30, 30...
 * @param {number} n Zero-based retry count
 * @returns {number}
 */
export function backoff(n) {
  const step = Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
  return Math.min(30, 2 ** Math.min(step, 5));
}
