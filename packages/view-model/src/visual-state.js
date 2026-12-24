/**
 * Visual state derivation and heartbeat-based presence evaluation.
 * Pure functions, zero Node built-ins, browser-compatible.
 */

/**
 * @typedef {'initializing'|'planning'|'working'|'researching'|'coding'|'reviewing'|'testing'|'waiting_dependency'|'waiting_human'|'blocked'|'quota'|'no_signal'|'reconnecting'|'failed'|'reported'|'verified'|'cancelled'|'resting'} VisualStateId
 * @typedef {'neutral'|'active'|'warn'|'danger'|'ok'|'muted'} VisualTone
 * @typedef {'trabalho'|'repouso'|'parado'} VisualSprite
 *
 * @typedef {{
 *   state: VisualStateId,
 *   label: string,
 *   icon: string,
 *   tone: VisualTone,
 *   sprite: VisualSprite,
 *   priority: number,
 * }} VisualStateInfo
 */

/** @type {Record<VisualStateId, VisualStateInfo>} */
export const VISUAL_STATES = Object.freeze({
  initializing: Object.freeze({ state: 'initializing', label: 'Inicializando', icon: 'spark', tone: 'neutral', sprite: 'parado', priority: 15 }),
  planning: Object.freeze({ state: 'planning', label: 'Planejando', icon: 'compass', tone: 'active', sprite: 'trabalho', priority: 30 }),
  working: Object.freeze({ state: 'working', label: 'Trabalhando', icon: 'bolt', tone: 'active', sprite: 'trabalho', priority: 40 }),
  researching: Object.freeze({ state: 'researching', label: 'Investigando', icon: 'map', tone: 'active', sprite: 'trabalho', priority: 42 }),
  coding: Object.freeze({ state: 'coding', label: 'Programando', icon: 'code', tone: 'active', sprite: 'trabalho', priority: 42 }),
  reviewing: Object.freeze({ state: 'reviewing', label: 'Revisando', icon: 'search', tone: 'active', sprite: 'trabalho', priority: 42 }),
  testing: Object.freeze({ state: 'testing', label: 'Testando', icon: 'flask', tone: 'active', sprite: 'trabalho', priority: 42 }),
  waiting_dependency: Object.freeze({ state: 'waiting_dependency', label: 'Aguardando dependência', icon: 'link', tone: 'warn', sprite: 'parado', priority: 85 }),
  waiting_human: Object.freeze({ state: 'waiting_human', label: 'Aguardando você', icon: 'hand', tone: 'warn', sprite: 'parado', priority: 90 }),
  blocked: Object.freeze({ state: 'blocked', label: 'Bloqueado', icon: 'pause-circle', tone: 'warn', sprite: 'parado', priority: 85 }),
  quota: Object.freeze({ state: 'quota', label: 'Cota esgotada', icon: 'gauge', tone: 'warn', sprite: 'parado', priority: 92 }),
  no_signal: Object.freeze({ state: 'no_signal', label: 'Sem sinal', icon: 'wifi-off', tone: 'muted', sprite: 'parado', priority: 80 }),
  reconnecting: Object.freeze({ state: 'reconnecting', label: 'Reconectando', icon: 'refresh', tone: 'warn', sprite: 'parado', priority: 82 }),
  failed: Object.freeze({ state: 'failed', label: 'Falhou', icon: 'alert-triangle', tone: 'danger', sprite: 'parado', priority: 100 }),
  reported: Object.freeze({ state: 'reported', label: 'Entrega declarada', icon: 'file-check', tone: 'neutral', sprite: 'parado', priority: 60 }),
  verified: Object.freeze({ state: 'verified', label: 'Entrega verificada', icon: 'shield-check', tone: 'ok', sprite: 'parado', priority: 70 }),
  cancelled: Object.freeze({ state: 'cancelled', label: 'Cancelada', icon: 'x-circle', tone: 'muted', sprite: 'parado', priority: 75 }),
  resting: Object.freeze({ state: 'resting', label: 'Em repouso', icon: 'moon', tone: 'muted', sprite: 'repouso', priority: 20 }),
});

/**
 * Evaluate actor presence purely without altering any task state.
 * Signals 'late' when heartbeatSec (H) is declared and elapsedMs > 3 * H * 1000.
 * Without declared heartbeatSec, returns status 'unknown'.
 *
 * @param {any} run
 * @param {any} actor
 * @param {number} [nowMs]
 * @returns {{
 *   status: 'active'|'idle'|'offline'|'late'|'unknown',
 *   declared: 'active'|'idle'|'offline'|'unknown',
 *   activity: string | null,
 *   heartbeatSec: number | null,
 *   late: boolean,
 *   elapsedMs: number | null,
 *   thresholdMs: number | null,
 *   lastSeenAt: string | null,
 * }}
 */
export function presence(run, actor, nowMs = Date.now()) {
  const heartbeatSec = typeof run?.heartbeatSec === 'number' && run.heartbeatSec > 0
    ? run.heartbeatSec
    : null;
  const declared = actor?.presence ?? 'unknown';
  const activity = actor?.activity ?? null;
  const lastSeenAt = actor?.lastPresenceAt ?? actor?.lastEventAt ?? null;

  if (!heartbeatSec) {
    return {
      status: 'unknown',
      declared,
      activity,
      heartbeatSec: null,
      late: false,
      elapsedMs: null,
      thresholdMs: null,
      lastSeenAt,
    };
  }

  const thresholdMs = heartbeatSec * 3 * 1000;
  const lastMs = lastSeenAt ? Date.parse(lastSeenAt) : NaN;
  const now = typeof nowMs === 'number' && Number.isFinite(nowMs) ? nowMs : Date.now();
  const elapsedMs = Number.isFinite(lastMs) ? Math.max(0, now - lastMs) : null;
  const late = elapsedMs !== null && elapsedMs > thresholdMs;

  let status;
  if (late) {
    status = 'late';
  } else if (declared === 'unknown' || elapsedMs === null) {
    status = 'unknown';
  } else {
    status = declared;
  }

  return {
    status,
    declared,
    activity,
    heartbeatSec,
    late,
    elapsedMs,
    thresholdMs,
    lastSeenAt,
  };
}

/**
 * Resolve the primary task associated with an actor or task view.
 * @param {any} run
 * @param {any} actorOrTask
 * @returns {{ actor: any, task: any }}
 */
function resolvePair(run, actorOrTask) {
  if (!actorOrTask || typeof actorOrTask !== 'object') {
    return { actor: null, task: null };
  }
  const actors = Array.isArray(run?.actors) ? run.actors : [];
  const tasks = Array.isArray(run?.tasks) ? run.tasks : [];

  if ('taskId' in actorOrTask && 'status' in actorOrTask) {
    const task = actorOrTask;
    const actor = task.actorId ? (actors.find(a => a.actorId === task.actorId) ?? null) : null;
    return { actor, task };
  }

  if ('actorId' in actorOrTask) {
    const actor = actorOrTask;
    let task = actor.currentTaskId
      ? (tasks.find(t => t.taskId === actor.currentTaskId && !t.removed) ?? null)
      : null;

    if (!task) {
      const own = tasks.filter(t => !t.removed && t.actorId === actor.actorId);
      task = own.find(t => t.status === 'failed' || t.status === 'blocked' || t.status === 'working')
        ?? own[own.length - 1]
        ?? null;
    }
    return { actor, task };
  }

  return { actor: null, task: null };
}

/**
 * Compute one of the 18 visual states for an actor or task.
 * Failure and block states take precedence over active work.
 * Sleep ('resting') requires confirmed idle + resting presence and never triggers on missing signal.
 *
 * @param {any} run
 * @param {any} actorOrTask
 * @param {{ sourceHealth?: 'ok' | 'reconnecting' | 'lost', nowMs?: number }} [options]
 * @returns {VisualStateInfo}
 */
export function visualState(run, actorOrTask, options = {}) {
  const sourceHealth = options?.sourceHealth ?? 'ok';
  const nowMs = options?.nowMs;
  const { actor, task } = resolvePair(run, actorOrTask);

  if (!actor && !task) {
    return VISUAL_STATES.initializing;
  }

  if (sourceHealth === 'lost') return VISUAL_STATES.no_signal;
  if (sourceHealth === 'reconnecting') return VISUAL_STATES.reconnecting;

  // 1. Failures, blocks, and cancellations win over active work and sleep.
  if (task?.status === 'failed') return VISUAL_STATES.failed;

  if (task?.status === 'blocked') {
    const attempts = Array.isArray(task.attempts) ? task.attempts : [];
    const current = attempts.find(a => a.attempt === task.attempt) ?? attempts[attempts.length - 1];
    const reason = current?.block?.reason ?? 'unknown';
    if (reason === 'quota') return VISUAL_STATES.quota;
    if (reason === 'human') return VISUAL_STATES.waiting_human;
    if (reason === 'dependency') return VISUAL_STATES.waiting_dependency;
    return VISUAL_STATES.blocked;
  }

  if (task?.status === 'cancelled') return VISUAL_STATES.cancelled;

  // 2. Heartbeat timeout or offline on active work -> no_signal (never resting).
  const effectiveNowMs = nowMs ?? (run?.updatedAt ? Date.parse(run.updatedAt) : Date.now());
  const pres = actor ? presence(run, actor, effectiveNowMs) : null;
  const isTerminal = task?.status === 'verified' || task?.status === 'reported';

  if (pres?.late && !isTerminal) return VISUAL_STATES.no_signal;
  if (actor?.presence === 'offline' && task?.status === 'working') return VISUAL_STATES.no_signal;

  // 3. Verified vs reported (declared delivery).
  if (task?.status === 'verified') return VISUAL_STATES.verified;
  if (task?.status === 'reported') {
    const isResting = actor?.presence === 'idle' && actor?.activity === 'resting' && !pres?.late;
    if (isResting) {
      return Object.freeze({ ...VISUAL_STATES.reported, sprite: 'repouso' });
    }
    return VISUAL_STATES.reported;
  }

  // Etapa ainda não iniciada com pré-requisito sem verificação: o motivo da espera é conhecido.
  if (task?.status === 'planned' && actor?.presence !== 'active') {
    const byId = new Map((run?.tasks ?? []).map(t => [t.taskId, t]));
    if ((task.deps ?? []).some(id => byId.get(id)?.status !== 'verified')) return VISUAL_STATES.waiting_dependency;
  }

  // 4. Confirmed sleep only when presence is 'idle' and activity is 'resting'.
  if (actor?.presence === 'idle' && actor?.activity === 'resting' && !pres?.late) {
    return VISUAL_STATES.resting;
  }

  // 5. Active work states.
  if (task?.status === 'working' || actor?.presence === 'active') {
    switch (actor?.activity) {
      case 'planning': return VISUAL_STATES.planning;
      case 'researching': return VISUAL_STATES.researching;
      case 'coding': return VISUAL_STATES.coding;
      case 'reviewing': return VISUAL_STATES.reviewing;
      case 'testing': return VISUAL_STATES.testing;
      case 'starting': return VISUAL_STATES.initializing;
      case 'working': return VISUAL_STATES.working;
      default:
        return actor?.role === 'coordination' ? VISUAL_STATES.planning : VISUAL_STATES.working;
    }
  }

  // 6. Coordinator or planned task waiting to start.
  if (run?.outcome && !task) {
    return Object.freeze({ ...VISUAL_STATES.resting, label: 'Execução encerrada', icon: 'flag', sprite: 'parado' });
  }
  if (actor?.role === 'coordination') {
    return run?.planOpen ? VISUAL_STATES.planning : VISUAL_STATES.working;
  }

  return VISUAL_STATES.initializing;
}
