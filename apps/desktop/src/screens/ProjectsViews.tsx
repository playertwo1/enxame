import type { RunRef, SourceRoot } from '../../../../contracts/event-v1';
import { sessionStore, type SessionSnapshot } from '../state/session';
import {
  formatAbsoluteDateTime,
  formatBytes,
  formatRelativeTime,
  ISSUE_CODE_LABEL,
} from '../lib/format';
import {
  EnxameBrandMark,
  IconCheck,
  IconDiagnostic,
  IconProjects,
  IconRefresh,
  IconShieldCheck,
} from '../components/Icons';

interface ViewProps {
  session: SessionSnapshot;
}

/** T01 · Boas-vindas */
export function WelcomeView() {
  return (
    <section className="centered-screen" aria-labelledby="welcome-heading">
      <div className="panel feature-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <EnxameBrandMark size={36} />
          <div>
            <h1 id="welcome-heading" className="view-title">
              Boas-vindas ao Enxame
            </h1>
            <p className="view-subtitle">
              Acompanhe uma execução local de agentes em modo somente leitura.
            </p>
          </div>
        </div>

        <div className="feature-items">
          <div className="feature-item">
            <div>
              <div className="feature-item-title">Escolher pasta</div>
              <div className="feature-item-desc">
                Autorize apenas o projeto desejado com acesso restrito de leitura.
              </div>
            </div>
            <span className="pill" data-tone="gold">Local</span>
          </div>
          <div className="feature-item">
            <div>
              <div className="feature-item-title">Experimentar demonstração</div>
              <div className="feature-item-desc">
                Explore o projeto fictício Aurora totalmente em memória, sem tocar no disco.
              </div>
            </div>
            <span className="pill" data-tone="muted">Em memória</span>
          </div>
          <div className="feature-item">
            <div>
              <div className="feature-item-title">Privacidade garantida</div>
              <div className="feature-item-desc">
                Sem envio de conversas, sem porta de rede aberta e sem execução automática de comandos.
              </div>
            </div>
            <IconShieldCheck size={18} />
          </div>
        </div>

        <div className="feature-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => sessionStore.pickNewSource()}
          >
            Escolher pasta
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => sessionStore.enterDemoMode()}
          >
            Experimentar demonstração
          </button>
        </div>
      </div>
    </section>
  );
}

/** T02 · Conectar fonte */
export function ConnectSourceView({ session }: ViewProps) {
  const src: SourceRoot | null = session.pendingConnectSource ?? session.sources[0] ?? null;

  return (
    <section className="centered-screen" aria-labelledby="connect-heading">
      <div className="panel feature-card">
        <div>
          <h1 id="connect-heading" className="view-title">
            Conectar fonte
          </h1>
          <p className="view-subtitle">
            Selecione e valide o formato da execução autorizada.
          </p>
        </div>

        <div className="feature-items">
          <div className="feature-item">
            <div>
              <div className="feature-item-title">Enxame</div>
              <div className="feature-item-desc">Diário de eventos v1 (JSONL incremental)</div>
            </div>
            {src?.kind === 'enxame' && <span className="pill" data-tone="ok">Detectado</span>}
          </div>
          <div className="feature-item">
            <div>
              <div className="feature-item-title">T3 Swarm</div>
              <div className="feature-item-desc">Board e estado em modo somente leitura</div>
            </div>
            {src?.kind === 't3-swarm' && <span className="pill" data-tone="ok">Detectado</span>}
          </div>
          <div className="feature-item">
            <div>
              <div className="feature-item-title">
                {src ? src.label : 'Nenhuma pasta selecionada'}
              </div>
              <div className="feature-item-desc">
                {src ? 'Pasta autorizada explicitamente pelo usuário' : 'Escolha uma pasta local para iniciar'}
              </div>
            </div>
            <IconProjects size={18} />
          </div>
        </div>

        <div className="feature-actions">
          {src ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => sessionStore.confirmConnectSource(src.sourceId)}
            >
              Validar fonte
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => sessionStore.pickNewSource()}
            >
              Escolher pasta
            </button>
          )}
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => sessionStore.setOverlay(null)}
          >
            Voltar
          </button>
        </div>
      </div>
    </section>
  );
}

/** T04 · Nenhuma execução */
export function EmptySourceView() {
  return (
    <section className="centered-screen" aria-labelledby="empty-heading">
      <div className="panel feature-card">
        <div>
          <h1 id="empty-heading" className="view-title">
            Nenhuma execução
          </h1>
          <p className="view-subtitle">
            A pasta está conectada. Ainda não há eventos registrados.
          </p>
        </div>

        <div className="feature-items">
          <div className="feature-item">
            <div>
              <div className="feature-item-title">Fonte pronta</div>
              <div className="feature-item-desc">Aguardando o primeiro registro v1 ou board T3 Swarm.</div>
            </div>
            <span className="pill" data-tone="ok">Pronta</span>
          </div>
          <div className="feature-item">
            <div>
              <div className="feature-item-title">Modo de leitura</div>
              <div className="feature-item-desc">O painel acompanha a execução e não inicia agentes.</div>
            </div>
          </div>
          <div className="feature-item">
            <div>
              <div className="feature-item-title">Demonstração</div>
              <div className="feature-item-desc">Explore um projeto fictício em memória enquanto aguarda.</div>
            </div>
          </div>
        </div>

        <div className="feature-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => sessionStore.enterDemoMode()}
          >
            Abrir demonstração
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => sessionStore.refreshSources()}
          >
            <IconRefresh size={15} />
            Verificar novamente
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => sessionStore.pickNewSource()}
          >
            Escolher outra pasta
          </button>
        </div>
      </div>
    </section>
  );
}

/** T05 · Fonte incompatível */
export function IncompatibleSourceView({ session }: ViewProps) {
  const foundVersion = session.readState.issue?.foundVersion;

  return (
    <section className="centered-screen" aria-labelledby="incompat-heading">
      <div className="panel feature-card">
        <div>
          <h1 id="incompat-heading" className="view-title">
            Fonte incompatível
          </h1>
          <p className="view-subtitle">
            Os dados originais permanecem intactos.
          </p>
        </div>

        <div className="feature-items">
          <div className="feature-item">
            <div>
              <div className="feature-item-title">
                Versão encontrada: {foundVersion !== undefined ? `v${foundVersion}` : 'desconhecida'}
              </div>
              <div className="feature-item-desc">
                Esta edição do Enxame lê exclusivamente eventos do contrato v1.
              </div>
            </div>
            <span className="pill" data-tone="danger">Incompatível</span>
          </div>
          <div className="feature-item">
            <div>
              <div className="feature-item-title">Última leitura válida</div>
              <div className="feature-item-desc">
                {session.readState.cursor > 0
                  ? `Evento ${session.readState.cursor} preservado antes da incompatibilidade.`
                  : 'Nenhuma nesta execução.'}
              </div>
            </div>
          </div>
          <div className="feature-item">
            <div>
              <div className="feature-item-title">Recuperação</div>
              <div className="feature-item-desc">
                Escolha outro diário compatível ou atualize o aplicativo.
              </div>
            </div>
          </div>
        </div>

        <div className="feature-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              sessionStore.setNav('projects');
            }}
          >
            Trocar fonte
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => sessionStore.pickNewSource()}
          >
            Escolher outra pasta
          </button>
        </div>
      </div>
    </section>
  );
}

/** T31 · Lendo diário */
export function ReadingJournalView({ session }: ViewProps) {
  const reading = session.reading;
  const pct = reading && reading.totalBytes > 0
    ? Math.min(100, Math.round((reading.bytesRead / reading.totalBytes) * 100))
    : 0;

  return (
    <section className="centered-screen" aria-labelledby="reading-heading">
      <div className="panel feature-card">
        <div>
          <h1 id="reading-heading" className="view-title">
            Lendo diário
          </h1>
          <p className="view-subtitle">
            {reading?.runLabel ?? 'Execução selecionada'} · Somente leitura
          </p>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
            <span>Reconstruindo estado local</span>
            <span className="tabular" data-testid="reading-percent">
              {pct}%
            </span>
          </div>
          <div className="progress-track" style={{ width: '100%', height: 10 }}>
            <div className="progress-fill" style={{ width: `${pct}%` }} />
          </div>
        </div>

        <div className="feature-items">
          <div className="feature-item">
            <div>
              <div className="feature-item-title">Contrato v1</div>
              <div className="feature-item-desc">Leitura em lotes incrementais de 256 KiB</div>
            </div>
            <span className="pill" data-tone="ok">Compatível</span>
          </div>
          <div className="feature-item">
            <div>
              <div className="feature-item-title">Progresso da leitura</div>
              <div className="feature-item-desc tabular">
                {reading
                  ? `${reading.eventsRead} registros validados (${formatBytes(reading.bytesRead)} de ${formatBytes(reading.totalBytes)})`
                  : 'Preparando leitura…'}
              </div>
            </div>
          </div>
        </div>

        <div className="feature-actions">
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => sessionStore.cancelRead()}
          >
            Cancelar leitura
          </button>
        </div>
      </div>
    </section>
  );
}

/** T33 · Diagnóstico da fonte */
export function SourceDiagnosticView({ session }: ViewProps) {
  const { readState, activeRef, sourceHealth, sourceError, lastReadAt } = session;
  const issue = readState.issue;

  return (
    <section className="centered-screen" aria-labelledby="diag-heading">
      <div className="panel feature-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <IconDiagnostic size={22} />
          <div>
            <h1 id="diag-heading" className="view-title">
              Diagnóstico da fonte
            </h1>
            <p className="view-subtitle">
              {activeRef ? `${activeRef.projectId} / ${activeRef.runId}` : 'Nenhuma execução ativa'}
            </p>
          </div>
        </div>

        <div className="feature-items">
          <div className="feature-item">
            <div>
              <div className="feature-item-title">Último evento íntegro</div>
              <div className="feature-item-desc tabular">
                Evento {readState.cursor} · estado preservado ({readState.events.length} aplicados, {readState.duplicates} duplicados ignorados)
              </div>
            </div>
            <span className="pill" data-tone={issue ? 'warn' : 'ok'}>
              {issue ? 'Leitura parcial' : 'Íntegro'}
            </span>
          </div>

          {issue ? (
            <div className="feature-item">
              <div>
                <div className="feature-item-title">
                  {issue.seq !== null ? `Evento ${issue.seq}` : 'Registro interrompido'}
                  {issue.line !== null ? ` · linha ${issue.line}` : ''}
                </div>
                <div className="feature-item-desc">
                  {ISSUE_CODE_LABEL[issue.code] ?? issue.code} — leitura suspensa sem modificar o arquivo.
                </div>
              </div>
              <span className="pill" data-tone="danger">{issue.code}</span>
            </div>
          ) : (
            <div className="feature-item">
              <div>
                <div className="feature-item-title">Saúde da origem</div>
                <div className="feature-item-desc">
                  {sourceError ?? (sourceHealth === 'ok' ? 'Conexão estável em modo somente leitura.' : 'Aguardando reconexão com a pasta local.')}
                </div>
              </div>
              <span className="pill" data-tone={sourceHealth === 'ok' ? 'ok' : 'warn'}>
                {sourceHealth === 'ok' ? 'Estável' : 'Reconectando'}
              </span>
            </div>
          )}

          <div className="feature-item">
            <div>
              <div className="feature-item-title">Última leitura</div>
              <div className="feature-item-desc tabular">
                {lastReadAt ? `${formatAbsoluteDateTime(lastReadAt)} (${formatRelativeTime(lastReadAt)})` : 'Ainda não concluída'}
              </div>
            </div>
          </div>

          <div className="feature-item">
            <div>
              <div className="feature-item-title">Orientação</div>
              <div className="feature-item-desc">
                Confira a origem no host sem alterar manualmente o diário. Reconcilie para tentar ler novamente.
              </div>
            </div>
          </div>
        </div>

        <div className="feature-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => sessionStore.retryNow()}
          >
            <IconRefresh size={15} />
            Reconectar agora
          </button>
          {readState.run && (
            <button
              type="button"
              className="btn"
              onClick={() => sessionStore.setOverlay(null)}
            >
              Ver último estado válido
            </button>
          )}
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => sessionStore.setNav('projects')}
          >
            Trocar execução
          </button>
        </div>
      </div>
    </section>
  );
}

/** T03 · Projetos */
export function ProjectsView({ session }: ViewProps) {
  const { sources, runsBySource, activeRef } = session;
  const allRuns: Array<{ source: SourceRoot; run: RunRef }> = [];

  for (const source of sources) {
    for (const run of runsBySource[source.sourceId] ?? []) {
      allRuns.push({ source, run });
    }
  }
  allRuns.sort((a, b) => b.run.modifiedMs - a.run.modifiedMs);

  return (
    <section className="view-shell" aria-labelledby="projects-heading">
      <div className="view-header">
        <div>
          <h1 id="projects-heading" className="view-title">
            Projetos
          </h1>
          <p className="view-subtitle">
            Selecione uma execução local para acompanhar sem misturar eventos.
          </p>
        </div>
        <div className="view-toolbar">
          <button
            type="button"
            className="btn"
            onClick={() => sessionStore.refreshSources()}
          >
            <IconRefresh size={15} />
            Atualizar
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => sessionStore.pickNewSource()}
          >
            Escolher pasta
          </button>
          {!session.isDemo && (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => sessionStore.enterDemoMode()}
            >
              Abrir demonstração
            </button>
          )}
        </div>
      </div>

      <div className="view-scroll">
        {allRuns.length === 0 ? (
          <EmptySourceView />
        ) : (
          <div className="runs-list" role="list" aria-label="Execuções disponíveis">
            {allRuns.map(({ source, run }) => {
              const isCurrent =
                activeRef?.sourceId === source.sourceId && activeRef?.runKey === run.runKey;
              return (
                <div
                  key={`${source.sourceId}::${run.runKey}`}
                  role="listitem"
                  className={`run-card${isCurrent ? ' active' : ''}`}
                  data-testid={`run-card-${source.sourceId}-${run.runId}`}
                >
                  <div className="run-card-info">
                    <div className="run-card-name truncate" title={`${source.label} / ${run.projectId} / ${run.runId}`}>
                      {source.label} <span className="topbar-sep">/</span> {run.projectId} <span className="topbar-sep">/</span> {run.runId}
                    </div>
                    <div className="run-card-meta tabular">
                      <span className="pill" data-tone={run.kind === 't3-swarm' ? 'gold' : 'muted'}>
                        {run.kind === 't3-swarm' ? 'T3 Swarm' : 'Enxame v1'}
                      </span>
                      <span>{formatBytes(run.sizeBytes)}</span>
                      <span>·</span>
                      <span title={formatAbsoluteDateTime(run.modifiedMs)}>
                        {formatRelativeTime(run.modifiedMs)}
                      </span>
                      {isCurrent && (
                        <span className="pill" data-tone="ok">
                          <IconCheck size={12} /> Aberta
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    className={isCurrent ? 'btn' : 'btn btn-primary'}
                    onClick={() => sessionStore.openRun(source.sourceId, run)}
                  >
                    {isCurrent ? 'Reabrir' : `Abrir ${run.runId}`}
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {sources.length > 0 && (
          <div className="panel pref-group" style={{ marginTop: 4 }}>
            <div className="inspector-section-title" style={{ marginBottom: 2 }}>
              Pastas autorizadas ({sources.length})
            </div>
            {sources.map((src) => (
              <div key={src.sourceId} className="pref-row">
                <div>
                  <div className="feature-item-title">{src.label}</div>
                  <div className="feature-item-desc">
                    Tipo: {src.kind} · {(runsBySource[src.sourceId] ?? []).length}{' '}
                    {(runsBySource[src.sourceId] ?? []).length === 1 ? 'execução' : 'execuções'} · somente leitura
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => sessionStore.revokeSource(src.sourceId)}
                >
                  Revogar acesso
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
