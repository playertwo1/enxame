import {
  ACTIVITY_BY_ROLE,
  createActorRegistry,
  fnv1aHex,
  formatUtc,
  inferProvider,
  inferRole,
  parseUtcMs,
  sanitizeDiskId,
  sanitizeLabel,
  sanitizeOptionalId,
} from './sanitize.js';

const KNOWN_STATUSES = new Set([
  'working',
  'waiting',
  'waiting_on',
  'needs_you',
  'parked',
  'done',
  'killed',
]);

const DONE_TAG_RE = /\[done\]/i;
const BLOCKED_TAG_RE = /\[blocked\]/i;
const QUOTA_TEXT_RE = /\b(?:cota|quota|rate[\s_-]?limit)\b/i;

/**
 * Deterministic structural equality check for plan objects (phases + tasks + open).
 * @param {unknown} value
 * @returns {string}
 */
function planSignature(value) {
  return JSON.stringify(value);
}

/**
 * Parse board.jsonl tolerating an incomplete trailing line.
 * @param {string | null | undefined} boardText
 * @returns {{ posts: Array<Record<string, any>>, hasIncompleteTail: boolean }}
 */
function parseBoardLines(boardText) {
  if (typeof boardText !== 'string' || !boardText.trim()) {
    return { posts: [], hasIncompleteTail: false };
  }
  const rawLines = boardText.split(/\r?\n/);
  // Find index of the last non-empty line so an incomplete tail can be tolerated.
  let lastNonEmpty = -1;
  for (let i = rawLines.length - 1; i >= 0; i--) {
    if (rawLines[i].trim() !== '') {
      lastNonEmpty = i;
      break;
    }
  }
  if (lastNonEmpty < 0) {
    return { posts: [], hasIncompleteTail: false };
  }

  const posts = [];
  let hasIncompleteTail = false;

  for (let i = 0; i <= lastNonEmpty; i++) {
    const line = rawLines[i].trim();
    if (!line) continue;
    try {
      const parsed = JSON.parse(line);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        posts.push(parsed);
      } else if (i === lastNonEmpty) {
        hasIncompleteTail = true;
      }
    } catch {
      hasIncompleteTail = true;
    }
  }

  return { posts, hasIncompleteTail };
}

/**
 * Build contract PlanPhase list and member -> phaseId mapping from state.threads.
 * @param {unknown} rawThreads
 * @returns {{ phases: Array<{ phaseId: string, title: string }>, memberPhase: Map<string, string> }}
 */
function buildPhases(rawThreads) {
  const phases = [];
  const memberPhase = new Map();
  if (!Array.isArray(rawThreads)) return { phases, memberPhase };

  const usedPhaseIds = new Set();
  for (let i = 0; i < rawThreads.length; i++) {
    const t = rawThreads[i];
    if (!t || typeof t !== 'object') continue;
    let phaseId = sanitizeOptionalId(t.id) ?? `phase-${i + 1}`;
    if (usedPhaseIds.has(phaseId)) {
      const base = phaseId.slice(0, 54);
      phaseId = `${base}-${fnv1aHex(String(t.id ?? i)).slice(0, 4)}`;
      let c = 2;
      while (usedPhaseIds.has(phaseId)) {
        phaseId = `${base.slice(0, 50)}-${c++}`;
      }
    }
    usedPhaseIds.add(phaseId);

    const title = /** @type {string} */ (sanitizeLabel(t.title, phaseId));
    phases.push({ phaseId, title });

    if (Array.isArray(t.members)) {
      for (const m of t.members) {
        if (typeof m === 'string' && !memberPhase.has(m)) {
          memberPhase.set(m, phaseId);
        }
      }
    }
  }

  return { phases, memberPhase };
}

/**
 * Create an in-memory translator from T3 Swarm snapshots (state.json + board.jsonl)
 * to contiguous v1 Enxame events. Never mutates or writes to the swarm directory.
 *
 * @param {{ projectId: string, runId: string, projectName?: string }} config
 */
export function createT3Adapter(config) {
  const projectId = sanitizeDiskId(config?.projectId, 't3-project');
  const runId = sanitizeDiskId(config?.runId, 't3-run');
  const projectName = /** @type {string} */ (sanitizeLabel(config?.projectName, 'T3 Swarm'));
  const coordinatorId = 'coordinator';

  const actorRegistry = createActorRegistry();
  actorRegistry.resolve('coordinator');

  let initialized = false;
  let nextSeq = 1;
  let lastTimestampMs = 0;
  let lastPlanSig = null;
  let finishedEmitted = false;
  let lastBoardSeq = 0;
  let processedLinesWithoutSeq = 0;
  let coordinatorJoined = false;
  let coordinatorPresence = null;

  /**
   * @type {Map<string, {
   *   name: string,
   *   actorId: string,
   *   taskId: string,
   *   role: string,
   *   provider: string,
   *   externalTaskId: string,
   *   attempt: number,
   *   taskStatus: 'planned' | 'working' | 'blocked' | 'reported' | 'failed' | 'cancelled',
   *   blockReason: string | null,
   *   hasDonePostInAttempt: boolean,
   *   donePostTsMs: number | null,
   *   reportedAttempt: boolean,
   *   presence: string,
   *   activity: string | null,
   *   lastInputStatus: string | null,
   * }>}
   */
  const knownMembers = new Map();

  /**
   * Ingest a T3 Swarm snapshot pair and return newly emitted contiguous v1 events.
   *
   * @param {{ stateText: string, boardText?: string, now?: string | number | Date }} input
   * @returns {{
   *   events: Array<Record<string, any>>,
   *   status: 'ok' | 'partial',
   *   unknownStatuses: string[],
   * }}
   */
  function ingest(input) {
    const events = [];
    const unknownStatusesSet = new Set();

    let state;
    try {
      state = typeof input?.stateText === 'string' && input.stateText.trim()
        ? JSON.parse(input.stateText)
        : null;
    } catch {
      state = null;
    }

    if (!state || typeof state !== 'object' || Array.isArray(state)) {
      return { events: [], status: 'partial', unknownStatuses: [] };
    }

    const { posts, hasIncompleteTail } = parseBoardLines(input?.boardText ?? '');
    const nowMs = parseUtcMs(input?.now, Date.now());
    // Primeira leitura: a execução começou em createdAt, não quando o painel abriu.
    const joinMs = initialized ? nowMs : Math.min(nowMs, parseUtcMs(state.createdAt, nowMs));

    /**
     * Emit one monotonic v1 event with exact contract keys.
     * @param {string} actorId
     * @param {string} type
     * @param {Record<string, any>} extra
     * @param {number | null | undefined} candidateMs
     */
    function emit(actorId, type, extra, candidateMs) {
      const targetMs = candidateMs != null ? candidateMs : nowMs;
      const tsMs = Math.max(lastTimestampMs, targetMs);
      lastTimestampMs = tsMs;
      events.push({
        v: 1,
        projectId,
        runId,
        seq: nextSeq++,
        at: formatUtc(tsMs),
        source: 't3-swarm',
        actorId,
        type,
        ...extra,
      });
    }

    /**
     * Emit actor.presence only when presence or activity changes.
     * @param {string} actorId
     * @param {{ presence: string, activity?: string | null }} prevState
     * @param {string} nextPresence
     * @param {string | null} nextActivity
     * @param {number | null | undefined} tsMs
     */
    function emitPresenceIfChanged(actorId, prevState, nextPresence, nextActivity, tsMs) {
      const normalizedActivity = nextActivity ?? null;
      if (prevState.presence === nextPresence && prevState.activity === normalizedActivity) {
        return;
      }
      prevState.presence = nextPresence;
      prevState.activity = normalizedActivity;
      const data = normalizedActivity
        ? { presence: nextPresence, activity: normalizedActivity }
        : { presence: nextPresence };
      emit(actorId, 'actor.presence', { data }, tsMs);
    }

    // Collect newly seen board posts since previous ingest.
    const newPosts = [];
    for (let i = 0; i < posts.length; i++) {
      const post = posts[i];
      if (Number.isInteger(post.seq)) {
        if (post.seq > lastBoardSeq) {
          lastBoardSeq = post.seq;
          newPosts.push(post);
        }
      } else if (i >= processedLinesWithoutSeq) {
        processedLinesWithoutSeq = i + 1;
        newPosts.push(post);
      }
    }

    const rawMembers = state.members && typeof state.members === 'object' && !Array.isArray(state.members)
      ? state.members
      : {};

    // Index new posts per member in order.
    /** @type {Map<string, { hasDone: boolean, doneTsMs: number | null, hasBlocked: boolean, blockedTsMs: number | null, isQuota: boolean }>} */
    const postSignals = new Map();
    for (const post of newPosts) {
      const from = typeof post.from === 'string' ? post.from : '';
      if (!from) continue;
      const text = typeof post.text === 'string' ? post.text : '';
      const tag = typeof post.tag === 'string' ? post.tag : '';
      const postTsMs = parseUtcMs(post.ts, nowMs);

      let sig = postSignals.get(from);
      if (!sig) {
        sig = { hasDone: false, doneTsMs: null, hasBlocked: false, blockedTsMs: null, isQuota: false };
        postSignals.set(from, sig);
      }
      if (DONE_TAG_RE.test(tag) || DONE_TAG_RE.test(text)) {
        sig.hasDone = true;
        sig.doneTsMs = postTsMs;
      }
      if (BLOCKED_TAG_RE.test(tag) || BLOCKED_TAG_RE.test(text)) {
        sig.hasBlocked = true;
        sig.blockedTsMs = postTsMs;
        if (QUOTA_TEXT_RE.test(text)) {
          sig.isQuota = true;
        }
      }
    }

    // 1. Initial run.started + coordinator actor.joined.
    if (!initialized) {
      const title = /** @type {string} */ (sanitizeLabel(state.title, 'T3 Swarm'));
      emit(coordinatorId, 'run.started', {
        data: {
          projectName,
          title,
          coordinatorId,
        },
      }, joinMs);

      const coordRaw = rawMembers.coordinator && typeof rawMembers.coordinator === 'object'
        ? rawMembers.coordinator
        : {};
      const coordProvider = inferProvider(coordRaw.provider, coordRaw.model);
      const coordModel = sanitizeLabel(coordRaw.model, null);
      const coordData = {
        name: 'coordinator',
        role: 'coordination',
        provider: coordProvider,
      };
      if (coordModel) coordData.modelRequested = coordModel;
      emit(coordinatorId, 'actor.joined', { data: coordData }, joinMs);

      coordinatorJoined = true;
      coordinatorPresence = { presence: 'unknown', activity: null };
      initialized = true;
    }

    // 2. Register any newly added non-coordinator members.
    const memberNames = Object.keys(rawMembers).filter(n => n !== 'coordinator');
    const newlyJoined = [];

    for (const name of memberNames) {
      const raw = rawMembers[name];
      if (!raw || typeof raw !== 'object') continue;
      if (knownMembers.has(name)) continue;

      const actorId = actorRegistry.resolve(name);
      const taskId = `task:${actorId}`;
      const role = inferRole(raw.role, name);
      const provider = inferProvider(raw.provider, raw.model);
      const modelRequested = sanitizeLabel(raw.model, null);
      const threadId = sanitizeOptionalId(raw.taskId);
      const safeName = /** @type {string} */ (sanitizeLabel(name, actorId));

      const data = {
        name: safeName,
        role,
        provider,
      };
      if (modelRequested) data.modelRequested = modelRequested;
      if (threadId) data.threadId = threadId;

      emit(actorId, 'actor.joined', { data }, joinMs);

      const info = {
        name,
        actorId,
        taskId,
        role,
        provider,
        externalTaskId: typeof raw.taskId === 'string' ? raw.taskId.trim() : '',
        attempt: 1,
        taskStatus: /** @type {'planned'} */ ('planned'),
        blockReason: null,
        hasDonePostInAttempt: false,
        donePostTsMs: null,
        reportedAttempt: false,
        presence: 'unknown',
        activity: null,
        lastInputStatus: null,
      };
      knownMembers.set(name, info);
      newlyJoined.push(info);
    }

    // 3. Emit plan.set on first ingest, when members/phases change, or when finished flips open->false.
    const { phases, memberPhase } = buildPhases(state.threads);
    const planOpen = !state.finished;
    const planTasks = [];
    for (const name of memberNames) {
      const info = knownMembers.get(name);
      if (!info) continue;
      const phaseId = memberPhase.get(name)
        ?? (typeof rawMembers[name]?.channel === 'string' && rawMembers[name].channel !== 'main'
          ? phases.find(p => p.phaseId === sanitizeOptionalId(rawMembers[name].channel))?.phaseId
          : undefined);
      /** @type {Record<string, any>} */
      const task = {
        taskId: info.taskId,
        title: sanitizeLabel(info.name, info.actorId),
        role: info.role,
        deps: [],
        required: true,
      };
      if (phaseId) task.phaseId = phaseId;
      planTasks.push(task);
    }

    const planData = phases.length > 0
      ? { open: planOpen, tasks: planTasks, phases }
      : { open: planOpen, tasks: planTasks };
    const nextPlanSig = planSignature(planData);
    if (nextPlanSig !== lastPlanSig || newlyJoined.length > 0) {
      emit(coordinatorId, 'plan.set', { data: planData }, joinMs);
      lastPlanSig = nextPlanSig;
    }

    // 4. Process per-member taskId retries and status transitions.
    for (const name of memberNames) {
      const raw = rawMembers[name];
      const info = knownMembers.get(name);
      if (!raw || typeof raw !== 'object' || !info) continue;

      const sig = postSignals.get(name) ?? null;

      // Detect non-empty taskId changing to a different non-empty taskId -> task.retried.
      const nextExtId = typeof raw.taskId === 'string' ? raw.taskId.trim() : '';
      let retriedThisIngest = false;
      if (info.externalTaskId !== '' && nextExtId !== '' && nextExtId !== info.externalTaskId) {
        if (info.taskStatus === 'planned' || info.taskStatus === 'working') {
          emit(coordinatorId, 'task.cancelled', { taskId: info.taskId, attempt: info.attempt }, nowMs);
        }
        info.attempt += 1;
        emit(coordinatorId, 'task.retried', { taskId: info.taskId, attempt: info.attempt }, nowMs);
        info.taskStatus = 'planned';
        info.blockReason = null;
        info.hasDonePostInAttempt = false;
        info.donePostTsMs = null;
        info.reportedAttempt = false;
        retriedThisIngest = true;
      }
      if (nextExtId !== '') {
        info.externalTaskId = nextExtId;
      }

      if (sig?.hasDone && !(retriedThisIngest && raw.status === 'working')) {
        info.hasDonePostInAttempt = true;
        info.donePostTsMs = sig.doneTsMs;
      }

      const memberStatus = typeof raw.status === 'string' ? raw.status.trim() : '';
      if (!KNOWN_STATUSES.has(memberStatus)) {
        if (memberStatus) unknownStatusesSet.add(memberStatus);
        continue;
      }

      // Helper to guarantee valid reducer transitions into 'working' before further steps.
      const ensureWorking = (tsMs) => {
        if (info.taskStatus === 'reported' || info.taskStatus === 'failed' || info.taskStatus === 'cancelled') {
          info.attempt += 1;
          emit(coordinatorId, 'task.retried', { taskId: info.taskId, attempt: info.attempt }, tsMs);
          info.taskStatus = 'planned';
          info.blockReason = null;
          info.hasDonePostInAttempt = false;
          info.donePostTsMs = null;
          info.reportedAttempt = false;
        }
        if (info.taskStatus === 'planned' || info.taskStatus === 'blocked') {
          const act = ACTIVITY_BY_ROLE[info.role] ?? 'working';
          emit(info.actorId, 'task.started', {
            taskId: info.taskId,
            attempt: info.attempt,
            data: { activity: act },
          }, tsMs);
          info.taskStatus = 'working';
          info.blockReason = null;
        }
      };

      switch (memberStatus) {
        case 'working': {
          const act = ACTIVITY_BY_ROLE[info.role] ?? 'working';
          ensureWorking(nowMs);
          emitPresenceIfChanged(info.actorId, info, 'active', act, nowMs);
          break;
        }

        case 'waiting':
        case 'waiting_on':
        case 'needs_you': {
          const reason = memberStatus === 'needs_you'
            ? 'human'
            : (sig?.isQuota || (info.taskStatus === 'blocked' && info.blockReason === 'quota' && !sig?.hasBlocked)
                ? 'quota' : 'dependency');
          const tsMs = (memberStatus === 'waiting_on' && sig?.hasBlocked && sig.blockedTsMs != null)
            ? sig.blockedTsMs
            : nowMs;

          if (info.taskStatus === 'reported' || info.taskStatus === 'failed' || info.taskStatus === 'cancelled') {
            info.attempt += 1;
            emit(coordinatorId, 'task.retried', { taskId: info.taskId, attempt: info.attempt }, tsMs);
            info.taskStatus = 'planned';
            info.blockReason = null;
            info.reportedAttempt = false;
          }
          if (info.taskStatus === 'planned' || (info.taskStatus === 'blocked' && info.blockReason !== reason)) {
            ensureWorking(tsMs);
          }
          if (info.taskStatus !== 'blocked') {
            emit(info.actorId, 'task.blocked', {
              taskId: info.taskId,
              attempt: info.attempt,
              data: { reason },
            }, tsMs);
            info.taskStatus = 'blocked';
            info.blockReason = reason;
          }
          emitPresenceIfChanged(info.actorId, info, 'idle', null, tsMs);
          break;
        }

        case 'done': {
          const tsMs = sig?.hasDone && sig.doneTsMs != null ? sig.doneTsMs : nowMs;
          if (info.taskStatus !== 'reported') {
            ensureWorking(tsMs);
            emit(info.actorId, 'task.reported', {
              taskId: info.taskId,
              attempt: info.attempt,
            }, tsMs);
            info.taskStatus = 'reported';
            info.reportedAttempt = true;
            info.blockReason = null;
          }
          emitPresenceIfChanged(info.actorId, info, 'idle', null, tsMs);
          break;
        }

        case 'parked': {
          const tsMs = (sig?.hasDone && sig.doneTsMs != null)
            ? sig.doneTsMs
            : (info.donePostTsMs ?? nowMs);
          const shouldReport = (info.hasDonePostInAttempt || info.reportedAttempt)
            && info.taskStatus !== 'reported'
            && info.taskStatus !== 'cancelled'
            && info.taskStatus !== 'failed';

          if (shouldReport) {
            ensureWorking(tsMs);
            emit(info.actorId, 'task.reported', {
              taskId: info.taskId,
              attempt: info.attempt,
            }, tsMs);
            info.taskStatus = 'reported';
            info.reportedAttempt = true;
            info.blockReason = null;
          }
          emitPresenceIfChanged(info.actorId, info, 'idle', 'resting', tsMs);
          break;
        }

        case 'killed': {
          if (info.taskStatus !== 'cancelled') {
            if (info.taskStatus === 'failed') {
              info.attempt += 1;
              emit(coordinatorId, 'task.retried', { taskId: info.taskId, attempt: info.attempt }, nowMs);
              info.taskStatus = 'planned';
            }
            emit(coordinatorId, 'task.cancelled', {
              taskId: info.taskId,
              attempt: info.attempt,
            }, nowMs);
            info.taskStatus = 'cancelled';
            info.blockReason = null;
          }
          emitPresenceIfChanged(info.actorId, info, 'offline', null, nowMs);
          break;
        }
      }

      info.lastInputStatus = memberStatus;
    }

    // 5. Coordinator presence if present in state.members.
    if (coordinatorJoined && rawMembers.coordinator && typeof rawMembers.coordinator === 'object') {
      const cStatus = rawMembers.coordinator.status;
      if (cStatus === 'working') {
        emitPresenceIfChanged(coordinatorId, coordinatorPresence, 'active', 'planning', nowMs);
      } else if (cStatus === 'parked') {
        emitPresenceIfChanged(coordinatorId, coordinatorPresence, 'idle', 'resting', nowMs);
      } else if (cStatus === 'killed') {
        emitPresenceIfChanged(coordinatorId, coordinatorPresence, 'offline', null, nowMs);
      }
    }

    // 6. Run completion when state.finished becomes true (never implies verification).
    if (state.finished === true && !finishedEmitted) {
      const coordPost = postSignals.get('coordinator');
      const finishTsMs = coordPost?.hasDone && coordPost.doneTsMs != null ? coordPost.doneTsMs : nowMs;
      emit(coordinatorId, 'run.finished', { data: { outcome: 'completed' } }, finishTsMs);
      finishedEmitted = true;
    }

    return {
      events,
      status: hasIncompleteTail ? 'partial' : 'ok',
      unknownStatuses: [...unknownStatusesSet],
    };
  }

  return { ingest };
}
