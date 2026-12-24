import { demoEvents } from '../lib/enxame';
import type {
  Backend,
  Batch,
  EnxameEvent,
  Prefs,
  RunRef,
  SourceRoot,
} from '../../../../contracts/event-v1';

interface MemoryFile {
  bytes: Uint8Array;
  modifiedMs: number;
  fingerprint: string;
}

interface MemoryRun {
  ref: RunRef;
  files: Partial<Record<'events' | 'state' | 'board', MemoryFile>>;
  /** Optional simulated delay (ms) before resolving readBatch. */
  delayMs?: number;
  /** Optional simulated chunk cap for slow incremental reading tests (e.g. CP4.2). */
  chunkCapBytes?: number;
  /** Optional simulated error when reading. */
  failCount?: number;
  failError?: string;
}

interface MemorySource {
  root: SourceRoot;
  runs: Map<string, MemoryRun>;
}

const encoder = new TextEncoder();

function encodeUtf8(text: string): Uint8Array {
  return encoder.encode(text);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function eventsToJsonl(events: unknown[]): string {
  return events.map((e) => JSON.stringify(e)).join('\n') + (events.length ? '\n' : '');
}

function makeFile(text: string, modifiedMs: number, fingerprint: string): MemoryFile {
  return { bytes: encodeUtf8(text), modifiedMs, fingerprint };
}

function buildOrbitaFinishedEvents(): EnxameEvent[] {
  const baseMs = Date.parse('2026-12-18T11:00:00.000Z');
  let seq = 1;
  const ev = (actorId: string, type: string, extra: Record<string, unknown> = {}) => ({
    v: 1,
    projectId: 'orbita',
    runId: 'R-16',
    seq: seq++,
    at: new Date(baseMs + seq * 1500).toISOString(),
    source: 'demo',
    actorId,
    type,
    ...extra,
  }) as EnxameEvent;

  return [
    ev('coordinator', 'run.started', {
      data: { projectName: 'Órbita', title: 'Validação do protocolo local', coordinatorId: 'coordinator', heartbeatSec: 30 },
    }),
    ev('coordinator', 'decision.recorded', { data: { mode: 'delegated', reason: 'independent_parts' } }),
    ev('coordinator', 'actor.joined', { data: { name: 'Maestrina', role: 'coordination', provider: 'claude', modelRequested: 'claude-sonnet', modelConfirmed: 'claude-sonnet-4' } }),
    ev('dev-1', 'actor.joined', { data: { name: 'Clara', role: 'code', provider: 'codex', modelRequested: 'gpt-6.2-sol', modelConfirmed: 'gpt-6.2-sol' } }),
    ev('rev-1', 'actor.joined', { data: { name: 'Heitor', role: 'review', provider: 'claude', modelRequested: 'claude-sonnet', modelConfirmed: 'claude-sonnet-4' } }),
    ev('coordinator', 'plan.set', {
      data: {
        open: false,
        phases: [{ phaseId: 'p1', title: 'Protocolo v1' }],
        tasks: [
          { taskId: 't-proto', title: 'Validar contrato v1', role: 'code', deps: [], required: true, phaseId: 'p1', checkpoint: true },
          { taskId: 't-rev', title: 'Auditoria independente', role: 'review', deps: ['t-proto'], required: true, phaseId: 'p1', checkpoint: true },
        ],
      },
    }),
    ev('dev-1', 'task.started', { taskId: 't-proto', attempt: 1, data: { activity: 'coding' } }),
    ev('dev-1', 'evidence.recorded', { taskId: 't-proto', attempt: 1, evidenceId: 'ev-o1', data: { kind: 'test', result: 'PASS', label: 'Suite de contrato', revision: '9f8e7d6', exitCode: 0 } }),
    ev('dev-1', 'task.reported', { taskId: 't-proto', attempt: 1, evidenceId: 'ev-o1' }),
    ev('coordinator', 'task.verified', { taskId: 't-proto', attempt: 1, evidenceId: 'ev-o1', data: { revision: '9f8e7d6' } }),
    ev('rev-1', 'task.started', { taskId: 't-rev', attempt: 1, data: { activity: 'reviewing' } }),
    ev('rev-1', 'review.completed', { taskId: 't-rev', attempt: 1, data: { verdict: 'PASS', independent: true, revision: '9f8e7d6' } }),
    ev('rev-1', 'evidence.recorded', { taskId: 't-rev', attempt: 1, evidenceId: 'ev-o2', data: { kind: 'diff', result: 'PASS', label: 'Revisão final', revision: '9f8e7d6' } }),
    ev('rev-1', 'task.reported', { taskId: 't-rev', attempt: 1, evidenceId: 'ev-o2' }),
    ev('coordinator', 'task.verified', { taskId: 't-rev', attempt: 1, evidenceId: 'ev-o2', data: { revision: '9f8e7d6' } }),
    ev('coordinator', 'run.finished', { data: { outcome: 'completed' } }),
  ];
}

function buildRichAurora4(): EnxameEvent[] {
  // Use demoEvents({ actors: 4 }) or customize for rich T06/T08/T10/T11/T16/T19 fidelity
  const raw = demoEvents();
  // Enrich the default demo events with modelConfirmed on some actors & additional realistic evidence
  // while keeping valid contract v1 strictly!
  const result = raw.map((e) => {
    if (e.type === 'actor.joined' && e.actorId === 'ana') {
      return { ...e, data: { ...e.data, modelConfirmed: 'gpt-6.2-sol' } };
    }
    if (e.type === 'actor.joined' && e.actorId === 'coordinator') {
      return { ...e, data: { ...e.data, modelConfirmed: 'claude-opus-4' } };
    }
    return e;
  });
  return result;
}

export interface MemoryTestHandle {
  reset(): void;
  setDemoActors(n: number): void;
  addSource(root: SourceRoot): void;
  setEnxameRun(
    sourceId: string,
    runKey: string,
    projectId: string,
    runId: string,
    events: unknown[],
    options?: { delayMs?: number; chunkCapBytes?: number; fingerprint?: string; rawText?: string; modifiedMs?: number },
  ): void;
  appendEnxameEvents(sourceId: string, runKey: string, events: unknown[], options?: { newFingerprint?: string }): void;
  setT3Run(
    sourceId: string,
    runKey: string,
    projectId: string,
    runId: string,
    stateObj: unknown,
    boardLines: unknown[],
    modifiedMs?: number,
  ): void;
  setReadFailure(sourceId: string, runKey: string, count: number, message?: string): void;
  triggerChange(): void;
  setPickSourceResult(root: SourceRoot | null): void;
  getStats(): {
    watchCount: number;
    unwatchCount: number;
    activeWatch: { sourceId: string; runKey: string; generation: number } | null;
    notificationsSent: Array<{ kind: string; at: number }>;
    lastSavedExport: { suggestedName: string; format: 'html' | 'json'; contents: string } | null;
    saveExportMode: 'saved' | 'cancelled';
  };
  setSaveExportMode(mode: 'saved' | 'cancelled'): void;
}

export class MemoryBackend implements Backend {
  private sources = new Map<string, MemorySource>();
  private changeListeners = new Set<(e: { generation: number }) => void>();
  private activeWatch: { sourceId: string; runKey: string; generation: number } | null = null;
  private watchCount = 0;
  private unwatchCount = 0;
  private notificationsSent: Array<{ kind: string; at: number }> = [];
  private lastSavedExport: { suggestedName: string; format: 'html' | 'json'; contents: string } | null = null;
  private saveExportMode: 'saved' | 'cancelled' = 'saved';
  private pickSourceNext: SourceRoot | null = null;

  private prefs: Prefs = {
    motion: 'system',
    notifications: false,
    notifyKinds: ['human', 'quota', 'blocked', 'signal'],
    compact: 'auto',
    lastRun: null,
    readAlerts: [],
  };

  constructor(initialActorCount?: number) {
    this.seedDefaults(initialActorCount);
  }

  private seedDefaults(actorCount?: number): void {
    this.sources.clear();
    const now = Date.parse('2026-12-20T14:32:10.000Z');
    const demoRoot: SourceRoot = {
      sourceId: 'demo-workspace',
      label: 'Demonstração Aurora',
      kind: 'enxame',
    };
    const runs = new Map<string, MemoryRun>();

    const mainEvents = typeof actorCount === 'number'
      ? demoEvents({ actors: actorCount })
      : buildRichAurora4();
    const mainText = eventsToJsonl(mainEvents);
    const mainKey = 'demo/aurora/R-42';
    runs.set(mainKey, {
      ref: {
        runKey: mainKey,
        kind: 'enxame',
        projectId: 'aurora',
        runId: typeof actorCount === 'number' ? `R-${actorCount}` : 'R-42',
        sizeBytes: encodeUtf8(mainText).length,
        modifiedMs: now - 8_000,
      },
      files: {
        events: makeFile(mainText, now - 8_000, `fp-main-${actorCount ?? 'default'}`),
      },
    });

    const soloEvents = demoEvents({ actors: 1 });
    const soloText = eventsToJsonl(soloEvents);
    runs.set('demo/aurora/R-38', {
      ref: {
        runKey: 'demo/aurora/R-38',
        kind: 'enxame',
        projectId: 'aurora',
        runId: 'R-38',
        sizeBytes: encodeUtf8(soloText).length,
        modifiedMs: now - 86_400_000,
      },
      files: {
        events: makeFile(soloText, now - 86_400_000, 'fp-solo-38'),
      },
    });

    const orbitaEvents = buildOrbitaFinishedEvents();
    const orbitaText = eventsToJsonl(orbitaEvents);
    runs.set('demo/orbita/R-16', {
      ref: {
        runKey: 'demo/orbita/R-16',
        kind: 'enxame',
        projectId: 'orbita',
        runId: 'R-16',
        sizeBytes: encodeUtf8(orbitaText).length,
        modifiedMs: now - 2 * 86_400_000,
      },
      files: {
        events: makeFile(orbitaText, now - 2 * 86_400_000, 'fp-orbita-16'),
      },
    });

    // Also provide a T3 Swarm example run in demo so T3 adapter path works interactively
    const t3State = JSON.stringify({
      title: 'T3 Swarm · Aurora',
      createdAt: '2026-12-20T14:20:00.000Z',
      finished: false,
      threads: [
        { id: 'f-base', title: 'Base', members: ['dev', 'revisora'] },
        { id: 'f-qa', title: 'Verificação', members: ['cientista'] },
      ],
      members: {
        coordinator: { role: 'coordination', provider: 'claude', model: 'claude-opus', status: 'working' },
        dev: { role: 'code', provider: 'codex', model: 'gpt-6.2-sol', status: 'working', taskId: 'thr-1' },
        revisora: { role: 'review', provider: 'claude', model: 'claude-sonnet', status: 'waiting_on', taskId: 'thr-2' },
        cientista: { role: 'test', provider: 'antigravity', model: 'gemini-4-hydrogen', status: 'needs_you', taskId: 'thr-3' },
      },
    });
    const t3Board = [
      { seq: 1, from: 'coordinator', ts: '2026-12-20T14:20:05.000Z', text: 'Iniciando frente de leitura incremental' },
      { seq: 2, from: 'revisora', ts: '2026-12-20T14:24:00.000Z', tag: '[blocked]', text: '[blocked] Aguardando entrega de dev' },
    ].map((l) => JSON.stringify(l)).join('\n') + '\n';

    runs.set('demo/aurora-t3/S-09', {
      ref: {
        runKey: 'demo/aurora-t3/S-09',
        kind: 't3-swarm',
        projectId: 'aurora-t3',
        runId: 'S-09',
        sizeBytes: encodeUtf8(t3State).length + encodeUtf8(t3Board).length,
        modifiedMs: now - 45_000,
      },
      files: {
        state: makeFile(t3State, now - 45_000, 'fp-t3-state-1'),
        board: makeFile(t3Board, now - 45_000, 'fp-t3-board-1'),
      },
    });

    this.sources.set(demoRoot.sourceId, { root: demoRoot, runs });
    this.prefs.lastRun = { sourceId: demoRoot.sourceId, runKey: mainKey };
  }

  async pickSource(): Promise<SourceRoot | null> {
    if (this.pickSourceNext !== null) {
      const root = this.pickSourceNext;
      this.pickSourceNext = null;
      if (!this.sources.has(root.sourceId)) {
        this.sources.set(root.sourceId, { root, runs: new Map() });
      }
      return root;
    }
    const existing = this.sources.get('demo-workspace');
    if (existing) return existing.root;
    this.seedDefaults();
    return this.sources.get('demo-workspace')!.root;
  }

  async listSources(): Promise<SourceRoot[]> {
    return [...this.sources.values()].map((s) => ({ ...s.root }));
  }

  async revokeSource(sourceId: string): Promise<void> {
    this.sources.delete(sourceId);
    if (this.activeWatch?.sourceId === sourceId) {
      this.activeWatch = null;
      this.unwatchCount++;
    }
    if (this.prefs.lastRun?.sourceId === sourceId) {
      this.prefs = { ...this.prefs, lastRun: null };
    }
  }

  async listRuns(sourceId: string): Promise<RunRef[]> {
    const src = this.sources.get(sourceId);
    if (!src) return [];
    return [...src.runs.values()].map((r) => ({ ...r.ref }));
  }

  async readBatch(a: {
    sourceId: string;
    runKey: string;
    file: 'events' | 'state' | 'board';
    offset: number;
    maxBytes: number;
  }): Promise<Batch> {
    const src = this.sources.get(a.sourceId);
    const run = src?.runs.get(a.runKey);
    if (!run) {
      throw new Error(`Execução não encontrada: ${a.runKey}`);
    }

    if (run.delayMs && run.delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, run.delayMs));
    }

    if (run.failCount && run.failCount > 0) {
      run.failCount--;
      throw new Error(run.failError ?? 'Origem temporariamente indisponível');
    }

    const file = run.files[a.file];
    if (!file) {
      return {
        base64: '',
        offset: a.offset,
        nextOffset: a.offset,
        size: 0,
        modifiedMs: run.ref.modifiedMs,
        fingerprint: 'empty',
      };
    }

    const safeOffset = Math.max(0, Math.min(a.offset, file.bytes.length));
    const cap = run.chunkCapBytes ? Math.min(a.maxBytes, run.chunkCapBytes) : a.maxBytes;
    const end = Math.min(file.bytes.length, safeOffset + cap);
    const slice = file.bytes.subarray(safeOffset, end);

    return {
      base64: bytesToBase64(slice),
      offset: safeOffset,
      nextOffset: end,
      size: file.bytes.length,
      modifiedMs: file.modifiedMs,
      fingerprint: file.fingerprint,
    };
  }

  async watch(a: { sourceId: string; runKey: string; generation: number }): Promise<void> {
    this.activeWatch = { ...a };
    this.watchCount++;
  }

  async unwatch(): Promise<void> {
    if (this.activeWatch) {
      this.activeWatch = null;
    }
    this.unwatchCount++;
  }

  async onChange(cb: (e: { generation: number }) => void): Promise<() => void> {
    this.changeListeners.add(cb);
    return () => {
      this.changeListeners.delete(cb);
    };
  }

  async getPrefs(): Promise<Prefs> {
    return structuredClone(this.prefs);
  }

  async setPrefs(p: Prefs): Promise<void> {
    this.prefs = structuredClone(p);
  }

  async saveExport(a: {
    suggestedName: string;
    format: 'html' | 'json';
    contents: string;
  }): Promise<'saved' | 'cancelled'> {
    if (this.saveExportMode === 'cancelled') return 'cancelled';
    this.lastSavedExport = { ...a };
    return 'saved';
  }

  async notify(a: { kind: 'human' | 'quota' | 'blocked' | 'signal' }): Promise<void> {
    this.notificationsSent.push({ kind: a.kind, at: Date.now() });
  }

  createTestHandle(): MemoryTestHandle {
    return {
      reset: () => {
        this.activeWatch = null;
        this.watchCount = 0;
        this.unwatchCount = 0;
        this.notificationsSent = [];
        this.lastSavedExport = null;
        this.saveExportMode = 'saved';
        this.pickSourceNext = null;
        this.prefs = {
          motion: 'system',
          notifications: false,
          notifyKinds: ['human', 'quota', 'blocked', 'signal'],
          compact: 'auto',
          lastRun: null,
          readAlerts: [],
        };
        this.seedDefaults();
      },
      setDemoActors: (n: number) => {
        this.seedDefaults(n);
      },
      addSource: (root: SourceRoot) => {
        if (!this.sources.has(root.sourceId)) {
          this.sources.set(root.sourceId, { root, runs: new Map() });
        } else {
          this.sources.get(root.sourceId)!.root = root;
        }
      },
      setEnxameRun: (sourceId, runKey, projectId, runId, events, options = {}) => {
        let src = this.sources.get(sourceId);
        if (!src) {
          src = { root: { sourceId, label: projectId, kind: 'enxame' }, runs: new Map() };
          this.sources.set(sourceId, src);
        }
        const text = options.rawText ?? eventsToJsonl(events);
        const bytes = encodeUtf8(text);
        const modifiedMs = options.modifiedMs ?? Date.now();
        src.runs.set(runKey, {
          ref: {
            runKey,
            kind: 'enxame',
            projectId,
            runId,
            sizeBytes: bytes.length,
            modifiedMs,
          },
          files: {
            events: {
              bytes,
              modifiedMs,
              fingerprint: options.fingerprint ?? `fp-${runKey}-1`,
            },
          },
          delayMs: options.delayMs,
          chunkCapBytes: options.chunkCapBytes,
        });
      },
      appendEnxameEvents: (sourceId, runKey, events, options = {}) => {
        const run = this.sources.get(sourceId)?.runs.get(runKey);
        if (!run) throw new Error(`Run not found: ${sourceId}/${runKey}`);
        const prev = run.files.events;
        const extra = encodeUtf8(eventsToJsonl(events));
        const combined = new Uint8Array((prev?.bytes.length ?? 0) + extra.length);
        if (prev) combined.set(prev.bytes, 0);
        combined.set(extra, prev?.bytes.length ?? 0);
        const modifiedMs = Date.now();
        run.files.events = {
          bytes: combined,
          modifiedMs,
          fingerprint: options.newFingerprint ?? prev?.fingerprint ?? `fp-${runKey}`,
        };
        run.ref.sizeBytes = combined.length;
        run.ref.modifiedMs = modifiedMs;
        if (this.activeWatch && this.activeWatch.sourceId === sourceId && this.activeWatch.runKey === runKey) {
          const gen = this.activeWatch.generation;
          for (const cb of this.changeListeners) cb({ generation: gen });
        }
      },
      setT3Run: (sourceId, runKey, projectId, runId, stateObj, boardLines, modifiedMs = Date.now()) => {
        let src = this.sources.get(sourceId);
        if (!src) {
          src = { root: { sourceId, label: projectId, kind: 't3-swarm' }, runs: new Map() };
          this.sources.set(sourceId, src);
        }
        const stateText = typeof stateObj === 'string' ? stateObj : JSON.stringify(stateObj);
        const boardText = boardLines.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n') + '\n';
        const sb = encodeUtf8(stateText);
        const bb = encodeUtf8(boardText);
        src.runs.set(runKey, {
          ref: { runKey, kind: 't3-swarm', projectId, runId, sizeBytes: sb.length + bb.length, modifiedMs },
          files: {
            state: { bytes: sb, modifiedMs, fingerprint: `fp-state-${modifiedMs}` },
            board: { bytes: bb, modifiedMs, fingerprint: `fp-board-${modifiedMs}` },
          },
        });
      },
      setReadFailure: (sourceId, runKey, count, message) => {
        const run = this.sources.get(sourceId)?.runs.get(runKey);
        if (run) {
          run.failCount = count;
          run.failError = message;
        }
      },
      triggerChange: () => {
        if (!this.activeWatch) return;
        const gen = this.activeWatch.generation;
        for (const cb of this.changeListeners) cb({ generation: gen });
      },
      setPickSourceResult: (root) => {
        this.pickSourceNext = root;
      },
      getStats: () => ({
        watchCount: this.watchCount,
        unwatchCount: this.unwatchCount,
        activeWatch: this.activeWatch ? { ...this.activeWatch } : null,
        notificationsSent: [...this.notificationsSent],
        lastSavedExport: this.lastSavedExport ? { ...this.lastSavedExport } : null,
        saveExportMode: this.saveExportMode,
      }),
      setSaveExportMode: (mode) => {
        this.saveExportMode = mode;
      },
    };
  }
}
