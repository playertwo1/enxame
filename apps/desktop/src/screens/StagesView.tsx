import { useMemo } from 'react';
import type { PlanPhase, RunView, TaskView } from '../../../../contracts/event-v1';
import {
  graph,
  nextEligible,
  reviewStatus,
  visualState,
  type GraphNode,
} from '../lib/enxame';
import { ROLE_LABEL_PT } from '../art/manifest';
import { sessionStore, type SessionSnapshot } from '../state/session';
import {
  formatAbsoluteTime,
  INVALID_REASON_LABEL,
  REVIEW_STATUS_LABEL,
  TASK_STATUS_LABEL,
} from '../lib/format';
import {
  IconCheck,
  IconClose,
  IconRole,
  IconShieldCheck,
  IconVisualState,
} from '../components/Icons';

interface StagesViewProps {
  session: SessionSnapshot;
}

function phaseHierarchyLabel(phases: PlanPhase[], phaseId?: string): string {
  if (!phaseId) return 'Geral';
  const byId = new Map(phases.map((p) => [p.phaseId, p]));
  const current = byId.get(phaseId);
  if (!current) return phaseId;
  if (current.parentId && byId.has(current.parentId)) {
    return `${byId.get(current.parentId)!.title} / ${current.title}`;
  }
  return current.title;
}

/** T10 (Grafo SVG em camadas) + T32 (Lista/Tabela topológica) */
export function StagesView({ session }: StagesViewProps) {
  const run = session.displayedRun;
  const g = useMemo(() => graph(run), [run]);
  const eligible = useMemo(() => nextEligible(run), [run]);

  const selectedTaskId = session.selectedTaskId ?? g.nodes[0]?.taskId ?? null;
  const selectedNode = g.nodes.find((n) => n.taskId === selectedTaskId) ?? null;

  const predSet = useMemo(() => {
    if (!selectedTaskId) return new Set<string>();
    return new Set(g.predecessors[selectedTaskId] ?? []);
  }, [g.predecessors, selectedTaskId]);

  const succSet = useMemo(() => {
    if (!selectedTaskId) return new Set<string>();
    return new Set(g.successors[selectedTaskId] ?? []);
  }, [g.successors, selectedTaskId]);

  if (!run) {
    return (
      <section className="centered-screen">
        <div className="panel feature-card">
          <h1 className="view-title">Etapas</h1>
          <p className="view-subtitle">Abra uma execução para visualizar o grafo de dependências.</p>
        </div>
      </section>
    );
  }

  // Compute SVG node coordinates by topological layer
  const nodeW = 216;
  const nodeH = 82;
  const colGap = 72;
  const rowGap = 28;
  const padX = 28;
  const padY = 36;

  const coords = new Map<string, { x: number; y: number }>();
  const nodeById = new Map<string, GraphNode>(g.nodes.map((n) => [n.taskId, n]));
  let maxRows = 1;
  g.layers.forEach((layerIds, layerIdx) => {
    maxRows = Math.max(maxRows, layerIds.length);
    layerIds.forEach((id, rowIdx) => {
      coords.set(id, {
        x: padX + layerIdx * (nodeW + colGap),
        y: padY + rowIdx * (nodeH + rowGap),
      });
    });
  });

  const svgWidth = Math.max(640, padX * 2 + Math.max(1, g.layers.length) * nodeW + Math.max(0, g.layers.length - 1) * colGap);
  const svgHeight = Math.max(280, padY * 2 + maxRows * nodeH + Math.max(0, maxRows - 1) * rowGap);

  const progressText = run.planOpen || run.progress.percent === null
    ? `${run.progress.verified}/${run.progress.required} verificadas (escopo aberto)`
    : `${run.progress.verified}/${run.progress.required} verificadas`;

  return (
    <section className="view-shell" aria-labelledby="stages-heading">
      <div className="view-header">
        <div>
          <h1 id="stages-heading" className="view-title">
            Etapas e dependências
          </h1>
          <p className="view-subtitle tabular">
            {run.projectName} / {run.runId} · {progressText}
            {g.hasMissingDep ? ' · Dependência ausente detectada' : ''}
          </p>
        </div>
        <div className="view-toolbar">
          {eligible && (
            <span className="pill" data-tone="gold" title="Sugestão informativa; o painel não inicia agentes">
              Próxima elegível: {eligible.title}
            </span>
          )}
          <div className="segmented" role="group" aria-label="Formato de visualização das etapas">
            <button
              type="button"
              aria-pressed={session.stagesViewMode === 'graph'}
              onClick={() => sessionStore.setStagesViewMode('graph')}
            >
              Grafo
            </button>
            <button
              type="button"
              aria-pressed={session.stagesViewMode === 'list'}
              onClick={() => sessionStore.setStagesViewMode('list')}
            >
              Lista topológica
            </button>
          </div>
        </div>
      </div>

      {/* Phase pills when phases exist */}
      {run.phases.length > 0 && (
        <div className="filter-bar" aria-label="Fases do plano">
          {run.phases.map((phase) => {
            const tasksInPhase = g.nodes.filter((n) => n.task.phaseId === phase.phaseId);
            const verifiedCount = tasksInPhase.filter((n) => n.task.status === 'verified').length;
            return (
              <span key={phase.phaseId} className="pill tabular" data-tone={verifiedCount === tasksInPhase.length && tasksInPhase.length > 0 ? 'ok' : 'muted'}>
                {phaseHierarchyLabel(run.phases, phase.phaseId)} · {verifiedCount}/{tasksInPhase.length}
              </span>
            );
          })}
        </div>
      )}

      <div className={`stages-split${selectedNode ? '' : ' no-detail'}`}>
        <div className="panel" style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          {session.stagesViewMode === 'graph' ? (
            <div className="graph-scroll" data-testid="stages-graph">
              {g.nodes.length === 0 ? (
                <div className="inspector-sub">Nenhuma etapa definida no plano.</div>
              ) : (
                <svg
                  width={svgWidth}
                  height={svgHeight}
                  viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                  role="img"
                  aria-label="Grafo de dependências das etapas"
                >
                  <defs>
                    <marker id="arrow-muted" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                      <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="rgba(148,175,224,0.55)" />
                    </marker>
                    <marker id="arrow-gold" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                      <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#ffc94d" />
                    </marker>
                  </defs>

                  {/* Layer headers */}
                  {g.layers.map((_, idx) => (
                    <text
                      key={idx}
                      x={padX + idx * (nodeW + colGap)}
                      y={20}
                      fill="#7f94b8"
                      fontSize="11"
                      fontWeight="600"
                    >
                      Camada {idx + 1}
                    </text>
                  ))}

                  {/* Edges: prerequisite -> task */}
                  {g.edges.map((edge) => {
                    const from = coords.get(edge.from);
                    const to = coords.get(edge.to);
                    if (!from || !to) return null;
                    const x1 = from.x + nodeW;
                    const y1 = from.y + nodeH / 2;
                    const x2 = to.x;
                    const y2 = to.y + nodeH / 2;
                    const mx = (x1 + x2) / 2;
                    const isHighlighted =
                      edge.to === selectedTaskId
                      || edge.from === selectedTaskId
                      || (predSet.has(edge.from) && predSet.has(edge.to))
                      || (predSet.has(edge.from) && edge.to === selectedTaskId);

                    return (
                      <path
                        key={`${edge.from}->${edge.to}`}
                        d={`M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`}
                        className={`graph-edge${isHighlighted ? ' highlighted' : ''}${edge.missing ? ' missing' : ''}`}
                        markerEnd={isHighlighted ? 'url(#arrow-gold)' : 'url(#arrow-muted)'}
                      />
                    );
                  })}

                  {/* Nodes */}
                  {g.nodes.map((node) => {
                    const pos = coords.get(node.taskId);
                    if (!pos) return null;
                    const vs = visualState(run, node.task, { sourceHealth: session.sourceHealth });
                    const isSelected = node.taskId === selectedTaskId;
                    const isPred = predSet.has(node.taskId);
                    const isDimmed = Boolean(selectedTaskId) && !isSelected && !isPred && !succSet.has(node.taskId);
                    const statusColor =
                      vs.tone === 'ok' || vs.tone === 'active'
                        ? '#34d399'
                        : vs.tone === 'warn'
                          ? '#f59e0b'
                          : vs.tone === 'danger'
                            ? '#f87171'
                            : '#94a3b8';

                    return (
                      <g
                        key={node.taskId}
                        transform={`translate(${pos.x}, ${pos.y})`}
                        className={`graph-node-group${isSelected ? ' selected' : ''}${isPred ? ' predecessor' : ''}${isDimmed ? ' dimmed' : ''}`}
                        role="button"
                        tabIndex={0}
                        aria-label={`${node.task.title}, ${vs.label}, ${REVIEW_STATUS_LABEL[node.reviewState]}`}
                        data-testid={`graph-node-${node.taskId}`}
                        data-predecessor={isPred ? 'true' : 'false'}
                        onClick={() => sessionStore.selectTask(node.taskId)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            sessionStore.selectTask(node.taskId);
                          }
                        }}
                      >
                        <rect width={nodeW} height={nodeH} rx={10} className="graph-node-rect" />
                        <text x={12} y={24} fill="#eef3fb" fontSize="13" fontWeight="700">
                          {node.task.title.length > 25 ? `${node.task.title.slice(0, 24)}…` : node.task.title}
                        </text>
                        <text x={12} y={44} fill={statusColor} fontSize="11.5" fontWeight="600">
                          {vs.label}
                        </text>
                        <text x={12} y={64} fill="#a8b9d6" fontSize="11">
                          {ROLE_LABEL_PT[node.task.role]} · T{node.task.attempt} · {REVIEW_STATUS_LABEL[node.reviewState]}
                        </text>
                        {node.hasMissingDep && (
                          <text x={nodeW - 12} y={24} textAnchor="end" fill="#f87171" fontSize="11" fontWeight="700">
                            Dep. ausente
                          </text>
                        )}
                      </g>
                    );
                  })}
                </svg>
              )}
            </div>
          ) : (
            /* T32 · Topological Table Alternative */
            <div style={{ flex: '1 1 auto', overflow: 'auto' }} data-testid="stages-table">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Etapa</th>
                    <th>Fase</th>
                    <th>Papel</th>
                    <th>Estado</th>
                    <th>Revisão</th>
                    <th>Dependências</th>
                    <th>Prova</th>
                  </tr>
                </thead>
                <tbody>
                  {g.nodes.map((node) => {
                    const vs = visualState(run, node.task, { sourceHealth: session.sourceHealth });
                    const isSelected = node.taskId === selectedTaskId;
                    const isPred = predSet.has(node.taskId);
                    return (
                      <tr
                        key={node.taskId}
                        className={`clickable${isSelected ? ' selected' : ''}${isPred ? ' predecessor' : ''}`}
                        onClick={() => sessionStore.selectTask(node.taskId)}
                      >
                        <td>
                          <strong>{node.task.title}</strong>
                          <div className="inspector-sub tabular">Tentativa {node.task.attempt}</div>
                        </td>
                        <td>{phaseHierarchyLabel(run.phases, node.task.phaseId)}</td>
                        <td>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                            <IconRole role={node.task.role} size={13} />
                            {ROLE_LABEL_PT[node.task.role]}
                          </span>
                        </td>
                        <td>
                          <span className="pill" data-tone={vs.tone}>
                            <IconVisualState icon={vs.icon} size={12} />
                            {vs.label}
                          </span>
                        </td>
                        <td>{REVIEW_STATUS_LABEL[node.reviewState]}</td>
                        <td>
                          {node.deps.length === 0
                            ? 'Sem dependências'
                            : node.deps
                                .map((d) => {
                                  const t = nodeById.get(d)?.task.title ?? d;
                                  return node.missingDeps.includes(d) ? `${t} (ausente)` : t;
                                })
                                .join(', ')}
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              sessionStore.openEvidenceForTask(node.taskId);
                            }}
                          >
                            Abrir prova
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Right Detail Summary for Selected Stage */}
        {selectedNode && (
          <aside className="panel stage-detail-panel" aria-label="Detalhes da etapa selecionada">
            <div className="inspector-header">
              <div style={{ minWidth: 0 }}>
                <h2 className="inspector-title truncate" title={selectedNode.task.title}>
                  {selectedNode.task.title}
                </h2>
                <div className="inspector-sub">
                  {phaseHierarchyLabel(run.phases, selectedNode.task.phaseId)} · Tentativa {selectedNode.task.attempt}
                </div>
              </div>
            </div>

            <div className="inspector-body">
              <dl className="detail-list">
                <div className="detail-row">
                  <dt>Estado</dt>
                  <dd>{TASK_STATUS_LABEL[selectedNode.task.status]}</dd>
                </div>
                <div className="detail-row">
                  <dt>Papel</dt>
                  <dd>{ROLE_LABEL_PT[selectedNode.task.role]}</dd>
                </div>
                <div className="detail-row">
                  <dt>Revisão</dt>
                  <dd>{REVIEW_STATUS_LABEL[selectedNode.reviewState]}</dd>
                </div>
                <div className="detail-row">
                  <dt>Obrigatória</dt>
                  <dd>{selectedNode.task.required ? 'Sim' : 'Opcional'}</dd>
                </div>
              </dl>

              <div>
                <h3 className="inspector-section-title">
                  Predecessores ({predSet.size})
                </h3>
                {predSet.size === 0 ? (
                  <div className="inspector-sub">Sem pré-requisitos anteriores.</div>
                ) : (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {[...predSet].map((id) => {
                      const t = nodeById.get(id)?.task;
                      return (
                        <button
                          key={id}
                          type="button"
                          className="pill"
                          data-tone={t?.status === 'verified' ? 'ok' : 'warn'}
                          style={{ cursor: 'pointer' }}
                          onClick={() => sessionStore.selectTask(id)}
                        >
                          {t?.title ?? id}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {selectedNode.hasMissingDep && (
                <div className="status-banner" data-tone="danger" style={{ padding: '8px 10px' }}>
                  <div className="status-banner-text">
                    <span className="status-banner-title">Dependência ausente</span>
                    <span className="status-banner-sub mono">{selectedNode.missingDeps.join(', ')}</span>
                  </div>
                </div>
              )}
            </div>

            <div className="inspector-footer">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => sessionStore.openEvidenceForTask(selectedNode.taskId)}
              >
                Abrir prova
              </button>
            </div>
          </aside>
        )}
      </div>
    </section>
  );
}

/** T11 · Evidência (declarada × conferida, PASS/FAIL/NOT_RUN, revisão ausente ≠ reprovada, invalidada com motivo) */
export function EvidenceDrawer({ run, task, onClose }: { run: RunView; task: TaskView; onClose: () => void }) {
  const revState = reviewStatus(task);
  const isVerified = task.status === 'verified';
  const isDeclaredOnly = task.status === 'reported';

  return (
    <div className="drawer-backdrop" role="dialog" aria-modal="true" aria-labelledby="evidence-title" data-testid="evidence-dialog">
      <div className="panel drawer-dialog">
        <div className="drawer-header">
          <div>
            <h2 id="evidence-title" className="view-title" style={{ fontSize: 18 }}>
              Evidência · {task.title}
            </h2>
            <p className="view-subtitle">
              {run.projectName} / {run.runId} · Tentativa {task.attempt}
            </p>
          </div>
          <button type="button" className="icon-btn" aria-label="Fechar evidência" onClick={onClose}>
            <IconClose size={16} />
          </button>
        </div>

        <div className="drawer-body">
          {/* Declared vs Verified distinction */}
          <div className="feature-item">
            <div>
              <div className="feature-item-title">
                {isVerified
                  ? 'Entrega conferida e verificada'
                  : isDeclaredOnly
                    ? 'Entrega declarada — aguarda conferência'
                    : `Estado atual: ${TASK_STATUS_LABEL[task.status]}`}
              </div>
              <div className="feature-item-desc">
                {isVerified
                  ? 'A coordenação validou uma prova íntegra para esta tentativa.'
                  : isDeclaredOnly
                    ? 'O agente declarou entrega, mas ainda não há verificação independente confirmada.'
                    : 'Provas registradas permanecem auditáveis por tentativa.'}
              </div>
            </div>
            <span className="pill" data-tone={isVerified ? 'ok' : isDeclaredOnly ? 'warn' : 'muted'}>
              {isVerified ? <IconShieldCheck size={13} /> : <IconCheck size={13} />}
              {isVerified ? 'Conferida' : isDeclaredOnly ? 'Declarada' : TASK_STATUS_LABEL[task.status]}
            </span>
          </div>

          {/* Review status explicitly distinguishing absent vs not_run vs rejected vs approved */}
          <div className="feature-item">
            <div>
              <div className="feature-item-title">Revisão independente</div>
              <div className="feature-item-desc">
                {revState === 'absent'
                  ? 'Nenhuma revisão foi registrada nesta tentativa (ausente ≠ reprovada).'
                  : revState === 'not_run'
                    ? 'Revisão registrada como NOT_RUN (aprovação pendente).'
                    : revState === 'rejected'
                      ? 'Revisão reprovada (FAIL) — exige ajuste e nova tentativa.'
                      : 'Revisão aprovada (PASS).'}
              </div>
            </div>
            <span
              className="pill"
              data-tone={
                revState === 'approved'
                  ? 'ok'
                  : revState === 'rejected'
                    ? 'danger'
                    : 'muted'
              }
            >
              {REVIEW_STATUS_LABEL[revState]}
            </span>
          </div>

          {/* Attempts breakdown */}
          {[...task.attempts].reverse().map((att) => (
            <div key={att.attempt} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <h3 className="inspector-section-title" style={{ margin: 0 }}>
                  Tentativa {att.attempt} · {TASK_STATUS_LABEL[att.status]}
                </h3>
                {att.verifiedBy && (
                  <span className="pill" data-tone="ok">
                    Verificada por {att.verifiedBy}
                  </span>
                )}
              </div>

              {att.evidence.length === 0 ? (
                <div className="inspector-sub">Nenhuma evidência registrada nesta tentativa.</div>
              ) : (
                att.evidence.map((ev) => (
                  <div
                    key={ev.evidenceId}
                    className="feature-item"
                    style={ev.invalidated ? { borderColor: 'var(--state-warn-border)' } : undefined}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div className="feature-item-title" style={ev.invalidated ? { textDecoration: 'line-through', opacity: 0.75 } : undefined}>
                        {ev.label}
                      </div>
                      <div className="feature-item-desc mono">
                        {ev.kind}
                        {ev.revision ? ` · rev ${ev.revision.slice(0, 7)}` : ''}
                        {ev.exitCode !== undefined ? ` · exit ${ev.exitCode}` : ''}
                        {ev.artifact ? ` · ${ev.artifact}` : ''}
                        {` · seq ${ev.seq} (${formatAbsoluteTime(ev.at)})`}
                      </div>
                      {ev.invalidated && (
                        <div className="compact-row-block" style={{ marginTop: 4 }}>
                          Invalidada: {INVALID_REASON_LABEL[ev.invalidated.reason] ?? ev.invalidated.reason}
                          {ev.invalidated.revision ? ` (nova rev ${ev.invalidated.revision.slice(0, 7)})` : ''}
                          {` · seq ${ev.invalidated.seq}`}
                        </div>
                      )}
                    </div>
                    <span
                      className="pill"
                      data-tone={
                        ev.invalidated
                          ? 'warn'
                          : ev.result === 'PASS'
                            ? 'ok'
                            : ev.result === 'FAIL'
                              ? 'danger'
                              : 'muted'
                      }
                    >
                      {ev.invalidated ? 'INVALIDADA' : ev.result}
                    </span>
                  </div>
                ))
              )}

              {att.reviews.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {att.reviews.map((rev) => (
                    <div key={rev.seq} className="feature-item" style={{ padding: '8px 12px' }}>
                      <div>
                        <div className="feature-item-title">
                          Revisão {rev.independent ? 'independente' : 'interna'}
                        </div>
                        <div className="feature-item-desc mono">
                          {rev.revision ? `rev ${rev.revision.slice(0, 7)} · ` : ''}
                          seq {rev.seq} ({formatAbsoluteTime(rev.at)})
                        </div>
                      </div>
                      <span
                        className="pill"
                        data-tone={rev.verdict === 'PASS' ? 'ok' : rev.verdict === 'FAIL' ? 'danger' : 'muted'}
                      >
                        {rev.verdict}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>

        <div className="drawer-footer">
          <button
            type="button"
            className="btn"
            onClick={() => {
              onClose();
              sessionStore.setNav('history');
            }}
          >
            Ver histórico
          </button>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}
