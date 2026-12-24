/**
 * Offline snapshot exporters (JSON and self-contained escaped dark HTML).
 * Pure functions, zero Node built-ins, browser-compatible.
 */

import { createReader, PROHIBITED_FIELDS } from '@enxame/core';
import { graph, reviewStatus } from './graph.js';
import { timeline } from './timeline.js';
import { visualState } from './visual-state.js';

const PROHIBITED_SET = new Set(PROHIBITED_FIELDS);
const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|gif|webp|jpeg|svg\+xml);base64,[A-Za-z0-9+/=]+$/i;

const EVENT_KEYS = new Set([
  'v', 'projectId', 'runId', 'seq', 'at', 'source', 'actorId', 'type',
  'taskId', 'attempt', 'status', 'evidenceId', 'data',
]);

const PLAN_TASK_KEYS = new Set(['taskId', 'title', 'role', 'deps', 'required', 'phaseId', 'checkpoint']);
const PLAN_PHASE_KEYS = new Set(['phaseId', 'title', 'parentId']);

/**
 * Pick only whitelisted keys from an object, stripping prohibited or unknown properties.
 * @param {any} obj
 * @param {Set<string>} allowedKeys
 */
function pickKeys(obj, allowedKeys) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {};
  /** @type {Record<string, any>} */
  const out = {};
  for (const key of Object.keys(obj)) {
    if (PROHIBITED_SET.has(key)) continue;
    if (allowedKeys.has(key) && obj[key] !== undefined) {
      out[key] = obj[key];
    }
  }
  return out;
}

/**
 * Sanitize an event object strictly to v1 contract fields.
 * @param {any} ev
 */
function sanitizeEvent(ev) {
  const base = pickKeys(ev, EVENT_KEYS);
  if (ev?.data && typeof ev.data === 'object') {
    if (ev.type === 'plan.set') {
      const data = {};
      if (typeof ev.data.open === 'boolean') data.open = ev.data.open;
      if (Array.isArray(ev.data.tasks)) {
        data.tasks = ev.data.tasks.map(t => pickKeys(t, PLAN_TASK_KEYS));
      }
      if (Array.isArray(ev.data.phases)) {
        data.phases = ev.data.phases.map(p => pickKeys(p, PLAN_PHASE_KEYS));
      }
      base.data = data;
    } else {
      const cleanData = {};
      for (const k of Object.keys(ev.data)) {
        if (!PROHIBITED_SET.has(k) && ev.data[k] !== undefined) {
          cleanData[k] = ev.data[k];
        }
      }
      base.data = cleanData;
    }
  }
  return base;
}

/**
 * Sanitize a RunView projection strictly to contract fields.
 * @param {any} run
 */
function sanitizeRun(run) {
  if (!run || typeof run !== 'object') return null;
  return {
    projectId: run.projectId,
    runId: run.runId,
    source: run.source,
    projectName: run.projectName,
    title: run.title,
    coordinatorId: run.coordinatorId,
    startedAt: run.startedAt,
    updatedAt: run.updatedAt,
    heartbeatSec: run.heartbeatSec ?? null,
    outcome: run.outcome ?? null,
    decision: run.decision
      ? { mode: run.decision.mode, reason: run.decision.reason, seq: run.decision.seq }
      : null,
    actors: (run.actors ?? []).map(a => ({
      actorId: a.actorId,
      name: a.name,
      role: a.role,
      provider: a.provider,
      modelRequested: a.modelRequested ?? null,
      modelConfirmed: a.modelConfirmed ?? null,
      threadId: a.threadId ?? null,
      presence: a.presence,
      activity: a.activity ?? null,
      lastEventAt: a.lastEventAt,
      lastPresenceAt: a.lastPresenceAt ?? null,
      currentTaskId: a.currentTaskId ?? null,
      order: a.order,
    })),
    tasks: (run.tasks ?? []).map(t => ({
      taskId: t.taskId,
      title: t.title,
      role: t.role,
      deps: [...(t.deps ?? [])],
      required: Boolean(t.required),
      ...(t.phaseId !== undefined ? { phaseId: t.phaseId } : {}),
      ...(t.checkpoint !== undefined ? { checkpoint: t.checkpoint } : {}),
      status: t.status,
      attempt: t.attempt,
      attempts: (t.attempts ?? []).map(att => ({
        attempt: att.attempt,
        status: att.status,
        actorId: att.actorId ?? null,
        block: att.block
          ? {
            reason: att.block.reason,
            ...(att.block.waitingOn !== undefined ? { waitingOn: att.block.waitingOn } : {}),
            since: att.block.since,
          }
          : null,
        startedAt: att.startedAt ?? null,
        updatedAt: att.updatedAt,
        evidence: (att.evidence ?? []).map(e => ({
          evidenceId: e.evidenceId,
          kind: e.kind,
          result: e.result,
          label: e.label,
          ...(e.revision !== undefined ? { revision: e.revision } : {}),
          ...(e.artifact !== undefined ? { artifact: e.artifact } : {}),
          ...(e.artifactSha256 !== undefined ? { artifactSha256: e.artifactSha256 } : {}),
          ...(e.exitCode !== undefined ? { exitCode: e.exitCode } : {}),
          actorId: e.actorId,
          seq: e.seq,
          at: e.at,
          invalidated: e.invalidated
            ? {
              reason: e.invalidated.reason,
              seq: e.invalidated.seq,
              at: e.invalidated.at,
              ...(e.invalidated.revision !== undefined ? { revision: e.invalidated.revision } : {}),
            }
            : null,
        })),
        reviews: (att.reviews ?? []).map(r => ({
          verdict: r.verdict,
          independent: Boolean(r.independent),
          ...(r.revision !== undefined ? { revision: r.revision } : {}),
          actorId: r.actorId,
          seq: r.seq,
          at: r.at,
        })),
        verifiedBy: att.verifiedBy ?? null,
      })),
      actorId: t.actorId ?? null,
      updatedAt: t.updatedAt,
      updatedSeq: t.updatedSeq,
      removed: Boolean(t.removed),
    })),
    phases: (run.phases ?? []).map(p => pickKeys(p, PLAN_PHASE_KEYS)),
    planOpen: Boolean(run.planOpen),
    planChanges: (run.planChanges ?? []).map(c => ({
      seq: c.seq,
      at: c.at,
      before: c.before,
      after: c.after,
    })),
    progress: run.progress
      ? {
        verified: run.progress.verified,
        required: run.progress.required,
        percent: run.progress.percent ?? null,
        byStatus: { ...(run.progress.byStatus ?? {}) },
      }
      : null,
    rejections: (run.rejections ?? []).map(r => ({ seq: r.seq, code: r.code })),
  };
}

/**
 * Sanitize active timeline filters.
 * @param {any} filters
 */
function sanitizeFilters(filters) {
  const f = filters && typeof filters === 'object' ? filters : {};
  return {
    text: typeof f.text === 'string' ? f.text : '',
    actorId: typeof f.actorId === 'string' ? f.actorId : null,
    phaseId: typeof f.phaseId === 'string' ? f.phaseId : null,
    kinds: Array.isArray(f.kinds) ? f.kinds.filter(k => typeof k === 'string') : [],
  };
}

/**
 * Slice events up to `seq` and project consistent run state at that cut point.
 * @param {{ run?: any, events?: any[], seq?: number, filters?: any, cutAt?: string }} args
 */
function prepareSnapshot(args) {
  const rawEvents = Array.isArray(args?.events) ? args.events : [];
  const maxEventSeq = rawEvents.length > 0
    ? Math.max(...rawEvents.map(e => (Number.isInteger(e?.seq) ? e.seq : 0)))
    : 0;
  const cutSeq = typeof args?.seq === 'number' && Number.isFinite(args.seq)
    ? Math.max(0, Math.trunc(args.seq))
    : maxEventSeq;

  const cutEvents = rawEvents
    .filter(e => Number.isInteger(e?.seq) && e.seq <= cutSeq)
    .sort((a, b) => a.seq - b.seq)
    .map(sanitizeEvent);

  let effectiveRun = args?.run ?? null;
  if (cutEvents.length > 0 && cutEvents[0]?.seq === 1) {
    const reader = createReader();
    reader.push(cutEvents);
    if (reader.state.run) {
      effectiveRun = reader.state.run;
    }
  }

  const cleanRun = sanitizeRun(effectiveRun);
  const cleanFilters = sanitizeFilters(args?.filters);
  const cutAt = typeof args?.cutAt === 'string' && args.cutAt
    ? args.cutAt
    : (cutEvents[cutEvents.length - 1]?.at ?? cleanRun?.updatedAt ?? new Date().toISOString());

  return {
    version: 1,
    seq: cutSeq,
    cutAt,
    filters: cleanFilters,
    run: cleanRun,
    events: cutEvents,
  };
}

/**
 * Export a sanitized JSON snapshot containing only contract fields and events up to `seq`.
 * @param {{ run?: any, events?: any[], seq?: number, filters?: any, cutAt?: string }} args
 * @returns {string}
 */
export function exportJson(args = {}) {
  const snapshot = prepareSnapshot(args);
  return JSON.stringify(snapshot, null, 2);
}

/**
 * Escape all HTML special characters to prevent script/markup injection.
 * @param {unknown} value
 * @returns {string}
 */
function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const REVIEW_LABEL_PT = {
  absent: 'Sem revisão',
  approved: 'Aprovada',
  rejected: 'Reprovada',
  not_run: 'Não executada',
};

/**
 * Export a standalone dark-mode pt-BR HTML report with strict CSP, no scripts, no links,
 * and every dynamic string HTML-escaped.
 *
 * @param {{
 *   run?: any,
 *   events?: any[],
 *   seq?: number,
 *   filters?: any,
 *   cutAt?: string,
 *   images?: Record<string, string>,
 * }} args
 * @returns {string}
 */
export function exportHtml(args = {}) {
  const snapshot = prepareSnapshot(args);
  const { run, events, seq, filters, cutAt, version } = snapshot;
  const images = args?.images && typeof args.images === 'object' ? args.images : {};

  const tl = timeline(events, run, filters);
  const g = graph(run);
  const title = run?.title ?? 'Execução Enxame';
  const projectName = run?.projectName ?? 'Projeto';
  const verified = run?.progress?.verified ?? 0;
  const required = run?.progress?.required ?? 0;
  const progressText = run?.planOpen
    ? `${verified} verificadas de ${required} (escopo aberto)`
    : `${verified}/${required} verificadas (${Math.round(run?.progress?.percent ?? 0)}%)`;

  const filterParts = [];
  if (filters.text) filterParts.push(`busca="${filters.text}"`);
  if (filters.actorId) filterParts.push(`agente=${filters.actorId}`);
  if (filters.phaseId) filterParts.push(`fase=${filters.phaseId}`);
  if (filters.kinds.length > 0) filterParts.push(`tipos=${filters.kinds.join(',')}`);
  const filtersText = filterParts.length > 0 ? filterParts.join(' · ') : 'nenhum';

  const statusCounts = run?.progress?.byStatus ?? {};

  const actorRows = (run?.actors ?? []).map((actor) => {
    const vs = visualState(run, actor);
    const rawImg = images[actor.role];
    const safeImg = typeof rawImg === 'string' && SAFE_DATA_IMAGE_RE.test(rawImg)
      ? `<img class="avatar" src="${escapeHtml(rawImg)}" alt="${escapeHtml(actor.role)}" width="40" height="40">`
      : '';
    return `<div class="card actor-card">
      ${safeImg}
      <div>
        <div class="card-title">${escapeHtml(actor.name)} <span class="badge">${escapeHtml(actor.role)}</span></div>
        <div class="meta">Estado: <strong>${escapeHtml(vs.label)}</strong> · Provedor: ${escapeHtml(actor.provider)}${actor.modelRequested ? ` · Modelo: ${escapeHtml(actor.modelRequested)}` : ''}</div>
      </div>
    </div>`;
  }).join('\n');

  const phaseTitleById = new Map((run?.phases ?? []).map(p => [p.phaseId, p.title]));
  const taskRows = g.nodes.map((node) => {
    const t = node.task;
    const vs = visualState(run, t);
    const deliveryNote = t.status === 'reported'
      ? 'Entrega declarada (aguarda verificação)'
      : (t.status === 'verified' ? 'Entrega verificada' : vs.label);
    const revNote = REVIEW_LABEL_PT[node.reviewState] ?? node.reviewState;
    const phaseLabel = t.phaseId ? (phaseTitleById.get(t.phaseId) ?? t.phaseId) : 'Geral';
    const depsLabel = node.deps.length > 0
      ? node.deps.map(d => d + (node.missingDeps.includes(d) ? ' (ausente)' : '')).join(', ')
      : '—';

    return `<tr>
      <td>${escapeHtml(t.title)}</td>
      <td>${escapeHtml(phaseLabel)}</td>
      <td>${escapeHtml(t.role)}</td>
      <td>${escapeHtml(deliveryNote)}</td>
      <td>${escapeHtml(revNote)}</td>
      <td>#${escapeHtml(t.attempt)}</td>
      <td>${escapeHtml(depsLabel)}</td>
    </tr>`;
  }).join('\n');

  const historyRows = tl.items.map(item => `<tr>
      <td class="mono">${escapeHtml(item.seq)}</td>
      <td class="mono">${escapeHtml(item.at)}</td>
      <td>${escapeHtml(item.kind)}</td>
      <td>${escapeHtml(item.summary)}</td>
    </tr>`).join('\n');

  const isT3Snapshot = run?.source === 't3-swarm';

  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:;">
<title>Retrato · ${escapeHtml(title)}</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; padding: 24px; background: #0e1116; color: #e6edf3; font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; line-height: 1.5; }
  .wrap { max-width: 1100px; margin: 0 auto; display: grid; gap: 20px; }
  header, section { background: #161b22; border: 1px solid #30363d; border-radius: 10px; padding: 16px 20px; }
  h1 { margin: 0 0 8px; font-size: 1.35rem; }
  h2 { margin: 0 0 12px; font-size: 1.05rem; color: #9ecbff; }
  .meta { color: #9da7b3; font-size: 0.9rem; }
  .mono { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 0.85rem; }
  .pills { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
  .pill, .badge { display: inline-block; padding: 2px 8px; border-radius: 999px; background: #21262d; border: 1px solid #30363d; font-size: 0.8rem; color: #c9d1d9; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 12px; }
  .card { background: #0d1117; border: 1px solid #30363d; border-radius: 8px; padding: 10px 12px; }
  .actor-card { display: flex; align-items: center; gap: 10px; }
  .avatar { border-radius: 6px; background: #161b22; flex-shrink: 0; }
  .card-title { font-weight: 600; }
  table { width: 100%; border-collapse: collapse; font-size: 0.88rem; }
  th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #21262d; vertical-align: top; }
  th { color: #9da7b3; font-weight: 600; }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <h1>Retrato · ${escapeHtml(title)}</h1>
    <div class="meta">Projeto: <strong>${escapeHtml(projectName)}</strong> · Versão do contrato: v${escapeHtml(version)} · Origem: ${escapeHtml(run?.source ?? 'desconhecida')}${isT3Snapshot ? ' (Snapshot T3)' : ''}</div>
    <div class="meta">Instante de corte (Retrato): seq <span class="mono">${escapeHtml(seq)}</span> em <span class="mono">${escapeHtml(cutAt)}</span></div>
    <div class="meta">Filtros ativos: ${escapeHtml(filtersText)}</div>
    <div class="pills">
      <span class="pill">Progresso: ${escapeHtml(progressText)}</span>
      <span class="pill">Verificadas: ${escapeHtml(statusCounts.verified ?? 0)}</span>
      <span class="pill">Declaradas: ${escapeHtml(statusCounts.reported ?? 0)}</span>
      <span class="pill">Em trabalho: ${escapeHtml(statusCounts.working ?? 0)}</span>
      <span class="pill">Bloqueadas: ${escapeHtml(statusCounts.blocked ?? 0)}</span>
      <span class="pill">Falhas: ${escapeHtml(statusCounts.failed ?? 0)}</span>
      <span class="pill">Canceladas: ${escapeHtml(statusCounts.cancelled ?? 0)}</span>
      <span class="pill">Planejadas: ${escapeHtml(statusCounts.planned ?? 0)}</span>
    </div>
  </header>

  <section>
    <h2>Agentes (${escapeHtml(run?.actors?.length ?? 0)})</h2>
    <div class="grid">${actorRows || '<div class="meta">Nenhum agente registrado até o corte.</div>'}</div>
  </section>

  <section>
    <h2>Etapas e Tarefas (${escapeHtml(g.nodes.length)})</h2>
    <table>
      <thead>
        <tr><th>Tarefa</th><th>Etapa</th><th>Papel</th><th>Estado</th><th>Revisão</th><th>Tentativa</th><th>Dependências</th></tr>
      </thead>
      <tbody>${taskRows || '<tr><td colspan="7" class="meta">Nenhuma tarefa no plano.</td></tr>'}</tbody>
    </table>
  </section>

  <section>
    <h2>Histórico (${escapeHtml(tl.filtered)} de ${escapeHtml(tl.total)} eventos)</h2>
    <table>
      <thead>
        <tr><th>Seq</th><th>Instante</th><th>Tipo</th><th>Resumo</th></tr>
      </thead>
      <tbody>${historyRows || '<tr><td colspan="4" class="meta">Nenhum evento correspondente aos filtros.</td></tr>'}</tbody>
    </table>
  </section>
</div>
</body>
</html>`;
}
