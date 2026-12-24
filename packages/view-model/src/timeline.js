/**
 * Event timeline filtering (accent-insensitive pt-BR generation) and immutable live cursor.
 * Pure functions, zero Node built-ins, browser-compatible.
 */

const NON_ASCII_RE = /[^\x00-\x7f]/;
const foldCache = new Map();

/**
 * Fast accent-insensitive lowercase folding with small bounded memoization.
 * @param {unknown} value
 * @returns {string}
 */
export function foldForSearch(value) {
  const s = String(value ?? '');
  if (!NON_ASCII_RE.test(s)) return s.toLowerCase();
  const cached = foldCache.get(s);
  if (cached !== undefined) return cached;
  const folded = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  if (foldCache.size >= 4096) foldCache.clear();
  foldCache.set(s, folded);
  return folded;
}

const OUTCOME_PT = {
  completed: 'concluída',
  failed: 'falhou',
  cancelled: 'cancelada',
};

const DECISION_REASON_PT = {
  simple: 'tarefa simples',
  coupled: 'alto acoplamento',
  high_risk: 'alto risco',
  no_subagent: 'sem subagente disponível',
  user_request: 'pedido do usuário',
  independent_parts: 'partes independentes',
  saves_context: 'economia de contexto',
  parallel: 'trabalho paralelo',
  independent_review: 'revisão independente',
};

const ROLE_PT = {
  coordination: 'coordenação',
  code: 'código',
  review: 'revisão',
  test: 'testes',
  design: 'design',
  build: 'build',
  handoff: 'passagem de tarefa',
  research: 'pesquisa',
  docs: 'documentação',
  security: 'segurança',
  bugfix: 'correção de falhas',
  release: 'distribuição',
};

const PRESENCE_PT = {
  active: 'ativo',
  idle: 'em repouso',
  offline: 'offline',
  unknown: 'desconhecido',
};

const ACTIVITY_PT = {
  starting: 'iniciando',
  planning: 'planejando',
  working: 'trabalhando',
  researching: 'pesquisando',
  coding: 'codificando',
  reviewing: 'revisando',
  testing: 'testando',
  resting: 'descansando',
};

const BLOCK_REASON_PT = {
  dependency: 'dependência pendente',
  human: 'aguardando você',
  permission: 'aguardando permissão',
  quota: 'cota esgotada',
  environment: 'ambiente indisponível',
  unknown: 'motivo desconhecido',
};

const INVALID_REASON_PT = {
  revision_changed: 'revisão alterada',
  artifact_changed: 'artefato alterado',
  artifact_missing: 'artefato ausente',
  check_failed: 'checagem falhou',
  superseded: 'substituída',
};

/**
 * Classify an event into semantic filter kinds.
 * @param {any} ev
 * @returns {string[]}
 */
export function classifyEventKinds(ev) {
  switch (ev?.type) {
    case 'task.failed':
      return ['failure'];
    case 'evidence.invalidated':
      return ['failure', 'evidence'];
    case 'review.completed':
      return ev.data?.verdict === 'FAIL' ? ['failure', 'evidence'] : ['evidence'];
    case 'task.blocked': {
      const reason = ev.data?.reason;
      if (reason === 'human' || reason === 'permission' || reason === 'quota') {
        return ['intervention', 'block'];
      }
      return ['block'];
    }
    case 'task.cancelled':
    case 'task.retried':
      return ['intervention'];
    case 'evidence.recorded':
    case 'task.verified':
    case 'task.reported':
      return ['evidence'];
    case 'plan.set':
    case 'task.planned':
    case 'decision.recorded':
      return ['plan'];
    case 'run.finished':
      if (ev.data?.outcome === 'failed') return ['failure', 'lifecycle'];
      if (ev.data?.outcome === 'cancelled') return ['intervention', 'lifecycle'];
      return ['lifecycle'];
    case 'actor.presence':
      return ['presence'];
    default:
      return ['lifecycle'];
  }
}

/**
 * Format a pt-BR summary sentence from contract fields only.
 * @param {any} ev
 * @param {Map<string, string>} actorNames
 * @param {Map<string, string>} taskTitles
 * @returns {string}
 */
export function formatEventSummary(ev, actorNames, taskTitles) {
  const actor = actorNames.get(ev.actorId) ?? ev.actorId;
  const task = ev.taskId ? (taskTitles.get(ev.taskId) ?? ev.taskId) : '';
  const data = ev.data ?? {};

  switch (ev.type) {
    case 'run.started':
      return `Execução "${data.title}" iniciada em ${data.projectName}.`;
    case 'run.finished':
      return `Execução encerrada (${OUTCOME_PT[data.outcome] ?? data.outcome}).`;
    case 'decision.recorded':
      return `Modo ${data.mode === 'solo' ? 'direto' : 'delegado'} registrado (${DECISION_REASON_PT[data.reason] ?? data.reason}).`;
    case 'plan.set': {
      const count = Array.isArray(data.tasks) ? data.tasks.length : 0;
      return `Plano atualizado com ${count} tarefa(s)${data.open ? ' (escopo aberto)' : ''}.`;
    }
    case 'actor.joined':
      return `${data.name} entrou como ${ROLE_PT[data.role] ?? data.role} (${data.provider}).`;
    case 'actor.presence': {
      const pres = PRESENCE_PT[data.presence] ?? data.presence;
      const act = data.activity ? ` (${ACTIVITY_PT[data.activity] ?? data.activity})` : '';
      return `${actor} está ${pres}${act}.`;
    }
    case 'task.planned':
      return `Tarefa "${data.title}" adicionada ao plano (${ROLE_PT[data.role] ?? data.role}).`;
    case 'task.started':
      return `${actor} iniciou "${task}" (tentativa ${ev.attempt}).`;
    case 'task.blocked': {
      const waiting = data.waitingOn ? ` (${taskTitles.get(data.waitingOn) ?? data.waitingOn})` : '';
      return `"${task}" bloqueada: ${BLOCK_REASON_PT[data.reason] ?? data.reason}${waiting}.`;
    }
    case 'task.reported':
      return `${actor} declarou entrega em "${task}" (tentativa ${ev.attempt}).`;
    case 'task.failed':
      return `"${task}" falhou na tentativa ${ev.attempt}.`;
    case 'task.cancelled':
      return `"${task}" foi cancelada na tentativa ${ev.attempt}.`;
    case 'task.retried':
      return `Nova tentativa (${ev.attempt}) aberta para "${task}".`;
    case 'task.verified':
      return `Entrega verificada em "${task}" (revisão ${String(data.revision ?? '').slice(0, 7)}).`;
    case 'evidence.recorded':
      return `Evidência "${data.label}" (${data.kind}) registrada com resultado ${data.result}.`;
    case 'evidence.invalidated':
      return `Evidência ${ev.evidenceId} invalidada em "${task}": ${INVALID_REASON_PT[data.reason] ?? data.reason}.`;
    case 'review.completed':
      return `Revisão ${data.independent ? 'independente ' : ''}concluída em "${task}": ${data.verdict}.`;
    default:
      return `${ev.type} por ${actor}.`;
  }
}

/**
 * Filter and format contract events into pt-BR timeline entries.
 * Optimized for < 50 ms on 10,000 events.
 *
 * @param {any[]} events
 * @param {any} run
 * @param {{ text?: string, actorId?: string, phaseId?: string, kinds?: string[] }} [filters]
 * @returns {{
 *   items: Array<{
 *     seq: number,
 *     at: string,
 *     type: string,
 *     actorId: string,
 *     taskId: string | null,
 *     phaseId: string | null,
 *     kind: string,
 *     kinds: string[],
 *     summary: string,
 *     event: any,
 *   }>,
 *   total: number,
 *   filtered: number,
 * }}
 */
export function timeline(events, run, filters = {}) {
  const list = Array.isArray(events) ? events : [];
  const actorNames = new Map();
  const taskTitles = new Map();
  const taskPhases = new Map();

  if (Array.isArray(run?.actors)) {
    for (let i = 0; i < run.actors.length; i++) {
      const a = run.actors[i];
      if (a?.actorId) actorNames.set(a.actorId, a.name ?? a.actorId);
    }
  }
  if (Array.isArray(run?.tasks)) {
    for (let i = 0; i < run.tasks.length; i++) {
      const t = run.tasks[i];
      if (t?.taskId) {
        taskTitles.set(t.taskId, t.title ?? t.taskId);
        if (t.phaseId) taskPhases.set(t.taskId, t.phaseId);
      }
    }
  }

  const filterActorId = filters?.actorId || null;
  const filterPhaseId = filters?.phaseId || null;
  const kindsList = Array.isArray(filters?.kinds) && filters.kinds.length > 0 ? filters.kinds : null;
  const kindSet = kindsList ? new Set(kindsList) : null;
  const rawText = typeof filters?.text === 'string' ? filters.text.trim() : '';
  const query = rawText ? foldForSearch(rawText) : '';

  const items = [];

  for (let i = 0; i < list.length; i++) {
    const ev = list[i];
    if (!ev || typeof ev !== 'object') continue;

    // Keep fallback actor/task labels updated from stream when run snapshot is partial/absent.
    if (ev.type === 'actor.joined' && ev.data?.name && !actorNames.has(ev.actorId)) {
      actorNames.set(ev.actorId, ev.data.name);
    } else if (ev.type === 'task.planned' && ev.taskId) {
      if (ev.data?.title && !taskTitles.has(ev.taskId)) taskTitles.set(ev.taskId, ev.data.title);
      if (ev.data?.phaseId && !taskPhases.has(ev.taskId)) taskPhases.set(ev.taskId, ev.data.phaseId);
    } else if (ev.type === 'plan.set' && Array.isArray(ev.data?.tasks)) {
      for (let j = 0; j < ev.data.tasks.length; j++) {
        const pt = ev.data.tasks[j];
        if (!taskTitles.has(pt.taskId)) taskTitles.set(pt.taskId, pt.title);
        if (pt.phaseId && !taskPhases.has(pt.taskId)) taskPhases.set(pt.taskId, pt.phaseId);
      }
    }

    if (filterActorId && ev.actorId !== filterActorId) continue;

    const evTaskId = ev.taskId ?? null;
    const evPhaseId = evTaskId
      ? (taskPhases.get(evTaskId) ?? null)
      : (ev.type === 'task.planned' ? (ev.data?.phaseId ?? null) : null);

    if (filterPhaseId) {
      if (ev.type === 'plan.set') {
        const matchesPhase = Array.isArray(ev.data?.phases) && ev.data.phases.some(p => p.phaseId === filterPhaseId);
        if (!matchesPhase) continue;
      } else if (evPhaseId !== filterPhaseId) {
        continue;
      }
    }

    const kinds = classifyEventKinds(ev);
    if (kindSet) {
      let matchedKind = false;
      for (let k = 0; k < kinds.length; k++) {
        if (kindSet.has(kinds[k])) {
          matchedKind = true;
          break;
        }
      }
      if (!matchedKind) continue;
    }

    const summary = formatEventSummary(ev, actorNames, taskTitles);

    if (query) {
      const foldedSummary = foldForSearch(summary);
      if (!foldedSummary.includes(query)) {
        const actorName = actorNames.get(ev.actorId) ?? '';
        const taskTitle = evTaskId ? (taskTitles.get(evTaskId) ?? '') : '';
        const extra = `${ev.type} ${ev.actorId} ${actorName} ${evTaskId ?? ''} ${taskTitle}`;
        if (!foldForSearch(extra).includes(query)) continue;
      }
    }

    items.push({
      seq: ev.seq,
      at: ev.at,
      type: ev.type,
      actorId: ev.actorId,
      taskId: evTaskId,
      phaseId: evPhaseId,
      kind: kinds[0],
      kinds,
      summary,
      event: ev,
    });
  }

  return {
    items,
    total: list.length,
    filtered: items.length,
  };
}

/**
 * Create an immutable live cursor state { received, shown, paused }.
 * @param {{ received?: number, shown?: number, paused?: boolean }} [initial]
 * @returns {Readonly<{ received: number, shown: number, paused: boolean }>}
 */
export function createLiveCursor(initial = {}) {
  const received = Math.max(0, Math.trunc(initial?.received ?? 0));
  const paused = Boolean(initial?.paused ?? false);
  const shown = Math.max(0, Math.min(received, Math.trunc(initial?.shown ?? (paused ? 0 : received))));
  return Object.freeze({ received, shown, paused });
}

/**
 * Pause the live cursor, pinning `shown` while new events keep advancing `received`.
 * @param {{ received: number, shown: number, paused: boolean }} cursor
 */
export function pauseCursor(cursor) {
  return Object.freeze({
    received: cursor.received,
    shown: cursor.shown,
    paused: true,
  });
}

/**
 * Resume live tailing, catching `shown` up to `received` in a single batch.
 * @param {{ received: number, shown: number, paused: boolean }} cursor
 */
export function resumeCursor(cursor) {
  return Object.freeze({
    received: cursor.received,
    shown: cursor.received,
    paused: false,
  });
}

/**
 * Record a newly received event sequence number.
 * @param {{ received: number, shown: number, paused: boolean }} cursor
 * @param {number} seq
 */
export function receiveCursor(cursor, seq) {
  const nextReceived = Math.max(cursor.received, Math.trunc(seq));
  return Object.freeze({
    received: nextReceived,
    shown: cursor.paused ? cursor.shown : nextReceived,
    paused: cursor.paused,
  });
}

/**
 * Seek the displayed cursor to a historical sequence within [0, received].
 * @param {{ received: number, shown: number, paused: boolean }} cursor
 * @param {number} seq
 */
export function seekCursor(cursor, seq) {
  const target = Math.max(0, Math.min(cursor.received, Math.trunc(seq)));
  return Object.freeze({
    received: cursor.received,
    shown: target,
    paused: target < cursor.received ? true : cursor.paused,
  });
}

/**
 * Count unseen events accumulated while paused or viewing history.
 * @param {{ received: number, shown: number }} cursor
 * @returns {number}
 */
export function cursorNewCount(cursor) {
  return Math.max(0, cursor.received - cursor.shown);
}

export const liveCursor = Object.freeze({
  create: createLiveCursor,
  pause: pauseCursor,
  resume: resumeCursor,
  receive: receiveCursor,
  seek: seekCursor,
  newCount: cursorNewCount,
});
