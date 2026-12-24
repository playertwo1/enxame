import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CAPTURAS_DIR = path.resolve(__dirname, '../../../docs/qa/capturas');

interface EnxameTestApi {
  backend: {
    reset(): void;
    setDemoActors(n: number): void;
    addSource(root: { sourceId: string; label: string; kind: 'enxame' | 't3-swarm' | 'empty' | 'unknown' }): void;
    setEnxameRun(
      sourceId: string,
      runKey: string,
      projectId: string,
      runId: string,
      events: unknown[],
      options?: { delayMs?: number; chunkCapBytes?: number; fingerprint?: string; rawText?: string; modifiedMs?: number },
    ): void;
    appendEnxameEvents(sourceId: string, runKey: string, events: unknown[], options?: { newFingerprint?: string }): void;
    setReadFailure(sourceId: string, runKey: string, count: number, message?: string): void;
    getStats(): {
      watchCount: number;
      unwatchCount: number;
      activeWatch: { sourceId: string; runKey: string; generation: number } | null;
      notificationsSent: Array<{ kind: string; at: number }>;
      lastSavedExport: { suggestedName: string; format: 'html' | 'json'; contents: string } | null;
    };
  };
  getState(): {
    celebrationCount: number;
    selectedActorId: string | null;
    liveCursor: { received: number; shown: number; paused: boolean };
    readState: { cursor: number; events: unknown[]; run: { projectId: string; runId: string; tasks: Array<{ title: string }> } | null };
    alertsList: Array<{ id: string; open: boolean; read: boolean }>;
  };
  refreshSources(): Promise<void>;
  openRun(sourceId: string, runKey: string): Promise<void>;
  setNav(nav: string): void;
  setOverlay(overlay: string | null): void;
  selectActor(actorId: string | null): void;
  selectTask(taskId: string | null, openEvidence?: boolean): void;
  updatePrefs(p: Record<string, unknown>): Promise<void>;
  pauseTimeline(): void;
  seekTimeline(seq: number): void;
  resumeTimeline(): void;
  cancelRead(): Promise<void>;
  retryNow(): void;
  setDocumentHidden(hidden: boolean): void;
  reconcile(): Promise<void>;
}

declare global {
  interface Window {
    __ENXAME_TEST__?: EnxameTestApi;
    __XSS?: number;
  }
}

function makeSimpleRunEvents(
  projectId: string,
  runId: string,
  projectName: string,
  taskTitle: string,
  extraEventCount = 0,
) {
  let seq = 1;
  const baseMs = Date.parse('2026-12-20T14:00:00.000Z');
  const push = (actorId: string, type: string, extra: Record<string, unknown> = {}) => ({
    v: 1,
    projectId,
    runId,
    seq: seq++,
    at: new Date(baseMs + seq * 1000).toISOString(),
    source: 'enxame',
    actorId,
    type,
    ...extra,
  });

  const events: Record<string, unknown>[] = [
    push('coordinator', 'run.started', {
      data: { projectName, title: `Execução ${runId}`, coordinatorId: 'coordinator', heartbeatSec: 30 },
    }),
    push('coordinator', 'decision.recorded', { data: { mode: 'delegated', reason: 'parallel' } }),
    push('coordinator', 'actor.joined', {
      data: { name: 'Maestrina', role: 'coordination', provider: 'claude', modelRequested: 'claude-opus' },
    }),
    push('dev-1', 'actor.joined', {
      data: { name: 'Ana', role: 'code', provider: 'codex', modelRequested: 'gpt-6.2-sol' },
    }),
    push('coordinator', 'plan.set', {
      data: {
        open: false,
        phases: [{ phaseId: 'p1', title: 'Fase 1' }],
        tasks: [
          { taskId: 't-1', title: taskTitle, role: 'code', deps: [], required: true, phaseId: 'p1' },
        ],
      },
    }),
    push('dev-1', 'task.started', { taskId: 't-1', attempt: 1, data: { activity: 'coding' } }),
  ];

  for (let i = 0; i < extraEventCount; i++) {
    events.push(
      push('dev-1', 'actor.presence', {
        data: { presence: 'active', activity: i % 2 === 0 ? 'coding' : 'working' },
      }),
    );
  }
  return events;
}

async function gotoTestApp(page: Page, query = '?teste') {
  await page.goto(`/${query}`);
  await page.waitForFunction(() => Boolean(window.__ENXAME_TEST__));
}

test('CP4.1: dois projetos homônimos e resposta atrasada sem misturar eventos', async ({ page }) => {
  await gotoTestApp(page);

  await page.evaluate(async () => {
    const t = window.__ENXAME_TEST__!;
    t.backend.addSource({ sourceId: 'src-a', label: 'Aurora', kind: 'enxame' });
    t.backend.addSource({ sourceId: 'src-b', label: 'Aurora', kind: 'enxame' });

    const evA = [
      { v: 1, projectId: 'aurora', runId: 'R-A', seq: 1, at: '2026-12-20T14:00:01.000Z', source: 'enxame', actorId: 'coordinator', type: 'run.started', data: { projectName: 'Aurora', title: 'Execução Origem A', coordinatorId: 'coordinator' } },
      { v: 1, projectId: 'aurora', runId: 'R-A', seq: 2, at: '2026-12-20T14:00:02.000Z', source: 'enxame', actorId: 'coordinator', type: 'actor.joined', data: { name: 'Coord A', role: 'coordination', provider: 'claude' } },
      { v: 1, projectId: 'aurora', runId: 'R-A', seq: 3, at: '2026-12-20T14:00:03.000Z', source: 'enxame', actorId: 'coordinator', type: 'plan.set', data: { open: false, tasks: [{ taskId: 'ta', title: 'Tarefa Exclusiva A', role: 'coordination', deps: [], required: true }] } },
    ];
    const evB = [
      { v: 1, projectId: 'aurora', runId: 'R-B', seq: 1, at: '2026-12-20T14:01:01.000Z', source: 'enxame', actorId: 'coordinator', type: 'run.started', data: { projectName: 'Aurora', title: 'Execução Origem B', coordinatorId: 'coordinator' } },
      { v: 1, projectId: 'aurora', runId: 'R-B', seq: 2, at: '2026-12-20T14:01:02.000Z', source: 'enxame', actorId: 'coordinator', type: 'actor.joined', data: { name: 'Coord B', role: 'coordination', provider: 'codex' } },
      { v: 1, projectId: 'aurora', runId: 'R-B', seq: 3, at: '2026-12-20T14:01:03.000Z', source: 'enxame', actorId: 'coordinator', type: 'plan.set', data: { open: false, tasks: [{ taskId: 'tb', title: 'Tarefa Exclusiva B', role: 'coordination', deps: [], required: true }] } },
    ];

    t.backend.setEnxameRun('src-a', 'run-a', 'aurora', 'R-A', evA, { delayMs: 450 });
    t.backend.setEnxameRun('src-b', 'run-b', 'aurora', 'R-B', evB, { delayMs: 0 });
    await t.refreshSources();

    // Start slow open on src-a, then immediately switch to src-b before src-a resolves
    const slowPromise = t.openRun('src-a', 'run-a');
    await new Promise((r) => setTimeout(r, 40));
    await t.openRun('src-b', 'run-b');
    await slowPromise;
    await new Promise((r) => setTimeout(r, 550));
  });

  await expect(page.locator('#hive-stage-heading')).toContainText('Aurora / R-B');
  const state = await page.evaluate(() => window.__ENXAME_TEST__!.getState());
  expect(state.readState.run?.runId).toBe('R-B');
  expect(state.readState.run?.tasks.map((t) => t.title)).toEqual(['Tarefa Exclusiva B']);
  await expect(page.locator('body')).not.toContainText('Tarefa Exclusiva A');
});

test('CP4.2: cancelar leitura em 64% volta ao seletor sem observador órfão', async ({ page }) => {
  await gotoTestApp(page);

  const manyEvents = makeSimpleRunEvents('aurora', 'R-SLOW', 'Aurora', 'Leitura em lotes', 120);
  await page.evaluate(async (events) => {
    const t = window.__ENXAME_TEST__!;
    t.backend.addSource({ sourceId: 'src-slow', label: 'Aurora Lento', kind: 'enxame' });
    // Force ~10 small batches with 120ms delay each so progress clearly passes ~60-64%
    const totalBytes = new TextEncoder().encode(events.map((e) => JSON.stringify(e)).join('\n') + '\n').length;
    const chunkCapBytes = Math.max(128, Math.floor(totalBytes / 10));
    t.backend.setEnxameRun('src-slow', 'run-slow', 'aurora', 'R-SLOW', events, {
      delayMs: 120,
      chunkCapBytes,
    });
    await t.refreshSources();
    // Kick off reading without awaiting completion
    void t.openRun('src-slow', 'run-slow');
  }, manyEvents);

  const pctLocator = page.getByTestId('reading-percent');
  await expect(pctLocator).toBeVisible();
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-testid="reading-percent"]');
    if (!el) return false;
    const val = Number.parseInt(el.textContent ?? '0', 10);
    return val >= 50 && val < 100;
  });

  await page.getByRole('button', { name: 'Cancelar leitura' }).click();
  await expect(page.locator('#projects-heading')).toBeVisible();

  // Wait past any in-flight batch delay and assert zero orphan watcher
  await page.waitForTimeout(300);
  const stats = await page.evaluate(() => window.__ENXAME_TEST__!.backend.getStats());
  expect(stats.activeWatch).toBeNull();
  expect(stats.unwatchCount).toBeGreaterThanOrEqual(1);
});

test('CP5.1: transição 1→4→12→1 atores preserva seleção por ID ou move foco ao título', async ({ page }) => {
  await gotoTestApp(page, '?teste&demo=1');
  await expect(page.getByTestId('hive-stage')).toHaveAttribute('data-layout-mode', 'solo');

  await page.getByTestId('station-coordinator').click();
  await expect(page.getByTestId('station-coordinator')).toHaveAttribute('aria-pressed', 'true');

  // Switch to 4 actors -> map layout, coordinator stays valid
  await page.evaluate(async () => {
    const t = window.__ENXAME_TEST__!;
    t.backend.setDemoActors(4);
    await t.refreshSources();
    await t.openRun('demo-workspace', 'demo/aurora/R-42');
    t.selectActor('coordinator');
  });
  await expect(page.getByTestId('hive-stage')).toHaveAttribute('data-layout-mode', 'map');
  await expect(page.getByTestId('station-coordinator')).toHaveAttribute('aria-pressed', 'true');

  // Switch to 12 actors -> grid layout, select worker-8
  await page.evaluate(async () => {
    const t = window.__ENXAME_TEST__!;
    t.backend.setDemoActors(12);
    await t.refreshSources();
    await t.openRun('demo-workspace', 'demo/aurora/R-42');
    t.selectActor('worker-8');
  });
  await expect(page.getByTestId('hive-stage')).toHaveAttribute('data-layout-mode', 'grid');
  await expect(page.getByTestId('station-worker-8')).toHaveAttribute('aria-pressed', 'true');

  // Scale back down to 1 actor -> worker-8 gone, selection cleared without crash
  await page.evaluate(async () => {
    const t = window.__ENXAME_TEST__!;
    t.backend.setDemoActors(1);
    await t.refreshSources();
    await t.openRun('demo-workspace', 'demo/aurora/R-42');
  });
  await expect(page.getByTestId('hive-stage')).toHaveAttribute('data-layout-mode', 'solo');
  const selectedAfter = await page.evaluate(() => window.__ENXAME_TEST__!.getState().selectedActorId);
  expect(selectedAfter).toBeNull();
});

test('CP5.2: reabrir 20 aprovações históricas gera zero celebração e ao vivo celebra uma vez', async ({ page }) => {
  await gotoTestApp(page);

  await page.evaluate(async () => {
    const t = window.__ENXAME_TEST__!;
    let seq = 1;
    const baseMs = Date.parse('2026-12-20T12:00:00.000Z');
    const ev = (actorId: string, type: string, extra: Record<string, unknown> = {}) => ({
      v: 1,
      projectId: 'hist20',
      runId: 'R-20',
      seq: seq++,
      at: new Date(baseMs + seq * 1000).toISOString(),
      source: 'enxame',
      actorId,
      type,
      ...extra,
    });

    const tasks = Array.from({ length: 21 }, (_, i) => ({
      taskId: `t-${i + 1}`,
      title: `Etapa ${i + 1}`,
      role: 'code',
      deps: [],
      required: true,
    }));

    const events: Record<string, unknown>[] = [
      ev('coordinator', 'run.started', { data: { projectName: 'Aurora Histórico', title: '20 aprovações', coordinatorId: 'coordinator' } }),
      ev('coordinator', 'actor.joined', { data: { name: 'Maestrina', role: 'coordination', provider: 'claude' } }),
      ev('dev-1', 'actor.joined', { data: { name: 'Ana', role: 'code', provider: 'codex' } }),
      ev('coordinator', 'plan.set', { data: { open: false, tasks } }),
    ];

    for (let i = 1; i <= 20; i++) {
      events.push(ev('dev-1', 'task.started', { taskId: `t-${i}`, attempt: 1, data: { activity: 'coding' } }));
      events.push(ev('dev-1', 'evidence.recorded', { taskId: `t-${i}`, attempt: 1, evidenceId: `ev-${i}`, data: { kind: 'test', result: 'PASS', label: `Teste ${i}`, revision: 'abc1234' } }));
      events.push(ev('dev-1', 'task.reported', { taskId: `t-${i}`, attempt: 1, evidenceId: `ev-${i}` }));
      events.push(ev('coordinator', 'task.verified', { taskId: `t-${i}`, attempt: 1, evidenceId: `ev-${i}`, data: { revision: 'abc1234' } }));
    }
    events.push(ev('dev-1', 'task.started', { taskId: 't-21', attempt: 1, data: { activity: 'coding' } }));

    t.backend.addSource({ sourceId: 'src-20', label: 'Histórico 20', kind: 'enxame' });
    t.backend.setEnxameRun('src-20', 'run-20', 'hist20', 'R-20', events);
    await t.refreshSources();
    await t.openRun('src-20', 'run-20');
    // Reopen a second time to verify reopening also emits zero celebrations
    await t.openRun('src-20', 'run-20');
  });

  await expect(page.getByTestId('progress-label')).toHaveText('20/21 verificadas');
  const countHist = await page.evaluate(() => window.__ENXAME_TEST__!.getState().celebrationCount);
  expect(countHist).toBe(0);
  await expect(page.locator('.celebration-burst')).toHaveCount(0);

  // Append one live verification -> exactly 1 celebration
  await page.evaluate(async () => {
    const t = window.__ENXAME_TEST__!;
    const curSeq = t.getState().readState.cursor;
    const baseMs = Date.parse('2026-12-20T14:50:00.000Z');
    t.backend.appendEnxameEvents('src-20', 'run-20', [
      { v: 1, projectId: 'hist20', runId: 'R-20', seq: curSeq + 1, at: new Date(baseMs + 1000).toISOString(), source: 'enxame', actorId: 'dev-1', type: 'evidence.recorded', taskId: 't-21', attempt: 1, evidenceId: 'ev-21', data: { kind: 'test', result: 'PASS', label: 'Teste 21', revision: 'abc1234' } },
      { v: 1, projectId: 'hist20', runId: 'R-20', seq: curSeq + 2, at: new Date(baseMs + 2000).toISOString(), source: 'enxame', actorId: 'dev-1', type: 'task.reported', taskId: 't-21', attempt: 1, evidenceId: 'ev-21' },
      { v: 1, projectId: 'hist20', runId: 'R-20', seq: curSeq + 3, at: new Date(baseMs + 3000).toISOString(), source: 'enxame', actorId: 'coordinator', type: 'task.verified', taskId: 't-21', attempt: 1, evidenceId: 'ev-21', data: { revision: 'abc1234' } },
    ]);
  });

  await expect(page.getByTestId('progress-label')).toHaveText('21/21 verificadas');
  const countLive = await page.evaluate(() => window.__ENXAME_TEST__!.getState().celebrationCount);
  expect(countLive).toBe(1);
});

test('CP5.3: zoom 150% (853x533) e navegação por teclado sem overflow', async ({ page }) => {
  await page.setViewportSize({ width: 853, height: 533 });
  await gotoTestApp(page, '?teste&demo=4');

  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth);

  const firstStation = page.getByTestId('station-coordinator');
  await firstStation.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('station-worker-1')).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(page.getByTestId('agent-inspector')).toBeVisible();
  await expect(page.getByTestId('agent-inspector')).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(page.getByTestId('agent-inspector')).toHaveCount(0);
  await expect(page.getByTestId('station-worker-1')).toBeFocused();
});

test('CP6.1: pausar em 60 e receber até 81 mostra 21 novos eventos e exporta até 60', async ({ page }) => {
  await gotoTestApp(page);
  const events60 = makeSimpleRunEvents('aurora', 'R-60', 'Aurora', 'Fluxo contínuo', 54);
  expect(events60.length).toBe(60);

  await page.evaluate(async (events) => {
    const t = window.__ENXAME_TEST__!;
    t.backend.addSource({ sourceId: 'src-60', label: 'Aurora 60', kind: 'enxame' });
    t.backend.setEnxameRun('src-60', 'run-60', 'aurora', 'R-60', events);
    await t.refreshSources();
    await t.openRun('src-60', 'run-60');
    t.setNav('history');
  }, events60);

  await expect(page.getByTestId('cursor-seq-label')).toHaveText('seq 60 / 60');
  // Select event #58 before pausing
  await page.locator('[data-seq="58"]').click();
  await page.getByTestId('pause-live-btn').click();

  // Append 21 new live events (61..81)
  await page.evaluate(() => {
    const t = window.__ENXAME_TEST__!;
    const baseMs = Date.parse('2026-12-20T14:20:00.000Z');
    const extra = Array.from({ length: 21 }, (_, idx) => ({
      v: 1,
      projectId: 'aurora',
      runId: 'R-60',
      seq: 61 + idx,
      at: new Date(baseMs + idx * 1000).toISOString(),
      source: 'enxame',
      actorId: 'dev-1',
      type: 'actor.presence',
      data: { presence: 'active', activity: 'coding' },
    }));
    t.backend.appendEnxameEvents('src-60', 'run-60', extra);
  });

  await expect(page.getByTestId('new-events-badge')).toHaveText('21 novos eventos');
  await expect(page.getByTestId('cursor-seq-label')).toHaveText('seq 60 / 81');

  // Export JSON while paused at 60 -> must end at seq 60
  await page.getByTestId('open-export-btn').click();
  await page.getByTestId('export-json-btn').click();
  const exported = await page.evaluate(() => window.__ENXAME_TEST__!.backend.getStats().lastSavedExport);
  expect(exported).not.toBeNull();
  const parsed = JSON.parse(exported!.contents);
  expect(parsed.seq).toBe(60);
  expect(parsed.events.length).toBe(60);

  await page.getByRole('button', { name: 'Fechar', exact: true }).click();
  await page.getByTestId('resume-live-btn').click();
  await expect(page.getByTestId('cursor-seq-label')).toHaveText('seq 81 / 81');
  const selectedSeq = await page.evaluate(() => window.__ENXAME_TEST__!.getState());
  expect(selectedSeq.liveCursor.shown).toBe(81);
});

test('CP6.2: filtro sem correspondência e limpar filtros recupera lista e total global', async ({ page }) => {
  await gotoTestApp(page, '?teste&demo');
  await page.getByTestId('nav-history').click();
  const beforeText = await page.getByTestId('history-count').textContent();

  await page.getByTestId('history-search').fill('consulta-inexistente-xyz-999');
  await expect(page.getByText('Nenhum evento encontrado para os filtros ativos.')).toBeVisible();

  await page.getByTestId('clear-filters-btn').click();
  await expect(page.getByTestId('history-count')).toHaveText(beforeText ?? '');
});

test('CP6.3: 10 mil eventos virtualizados e HTML hostil não executa script', async ({ page, context }) => {
  await gotoTestApp(page);

  await page.evaluate(async () => {
    const t = window.__ENXAME_TEST__!;
    const hostileTitle = '<script>window.__XSS=1</script><img src=x onerror="window.__XSS=2">';
    const baseMs = Date.parse('2026-12-20T09:00:00.000Z');
    const events: Record<string, unknown>[] = [
      { v: 1, projectId: 'stress', runId: 'R-10K', seq: 1, at: new Date(baseMs).toISOString(), source: 'enxame', actorId: 'coordinator', type: 'run.started', data: { projectName: 'Stress 10k', title: hostileTitle, coordinatorId: 'coordinator' } },
      { v: 1, projectId: 'stress', runId: 'R-10K', seq: 2, at: new Date(baseMs + 1000).toISOString(), source: 'enxame', actorId: 'coordinator', type: 'actor.joined', data: { name: 'Maestrina', role: 'coordination', provider: 'claude' } },
      { v: 1, projectId: 'stress', runId: 'R-10K', seq: 3, at: new Date(baseMs + 2000).toISOString(), source: 'enxame', actorId: 'dev-1', type: 'actor.joined', data: { name: 'Ana', role: 'code', provider: 'codex' } },
      { v: 1, projectId: 'stress', runId: 'R-10K', seq: 4, at: new Date(baseMs + 3000).toISOString(), source: 'enxame', actorId: 'coordinator', type: 'plan.set', data: { open: false, tasks: [{ taskId: 't-xss', title: hostileTitle, role: 'code', deps: [], required: true }] } },
      { v: 1, projectId: 'stress', runId: 'R-10K', seq: 5, at: new Date(baseMs + 4000).toISOString(), source: 'enxame', actorId: 'dev-1', type: 'task.started', taskId: 't-xss', attempt: 1, data: { activity: 'coding' } },
    ];
    for (let seq = 6; seq <= 10_000; seq++) {
      events.push({
        v: 1,
        projectId: 'stress',
        runId: 'R-10K',
        seq,
        at: new Date(baseMs + seq * 100).toISOString(),
        source: 'enxame',
        actorId: 'dev-1',
        type: 'actor.presence',
        data: { presence: 'active', activity: seq % 2 === 0 ? 'coding' : 'working' },
      });
    }
    t.backend.addSource({ sourceId: 'src-10k', label: 'Stress 10k', kind: 'enxame' });
    t.backend.setEnxameRun('src-10k', 'run-10k', 'stress', 'R-10K', events);
    await t.refreshSources();
    await t.openRun('src-10k', 'run-10k');
    t.setNav('history');
  });

  await expect(page.getByTestId('cursor-seq-label')).toHaveText('seq 10000 / 10000');
  // Virtualized DOM renders only a tiny slice, not 10,000 rows
  const renderedRows = await page.locator('.virtual-row').count();
  expect(renderedRows).toBeGreaterThan(0);
  expect(renderedRows).toBeLessThan(80);

  // Verify hostile HTML did not execute in app
  const xssInApp = await page.evaluate(() => window.__XSS);
  expect(xssInApp).toBeUndefined();

  // Export HTML and open in an isolated page to verify zero script execution
  await page.getByTestId('open-export-btn').click();
  await page.getByTestId('export-html-btn').click();
  const exported = await page.evaluate(() => window.__ENXAME_TEST__!.backend.getStats().lastSavedExport);
  expect(exported?.format).toBe('html');
  expect(exported?.contents).toContain('&lt;script&gt;');
  expect(exported?.contents).not.toContain('<script>');

  const offlinePage = await context.newPage();
  await offlinePage.setContent(exported!.contents);
  const xssInExport = await offlinePage.evaluate(() => (window as unknown as { __XSS?: number }).__XSS);
  expect(xssInExport).toBeUndefined();
  await offlinePage.close();
});

test('CP7.1: cinco alertas iguais geram uma entrada e até uma notificação autorizada', async ({ page }) => {
  await gotoTestApp(page);

  await page.evaluate(async () => {
    const t = window.__ENXAME_TEST__!;
    await t.updatePrefs({ notifications: true, notifyKinds: ['human', 'quota', 'blocked', 'signal'] });
    const baseMs = Date.parse('2026-12-20T14:00:00.000Z');
    const events: Record<string, unknown>[] = [
      { v: 1, projectId: 'alerta', runId: 'R-A1', seq: 1, at: new Date(baseMs).toISOString(), source: 'enxame', actorId: 'coordinator', type: 'run.started', data: { projectName: 'Aurora Alertas', title: 'Deduplicação', coordinatorId: 'coordinator' } },
      { v: 1, projectId: 'alerta', runId: 'R-A1', seq: 2, at: new Date(baseMs + 1000).toISOString(), source: 'enxame', actorId: 'coordinator', type: 'actor.joined', data: { name: 'Maestrina', role: 'coordination', provider: 'claude' } },
      { v: 1, projectId: 'alerta', runId: 'R-A1', seq: 3, at: new Date(baseMs + 2000).toISOString(), source: 'enxame', actorId: 'rev-1', type: 'actor.joined', data: { name: 'Bruno', role: 'review', provider: 'claude' } },
      { v: 1, projectId: 'alerta', runId: 'R-A1', seq: 4, at: new Date(baseMs + 3000).toISOString(), source: 'enxame', actorId: 'coordinator', type: 'plan.set', data: { open: false, tasks: [{ taskId: 't-rev', title: 'Aprovar revisão', role: 'review', deps: [], required: true }] } },
      { v: 1, projectId: 'alerta', runId: 'R-A1', seq: 5, at: new Date(baseMs + 4000).toISOString(), source: 'enxame', actorId: 'rev-1', type: 'task.started', taskId: 't-rev', attempt: 1, data: { activity: 'reviewing' } },
      { v: 1, projectId: 'alerta', runId: 'R-A1', seq: 6, at: new Date(baseMs + 5000).toISOString(), source: 'enxame', actorId: 'rev-1', type: 'task.blocked', taskId: 't-rev', attempt: 1, data: { reason: 'human' } },
    ];
    t.backend.addSource({ sourceId: 'src-a1', label: 'Alertas', kind: 'enxame' });
    t.backend.setEnxameRun('src-a1', 'run-a1', 'alerta', 'R-A1', events);
    await t.refreshSources();
    await t.openRun('src-a1', 'run-a1');

    // Append 4 more identical block/presence reconciles on the same attempt
    let seq = 7;
    for (let i = 0; i < 4; i++) {
      t.backend.appendEnxameEvents('src-a1', 'run-a1', [
        { v: 1, projectId: 'alerta', runId: 'R-A1', seq: seq++, at: new Date(baseMs + seq * 1000).toISOString(), source: 'enxame', actorId: 'rev-1', type: 'task.started', taskId: 't-rev', attempt: 1, data: { activity: 'reviewing' } },
        { v: 1, projectId: 'alerta', runId: 'R-A1', seq: seq++, at: new Date(baseMs + seq * 1000).toISOString(), source: 'enxame', actorId: 'rev-1', type: 'task.blocked', taskId: 't-rev', attempt: 1, data: { reason: 'human' } },
      ]);
      await t.reconcile();
    }
    t.setNav('alerts');
  });

  await expect(page.getByTestId('open-alerts-list').locator('[role="listitem"]')).toHaveCount(1);
  const notifs = await page.evaluate(() => window.__ENXAME_TEST__!.backend.getStats().notificationsSent);
  expect(notifs.length).toBeLessThanOrEqual(1);
});

test('Movimento reduzido: quadro estático + texto + ícone sem perda de informação', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await gotoTestApp(page, '?teste&demo=4');

  await expect(page.locator('html')).toHaveAttribute('data-reduced-motion', 'true');
  const sprites = page.locator('.bee-sprite');
  const count = await sprites.count();
  for (let i = 0; i < count; i++) {
    await expect(sprites.nth(i)).toHaveAttribute('data-animating', 'false');
  }
  await expect(page.getByTestId('station-coordinator')).toContainText('Coordenação');
});

test('Janela oculta: document.hidden pausa animações imediatamente', async ({ page }) => {
  await gotoTestApp(page, '?teste&demo=4');
  await page.evaluate(() => window.__ENXAME_TEST__!.setDocumentHidden(true));
  await expect(page.locator('html')).toHaveAttribute('data-hidden', 'true');

  const sprites = page.locator('.bee-sprite');
  const count = await sprites.count();
  for (let i = 0; i < count; i++) {
    await expect(sprites.nth(i)).toHaveAttribute('data-animating', 'false');
  }
});

test('Capturas QA: gera todas as capturas em docs/qa/capturas/', async ({ page }) => {
  fs.mkdirSync(CAPTURAS_DIR, { recursive: true });
  const shot = (name: string) => page.screenshot({ path: path.join(CAPTURAS_DIR, `${name}.png`) });

  await page.setViewportSize({ width: 1280, height: 800 });
  await gotoTestApp(page, '?teste&demo');

  // T01 Welcome
  await page.evaluate(() => window.__ENXAME_TEST__!.setOverlay('welcome'));
  await expect(page.locator('#welcome-heading')).toBeVisible();
  await shot('T01');

  // T03 Projects
  await page.evaluate(() => window.__ENXAME_TEST__!.setNav('projects'));
  await expect(page.locator('#projects-heading')).toBeVisible();
  await shot('T03');

  // T06 (1, 2, 4, 6, 12 agentes)
  for (const n of [1, 2, 4, 6, 12]) {
    await page.evaluate(async (actors) => {
      const t = window.__ENXAME_TEST__!;
      t.backend.setDemoActors(actors);
      await t.refreshSources();
      await t.openRun('demo-workspace', 'demo/aurora/R-42');
      t.selectActor(null);
      t.setNav('hive');
    }, n);
    await expect(page.getByTestId('hive-stage')).toBeVisible();
    await page.waitForTimeout(180);
    await shot(`T06-${n}`);
  }

  // Restore default rich Aurora demo for T08, T09, T10, T11, T12, T13, T16, T18, T19, T20
  await gotoTestApp(page, '?teste&demo');
  await expect(page.getByTestId('hive-stage')).toBeVisible();
  await page.waitForTimeout(180);

  // T08 Inspector open (select 'ana' / Código)
  await page.getByTestId('station-ana').click();
  await expect(page.getByTestId('agent-inspector')).toBeVisible();
  await shot('T08');

  // T09 Compact mode (via preference at 1280x800)
  await page.evaluate(async () => {
    await window.__ENXAME_TEST__!.updatePrefs({ compact: 'always' });
  });
  await expect(page.getByTestId('compact-agent-list')).toBeVisible();
  await shot('T09');
  await page.evaluate(async () => {
    await window.__ENXAME_TEST__!.updatePrefs({ compact: 'auto' });
  });

  // T10 Etapas (layered SVG graph)
  await page.getByTestId('nav-stages').click();
  await expect(page.getByTestId('stages-graph')).toBeVisible();
  await page.getByTestId('graph-node-t-ui').click();
  await page.waitForTimeout(180);
  await shot('T10');

  // T11 Evidência (rich attempt 1 + 2 with PASS evidence & FAIL review)
  await page.getByRole('button', { name: 'Abrir prova', exact: true }).click();
  await expect(page.getByTestId('evidence-dialog')).toBeVisible();
  await page.waitForTimeout(160);
  await shot('T11');
  await page.getByRole('button', { name: 'Fechar', exact: true }).click();

  // T12 Histórico
  await page.getByTestId('nav-history').click();
  await expect(page.getByTestId('virtual-history-list')).toBeVisible();
  await page.waitForTimeout(180);
  await shot('T12');

  // T13 Reprodução pausada com novos eventos
  await page.evaluate(() => {
    const t = window.__ENXAME_TEST__!;
    const cur = t.getState().liveCursor.received;
    t.seekTimeline(Math.max(1, cur - 4));
  });
  await expect(page.getByTestId('new-events-badge')).toBeVisible();
  await page.waitForTimeout(180);
  await shot('T13');
  await page.getByTestId('resume-live-btn').click();

  // T16 Central de alertas
  await page.getByTestId('nav-alerts').click();
  await expect(page.locator('#alerts-heading')).toBeVisible();
  await page.waitForTimeout(180);
  await shot('T16');

  // T18 Sinal interrompido
  await page.evaluate(async () => {
    const t = window.__ENXAME_TEST__!;
    t.backend.setReadFailure('demo-workspace', 'demo/aurora/R-42', 2, 'Pasta local indisponível');
    await t.reconcile();
    t.setOverlay('reconnecting');
  });
  await expect(page.getByTestId('signal-interrupted-card')).toBeVisible();
  await shot('T18');

  // Recover connection
  await page.evaluate(async () => {
    const t = window.__ENXAME_TEST__!;
    t.backend.setReadFailure('demo-workspace', 'demo/aurora/R-42', 0);
    t.retryNow();
    await new Promise((r) => setTimeout(r, 120));
  });

  // T19 Retomar execução com divergência e queda de progresso
  await page.evaluate(async () => {
    const t = window.__ENXAME_TEST__!;
    const curSeq = t.getState().readState.cursor;
    t.backend.appendEnxameEvents('demo-workspace', 'demo/aurora/R-42', [
      {
        v: 1,
        projectId: 'aurora',
        runId: 'demo-aurora',
        seq: curSeq + 1,
        at: '2026-12-20T14:40:00.000Z',
        source: 'demo',
        actorId: 'coordinator',
        type: 'evidence.invalidated',
        taskId: 't-api',
        attempt: 1,
        evidenceId: 'ev-api-1',
        data: { reason: 'revision_changed', revision: '94fa20b' },
      },
    ]);
    await t.reconcile();
    t.setOverlay('resumed');
  });
  await expect(page.getByTestId('resumed-divergence-card')).toBeVisible();
  await shot('T19');

  // T20 Preferências
  await page.getByTestId('nav-prefs').click();
  await expect(page.locator('#prefs-heading')).toBeVisible();
  await shot('T20');

  // T06 a 853x533 (150% zoom)
  await page.setViewportSize({ width: 853, height: 533 });
  await gotoTestApp(page, '?teste&demo=4');
  await expect(page.getByTestId('hive-stage')).toBeVisible();
  await page.waitForTimeout(180);
  await shot('T06-853x533');
});
