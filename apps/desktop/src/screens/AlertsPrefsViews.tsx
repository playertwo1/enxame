import type { Prefs } from '../../../../contracts/event-v1';
import { sessionStore, type SessionSnapshot } from '../state/session';
import {
  formatAbsoluteDateTime,
  formatAbsoluteTime,
  INVALID_REASON_LABEL,
} from '../lib/format';
import {
  IconAlerts,
  IconCheck,
  IconClose,
  IconLock,
  IconRefresh,
  IconWifiOff,
} from '../components/Icons';

interface ViewProps {
  session: SessionSnapshot;
}

/** T16 · Central de alertas */
export function AlertsView({ session }: ViewProps) {
  const openAlerts = session.alertsList.filter((a) => a.open);
  const resolvedAlerts = session.alertsList.filter((a) => a.resolved);

  return (
    <section className="view-shell" aria-labelledby="alerts-heading">
      <div className="view-header">
        <div>
          <h1 id="alerts-heading" className="view-title">
            Central de alertas
          </h1>
          <p className="view-subtitle tabular">
            {openAlerts.length === 0
              ? 'Nenhum item aguarda atenção agora.'
              : `${openAlerts.length === 1 ? '1 item precisa' : `${openAlerts.length} itens precisam`} de atenção · decisões acontecem no host de origem.`}
          </p>
        </div>
        <div className="view-toolbar">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => sessionStore.setOverlay('diagnostic')}
          >
            Diagnóstico da fonte
          </button>
        </div>
      </div>

      <div className="view-scroll">
        {session.sourceHealth !== 'ok' && (
          <SignalInterruptedCard session={session} />
        )}

        {session.resumedDivergence && (
          <ResumedDivergenceCard session={session} />
        )}

        <div className="panel pref-group">
          <div className="inspector-section-title" style={{ marginBottom: 0 }}>
            Abertos ({openAlerts.length})
          </div>
          {openAlerts.length === 0 ? (
            <div className="inspector-sub">Nenhum bloqueio ou falha aberta nesta execução.</div>
          ) : (
            <div className="runs-list" role="list" aria-label="Alertas abertos" data-testid="open-alerts-list">
              {openAlerts.map((alert) => (
                <div
                  key={alert.id}
                  role="listitem"
                  className="run-card"
                  style={{ borderColor: alert.reason === 'failed' ? 'var(--state-danger-border)' : 'var(--state-warn-border)' }}
                  data-testid={`alert-item-${alert.id}`}
                >
                  <div className="run-card-info">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span className="run-card-name">
                        {alert.reason === 'quota'
                          ? 'Cota indisponível'
                          : alert.reason === 'human'
                            ? 'Decisão pendente'
                            : alert.reason === 'failed'
                              ? 'Falha na etapa'
                              : 'Bloqueio ativo'}
                        {' · '}
                        {alert.taskTitle}
                      </span>
                      {!alert.read && <span className="pill" data-tone="gold">Novo</span>}
                    </div>
                    <div className="feature-item-desc">{alert.message}</div>
                    <div className="run-card-meta tabular">
                      <span>Tentativa {alert.attempt}</span>
                      <span>·</span>
                      <span>Desde {formatAbsoluteTime(alert.since)}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => sessionStore.openAlert(alert.id)}
                  >
                    Abrir detalhe
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="panel pref-group">
          <div className="inspector-section-title" style={{ marginBottom: 0 }}>
            Resolvidos ({resolvedAlerts.length})
          </div>
          {resolvedAlerts.length === 0 ? (
            <div className="inspector-sub">Nenhum alerta arquivado ainda.</div>
          ) : (
            <div className="runs-list" role="list" aria-label="Alertas resolvidos">
              {resolvedAlerts.map((alert) => (
                <div key={alert.id} role="listitem" className="run-card" style={{ opacity: 0.78 }}>
                  <div className="run-card-info">
                    <div className="run-card-name">{alert.taskTitle} · Tentativa {alert.attempt}</div>
                    <div className="feature-item-desc">{alert.message}</div>
                  </div>
                  <span className="pill" data-tone="ok">
                    <IconCheck size={12} /> Resolvido
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

/** T17 · Ação necessária (modal/detail) */
export function ActionRequiredDialog({ session, onClose }: { session: SessionSnapshot; onClose: () => void }) {
  const alert = session.alertsList.find((a) => a.id === session.selectedAlertId) ?? session.alertsList[0] ?? null;
  const run = session.displayedRun;
  const task = alert ? run?.tasks.find((t) => t.taskId === alert.taskId) ?? null : null;

  return (
    <div className="drawer-backdrop" role="dialog" aria-modal="true" aria-labelledby="action-req-title" data-testid="action-required-dialog">
      <div className="panel drawer-dialog">
        <div className="drawer-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <IconLock size={20} />
            <div>
              <h2 id="action-req-title" className="view-title" style={{ fontSize: 18 }}>
                Ação necessária
              </h2>
              <p className="view-subtitle">
                A decisão acontece no host de origem. O Enxame apenas observa e nunca executa comandos.
              </p>
            </div>
          </div>
          <button type="button" className="icon-btn" aria-label="Fechar detalhe do alerta" onClick={onClose}>
            <IconClose size={16} />
          </button>
        </div>

        <div className="drawer-body">
          {alert ? (
            <div className="feature-items">
              <div className="feature-item">
                <div>
                  <div className="feature-item-title">{alert.taskTitle}</div>
                  <div className="feature-item-desc">{alert.message}</div>
                </div>
                <span className="pill" data-tone={alert.reason === 'failed' ? 'danger' : 'warn'}>
                  {alert.reason}
                </span>
              </div>
              <div className="feature-item">
                <div>
                  <div className="feature-item-title">Último registro</div>
                  <div className="feature-item-desc tabular">
                    {formatAbsoluteDateTime(alert.since)} · tentativa {alert.attempt}
                  </div>
                </div>
                <span className="pill" data-tone="muted">Marcado como lido localmente</span>
              </div>
              <div className="feature-item">
                <div>
                  <div className="feature-item-title">Próximo passo</div>
                  <div className="feature-item-desc">
                    {alert.reason === 'quota'
                      ? 'Volte à conversa no host de origem para decidir como prosseguir; nenhuma conta é trocada automaticamente.'
                      : 'Volte à conversa do coordenador no host de origem para aprovar ou orientar o agente.'}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="inspector-sub">Alerta não encontrado nesta visualização.</div>
          )}
        </div>

        <div className="drawer-footer">
          {task?.actorId && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                onClose();
                sessionStore.selectActor(task.actorId);
                sessionStore.setNav('hive');
              }}
            >
              Ver agente
            </button>
          )}
          {task && (
            <button
              type="button"
              className="btn"
              onClick={() => sessionStore.openEvidenceForTask(task.taskId)}
            >
              Ver evidência
            </button>
          )}
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Entendi
          </button>
        </div>
      </div>
    </div>
  );
}

/** T18 · Sinal interrompido (card & standalone view) */
export function SignalInterruptedCard({ session }: ViewProps) {
  return (
    <div className="panel feature-card" style={{ maxWidth: 'none' }} data-testid="signal-interrupted-card">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <IconWifiOff size={22} />
        <div>
          <h2 className="view-title" style={{ fontSize: 18 }}>
            Sinal interrompido
          </h2>
          <p className="view-subtitle">
            Mostrando o último estado conhecido. Silêncio não encerra tarefas.
          </p>
        </div>
      </div>

      <div className="feature-items">
        <div className="feature-item">
          <div>
            <div className="feature-item-title">Última leitura válida</div>
            <div className="feature-item-desc tabular">
              {session.lastReadAt ? formatAbsoluteTime(new Date(session.lastReadAt).toISOString()) : '—'} · evento {session.readState.cursor}
            </div>
          </div>
          <span className="pill" data-tone="muted">Presença desconhecida</span>
        </div>
        <div className="feature-item">
          <div>
            <div className="feature-item-title">Próxima tentativa automática</div>
            <div className="feature-item-desc tabular" data-testid="reconnect-countdown">
              {session.reconnectSecondsLeft !== null
                ? `Reconectar em ${session.reconnectSecondsLeft} ${session.reconnectSecondsLeft === 1 ? 'segundo' : 'segundos'}`
                : 'Tentando reconectar agora…'}
              {session.sourceError ? ` · ${session.sourceError}` : ''}
            </div>
          </div>
          <span className="pill" data-tone="warn">Backoff ativo</span>
        </div>
      </div>

      <div className="reconnect-track" aria-hidden="true">
        <div className="reconnect-runner" />
      </div>

      <div className="feature-actions">
        <button
          type="button"
          className="btn btn-primary"
          data-testid="retry-now-btn"
          onClick={() => sessionStore.retryNow()}
        >
          <IconRefresh size={15} />
          Tentar agora
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => sessionStore.setOverlay('diagnostic')}
        >
          Ver diagnóstico
        </button>
      </div>
    </div>
  );
}

/** T19 · Retomar execução com divergência e queda de progresso explicada */
export function ResumedDivergenceCard({ session }: ViewProps) {
  const div = session.resumedDivergence;
  if (!div) return null;

  return (
    <div className="panel feature-card" style={{ maxWidth: 'none', borderColor: 'var(--state-warn-border)' }} data-testid="resumed-divergence-card">
      <div>
        <h2 className="view-title" style={{ fontSize: 18 }}>
          Retomar execução · Dados reconciliados
        </h2>
        <p className="view-subtitle">
          Uma prova anteriormente aprovada foi invalidada. Todo o histórico foi preservado.
        </p>
      </div>

      <div className="feature-items">
        <div className="feature-item">
          <div>
            <div className="feature-item-title">
              {div.fromRevision && div.toRevision
                ? `Revisão alterada: ${div.fromRevision.slice(0, 7)} → ${div.toRevision.slice(0, 7)}`
                : `Prova desatualizada em "${div.taskTitle}"`}
            </div>
            <div className="feature-item-desc">
              Motivo: {INVALID_REASON_LABEL[div.reason as keyof typeof INVALID_REASON_LABEL] ?? div.reason}
            </div>
          </div>
          <span className="pill" data-tone="warn">Prova invalidada</span>
        </div>
        <div className="feature-item">
          <div>
            <div className="feature-item-title">Queda de progresso explicada</div>
            <div className="feature-item-desc tabular">
              {div.beforeVerified} de {div.required} → {div.afterVerified} de {div.required} verificadas · histórico anterior mantido íntegro.
            </div>
          </div>
          <span className="pill tabular" data-tone="muted">
            {div.afterVerified}/{div.required}
          </span>
        </div>
      </div>

      <div className="feature-actions">
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => sessionStore.openEvidenceForTask(div.taskId)}
        >
          Examinar prova
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => sessionStore.setOverlay(null)}
        >
          Voltar à Colmeia
        </button>
      </div>
    </div>
  );
}

const NOTIFY_KIND_OPTIONS: Array<{ id: Prefs['notifyKinds'][number]; label: string }> = [
  { id: 'human', label: 'Aguardando você' },
  { id: 'quota', label: 'Cota esgotada' },
  { id: 'blocked', label: 'Bloqueios e falhas' },
  { id: 'signal', label: 'Sinal interrompido' },
];

/** T20 · Preferências */
export function PrefsView({ session }: ViewProps) {
  const { prefs, sources, runsBySource } = session;

  const toggleNotifyKind = (kind: Prefs['notifyKinds'][number]) => {
    const exists = prefs.notifyKinds.includes(kind);
    const next = exists
      ? prefs.notifyKinds.filter((k) => k !== kind)
      : [...prefs.notifyKinds, kind];
    sessionStore.updatePrefs({ notifyKinds: next });
  };

  return (
    <section className="view-shell" aria-labelledby="prefs-heading">
      <div className="view-header">
        <div>
          <h1 id="prefs-heading" className="view-title">
            Preferências
          </h1>
          <p className="view-subtitle">
            Configurações salvas localmente neste dispositivo.
          </p>
        </div>
      </div>

      <div className="view-scroll">
        {/* Movimento */}
        <div className="panel pref-group">
          <div className="pref-row">
            <div>
              <div className="feature-item-title">Movimento e animações</div>
              <div className="feature-item-desc">
                Em movimento reduzido, sprites exibem quadro estático com texto e ícone sem perda de informação.
              </div>
            </div>
            <div className="segmented" role="group" aria-label="Preferência de movimento">
              {(
                [
                  { id: 'system', label: 'Seguir sistema' },
                  { id: 'reduce', label: 'Reduzir' },
                  { id: 'full', label: 'Completo' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={prefs.motion === opt.id}
                  data-testid={`pref-motion-${opt.id}`}
                  onClick={() => sessionStore.updatePrefs({ motion: opt.id })}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Modo compacto */}
        <div className="panel pref-group">
          <div className="pref-row">
            <div>
              <div className="feature-item-title">Modo compacto da Colmeia</div>
              <div className="feature-item-desc">
                Ativa automaticamente abaixo de 760 px ou permanentemente em lista compacta com foco preservado.
              </div>
            </div>
            <div className="segmented" role="group" aria-label="Preferência de modo compacto">
              <button
                type="button"
                aria-pressed={prefs.compact === 'auto'}
                data-testid="pref-compact-auto"
                onClick={() => sessionStore.updatePrefs({ compact: 'auto' })}
              >
                Automático (&lt; 760 px)
              </button>
              <button
                type="button"
                aria-pressed={prefs.compact === 'always'}
                data-testid="pref-compact-always"
                onClick={() => sessionStore.updatePrefs({ compact: 'always' })}
              >
                Sempre compacto
              </button>
            </div>
          </div>
        </div>

        {/* Notificações */}
        <div className="panel pref-group">
          <div className="pref-row">
            <div>
              <div className="feature-item-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <IconAlerts size={16} /> Notificações locais
              </div>
              <div className="feature-item-desc">
                Texto genérico sem nomes de projeto nem caminhos locais. Disparadas uma única vez por transição.
              </div>
            </div>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={prefs.notifications}
                data-testid="pref-notifications-toggle"
                onChange={(e) => sessionStore.updatePrefs({ notifications: e.target.checked })}
              />
              {prefs.notifications ? 'Ativadas' : 'Desativadas'}
            </label>
          </div>

          <div className="checkbox-row">
            {NOTIFY_KIND_OPTIONS.map((opt) => (
              <label key={opt.id} className="checkbox-label">
                <input
                  type="checkbox"
                  disabled={!prefs.notifications}
                  checked={prefs.notifyKinds.includes(opt.id)}
                  onChange={() => toggleNotifyKind(opt.id)}
                />
                {opt.label}
              </label>
            ))}
          </div>
        </div>

        {/* Pastas autorizadas */}
        <div className="panel pref-group">
          <div className="pref-row">
            <div>
              <div className="feature-item-title">Pastas autorizadas ({sources.length})</div>
              <div className="feature-item-desc">
                Revogar uma pasta encerra imediatamente qualquer observador ativo.
              </div>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => sessionStore.pickNewSource()}
            >
              Autorizar pasta
            </button>
          </div>

          {sources.length === 0 ? (
            <div className="inspector-sub">Nenhuma pasta local autorizada neste dispositivo.</div>
          ) : (
            <div className="runs-list">
              {sources.map((src) => (
                <div key={src.sourceId} className="run-card">
                  <div className="run-card-info">
                    <div className="run-card-name">{src.label}</div>
                    <div className="run-card-meta">
                      <span>{src.kind}</span>
                      <span>·</span>
                      <span>
                        {(runsBySource[src.sourceId] ?? []).length}{' '}
                        {(runsBySource[src.sourceId] ?? []).length === 1 ? 'execução' : 'execuções'}
                      </span>
                      <span>·</span>
                      <span>Somente leitura</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    onClick={() => sessionStore.revokeSource(src.sourceId)}
                  >
                    Revogar acesso
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
