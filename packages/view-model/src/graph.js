/**
 * Dependency graph analysis, stable actor layout, and next eligible task proposal.
 * Pure functions, zero Node built-ins, browser-compatible.
 */

/**
 * Summarize review state on the current attempt of a task, distinguishing absent vs failed.
 * @param {any} task
 * @returns {'absent' | 'approved' | 'rejected' | 'not_run'}
 */
export function reviewStatus(task) {
  const attempts = Array.isArray(task?.attempts) ? task.attempts : [];
  const current = attempts.find(a => a.attempt === task?.attempt) ?? attempts[attempts.length - 1];
  const reviews = Array.isArray(current?.reviews) ? current.reviews : [];
  if (reviews.length === 0) return 'absent';
  if (reviews.some(r => r.verdict === 'FAIL')) return 'rejected';
  if (reviews.some(r => r.verdict === 'PASS')) return 'approved';
  return 'not_run';
}

/**
 * Build dependency graph (prerequisite -> task), layers, stable topological order,
 * transitive predecessors/successors, and missing dependency markers.
 *
 * @param {any} run
 */
export function graph(run) {
  const tasks = (Array.isArray(run?.tasks) ? run.tasks : []).filter(t => !t.removed);
  const indexById = new Map();
  const taskById = new Map();
  tasks.forEach((task, index) => {
    indexById.set(task.taskId, index);
    taskById.set(task.taskId, task);
  });

  const inDegree = new Map();
  const adj = new Map();
  const knownDeps = new Map();
  const missingByTask = new Map();
  const edges = [];
  const missingDeps = [];

  for (const task of tasks) {
    inDegree.set(task.taskId, 0);
    adj.set(task.taskId, []);
    knownDeps.set(task.taskId, []);
    missingByTask.set(task.taskId, []);
  }

  for (const task of tasks) {
    const deps = Array.isArray(task.deps) ? task.deps : [];
    for (const depId of deps) {
      const exists = taskById.has(depId) && depId !== task.taskId;
      edges.push({ from: depId, to: task.taskId, missing: !exists });
      if (exists) {
        adj.get(depId).push(task.taskId);
        knownDeps.get(task.taskId).push(depId);
        inDegree.set(task.taskId, inDegree.get(task.taskId) + 1);
      } else {
        missingByTask.get(task.taskId).push(depId);
        missingDeps.push({ taskId: task.taskId, depId });
      }
    }
  }

  // Stable Kahn topological sort breaking ties by original plan index.
  const queue = [];
  for (const task of tasks) {
    if (inDegree.get(task.taskId) === 0) queue.push(task.taskId);
  }
  queue.sort((a, b) => indexById.get(a) - indexById.get(b));

  const order = [];
  const layerMap = new Map();

  while (queue.length > 0) {
    const id = queue.shift();
    order.push(id);

    let layer = 0;
    for (const depId of knownDeps.get(id)) {
      layer = Math.max(layer, (layerMap.get(depId) ?? 0) + 1);
    }
    layerMap.set(id, layer);

    for (const nextId of adj.get(id)) {
      const rem = inDegree.get(nextId) - 1;
      inDegree.set(nextId, rem);
      if (rem === 0) {
        queue.push(nextId);
        queue.sort((a, b) => indexById.get(a) - indexById.get(b));
      }
    }
  }

  const hasCycle = order.length < tasks.length;
  if (hasCycle) {
    for (const task of tasks) {
      if (!layerMap.has(task.taskId)) {
        order.push(task.taskId);
        layerMap.set(task.taskId, 0);
      }
    }
  }

  /** @type {string[][]} */
  const layers = [];
  for (const id of order) {
    const l = layerMap.get(id) ?? 0;
    while (layers.length <= l) layers.push([]);
    layers[l].push(id);
  }
  for (const layerTasks of layers) {
    layerTasks.sort((a, b) => indexById.get(a) - indexById.get(b));
  }

  // Transitive predecessors and successors ordered stably by topological order.
  const topoIndex = new Map(order.map((id, idx) => [id, idx]));
  /** @type {Record<string, string[]>} */
  const predecessors = {};
  /** @type {Record<string, string[]>} */
  const successors = {};

  for (const id of order) {
    const predSet = new Set();
    for (const depId of knownDeps.get(id)) {
      predSet.add(depId);
      for (const anc of predecessors[depId] ?? []) predSet.add(anc);
    }
    predecessors[id] = [...predSet].sort((a, b) => topoIndex.get(a) - topoIndex.get(b));
  }

  for (let i = order.length - 1; i >= 0; i--) {
    const id = order[i];
    const succSet = new Set();
    for (const nextId of adj.get(id)) {
      succSet.add(nextId);
      for (const desc of successors[nextId] ?? []) succSet.add(desc);
    }
    successors[id] = [...succSet].sort((a, b) => topoIndex.get(a) - topoIndex.get(b));
  }

  const nodes = order.map((taskId) => {
    const task = taskById.get(taskId);
    const missing = missingByTask.get(taskId);
    return {
      taskId,
      task,
      index: indexById.get(taskId),
      layer: layerMap.get(taskId) ?? 0,
      deps: [...(task.deps ?? [])],
      missingDeps: [...missing],
      hasMissingDep: missing.length > 0,
      dependents: [...adj.get(taskId)].sort((a, b) => indexById.get(a) - indexById.get(b)),
      reviewState: reviewStatus(task),
    };
  });

  return {
    nodes,
    edges,
    layers,
    order,
    predecessors,
    successors,
    missingDeps,
    hasMissingDep: missingDeps.length > 0,
    hasCycle,
  };
}

const MAP_SLOTS = Object.freeze([
  { x: 0.2, y: 0.28, row: 0, col: 0 },
  { x: 0.5, y: 0.24, row: 0, col: 1 },
  { x: 0.8, y: 0.28, row: 0, col: 2 },
  { x: 0.2, y: 0.72, row: 1, col: 0 },
  { x: 0.5, y: 0.76, row: 1, col: 1 },
  { x: 0.8, y: 0.72, row: 1, col: 2 },
]);

/**
 * Compute layout mode and deterministic entry-order positions for actors.
 * Modes: empty (0), solo (1), duo (2), map (3..6), grid (7..12), virtual (>12).
 *
 * @param {any[]} actors
 */
export function layout(actors) {
  const list = Array.isArray(actors) ? actors : [];
  const count = list.length;

  /** @type {'empty' | 'solo' | 'duo' | 'map' | 'grid' | 'virtual'} */
  let mode;
  let columns = 0;
  if (count === 0) {
    mode = 'empty';
    columns = 0;
  } else if (count === 1) {
    mode = 'solo';
    columns = 1;
  } else if (count === 2) {
    mode = 'duo';
    columns = 2;
  } else if (count <= 6) {
    mode = 'map';
    columns = 3;
  } else if (count <= 12) {
    mode = 'grid';
    columns = 4;
  } else {
    mode = 'virtual';
    columns = 4;
  }

  const ordered = list
    .map((actor, rawIndex) => ({
      actor,
      order: typeof actor?.order === 'number' ? actor.order : rawIndex,
    }))
    .sort((a, b) => (a.order - b.order) || String(a.actor?.actorId ?? '').localeCompare(String(b.actor?.actorId ?? '')));

  const positions = ordered.map((entry, index) => {
    let slot;
    if (mode === 'solo') {
      slot = { x: 0.5, y: 0.5, row: 0, col: 0 };
    } else if (mode === 'duo') {
      slot = { x: index === 0 ? 0.3 : 0.7, y: 0.5, row: 0, col: index };
    } else if (mode === 'map') {
      slot = MAP_SLOTS[index];
    } else {
      const col = index % columns;
      const row = Math.floor(index / columns);
      slot = {
        x: (col + 0.5) / columns,
        y: row,
        row,
        col,
      };
    }

    return {
      actorId: entry.actor?.actorId,
      index,
      order: entry.order,
      slot,
    };
  });

  return {
    mode,
    count,
    virtualized: mode === 'virtual',
    columns,
    positions,
  };
}

/**
 * Propose the next planned task whose dependencies are all verified.
 * Pure proposal only; never launches agents automatically.
 *
 * @param {any} run
 * @returns {any | null}
 */
export function nextEligible(run) {
  if (!run || run.outcome !== null) return null;
  const tasks = (Array.isArray(run.tasks) ? run.tasks : []).filter(t => !t.removed);
  const byId = new Map(tasks.map(t => [t.taskId, t]));

  const eligible = tasks.filter((task) => {
    if (task.status !== 'planned') return false;
    const deps = Array.isArray(task.deps) ? task.deps : [];
    return deps.every((depId) => byId.get(depId)?.status === 'verified');
  });

  if (eligible.length === 0) return null;
  return eligible.find(t => t.required) ?? eligible[0];
}
