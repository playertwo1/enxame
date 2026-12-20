const statuses = ['planned', 'working', 'blocked', 'reported', 'verified', 'failed', 'cancelled'];
const restricted = new Set(['plan.set', 'task.planned', 'task.verified', 'evidence.invalidated', 'run.finished']);
const transitions = {
  'task.started': ['working', ['planned', 'blocked']],
  'task.blocked': ['blocked', ['planned', 'working']],
  'task.reported': ['reported', ['working']],
  'task.failed': ['failed', ['working', 'blocked', 'reported']],
  'task.cancelled': ['cancelled', ['planned', 'working', 'blocked', 'reported']],
};

function attempt(number, at) {
  return { attempt: number, status: 'planned', actorId: null, block: null, startedAt: null,
    updatedAt: at, evidence: [], reviews: [], verifiedBy: null };
}

function checkGraph(items, id, dependencies) {
  const remaining = new Map();
  const dependents = new Map();
  for (const item of items) {
    const key = id(item);
    if (remaining.has(key)) return 'duplicate_id';
    remaining.set(key, dependencies(item).length);
    dependents.set(key, []);
  }
  const ready = [];
  for (const item of items) {
    const key = id(item);
    const deps = dependencies(item);
    if (!deps.length) ready.push(key);
    for (const dep of deps) {
      if (!dependents.has(dep)) return 'unknown_dependency';
      dependents.get(dep).push(key);
    }
  }
  for (let i = 0; i < ready.length; i++) {
    for (const key of dependents.get(ready[i])) {
      const count = remaining.get(key) - 1;
      remaining.set(key, count);
      if (!count) ready.push(key);
    }
  }
  return ready.length === items.length ? null : 'cycle';
}

/** Mutable projection owned by a single reader. Semantic checks precede mutations. */
export function createReducer() {
  const tasks = new Map();
  const actors = new Map();
  const evidenceIds = new Set();
  const tasksByActor = new Map();
  let run = null;

  function count(task, delta) {
    if (task.removed) return;
    run.progress.byStatus[task.status] += delta;
    if (task.required) {
      run.progress.required += delta;
      if (task.status === 'verified') run.progress.verified += delta;
    }
  }

  function addTask(plan, event) {
    const task = { ...plan, status: 'planned', attempt: 1, attempts: [attempt(1, event.at)],
      actorId: null, updatedAt: event.at, updatedSeq: event.seq, removed: false };
    tasks.set(plan.taskId, task);
    run.tasks.push(task);
    count(task, 1);
  }

  function activeTask(actorId, taskId, active) {
    if (!actorId) return;
    if (!tasksByActor.has(actorId)) tasksByActor.set(actorId, new Set());
    const activeIds = tasksByActor.get(actorId);
    if (active) activeIds.add(taskId);
    else activeIds.delete(taskId);
    const actor = actors.get(actorId);
    if (actor) actor.currentTaskId = active ? taskId : (activeIds.values().next().value ?? null);
  }

  function touch(task, current, event) {
    task.updatedAt = current.updatedAt = event.at;
    task.updatedSeq = event.seq;
  }

  function update(task, current, status, event) {
    count(task, -1);
    if (task.status === 'working') activeTask(task.actorId, task.taskId, false);
    task.status = current.status = status;
    task.actorId = current.actorId;
    if (status === 'working' && !task.removed) activeTask(task.actorId, task.taskId, true);
    if (status !== 'blocked') current.block = null;
    touch(task, current, event);
    count(task, 1);
  }

  function setPlan(event) {
    const { tasks: plans, phases = [], open } = event.data;
    const error = checkGraph(plans, task => task.taskId, task => task.deps)
      ?? checkGraph(phases, phase => phase.phaseId, phase => phase.parentId ? [phase.parentId] : []);
    if (error) return error;
    const phaseIds = new Set(phases.map(phase => phase.phaseId));
    if (plans.some(plan => plan.phaseId && !phaseIds.has(plan.phaseId))) return 'unknown_phase';
    const before = run.progress.required;
    const plansById = new Map(plans.map(plan => [plan.taskId, plan]));
    for (const task of tasks.values()) {
      count(task, -1);
      const wasRemoved = task.removed;
      const plan = plansById.get(task.taskId);
      task.removed = !plan;
      if (plan) {
        delete task.phaseId;
        delete task.checkpoint;
        Object.assign(task, plan);
        plansById.delete(task.taskId);
      }
      if (wasRemoved !== task.removed && task.status === 'working') {
        activeTask(task.actorId, task.taskId, !task.removed);
      }
      count(task, 1);
    }
    for (const plan of plansById.values()) addTask(plan, event);
    run.phases = phases;
    run.planOpen = open;
    run.planChanges.push({ seq: event.seq, at: event.at, before, after: run.progress.required });
    return null;
  }

  function taskEvent(event) {
    const { type, taskId, evidenceId, data, actorId, at, seq } = event;
    const task = tasks.get(taskId);
    if (!task) return 'unknown_task';
    // Evidence from historical attempts remains available for invalidation.
    if (task.removed && type !== 'evidence.invalidated') return 'unknown_task';
    if (type === 'task.retried') {
      if (event.attempt !== task.attempt + 1) return 'invalid_attempt';
      if (!['blocked', 'reported', 'failed', 'cancelled'].includes(task.status)) return 'invalid_transition';
      const next = attempt(event.attempt, at);
      task.attempts.push(next);
      task.attempt = event.attempt;
      update(task, next, 'planned', event);
      return null;
    }
    const current = task.attempts[event.attempt - 1];
    if (!current || (event.attempt !== task.attempt && type !== 'evidence.invalidated')) return 'invalid_attempt';
    const proof = evidenceId && current.evidence.find(item => item.evidenceId === evidenceId);
    switch (type) {
      case 'evidence.recorded':
        if (evidenceIds.has(evidenceId)) return 'duplicate_evidence';
        evidenceIds.add(evidenceId);
        current.evidence.push({ evidenceId, ...data, actorId, seq, at, invalidated: null });
        break;
      case 'evidence.invalidated':
        if (!proof || proof.invalidated) return 'invalid_evidence';
        proof.invalidated = { ...data, seq, at };
        if (current.verifiedBy === evidenceId && current.status === 'verified') {
          current.verifiedBy = null;
          if (current.attempt === task.attempt) update(task, current, 'reported', event);
          else current.status = 'reported';
        }
        if (current.attempt !== task.attempt) {
          current.updatedAt = at;
          return null;
        }
        break;
      case 'review.completed':
        current.reviews.push({ ...data, actorId, seq, at });
        break;
      case 'task.verified':
        if (task.status !== 'reported') return 'invalid_transition';
        if (!proof || proof.result !== 'PASS' || proof.invalidated || proof.revision !== data.revision) return 'invalid_evidence';
        if (current.reviews.some(review => review.verdict === 'FAIL')) return 'review_failed';
        current.verifiedBy = evidenceId;
        update(task, current, 'verified', event);
        return null;
      default: {
        const [status, from] = transitions[type];
        if (!from.includes(task.status)) return 'invalid_transition';
        if (evidenceId && !proof) return 'invalid_evidence';
        if (data?.waitingOn && (!tasks.has(data.waitingOn) || tasks.get(data.waitingOn).removed)) return 'unknown_dependency';
        if (status === 'working') {
          current.actorId = actorId;
          current.startedAt ??= at;
        }
        if (status === 'blocked') current.block = { ...data, since: at };
        update(task, current, status, event);
        return null;
      }
    }
    touch(task, current, event);
    return null;
  }

  function applyEvent(event) {
    const { projectId, runId, source, data, type, actorId, at, seq } = event;
    if (!run) {
      if (type !== 'run.started' || seq !== 1) return 'run_not_started';
      run = { projectId, runId, source, projectName: data.projectName, title: data.title,
        coordinatorId: data.coordinatorId, startedAt: at, updatedAt: at, heartbeatSec: data.heartbeatSec ?? null,
        outcome: null, decision: null, actors: [], tasks: [], phases: [], planOpen: false, planChanges: [],
        progress: { verified: 0, required: 0, percent: 0, byStatus: Object.fromEntries(statuses.map(status => [status, 0])) },
        rejections: [] };
      return null;
    }
    if (restricted.has(type) && actorId !== run.coordinatorId) return 'unauthorized';
    switch (type) {
      case 'run.started': return 'run_already_started';
      case 'run.finished':
        if (run.outcome) return 'run_already_finished';
        run.outcome = data.outcome;
        return null;
      case 'decision.recorded':
        run.decision = { ...data, seq };
        return null;
      case 'plan.set': return setPlan(event);
      case 'actor.joined': {
        if (actors.has(actorId)) return 'duplicate_actor';
        const actor = { actorId, name: data.name, role: data.role, provider: data.provider,
          modelRequested: data.modelRequested ?? null, modelConfirmed: data.modelConfirmed ?? null,
          threadId: data.threadId ?? null, presence: 'unknown', activity: null, lastEventAt: at,
          lastPresenceAt: null, currentTaskId: tasksByActor.get(actorId)?.values().next().value ?? null,
          order: run.actors.length };
        actors.set(actorId, actor);
        run.actors.push(actor);
        return null;
      }
      case 'actor.presence': {
        const actor = actors.get(actorId);
        if (!actor) return 'unknown_actor';
        actor.presence = data.presence;
        actor.activity = data.activity ?? null;
        actor.lastPresenceAt = at;
        return null;
      }
      case 'task.planned': {
        if (tasks.has(event.taskId)) return 'duplicate_id';
        if (data.deps.some(dep => !tasks.has(dep) || tasks.get(dep).removed)) return 'unknown_dependency';
        if (data.phaseId && !run.phases.some(phase => phase.phaseId === data.phaseId)) return 'unknown_phase';
        addTask({ taskId: event.taskId, ...data }, event);
        return null;
      }
      default: return taskEvent(event);
    }
  }

  const rejections = [];
  return {
    get run() { return run; },
    apply(event) {
      const error = applyEvent(event);
      if (error) {
        rejections.push({ seq: event.seq, code: error });
      } else {
        const actor = actors.get(event.actorId);
        if (actor) {
          actor.lastEventAt = event.at;
          if (event.type === 'task.started' && event.data?.activity) actor.activity = event.data.activity;
        }
        run.updatedAt = event.at;
        const { required, verified } = run.progress;
        run.progress.percent = run.planOpen ? null : required ? 100 * verified / required : 0;
      }
      if (run) run.rejections = rejections;
      return error;
    },
  };
}
