import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ActorView, RunView, TaskView } from '../../../../contracts/event-v1';
import {
  layout,
  presence,
  reviewStatus,
  timeline,
  visualState,
  type VisualStateInfo,
} from '../lib/enxame';
import { ROLE_LABEL_PT } from '../art/manifest';
import { sessionStore, type SessionSnapshot } from '../state/session';
import {
  BLOCK_REASON_LABEL,
  formatAbsoluteTime,
  formatRelativeTime,
  PROVIDER_LABEL,
  REVIEW_STATUS_LABEL,
  TASK_STATUS_LABEL,
} from '../lib/format';
import {
  IconClose,
  IconHistory,
  IconHive,
  IconLink,
  IconRole,
  IconShieldCheck,
  IconVisualState,
} from '../components/Icons';
import { BeePortrait, StationArt } from '../components/BeeSprite';

interface HiveViewProps {
  session: SessionSnapshot;
}

function resolvePrimaryTask(run: RunView, actor: ActorView): TaskView | null {
  if (actor.currentTaskId) {
    const exact = run.tasks.find((t) => t.taskId === actor.currentTaskId && !t.removed);
    if (exact) return exact;
  }
  const own = run.tasks.filter((t) => !t.removed && t.actorId === actor.actorId);
  return (
    own.find((t) => t.status === 'failed' || t.status === 'blocked' || t.status === 'working')
    ?? own[own.length - 1]
    ?? null
  );
}

interface ActorEdge {
  id: string;
  fromActorId: string;
  toActorId: string;
  fromTaskId: string;
  toTaskId: string;
  fromSlot: { x: number; y: number };
  toSlot: { x: number; y: number };
}

/** Build real dependency connections between positioned actors ONLY where a real task dep exists. */
function computeActorConnections(
  run: RunView,
  slotByActorId: Map<string, { x: number; y: number }>,
): ActorEdge[] {
  const activeTasks = run.tasks.filter((t) => !t.removed);
  const taskById = new Map(activeTasks.map((t) => [t.taskId, t]));
  const seenPairs = new Set<string>();
  const edges: ActorEdge[] = [];

  for (const toTask of activeTasks) {
    const toActorId = toTask.actorId;
    if (!toActorId || !slotByActorId.has(toActorId)) continue;
    for (const depId of toTask.deps) {
      const fromTask = taskById.get(depId);
      const fromActorId = fromTask?.actorId;
      if (!fromActorId || fromActorId === toActorId || !slotByActorId.has(fromActorId)) continue;
      const pairKey = `${fromActorId}->${toActorId}`;
      if (seenPairs.has(pairKey)) continue;
      seenPairs.add(pairKey);
      edges.push({
        id: `${depId}->${toTask.taskId}`,
        fromActorId,
        toActorId,
        fromTaskId: depId,
        toTaskId: toTask.taskId,
        fromSlot: slotByActorId.get(fromActorId)!,
        toSlot: slotByActorId.get(toActorId)!,
      });
    }
  }
  return edges;
}

/** Generate a hexagonal/chamfered SVG path connecting two island pedestals inside 1000x600 viewBox. */
function hexConnectorPath(from: { x: number; y: number }, to: { x: number; y: number }): string {
  const x1 = Math.round(from.x * 1000);
  const y1 = Math.round((from.y + 0.08) * 600);
  const x2 = Math.round(to.x * 1000);
  const y2 = Math.round((to.y + 0.08) * 600);
  const mx = Math.round((x1 + x2) / 2);
  const my = Math.round((y1 + y2) / 2);
  const dx = x2 - x1;
  const dy = y2 - y1;
  if (Math.abs(dy) < 40 || Math.abs(dx) < 40) {
    return `M ${x1} ${y1} L ${x2} ${y2}`;
  }
  const bend = Math.min(28, Math.abs(dx) / 4, Math.abs(dy) / 4);
  const sx = dx > 0 ? 1 : -1;
  const sy = dy > 0 ? 1 : -1;
  return `M ${x1} ${y1} L ${mx - sx * bend} ${y1} L ${mx} ${y1 + sy * bend} L ${mx} ${my} L ${mx} ${y2 - sy * bend} L ${mx + sx * bend} ${y2} L ${x2} ${y2}`;
}

export function HiveView({ session }: HiveViewProps) {
  const run = session.displayedRun;
  const [stripActorFilter, setStripActorFilter] = useState<string>('');
  const stationRefs = useRef(new Map<string, HTMLButtonElement>());
  const inspectorRef = useRef<HTMLElement | null>(null);
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const prevActorIdsRef = useRef<string[]>([]);

  // Virtual grid scroll state for >12 actors
  const virtualWrapRef = useRef<HTMLDivElement | null>(null);
  const [virtualScrollTop, setVirtualScrollTop] = useState(0);
  const [virtualHeight, setVirtualHeight] = useState(460);

  const actorLayout = useMemo(() => layout(run?.actors ?? []), [run?.actors]);

  const actorById = useMemo(() => {
    const m = new Map<string, ActorView>();
    for (const a of run?.actors ?? []) m.set(a.actorId, a);
    return m;
  }, [run?.actors]);

  const orderedActors = useMemo(
    () => actorLayout.positions.map((p) => actorById.get(p.actorId)).filter((a): a is ActorView => Boolean(a)),
    [actorLayout.positions, actorById],
  );

  // If the previously selected actor disappeared when scaling actors (CP5.1), move focus cleanly to heading
  useEffect(() => {
    const currentIds = orderedActors.map((a) => a.actorId);
    const prevIds = prevActorIdsRef.current;
    prevActorIdsRef.current = currentIds;

    if (
      prevIds.length > 0
      && session.selectedActorId === null
      && document.activeElement === document.body
    ) {
      titleRef.current?.focus();
    }
  }, [orderedActors, session.selectedActorId]);

  useEffect(() => {
    const el = virtualWrapRef.current;
    if (!el) return;
    const update = () => setVirtualHeight(el.clientHeight || 460);
    update();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [actorLayout.virtualized]);

  const selectedActor = useMemo(() => {
    if (!run) return null;
    if (session.selectedActorId) {
      return run.actors.find((a) => a.actorId === session.selectedActorId) ?? null;
    }
    return null;
  }, [run, session.selectedActorId]);

  const inspectorOpen = selectedActor !== null;

  // Escape returns focus from inspector back to the selected station button
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && session.selectedActorId && !session.overlay) {
        const targetId = session.selectedActorId;
        sessionStore.selectActor(null);
        requestAnimationFrame(() => {
          stationRefs.current.get(targetId)?.focus();
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [session.selectedActorId, session.overlay]);

  const handleStationKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLButtonElement>, index: number, actorId: string) => {
      const total = orderedActors.length;
      if (total === 0) return;

      const cols = session.compactMode ? 1 : Math.max(1, actorLayout.columns);
      let nextIdx: number | null = null;

      if (e.key === 'ArrowRight') nextIdx = (index + 1) % total;
      else if (e.key === 'ArrowLeft') nextIdx = (index - 1 + total) % total;
      else if (e.key === 'ArrowDown') nextIdx = Math.min(total - 1, index + cols);
      else if (e.key === 'ArrowUp') nextIdx = Math.max(0, index - cols);
      else if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = total - 1;
      else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        sessionStore.selectActor(actorId);
        requestAnimationFrame(() => {
          inspectorRef.current?.focus();
        });
        return;
      }

      if (nextIdx !== null) {
        e.preventDefault();
        const nextActor = orderedActors[nextIdx];
        if (nextActor) {
          sessionStore.selectActor(nextActor.actorId);
          stationRefs.current.get(nextActor.actorId)?.focus();
        }
      }
    },
    [orderedActors, actorLayout.columns, session.compactMode],
  );

  // Compute progress display: never show percentage when planOpen === true
  const progressLabel = useMemo(() => {
    if (!run) return '0/0 verificadas';
    const { verified, required, percent } = run.progress;
    if (run.planOpen || percent === null) {
      return `${verified}/${required} verificadas`;
    }
    return `${verified}/${required} verificadas`;
  }, [run]);

  const progressPct = useMemo(() => {
    if (!run || run.progress.required <= 0) return 0;
    return Math.max(0, Math.min(100, Math.round((run.progress.verified / run.progress.required) * 100)));
  }, [run]);

  // Real dependency connectors for map/duo modes
  const slotByActorId = useMemo(() => {
    const m = new Map<string, { x: number; y: number }>();
    for (const pos of actorLayout.positions) {
      m.set(pos.actorId, { x: pos.slot.x, y: pos.slot.y });
    }
    return m;
  }, [actorLayout.positions]);

  const connections = useMemo(() => {
    if (!run) return [];
    if (actorLayout.mode !== 'map' && actorLayout.mode !== 'duo') return [];
    return computeActorConnections(run, slotByActorId);
  }, [run, actorLayout.mode, slotByActorId]);

  // Bottom strip events (most recent first, filtered by selected actor chip)
  const stripItems = useMemo(() => {
    if (!run) return [];
    const res = timeline(session.displayedEvents, run, stripActorFilter ? { actorId: stripActorFilter } : {});
    return res.items.slice(-24).reverse();
  }, [run, session.displayedEvents, stripActorFilter]);

  if (!run) {
    return (
      <section className="centered-screen">
        <div className="panel feature-card">
          <h1 className="view-title">Nenhuma execução aberta</h1>
          <p className="view-subtitle">Escolha uma execução em Projetos ou abra a demonstração.</p>
          <div className="feature-actions">
            <button type="button" className="btn btn-primary" onClick={() => sessionStore.setNav('projects')}>
              Ir para Projetos
            </button>
          </div>
        </div>
      </section>
    );
  }

  const celebratingTaskIds = new Set(
    session.activeCelebrations.filter((c) => c.type === 'verified' && c.taskId).map((c) => c.taskId!),
  );
  const celebratingRunDone = session.activeCelebrations.some((c) => c.type === 'run_done');

  const isNarrow = session.viewportWidth <= 1040;
  const renderStation = (actor: ActorView, index: number, scale: 'solo' | 'map' | 'grid' | 'narrow') => {
    const vs: VisualStateInfo = visualState(run, actor, { sourceHealth: session.sourceHealth });
    const primaryTask = resolvePrimaryTask(run, actor);
    const isSelected = session.selectedActorId === actor.actorId;
    const isCelebrating =
      celebratingRunDone || (primaryTask ? celebratingTaskIds.has(primaryTask.taskId) : false);
    const showParadoBadge = vs.sprite === 'parado' && vs.state !== 'initializing';

    return (
      <button
        key={actor.actorId}
        ref={(el) => {
          if (el) stationRefs.current.set(actor.actorId, el);
          else stationRefs.current.delete(actor.actorId);
        }}
        type="button"
        className={`station-btn${isSelected ? ' selected' : ''}`}
        aria-pressed={isSelected}
        aria-label={`${actor.name}, ${ROLE_LABEL_PT[actor.role]}, ${vs.label}`}
        data-testid={`station-${actor.actorId}`}
        data-visual-state={vs.state}
        data-sprite={vs.sprite}
        onClick={() => sessionStore.selectActor(actor.actorId)}
        onKeyDown={(e) => handleStationKeyDown(e, index, actor.actorId)}
      >
        <div className="station-plaque">
          <div className="station-plaque-top">
            <span className="station-plaque-role-icon">
              <IconRole role={actor.role} size={14} />
            </span>
            <span className="station-plaque-title truncate" title={`${ROLE_LABEL_PT[actor.role]} · ${actor.name}`}>
              {ROLE_LABEL_PT[actor.role]}
            </span>
            <span className="station-plaque-sub truncate" title={actor.name}>
              {actor.name}
            </span>
            {showParadoBadge && (
              <span className="station-parado-pill" data-tone={vs.tone} title={vs.label} aria-hidden="true">
                <IconVisualState icon={vs.icon} size={12} />
              </span>
            )}
          </div>
          <div className="station-plaque-state" data-tone={vs.tone}>
            <IconVisualState icon={vs.icon} size={13} />
            <span className="truncate" title={vs.label}>{vs.label}</span>
          </div>
        </div>

        <StationArt
          actorId={actor.actorId}
          role={actor.role}
          sprite={vs.sprite}
          reducedMotion={session.reducedMotion}
          documentHidden={session.documentHidden}
          scale={isNarrow && scale !== 'solo' ? 'narrow' : scale}
        />

        {isCelebrating && !session.reducedMotion && (
          <div className="celebration-burst" data-testid={`celebration-${actor.actorId}`} aria-hidden="true">
            <span className="celebration-seal">
              <IconShieldCheck size={13} /> Verificada
            </span>
            <span className="confetti-dot" />
            <span className="confetti-dot" />
            <span className="confetti-dot" />
            <span className="confetti-dot" />
            <span className="confetti-dot" />
          </div>
        )}
      </button>
    );
  };

  // Virtualized grid window calculation for >12 agents
  const virtualRowHeight = 192;
  const virtualCols = actorLayout.columns || 4;
  const totalVirtualRows = Math.ceil(orderedActors.length / virtualCols);
  const startRow = Math.max(0, Math.floor(virtualScrollTop / virtualRowHeight) - 1);
  const visibleRowCount = Math.ceil(virtualHeight / virtualRowHeight) + 3;
  const endRow = Math.min(totalVirtualRows, startRow + visibleRowCount);

  return (
    <div className={`hive-workspace${inspectorOpen ? '' : ' no-inspector'}`}>
      {/* Main Isometric Stage / Compact List */}
      <section className="panel hive-stage-panel" aria-labelledby="hive-stage-heading">
        <div className="hive-stage-header">
          <div className="hive-stage-title-group">
            <div className="hive-stage-emblem" aria-hidden="true">
              <IconHive size={18} />
            </div>
            <div style={{ minWidth: 0 }}>
              <h1
                id="hive-stage-heading"
                ref={titleRef}
                tabIndex={-1}
                className="hive-stage-title truncate"
                title={`${run.projectName} / ${run.runId} — ${run.title}`}
              >
                {run.projectName} / {run.runId}
              </h1>
              <div className="hive-stage-sub truncate" title={run.title}>
                {run.title}
                {run.decision?.mode === 'solo' ? ' · Execução solo' : ` · ${run.actors.length} agentes`}
                {run.planOpen ? ' · Escopo aberto' : ''}
              </div>
            </div>
          </div>

          <div className="progress-cluster" aria-label={`Progresso: ${progressLabel}`}>
            <div className="progress-track" role="progressbar" aria-valuenow={run.progress.verified} aria-valuemin={0} aria-valuemax={run.progress.required}>
              <div className="progress-fill" style={{ width: `${progressPct}%` }} />
            </div>
            <span className="progress-label tabular" data-testid="progress-label">
              {progressLabel}
            </span>
          </div>
        </div>

        {/* T09 Compact Mode (<760px or compact preference) */}
        {session.compactMode ? (
          <div
            className="compact-list"
            role="list"
            aria-label="Agentes em modo compacto"
            data-testid="compact-agent-list"
          >
            {orderedActors.map((actor, index) => {
              const vs = visualState(run, actor, { sourceHealth: session.sourceHealth });
              const task = resolvePrimaryTask(run, actor);
              const curAtt = task?.attempts.find((a) => a.attempt === task.attempt);
              const blockReason = curAtt?.block?.reason;
              const isSelected = session.selectedActorId === actor.actorId;
              return (
                <button
                  key={actor.actorId}
                  ref={(el) => {
                    if (el) stationRefs.current.set(actor.actorId, el);
                    else stationRefs.current.delete(actor.actorId);
                  }}
                  type="button"
                  role="listitem"
                  className={`compact-row${isSelected ? ' selected' : ''}`}
                  aria-pressed={isSelected}
                  data-testid={`compact-row-${actor.actorId}`}
                  onClick={() => sessionStore.selectActor(actor.actorId)}
                  onKeyDown={(e) => handleStationKeyDown(e, index, actor.actorId)}
                >
                  <div className="compact-row-left">
                    <BeePortrait role={actor.role} size={36} />
                    <span className="station-plaque-role-icon">
                      <IconRole role={actor.role} size={17} />
                    </span>
                    <div className="compact-row-meta">
                      <span className="run-card-name truncate" title={`${ROLE_LABEL_PT[actor.role]} · ${actor.name}`}>
                        {ROLE_LABEL_PT[actor.role]} · {actor.name}
                      </span>
                      {task && (
                        <span className="inspector-sub truncate" title={task.title}>
                          {task.title}
                        </span>
                      )}
                      {blockReason && (
                        <span className="compact-row-block">
                          {BLOCK_REASON_LABEL[blockReason]}
                        </span>
                      )}
                    </div>
                  </div>
                  <span className="pill" data-tone={vs.tone}>
                    <IconVisualState icon={vs.icon} size={13} />
                    {vs.label}
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="hive-canvas" data-layout-mode={actorLayout.mode} data-testid="hive-stage">
            {actorLayout.mode === 'solo' || actorLayout.mode === 'duo' || actorLayout.mode === 'map' ? (
              <div className="hive-map" data-mode={actorLayout.mode}>
                {/* Dotted golden dependency connectors ONLY where real dependency exists */}
                {connections.length > 0 && (
                  <svg className="hive-connectors-svg" viewBox="0 0 1000 600" preserveAspectRatio="none" aria-hidden="true">
                    {connections.map((edge) => {
                      const d = hexConnectorPath(edge.fromSlot, edge.toSlot);
                      const isHi =
                        session.selectedActorId === edge.fromActorId
                        || session.selectedActorId === edge.toActorId;
                      const activeTransfer = session.activeTransfers.find(
                        (t) => t.fromTaskId === edge.fromTaskId && t.toTaskId === edge.toTaskId,
                      );
                      return (
                        <g key={edge.id}>
                          <path
                            id={`conn-${edge.id}`}
                            d={d}
                            className={`connector-path${isHi ? ' highlighted' : ''}`}
                          />
                          {activeTransfer && !session.reducedMotion && !session.documentHidden && (
                            <circle r="6" className="connector-packet">
                              <animateMotion dur="600ms" repeatCount="1" path={d} />
                            </circle>
                          )}
                        </g>
                      );
                    })}
                  </svg>
                )}

                {actorLayout.positions.map((pos, index) => {
                  const actor = actorById.get(pos.actorId);
                  if (!actor) return null;
                  const topAdjusted = isNarrow
                    ? (pos.slot.row === 0 ? 27 : 75)
                    : (pos.slot.y * 100);
                  return (
                    <div
                      key={actor.actorId}
                      className="hive-map-slot"
                      style={{
                        left: `${(pos.slot.x * 100).toFixed(2)}%`,
                        top: `${(actorLayout.mode === 'solo' || actorLayout.mode === 'duo' ? 50 : topAdjusted).toFixed(2)}%`,
                      }}
                    >
                      {renderStation(actor, index, actorLayout.mode === 'solo' ? 'solo' : 'map')}
                    </div>
                  );
                })}
              </div>
            ) : actorLayout.mode === 'grid' ? (
              <div className="hive-grid" data-testid="hive-grid">
                {orderedActors.map((actor, index) => renderStation(actor, index, 'grid'))}
              </div>
            ) : (
              /* Virtualized grid for >12 actors */
              <div
                ref={virtualWrapRef}
                className="hive-virtual-scroller"
                data-testid="hive-virtual-grid"
                onScroll={(e) => setVirtualScrollTop(e.currentTarget.scrollTop)}
              >
                <div style={{ height: totalVirtualRows * virtualRowHeight, position: 'relative' }}>
                  {Array.from({ length: Math.max(0, endRow - startRow) }, (_, offset) => {
                    const rowIdx = startRow + offset;
                    const slice = orderedActors.slice(rowIdx * virtualCols, (rowIdx + 1) * virtualCols);
                    return (
                      <div
                        key={rowIdx}
                        className="hive-grid"
                        style={{
                          position: 'absolute',
                          top: rowIdx * virtualRowHeight,
                          left: 0,
                          right: 0,
                          height: virtualRowHeight,
                          paddingTop: 4,
                          paddingBottom: 4,
                        }}
                      >
                        {slice.map((actor, colIdx) =>
                          renderStation(actor, rowIdx * virtualCols + colIdx, 'grid'),
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Bottom Event History Strip (matching painel.png) */}
      <section className="panel hive-strip" aria-label="Histórico recente de eventos">
        <div className="hive-strip-header">
          <div className="hive-strip-title">
            <IconHistory size={15} />
            <span>Histórico de eventos</span>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => sessionStore.setNav('history')}
            >
              Ver completo
            </button>
          </div>

          <div className="hive-strip-filters" role="group" aria-label="Filtrar eventos por agente">
            <button
              type="button"
              className="chip"
              aria-pressed={stripActorFilter === ''}
              onClick={() => setStripActorFilter('')}
            >
              Todos
            </button>
            {orderedActors.slice(0, isNarrow ? 3 : inspectorOpen ? 4 : 6).map((actor) => (
              <button
                key={actor.actorId}
                type="button"
                className="chip"
                aria-pressed={stripActorFilter === actor.actorId}
                onClick={() => setStripActorFilter(actor.actorId)}
              >
                <IconRole role={actor.role} size={12} />
                {ROLE_LABEL_PT[actor.role]}
              </button>
            ))}
          </div>
        </div>

        <div className="hive-strip-list">
          {stripItems.length === 0 ? (
            <div className="inspector-sub" style={{ padding: '8px 6px' }}>
              Nenhum evento correspondente neste recorte.
            </div>
          ) : (
            stripItems.map((item) => {
              const actor = actorById.get(item.actorId);
              return (
                <button
                  key={item.seq}
                  type="button"
                  className="strip-row"
                  onClick={() => {
                    sessionStore.selectEvent(item.seq);
                    sessionStore.setNav('history');
                  }}
                >
                  <span className="strip-time tabular">{formatAbsoluteTime(item.at)}</span>
                  <span style={{ color: 'var(--gold)', display: 'inline-flex' }}>
                    {actor ? <IconRole role={actor.role} size={13} /> : <IconHistory size={13} />}
                  </span>
                  <span className="truncate" title={item.summary}>
                    <strong>[{actor ? ROLE_LABEL_PT[actor.role] : item.actorId}]</strong> {item.summary}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </section>

      {/* T08 Right Agent Inspector */}
      {selectedActor && (
        <AgentInspector
          ref={inspectorRef}
          run={run}
          actor={selectedActor}
          sourceHealth={session.sourceHealth}
          referenceNowMs={session.isDemo && run.updatedAt ? Date.parse(run.updatedAt) : Date.now()}
          onClose={() => {
            const id = selectedActor.actorId;
            sessionStore.selectActor(null);
            requestAnimationFrame(() => stationRefs.current.get(id)?.focus());
          }}
        />
      )}
    </div>
  );
}

interface AgentInspectorProps {
  run: RunView;
  actor: ActorView;
  sourceHealth: 'ok' | 'reconnecting' | 'lost';
  referenceNowMs: number;
  onClose: () => void;
  ref?: React.Ref<HTMLElement>;
}

function AgentInspector({ run, actor, sourceHealth, referenceNowMs, onClose, ref }: AgentInspectorProps) {
  const vs = visualState(run, actor, { sourceHealth, nowMs: referenceNowMs });
  const pres = presence(run, actor, referenceNowMs);
  const task = resolvePrimaryTask(run, actor);
  const currentAttempt = task?.attempts.find((a) => a.attempt === task.attempt) ?? task?.attempts[task.attempts.length - 1] ?? null;
  const previousAttempts = (task?.attempts ?? []).filter((a) => a.attempt < (task?.attempt ?? 1));
  const revState = task ? reviewStatus(task) : null;
  const taskById = new Map(run.tasks.map((t) => [t.taskId, t]));

  return (
    <aside
      ref={ref}
      tabIndex={-1}
      className="panel inspector-panel"
      aria-label={`Inspetor do agente ${actor.name}`}
      data-testid="agent-inspector"
    >
      <div className="inspector-header">
        <div className="inspector-title-row">
          <BeePortrait role={actor.role} size={36} />
          <div style={{ minWidth: 0 }}>
            <h2 className="inspector-title truncate" title={`${ROLE_LABEL_PT[actor.role]} · ${actor.name}`}>
              {ROLE_LABEL_PT[actor.role]}
            </h2>
            <div className="inspector-sub truncate" title={actor.name}>
              {actor.name}
              {task ? ` · Tentativa ${task.attempt}` : ''}
            </div>
          </div>
        </div>
        <button
          type="button"
          className="icon-btn"
          aria-label="Fechar inspetor"
          onClick={onClose}
        >
          <IconClose size={16} />
        </button>
      </div>

      <div className="inspector-body">
        <div className="inspector-status-box">
          <span className="pill" data-tone={vs.tone}>
            <IconVisualState icon={vs.icon} size={13} />
            {vs.label}
          </span>
          {pres.status === 'late' && (
            <span className="pill" data-tone="warn">Sinal atrasado</span>
          )}
        </div>

        {currentAttempt?.block && (
          <div className="inspector-status-box" style={{ borderColor: 'var(--state-warn-border)', background: 'var(--state-warn-bg)' }}>
            <IconLink size={15} />
            <div style={{ fontSize: 12.5 }}>
              <div style={{ fontWeight: 700, color: '#fde68a' }}>
                {BLOCK_REASON_LABEL[currentAttempt.block.reason]}
              </div>
              {currentAttempt.block.waitingOn && (
                <div className="inspector-sub">
                  Aguardando: {taskById.get(currentAttempt.block.waitingOn)?.title ?? currentAttempt.block.waitingOn}
                </div>
              )}
            </div>
          </div>
        )}

        <div>
          <h3 className="inspector-section-title">Detalhes</h3>
          <dl className="detail-list">
            <div className="detail-row">
              <dt>Objetivo</dt>
              <dd>{task ? task.title : 'Coordenação geral da execução'}</dd>
            </div>
            <div className="detail-row">
              <dt>Provedor</dt>
              <dd>{PROVIDER_LABEL[actor.provider] ?? actor.provider}</dd>
            </div>
            <div className="detail-row">
              <dt>Modelo conf.</dt>
              <dd>
                {actor.modelConfirmed ? (
                  <span className="mono">{actor.modelConfirmed}</span>
                ) : (
                  <span style={{ color: 'var(--text-secondary)' }}>Não confirmado pelo host</span>
                )}
              </dd>
            </div>
            <div className="detail-row">
              <dt>Modelo solic.</dt>
              <dd className="mono">{actor.modelRequested ?? '—'}</dd>
            </div>
            <div className="detail-row">
              <dt>Presença</dt>
              <dd>
                {pres.status === 'unknown'
                  ? 'Desconhecida (sem heartbeat)'
                  : pres.status === 'late'
                    ? 'Atrasada (> 3× heartbeat)'
                    : pres.status === 'active'
                      ? 'Ativa'
                      : pres.status === 'idle'
                        ? 'Em repouso'
                        : 'Offline'}
              </dd>
            </div>
            <div className="detail-row">
              <dt>Atualização</dt>
              <dd className="tabular" title={actor.lastEventAt}>
                {formatAbsoluteTime(actor.lastEventAt)} · {formatRelativeTime(actor.lastEventAt, referenceNowMs)}
              </dd>
            </div>
          </dl>
        </div>

        {task && task.deps.length > 0 && (
          <div>
            <h3 className="inspector-section-title">Dependências ({task.deps.length})</h3>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {task.deps.map((depId) => {
                const depTask = taskById.get(depId);
                const depStatus = depTask?.status;
                const tone = depStatus === 'verified' ? 'ok' : depStatus === 'failed' ? 'danger' : 'warn';
                return (
                  <button
                    key={depId}
                    type="button"
                    className="pill"
                    data-tone={tone}
                    style={{ cursor: 'pointer' }}
                    onClick={() => sessionStore.openStageForTask(depId)}
                  >
                    {depTask ? depTask.title : `${depId} (ausente)`}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {task && (
          <div>
            <h3 className="inspector-section-title">
              Evidências e revisão
            </h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div className="detail-row">
                <dt>Revisão</dt>
                <dd>{revState ? REVIEW_STATUS_LABEL[revState] : '—'}</dd>
              </div>
              {currentAttempt && currentAttempt.evidence.length > 0 ? (
                currentAttempt.evidence.map((ev) => (
                  <button
                    key={ev.evidenceId}
                    type="button"
                    className="feature-item"
                    style={{ width: '100%', cursor: 'pointer', textAlign: 'left', padding: '8px 10px' }}
                    onClick={() => sessionStore.openEvidenceForTask(task.taskId)}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div className="feature-item-title truncate" title={ev.label}>{ev.label}</div>
                      <div className="feature-item-desc mono">
                        {ev.kind}{ev.revision ? ` · ${ev.revision.slice(0, 7)}` : ''}
                        {ev.invalidated ? ' · invalidada' : ''}
                      </div>
                    </div>
                    <span className="pill" data-tone={ev.invalidated ? 'warn' : ev.result === 'PASS' ? 'ok' : ev.result === 'FAIL' ? 'danger' : 'muted'}>
                      {ev.result}
                    </span>
                  </button>
                ))
              ) : (
                <div className="inspector-sub">Nenhuma evidência registrada nesta tentativa.</div>
              )}
            </div>
          </div>
        )}

        {previousAttempts.length > 0 && (
          <div>
            <h3 className="inspector-section-title">Tentativas anteriores</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {previousAttempts.map((att) => (
                <div key={att.attempt} className="feature-item" style={{ padding: '7px 10px' }}>
                  <div>
                    <div className="feature-item-title">Tentativa {att.attempt}</div>
                    <div className="feature-item-desc">
                      {TASK_STATUS_LABEL[att.status]} · {att.evidence.length}{' '}
                      {att.evidence.length === 1 ? 'prova' : 'provas'} · {att.reviews.length}{' '}
                      {att.reviews.length === 1 ? 'revisão' : 'revisões'}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {task && (
        <div className="inspector-footer">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => sessionStore.openStageForTask(task.taskId)}
          >
            Abrir etapa
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => sessionStore.openEvidenceForTask(task.taskId)}
          >
            Ver evidência
          </button>
        </div>
      )}
    </aside>
  );
}
