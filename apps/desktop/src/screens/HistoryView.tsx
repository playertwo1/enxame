import { useEffect, useMemo, useRef, useState } from 'react';
import { timeline } from '../lib/enxame';
import { ROLE_LABEL_PT } from '../art/manifest';
import { sessionStore, type SessionSnapshot } from '../state/session';
import { formatAbsoluteDateTime, formatAbsoluteTime } from '../lib/format';
import {
  IconClose,
  IconExport,
  IconPause,
  IconPlay,
  IconSearch,
} from '../components/Icons';

const ROW_HEIGHT = 44;

const KIND_LABEL_PT: Record<string, string> = {
  failure: 'Falha',
  intervention: 'Intervenção',
  block: 'Bloqueio',
  evidence: 'Evidência',
  plan: 'Plano',
  presence: 'Presença',
  lifecycle: 'Ciclo',
};

const KIND_FILTERS: Array<{ id: string; label: string }> = [
  { id: 'failure', label: 'Falhas' },
  { id: 'intervention', label: 'Intervenções' },
  { id: 'block', label: 'Bloqueios' },
  { id: 'evidence', label: 'Evidências' },
  { id: 'plan', label: 'Plano' },
];

interface HistoryViewProps {
  session: SessionSnapshot;
}

/** T12 (Histórico virtualizado) + T13 (Reprodução pausada & seek) */
export function HistoryView({ session }: HistoryViewProps) {
  const run = session.displayedRun;
  const { displayedEvents, liveCursor, newEventsCount, timelineFilters, selectedEventSeq } = session;
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportH, setViewportH] = useState(420);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const measure = () => setViewportH(el.clientHeight || 420);
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, []);

  const result = useMemo(
    () => timeline(displayedEvents, run, timelineFilters),
    [displayedEvents, run, timelineFilters],
  );

  // Reverse chronological display while preserving stable virtualized indexing
  const rows = useMemo(() => [...result.items].reverse(), [result.items]);

  const totalHeight = rows.length * ROW_HEIGHT;
  const overscan = 6;
  const startIdx = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - overscan);
  const endIdx = Math.min(rows.length, Math.ceil((scrollTop + viewportH) / ROW_HEIGHT) + overscan);
  const visibleSlice = rows.slice(startIdx, endIdx);

  const actorById = useMemo(
    () => new Map((run?.actors ?? []).map((a) => [a.actorId, a])),
    [run?.actors],
  );

  const activeKinds = timelineFilters.kinds ?? [];
  const hasFilters = Boolean(
    (timelineFilters.text && timelineFilters.text.trim())
    || timelineFilters.actorId
    || timelineFilters.phaseId
    || activeKinds.length > 0,
  );

  const toggleKind = (kindId: string) => {
    const next = activeKinds.includes(kindId)
      ? activeKinds.filter((k) => k !== kindId)
      : [...activeKinds, kindId];
    sessionStore.setTimelineFilters({ ...timelineFilters, kinds: next.length ? next : undefined });
  };

  const handleResumeLive = () => {
    const preservedScrollTop = scrollerRef.current?.scrollTop ?? scrollTop;
    sessionStore.resumeTimeline();
    requestAnimationFrame(() => {
      if (scrollerRef.current) {
        scrollerRef.current.scrollTop = preservedScrollTop;
      }
    });
  };

  if (!run) {
    return (
      <section className="centered-screen">
        <div className="panel feature-card">
          <h1 className="view-title">Histórico</h1>
          <p className="view-subtitle">Abra uma execução para explorar os registros do diário.</p>
        </div>
      </section>
    );
  }

  return (
    <section className="view-shell" aria-labelledby="history-heading">
      <div className="view-header">
        <div>
          <h1 id="history-heading" className="view-title">
            {liveCursor.paused ? 'Reprodução pausada' : 'Histórico'}
          </h1>
          <p className="view-subtitle tabular" data-testid="history-count">
            {run.projectName} / {run.runId} · Exibindo {result.filtered.toLocaleString('pt-BR')} de {result.total.toLocaleString('pt-BR')} eventos
            {liveCursor.paused ? ` · Corte no evento ${liveCursor.shown}` : ''}
          </p>
        </div>

        <div className="view-toolbar">
          {newEventsCount > 0 && (
            <span className="pill tabular" data-tone="warn" data-testid="new-events-badge">
              {newEventsCount} novos eventos
            </span>
          )}
          {liveCursor.paused ? (
            <button
              key="resume-live"
              type="button"
              className="btn btn-primary"
              data-testid="resume-live-btn"
              onClick={handleResumeLive}
            >
              <IconPlay size={15} />
              Voltar ao vivo
            </button>
          ) : (
            <button
              key="pause-live"
              type="button"
              className="btn"
              data-testid="pause-live-btn"
              onClick={() => sessionStore.pauseTimeline()}
            >
              <IconPause size={15} />
              Pausar histórico
            </button>
          )}
          <button
            type="button"
            className="btn"
            data-testid="open-export-btn"
            onClick={() => sessionStore.setOverlay('export')}
          >
            <IconExport size={15} />
            Exportar
          </button>
        </div>
      </div>

      {/* Filters & Time Scrubber */}
      <div className="panel history-controls">
        <div className="filter-bar">
          <div style={{ position: 'relative', flex: '1 1 220px', display: 'flex', alignItems: 'center' }}>
            <span style={{ position: 'absolute', left: 10, color: 'var(--text-muted)', display: 'inline-flex', pointerEvents: 'none' }}>
              <IconSearch size={14} />
            </span>
            <input
              type="search"
              className="input input-search"
              style={{ paddingLeft: 32, width: '100%' }}
              placeholder="Buscar no histórico (sem diferenciar acentos)…"
              aria-label="Buscar no histórico"
              data-testid="history-search"
              value={timelineFilters.text ?? ''}
              onChange={(e) =>
                sessionStore.setTimelineFilters({ ...timelineFilters, text: e.target.value })
              }
            />
          </div>

          <select
            className="select"
            aria-label="Filtrar por agente"
            data-testid="history-actor-filter"
            value={timelineFilters.actorId ?? ''}
            onChange={(e) =>
              sessionStore.setTimelineFilters({
                ...timelineFilters,
                actorId: e.target.value || undefined,
              })
            }
          >
            <option value="">Todos os agentes</option>
            {run.actors.map((a) => (
              <option key={a.actorId} value={a.actorId}>
                {a.name} ({ROLE_LABEL_PT[a.role]})
              </option>
            ))}
          </select>

          {run.phases.length > 0 && (
            <select
              className="select"
              aria-label="Filtrar por fase"
              data-testid="history-phase-filter"
              value={timelineFilters.phaseId ?? ''}
              onChange={(e) =>
                sessionStore.setTimelineFilters({
                  ...timelineFilters,
                  phaseId: e.target.value || undefined,
                })
              }
            >
              <option value="">Todas as fases</option>
              {run.phases.map((p) => (
                <option key={p.phaseId} value={p.phaseId}>
                  {p.title}
                </option>
              ))}
            </select>
          )}

          {hasFilters && (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              data-testid="clear-filters-btn"
              onClick={() => sessionStore.clearTimelineFilters()}
            >
              Limpar filtros
            </button>
          )}
        </div>

        <div className="filter-bar" role="group" aria-label="Filtrar por tipo de evento">
          {KIND_FILTERS.map((k) => (
            <button
              key={k.id}
              type="button"
              className="chip"
              aria-pressed={activeKinds.includes(k.id)}
              onClick={() => toggleKind(k.id)}
            >
              {k.label}
            </button>
          ))}
        </div>

        <div className="scrubber-bar">
          <label htmlFor="timeline-scrubber" className="inspector-sub" style={{ whiteSpace: 'nowrap' }}>
            Linha do tempo
          </label>
          <input
            id="timeline-scrubber"
            type="range"
            className="scrubber-range"
            min={1}
            max={Math.max(1, liveCursor.received)}
            value={Math.max(1, liveCursor.shown)}
            data-testid="timeline-scrubber"
            onChange={(e) => sessionStore.seekTimeline(Number(e.target.value))}
          />
          <span className="mono" style={{ fontSize: 12, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }} data-testid="cursor-seq-label">
            seq {liveCursor.shown} / {liveCursor.received}
          </span>
        </div>
      </div>

      {/* Virtualized Event List */}
      <div className="panel" style={{ flex: '1 1 auto', minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        {rows.length === 0 ? (
          <div className="centered-screen">
            <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'center' }}>
              <div className="feature-item-title">Nenhum evento encontrado para os filtros ativos.</div>
              {hasFilters && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => sessionStore.clearTimelineFilters()}
                >
                  Limpar filtros
                </button>
              )}
            </div>
          </div>
        ) : (
          <div
            ref={scrollerRef}
            className="virtual-list-wrap"
            role="list"
            aria-label="Lista virtualizada de eventos"
            data-testid="virtual-history-list"
            onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
          >
            <div style={{ height: totalHeight, position: 'relative' }}>
              {visibleSlice.map((item, offset) => {
                const index = startIdx + offset;
                const isSelected = selectedEventSeq === item.seq;
                const actor = actorById.get(item.actorId);
                const kindTone =
                  item.kind === 'failure'
                    ? 'danger'
                    : item.kind === 'intervention' || item.kind === 'block'
                      ? 'warn'
                      : item.kind === 'evidence'
                        ? 'ok'
                        : 'muted';

                return (
                  <div
                    key={item.seq}
                    role="listitem"
                    tabIndex={0}
                    className={`virtual-row${isSelected ? ' selected' : ''}`}
                    style={{ top: index * ROW_HEIGHT }}
                    data-seq={item.seq}
                    data-selected={isSelected ? 'true' : 'false'}
                    onClick={() => sessionStore.selectEvent(item.seq)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        sessionStore.selectEvent(item.seq);
                      }
                    }}
                  >
                    <span className="mono" style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                      #{item.seq}
                    </span>
                    <span className="tabular" style={{ color: 'var(--text-secondary)', fontSize: 12 }} title={item.at}>
                      {formatAbsoluteTime(item.at)}
                    </span>
                    <span className="pill virtual-row-kind" data-tone={kindTone}>
                      {KIND_LABEL_PT[item.kind] ?? item.kind}
                    </span>
                    <span className="truncate" title={item.summary}>
                      <strong>{actor ? actor.name : item.actorId}:</strong> {item.summary}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

/** T14 (Exportar histórico) + T15 (Resumo offline) */
export function ExportDialog({ session, onClose }: { session: SessionSnapshot; onClose: () => void }) {
  const run = session.displayedRun;
  const { liveCursor, exportStatus, overlay } = session;
  const isSummary = overlay === 'offline-summary';
  const cutEvent = session.displayedEvents[session.displayedEvents.length - 1];

  return (
    <div className="drawer-backdrop" role="dialog" aria-modal="true" aria-labelledby="export-title" data-testid="export-dialog">
      <div className="panel drawer-dialog">
        <div className="drawer-header">
          <div>
            <h2 id="export-title" className="view-title" style={{ fontSize: 18 }}>
              {isSummary ? 'Resumo offline' : 'Exportar histórico'}
            </h2>
            <p className="view-subtitle tabular">
              {run ? `${run.projectName} / ${run.runId}` : 'Execução'} · Até o evento {liveCursor.shown}
            </p>
          </div>
          <button type="button" className="icon-btn" aria-label="Fechar exportação" onClick={onClose}>
            <IconClose size={16} />
          </button>
        </div>

        <div className="drawer-body">
          {isSummary && run ? (
            <>
              <div className="feature-item">
                <div>
                  <div className="feature-item-title">Retrato às {formatAbsoluteDateTime(cutEvent?.at ?? run.updatedAt)}</div>
                  <div className="feature-item-desc tabular">
                    {run.progress.verified} de {run.progress.required} verificadas · corte exato no evento {liveCursor.shown}
                  </div>
                </div>
                <span className="pill" data-tone="gold">Offline</span>
              </div>
              <div className="feature-items">
                <div className="feature-item">
                  <span className="feature-item-title">Verificadas</span>
                  <span className="pill tabular" data-tone="ok">{run.progress.byStatus.verified ?? 0}</span>
                </div>
                <div className="feature-item">
                  <span className="feature-item-title">Em execução</span>
                  <span className="pill tabular" data-tone="active">{run.progress.byStatus.working ?? 0}</span>
                </div>
                <div className="feature-item">
                  <span className="feature-item-title">Bloqueadas</span>
                  <span className="pill tabular" data-tone="warn">{run.progress.byStatus.blocked ?? 0}</span>
                </div>
                <div className="feature-item">
                  <span className="feature-item-title">Falhas</span>
                  <span className="pill tabular" data-tone="danger">{run.progress.byStatus.failed ?? 0}</span>
                </div>
              </div>
            </>
          ) : (
            <div className="feature-items">
              <div className="feature-item">
                <div>
                  <div className="feature-item-title">HTML offline</div>
                  <div className="feature-item-desc">
                    Resumo visual escuro autônomo, com data de corte (seq {liveCursor.shown}) e todo texto escapado.
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  data-testid="export-html-btn"
                  onClick={() => sessionStore.runExport('html')}
                >
                  Salvar HTML
                </button>
              </div>
              <div className="feature-item">
                <div>
                  <div className="feature-item-title">JSON do contrato</div>
                  <div className="feature-item-desc">
                    Somente campos permitidos pelo contrato v1 até o evento {liveCursor.shown}.
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  data-testid="export-json-btn"
                  onClick={() => sessionStore.runExport('json')}
                >
                  Salvar JSON
                </button>
              </div>
              <div className="feature-item">
                <div>
                  <div className="feature-item-title">Privacidade</div>
                  <div className="feature-item-desc">
                    Sem prompts, sem conversas e sem caminhos locais do dispositivo.
                  </div>
                </div>
                <span className="pill" data-tone="ok">Sanitizado</span>
              </div>
            </div>
          )}

          {exportStatus && (
            <div
              className="status-banner"
              data-tone={exportStatus.state === 'saved' ? 'ok' : 'warn'}
              data-testid="export-status"
            >
              <div className="status-banner-text">
                <span className="status-banner-title">
                  {exportStatus.state === 'saved'
                    ? `Cópia ${exportStatus.format.toUpperCase()} salva: ${exportStatus.name}`
                    : 'Exportação cancelada — nenhum arquivo parcial gravado.'}
                </span>
              </div>
            </div>
          )}
        </div>

        <div className="drawer-footer">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => sessionStore.setOverlay(isSummary ? 'export' : 'offline-summary')}
          >
            {isSummary ? 'Voltar para opções' : 'Ver resumo offline'}
          </button>
          <button type="button" className="btn" onClick={onClose}>
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}
