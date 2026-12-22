import { useEffect } from 'react';
import { sessionStore, useSession, type NavTab } from './state/session';
import {
  EnxameBrandMark,
  IconAlerts,
  IconDiagnostic,
  IconExport,
  IconHistory,
  IconHive,
  IconPrefs,
  IconProjects,
  IconRefresh,
  IconStages,
  IconWifiOff,
} from './components/Icons';
import { SidebarBeehive } from './components/BeeSprite';
import {
  ConnectSourceView,
  EmptySourceView,
  IncompatibleSourceView,
  ProjectsView,
  ReadingJournalView,
  SourceDiagnosticView,
  WelcomeView,
} from './screens/ProjectsViews';
import { HiveView } from './screens/HiveView';
import { EvidenceDrawer, StagesView } from './screens/StagesView';
import { ExportDialog, HistoryView } from './screens/HistoryView';
import {
  ActionRequiredDialog,
  AlertsView,
  PrefsView,
  ResumedDivergenceCard,
  SignalInterruptedCard,
} from './screens/AlertsPrefsViews';

const NAV_ITEMS: Array<{ id: NavTab; label: string }> = [
  { id: 'projects', label: 'Projetos' },
  { id: 'hive', label: 'Colmeia' },
  { id: 'stages', label: 'Etapas' },
  { id: 'history', label: 'Histórico' },
  { id: 'alerts', label: 'Alertas' },
  { id: 'prefs', label: 'Preferências' },
];

function NavIcon({ id }: { id: NavTab }) {
  switch (id) {
    case 'projects': return <IconProjects size={17} />;
    case 'hive': return <IconHive size={17} />;
    case 'stages': return <IconStages size={17} />;
    case 'history': return <IconHistory size={17} />;
    case 'alerts': return <IconAlerts size={17} />;
    case 'prefs': return <IconPrefs size={17} />;
  }
}

export function App() {
  const session = useSession();

  useEffect(() => {
    sessionStore.init();
  }, []);

  const run = session.displayedRun;
  const openAlertCount = session.alertsList.filter((a) => a.open).length;

  const liveStatus = (() => {
    if (session.sourceHealth !== 'ok') {
      return {
        tone: 'danger' as const,
        label: session.reconnectSecondsLeft !== null
          ? `Reconectando em ${session.reconnectSecondsLeft} s`
          : 'Sinal interrompido',
      };
    }
    if (session.liveCursor.paused) {
      return {
        tone: 'warn' as const,
        label: session.newEventsCount > 0
          ? `Pausado · ${session.newEventsCount} novos`
          : `Pausado · seq ${session.liveCursor.shown}`,
      };
    }
    if (!run) return { tone: 'muted' as const, label: 'Aguardando fonte' };
    if (run.outcome) return { tone: 'muted' as const, label: 'Execução encerrada' };
    return { tone: 'ok' as const, label: 'Projeto ativo' };
  })();

  const selectedEvidenceTask =
    session.overlay === 'evidence' && run && session.selectedTaskId
      ? run.tasks.find((t) => t.taskId === session.selectedTaskId) ?? null
      : null;

  const renderMainContent = () => {
    if (session.overlay === 'welcome') return <WelcomeView />;
    if (session.overlay === 'connect') return <ConnectSourceView session={session} />;
    if (session.overlay === 'empty') return <EmptySourceView />;
    if (session.overlay === 'incompatible') return <IncompatibleSourceView session={session} />;
    if (session.overlay === 'reading') return <ReadingJournalView session={session} />;
    if (session.overlay === 'diagnostic') return <SourceDiagnosticView session={session} />;
    if (session.overlay === 'reconnecting') {
      return (
        <section className="centered-screen">
          <div style={{ width: '100%', maxWidth: 660 }}>
            <SignalInterruptedCard session={session} />
          </div>
        </section>
      );
    }
    if (session.overlay === 'resumed') {
      return (
        <section className="centered-screen">
          <div style={{ width: '100%', maxWidth: 660 }}>
            <ResumedDivergenceCard session={session} />
          </div>
        </section>
      );
    }

    switch (session.nav) {
      case 'projects': return <ProjectsView session={session} />;
      case 'hive': return <HiveView session={session} />;
      case 'stages': return <StagesView session={session} />;
      case 'history': return <HistoryView session={session} />;
      case 'alerts': return <AlertsView session={session} />;
      case 'prefs': return <PrefsView session={session} />;
    }
  };

  return (
    <div className="app-shell">
      {/* Single polite aria-live region announcing meaningful live changes once */}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-testid="live-region">
        {session.liveAnnouncement}
      </div>

      {/* Top Header Bar (matches painel.png) */}
      <header className="topbar">
        <div className="topbar-brand">
          <EnxameBrandMark size={28} />
          <div className="topbar-titles">
            <div className="topbar-heading">
              <span className="topbar-app-name">Enxame</span>
              {run && (
                <>
                  <span className="topbar-sep">/</span>
                  <span className="topbar-project-name truncate" title={`${run.projectName} · ${run.runId}`}>
                    {run.projectName}
                  </span>
                </>
              )}
            </div>
            <span className="topbar-subtitle truncate">
              {run ? run.title : 'Acompanhamento local de agentes em modo somente leitura'}
            </span>
          </div>
        </div>

        <div className="topbar-actions">
          {session.isDemo && (
            <span className="demo-badge" data-testid="demo-badge" title="Dados fictícios em memória">
              DEMO
            </span>
          )}

          <span className="live-pill tabular" data-tone={liveStatus.tone} data-testid="live-status-pill">
            <span className="status-dot" aria-hidden="true" />
            {liveStatus.label}
          </span>

          {run && (
            <button
              type="button"
              className="icon-btn"
              title="Exportar retrato offline"
              aria-label="Exportar retrato offline"
              onClick={() => sessionStore.setOverlay('export')}
            >
              <IconExport size={17} />
            </button>
          )}

          <button
            type="button"
            className={`icon-btn${session.nav === 'alerts' ? ' active' : ''}`}
            title="Central de alertas"
            aria-label={`Central de alertas (${openAlertCount} abertos)`}
            onClick={() => sessionStore.setNav('alerts')}
          >
            <IconAlerts size={17} />
            {openAlertCount > 0 && (
              <span className="icon-btn-badge" aria-hidden="true">
                {openAlertCount}
              </span>
            )}
          </button>

          <button
            type="button"
            className={`icon-btn${session.overlay === 'diagnostic' ? ' active' : ''}`}
            title="Diagnóstico da fonte"
            aria-label="Diagnóstico da fonte"
            onClick={() => sessionStore.setOverlay(session.overlay === 'diagnostic' ? null : 'diagnostic')}
          >
            <IconDiagnostic size={17} />
          </button>

          <button
            type="button"
            className={`icon-btn${session.nav === 'prefs' ? ' active' : ''}`}
            title="Preferências"
            aria-label="Preferências"
            onClick={() => sessionStore.setNav('prefs')}
          >
            <IconPrefs size={17} />
          </button>
        </div>
      </header>

      {/* Left Navigation Sidebar */}
      <aside className="sidebar" aria-label="Barra lateral">
        <nav className="sidebar-nav" aria-label="Navegação principal">
          {NAV_ITEMS.map((item) => {
            const active = session.nav === item.id && !session.overlay;
            return (
              <button
                key={item.id}
                type="button"
                className="nav-item"
                aria-current={active ? 'page' : undefined}
                data-testid={`nav-${item.id}`}
                onClick={() => sessionStore.setNav(item.id)}
              >
                <NavIcon id={item.id} />
                <span className="nav-item-label truncate">{item.label}</span>
                {item.id === 'alerts' && openAlertCount > 0 && (
                  <span className="nav-item-count">{openAlertCount}</span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <SidebarBeehive />
          <div className="sidebar-source-meta">
            <div className="sidebar-source-mode">
              <span className="status-dot" style={{ background: 'var(--state-ok)' }} />
              <span>Leitura local</span>
            </div>
            <span className="truncate" title={session.activeRef ? `${session.activeRef.sourceLabel} · ${session.activeRef.runId}` : 'Sem execução'}>
              {session.activeRef ? `${session.activeRef.kind} · ${session.activeRef.runId}` : 'Somente leitura'}
            </span>
          </div>
        </div>
      </aside>

      {/* Main Content Landmark */}
      <main className="main-area">
        {/* Inline Signal Interrupted Banner when user stays on Hive/Stages */}
        {session.sourceHealth !== 'ok' && session.overlay !== 'reconnecting' && session.overlay !== 'diagnostic' && (
          <div className="status-banner" data-tone="danger" role="alert" data-testid="signal-banner">
            <div className="status-banner-body">
              <IconWifiOff size={18} />
              <div className="status-banner-text">
                <span className="status-banner-title">Sinal interrompido — exibindo último estado conhecido</span>
                <span className="status-banner-sub tabular">
                  {session.reconnectSecondsLeft !== null
                    ? `Nova tentativa automática em ${session.reconnectSecondsLeft} s`
                    : 'Reconectando…'}
                </span>
              </div>
            </div>
            <div className="status-banner-actions">
              <button type="button" className="btn btn-sm btn-primary" onClick={() => sessionStore.retryNow()}>
                <IconRefresh size={14} />
                Tentar agora
              </button>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => sessionStore.setOverlay('reconnecting')}>
                Detalhes
              </button>
            </div>
          </div>
        )}

        {/* Inline Resumed Divergence Banner (T19) */}
        {session.resumedDivergence && !session.overlay && session.nav === 'hive' && (
          <div className="status-banner" data-tone="warn" data-testid="resumed-banner">
            <div className="status-banner-body">
              <div className="status-banner-text">
                <span className="status-banner-title">
                  Prova invalidada em "{session.resumedDivergence.taskTitle}" — progresso {session.resumedDivergence.beforeVerified}/{session.resumedDivergence.required} → {session.resumedDivergence.afterVerified}/{session.resumedDivergence.required}
                </span>
                <span className="status-banner-sub">
                  Histórico preservado. Examine a prova para conferir a divergência.
                </span>
              </div>
            </div>
            <div className="status-banner-actions">
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => sessionStore.setOverlay('resumed')}
              >
                Ver divergência
              </button>
            </div>
          </div>
        )}

        {renderMainContent()}
      </main>

      {/* Dialog Overlays: T11 Evidence, T14/T15 Export, T17 Action Required */}
      {selectedEvidenceTask && run && (
        <EvidenceDrawer
          run={run}
          task={selectedEvidenceTask}
          onClose={() => sessionStore.setOverlay(null)}
        />
      )}

      {(session.overlay === 'export' || session.overlay === 'offline-summary') && (
        <ExportDialog
          session={session}
          onClose={() => sessionStore.setOverlay(null)}
        />
      )}

      {session.overlay === 'action-required' && (
        <ActionRequiredDialog
          session={session}
          onClose={() => sessionStore.setOverlay(null)}
        />
      )}
    </div>
  );
}
export default App;
