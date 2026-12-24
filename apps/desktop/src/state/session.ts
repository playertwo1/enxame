import { useSyncExternalStore } from 'react';
import type {
  Backend,
  EnxameEvent,
  Prefs,
  ReadState,
  RunRef,
  RunView,
  SourceRoot,
} from '../../../../contracts/event-v1';
import {
  alerts,
  backoff,
  createLineDecoder,
  createLiveCursor,
  createReader,
  createT3Adapter,
  cursorNewCount,
  exportHtml,
  exportJson,
  pauseCursor,
  receiveCursor,
  resumeCursor,
  seekCursor,
  shouldNotify,
  stableRead,
  transitions,
  type AlertItem,
  type LineDecoder,
  type LiveCursorState,
  type Reader,
  type T3Adapter,
  type TimelineFilters,
  type TransitionEffect,
} from '../lib/enxame';
import {
  createDemoMemoryBackend,
  getBackendSelection,
  type MemoryTestHandle,
} from '../backend/index';
import { loadArtManifests } from '../art/manifest';

export const BATCH_BYTES = 256 * 1024; // 256 KiB

export type NavTab = 'projects' | 'hive' | 'stages' | 'history' | 'alerts' | 'prefs';

export type ScreenOverlay =
  | null
  | 'welcome'
  | 'connect'
  | 'empty'
  | 'incompatible'
  | 'reading'
  | 'diagnostic'
  | 'export'
  | 'offline-summary'
  | 'action-required'
  | 'reconnecting'
  | 'resumed'
  | 'evidence';

export interface ActiveRunRef {
  sourceId: string;
  sourceLabel: string;
  runKey: string;
  kind: 'enxame' | 't3-swarm';
  projectId: string;
  runId: string;
}

export interface ReadingProgress {
  bytesRead: number;
  totalBytes: number;
  eventsRead: number;
  runLabel: string;
}

export interface ActiveCelebration {
  id: string;
  type: 'verified' | 'run_done';
  taskId?: string;
  startedAt: number;
}

export interface ActiveTransfer {
  id: string;
  fromTaskId: string;
  toTaskId: string;
  startedAt: number;
}

export interface ResumedDivergence {
  beforeVerified: number;
  afterVerified: number;
  required: number;
  taskId: string;
  taskTitle: string;
  evidenceId: string;
  reason: string;
  fromRevision: string | null;
  toRevision: string | null;
  at: string;
}

export interface SessionSnapshot {
  initialized: boolean;
  isDemo: boolean;
  isTest: boolean;
  nav: NavTab;
  overlay: ScreenOverlay;
  sources: SourceRoot[];
  runsBySource: Record<string, RunRef[]>;
  pendingConnectSource: SourceRoot | null;
  activeRef: ActiveRunRef | null;
  generation: number;
  reading: ReadingProgress | null;
  sourceHealth: 'ok' | 'reconnecting' | 'lost';
  sourceError: string | null;
  reconnectRetry: number;
  reconnectSecondsLeft: number | null;
  lastReadAt: number | null;
  readState: ReadState;
  displayedRun: RunView | null;
  displayedEvents: EnxameEvent[];
  liveCursor: LiveCursorState;
  newEventsCount: number;
  alertsList: AlertItem[];
  prefs: Prefs;
  selectedActorId: string | null;
  selectedTaskId: string | null;
  selectedAlertId: string | null;
  selectedEventSeq: number | null;
  timelineFilters: TimelineFilters;
  stagesViewMode: 'graph' | 'list';
  activeCelebrations: ActiveCelebration[];
  celebrationCount: number;
  activeTransfers: ActiveTransfer[];
  resumedDivergence: ResumedDivergence | null;
  liveAnnouncement: string;
  exportStatus: null | { state: 'saved' | 'cancelled' | 'error'; format: 'html' | 'json'; name: string };
  documentHidden: boolean;
  systemReducedMotion: boolean;
  reducedMotion: boolean;
  viewportWidth: number;
  compactMode: boolean;
}

const DEFAULT_PREFS: Prefs = {
  motion: 'system',
  notifications: false,
  notifyKinds: ['human', 'quota', 'blocked', 'signal'],
  compact: 'auto',
  lastRun: null,
  readAlerts: [],
};

const EMPTY_READ_STATE: ReadState = {
  run: null,
  cursor: 0,
  events: [],
  pendingSeqs: [],
  duplicates: 0,
  issue: null,
};

function base64ToBytes(b64: string): Uint8Array {
  if (!b64) return new Uint8Array(0);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

const textDecoder = new TextDecoder('utf-8');

class SessionStore {
  private backend: Backend;
  private isDemo: boolean;
  private isTest: boolean;
  private testHandle: MemoryTestHandle | null;
  private listeners = new Set<() => void>();

  // Internal streaming state
  private generation = 0;
  private reader: Reader = createReader();
  private lineDecoder: LineDecoder = createLineDecoder();
  private t3Adapter: T3Adapter | null = null;
  private fileOffset = 0;
  private lastFingerprint: string | null = null;
  private unlistenChange: (() => void) | null = null;
  private reconnectTimer: number | null = null;
  private isFetching = false;
  private pendingReconcile = false;
  private hasInitialLoadCompleted = false;
  private playedEffectIds = new Set<string>();
  private notifiedAlertIds = new Set<string>();
  private effectTimers = new Set<number>();

  private state: SessionSnapshot;

  constructor() {
    const selection = getBackendSelection();
    this.backend = selection.backend;
    this.isDemo = selection.isDemo;
    this.isTest = selection.isTest;
    this.testHandle = selection.testHandle;

    const width = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const sysReduced = typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const hidden = typeof document !== 'undefined' ? document.hidden : false;

    this.state = {
      initialized: false,
      isDemo: this.isDemo,
      isTest: this.isTest,
      nav: 'hive',
      overlay: null,
      sources: [],
      runsBySource: {},
      pendingConnectSource: null,
      activeRef: null,
      generation: 0,
      reading: null,
      sourceHealth: 'ok',
      sourceError: null,
      reconnectRetry: 0,
      reconnectSecondsLeft: null,
      lastReadAt: null,
      readState: EMPTY_READ_STATE,
      displayedRun: null,
      displayedEvents: [],
      liveCursor: createLiveCursor({ received: 0, shown: 0, paused: false }),
      newEventsCount: 0,
      alertsList: [],
      prefs: { ...DEFAULT_PREFS },
      selectedActorId: null,
      selectedTaskId: null,
      selectedAlertId: null,
      selectedEventSeq: null,
      timelineFilters: {},
      stagesViewMode: 'graph',
      activeCelebrations: [],
      celebrationCount: 0,
      activeTransfers: [],
      resumedDivergence: null,
      liveAnnouncement: '',
      exportStatus: null,
      documentHidden: hidden,
      systemReducedMotion: sysReduced,
      reducedMotion: sysReduced,
      viewportWidth: width,
      compactMode: width < 760,
    };
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): SessionSnapshot => this.state;

  private setState(patch: Partial<SessionSnapshot>): void {
    const nextPrefs = patch.prefs ?? this.state.prefs;
    const nextSysReduced = patch.systemReducedMotion ?? this.state.systemReducedMotion;
    const nextWidth = patch.viewportWidth ?? this.state.viewportWidth;
    const reducedMotion = nextPrefs.motion === 'reduce'
      ? true
      : nextPrefs.motion === 'full'
        ? false
        : nextSysReduced;
    const compactMode = nextPrefs.compact === 'always' || nextWidth < 760;

    this.state = {
      ...this.state,
      ...patch,
      reducedMotion,
      compactMode,
    };
    this.syncDocumentAttributes();
    for (const cb of this.listeners) cb();
  }

  private syncDocumentAttributes(): void {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    root.dataset.hidden = this.state.documentHidden ? 'true' : 'false';
    root.dataset.reducedMotion = this.state.reducedMotion ? 'true' : 'false';
    root.dataset.compact = this.state.compactMode ? 'true' : 'false';
  }

  async init(): Promise<void> {
    if (this.state.initialized) return;

    loadArtManifests();
    this.attachWindowListeners();

    try {
      const prefs = await this.backend.getPrefs();
      this.setState({ prefs: { ...DEFAULT_PREFS, ...prefs } });
    } catch {
      // Keep default prefs
    }

    try {
      this.unlistenChange = await this.backend.onChange(({ generation }) => {
        if (generation !== this.generation) return;
        this.reconcileActiveRun(false);
      });
    } catch {
      // Ignore if watch events unavailable
    }

    await this.refreshSources();

    const { sources, runsBySource, prefs } = this.state;
    if (sources.length === 0) {
      this.setState({ initialized: true, nav: 'projects', overlay: 'welcome' });
    } else if (prefs.lastRun) {
      const srcRuns = runsBySource[prefs.lastRun.sourceId] ?? [];
      const found = srcRuns.find((r) => r.runKey === prefs.lastRun?.runKey);
      if (found) {
        this.setState({ initialized: true });
        await this.openRun(prefs.lastRun.sourceId, found);
      } else {
        await this.openFirstAvailableOrEmpty();
      }
    } else {
      await this.openFirstAvailableOrEmpty();
    }

    this.exposeTestHooks();
  }

  private async openFirstAvailableOrEmpty(): Promise<void> {
    const { sources, runsBySource } = this.state;
    for (const src of sources) {
      const list = runsBySource[src.sourceId] ?? [];
      if (list.length > 0 && list[0]) {
        this.setState({ initialized: true });
        await this.openRun(src.sourceId, list[0]);
        return;
      }
    }
    this.setState({ initialized: true, nav: 'projects', overlay: 'empty' });
  }

  private attachWindowListeners(): void {
    if (typeof window === 'undefined') return;

    window.addEventListener('focus', () => {
      if (this.state.activeRef) {
        this.reconcileActiveRun(false);
      }
    });

    window.addEventListener('resize', () => {
      this.setState({ viewportWidth: window.innerWidth });
    });

    document.addEventListener('visibilitychange', () => {
      this.setState({ documentHidden: document.hidden });
    });

    if (typeof window.matchMedia === 'function') {
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      const onMq = (e: MediaQueryListEvent) => {
        this.setState({ systemReducedMotion: e.matches });
      };
      mq.addEventListener?.('change', onMq);
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      window.clearInterval(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private clearEffectTimers(): void {
    for (const id of this.effectTimers) {
      window.clearTimeout(id);
    }
    this.effectTimers.clear();
  }

  async refreshSources(): Promise<void> {
    const sources = await this.backend.listSources();
    const runsBySource: Record<string, RunRef[]> = {};
    for (const src of sources) {
      try {
        const runs = await this.backend.listRuns(src.sourceId);
        runs.sort((a, b) => b.modifiedMs - a.modifiedMs);
        runsBySource[src.sourceId] = runs;
      } catch {
        runsBySource[src.sourceId] = [];
      }
    }
    this.setState({ sources, runsBySource });
  }

  async pickNewSource(): Promise<void> {
    const picked = await this.backend.pickSource();
    if (!picked) return; // Cancelled -> do not persist permission
    await this.refreshSources();
    this.setState({
      pendingConnectSource: picked,
      nav: 'projects',
      overlay: 'connect',
    });
  }

  async confirmConnectSource(sourceId: string): Promise<void> {
    await this.refreshSources();
    const runs = this.state.runsBySource[sourceId] ?? [];
    this.setState({ pendingConnectSource: null });
    if (runs.length === 0) {
      this.setState({ nav: 'projects', overlay: 'empty' });
      return;
    }
    await this.openRun(sourceId, runs[0]!);
  }

  async revokeSource(sourceId: string): Promise<void> {
    if (this.state.activeRef?.sourceId === sourceId) {
      this.generation++;
      this.clearReconnectTimer();
      await this.backend.unwatch().catch(() => {});
      this.resetRunInternals();
      this.setState({
        activeRef: null,
        generation: this.generation,
        readState: EMPTY_READ_STATE,
        displayedRun: null,
        displayedEvents: [],
        alertsList: [],
        reading: null,
      });
    }
    await this.backend.revokeSource(sourceId);
    await this.refreshSources();
    if (this.state.sources.length === 0) {
      this.setState({ nav: 'projects', overlay: 'welcome' });
    }
  }

  async enterDemoMode(actorCount?: number): Promise<void> {
    this.generation++;
    this.clearReconnectTimer();
    await this.backend.unwatch().catch(() => {});
    if (this.unlistenChange) {
      this.unlistenChange();
      this.unlistenChange = null;
    }

    const demoBackend = createDemoMemoryBackend(actorCount);
    this.backend = demoBackend;
    this.isDemo = true;
    this.unlistenChange = await this.backend.onChange(({ generation }) => {
      if (generation !== this.generation) return;
      this.reconcileActiveRun(false);
    });

    this.setState({ isDemo: true, overlay: null });
    await this.refreshSources();
    await this.openFirstAvailableOrEmpty();
  }

  private resetRunInternals(): void {
    this.reader = createReader();
    this.lineDecoder = createLineDecoder();
    this.t3Adapter = null;
    this.fileOffset = 0;
    this.lastFingerprint = null;
    this.hasInitialLoadCompleted = false;
    this.isFetching = false;
    this.pendingReconcile = false;
    this.clearEffectTimers();
  }

  async openRun(sourceId: string, runRef: RunRef): Promise<void> {
    const gen = ++this.generation;
    this.clearReconnectTimer();
    await this.backend.unwatch().catch(() => {});

    if (gen !== this.generation) return;

    this.resetRunInternals();
    const srcLabel = this.state.sources.find((s) => s.sourceId === sourceId)?.label ?? sourceId;
    const activeRef: ActiveRunRef = {
      sourceId,
      sourceLabel: srcLabel,
      runKey: runRef.runKey,
      kind: runRef.kind,
      projectId: runRef.projectId,
      runId: runRef.runId,
    };

    if (runRef.kind === 't3-swarm') {
      this.t3Adapter = createT3Adapter({
        projectId: runRef.projectId,
        runId: runRef.runId,
        projectName: srcLabel,
      });
    }

    // Persist lastRun in prefs
    const nextPrefs: Prefs = {
      ...this.state.prefs,
      lastRun: { sourceId, runKey: runRef.runKey },
    };
    this.backend.setPrefs(nextPrefs).catch(() => {});

    this.setState({
      activeRef,
      generation: gen,
      prefs: nextPrefs,
      nav: 'hive',
      overlay: 'reading',
      reading: {
        bytesRead: 0,
        totalBytes: Math.max(1, runRef.sizeBytes),
        eventsRead: 0,
        runLabel: `${runRef.projectId} / ${runRef.runId}`,
      },
      sourceHealth: 'ok',
      sourceError: null,
      reconnectRetry: 0,
      reconnectSecondsLeft: null,
      readState: EMPTY_READ_STATE,
      displayedRun: null,
      displayedEvents: [],
      liveCursor: createLiveCursor({ received: 0, shown: 0, paused: false }),
      newEventsCount: 0,
      alertsList: [],
      selectedActorId: null,
      selectedTaskId: null,
      selectedAlertId: null,
      selectedEventSeq: null,
      activeCelebrations: [],
      activeTransfers: [],
      resumedDivergence: null,
      exportStatus: null,
    });

    await this.backend.watch({ sourceId, runKey: runRef.runKey, generation: gen }).catch(() => {});
    if (gen !== this.generation) return;

    await this.readLoop(gen, true);
  }

  async cancelRead(): Promise<void> {
    this.generation++;
    this.clearReconnectTimer();
    this.resetRunInternals();
    await this.backend.unwatch().catch(() => {});
    this.setState({
      generation: this.generation,
      activeRef: null,
      reading: null,
      nav: 'projects',
      overlay: null,
      sourceHealth: 'ok',
      sourceError: null,
      reconnectSecondsLeft: null,
    });
  }

  async reconcileActiveRun(manualRetry: boolean): Promise<void> {
    if (!this.state.activeRef) return;
    if (manualRetry) {
      this.clearReconnectTimer();
      this.setState({
        reconnectSecondsLeft: null,
        sourceHealth: 'reconnecting',
      });
    }
    if (this.isFetching) {
      this.pendingReconcile = true;
      return;
    }
    await this.readLoop(this.generation, !this.hasInitialLoadCompleted);
  }

  retryNow(): void {
    this.reconcileActiveRun(true);
  }

  private scheduleReconnect(gen: number, errorMessage: string): void {
    if (gen !== this.generation) return;
    const retryIndex = this.state.reconnectRetry;
    const delaySec = backoff(retryIndex);
    this.clearReconnectTimer();

    this.setState({
      reading: null,
      sourceHealth: retryIndex >= 3 ? 'lost' : 'reconnecting',
      sourceError: errorMessage,
      reconnectRetry: retryIndex + 1,
      reconnectSecondsLeft: delaySec,
      liveAnnouncement: `Sinal interrompido. Nova tentativa em ${delaySec} segundos.`,
    });

    let left = delaySec;
    this.reconnectTimer = window.setInterval(() => {
      if (gen !== this.generation) {
        this.clearReconnectTimer();
        return;
      }
      left -= 1;
      if (left <= 0) {
        this.clearReconnectTimer();
        this.setState({ reconnectSecondsLeft: null });
        this.readLoop(gen, !this.hasInitialLoadCompleted);
      } else {
        this.setState({ reconnectSecondsLeft: left });
      }
    }, 1000);
  }

  private async readFullFile(
    gen: number,
    ref: ActiveRunRef,
    file: 'state' | 'board',
  ): Promise<{ text: string; modifiedMs: number; fingerprint: string } | null> {
    const chunks: Uint8Array[] = [];
    let offset = 0;
    let totalLen = 0;
    let modifiedMs = Date.now();
    let fingerprint = '';

    for (let guard = 0; guard < 1024; guard++) {
      if (gen !== this.generation) return null;
      const batch = await this.backend.readBatch({
        sourceId: ref.sourceId,
        runKey: ref.runKey,
        file,
        offset,
        maxBytes: BATCH_BYTES,
      });
      if (gen !== this.generation) return null;
      modifiedMs = batch.modifiedMs || modifiedMs;
      fingerprint = batch.fingerprint;
      const bytes = base64ToBytes(batch.base64);
      if (bytes.length > 0) {
        chunks.push(bytes);
        totalLen += bytes.length;
      }
      offset = batch.nextOffset;
      if (offset >= batch.size || bytes.length === 0) break;
    }

    const joined = new Uint8Array(totalLen);
    let pos = 0;
    for (const c of chunks) {
      joined.set(c, pos);
      pos += c.length;
    }
    return { text: textDecoder.decode(joined), modifiedMs, fingerprint };
  }

  private async readLoop(gen: number, isInitialLoad: boolean): Promise<void> {
    const ref = this.state.activeRef;
    if (!ref || gen !== this.generation) return;

    this.isFetching = true;
    const prevRun = this.reader.state.run;
    let effectiveHistorical = isInitialLoad || !this.hasInitialLoadCompleted;

    try {
      if (ref.kind === 'enxame') {
        let safetyCounter = 0;
        while (safetyCounter++ < 4096) {
          if (gen !== this.generation) return;
          const batch = await this.backend.readBatch({
            sourceId: ref.sourceId,
            runKey: ref.runKey,
            file: 'events',
            offset: this.fileOffset,
            maxBytes: BATCH_BYTES,
          });
          if (gen !== this.generation) return;

          // Fingerprint changed -> file truncated/replaced -> restart from 0
          if (this.lastFingerprint !== null && batch.fingerprint !== this.lastFingerprint) {
            this.fileOffset = 0;
            this.lastFingerprint = batch.fingerprint;
            this.lineDecoder = createLineDecoder();
            this.reader = createReader();
            effectiveHistorical = true;
            continue;
          }
          this.lastFingerprint = batch.fingerprint;

          const bytes = base64ToBytes(batch.base64);
          if (bytes.length > 0) {
            const parsed = this.lineDecoder.push(bytes);
            if (parsed.length > 0) {
              this.reader.push(parsed);
            }
          }
          this.fileOffset = batch.nextOffset;

          if (isInitialLoad && this.state.reading) {
            this.setState({
              reading: {
                bytesRead: this.fileOffset,
                totalBytes: Math.max(1, batch.size),
                eventsRead: this.reader.state.events.length,
                runLabel: `${ref.projectId} / ${ref.runId}`,
              },
            });
          }

          if (this.reader.state.issue?.code === 'unsupported_version') {
            break;
          }
          if (batch.nextOffset >= batch.size || bytes.length === 0) {
            break;
          }
        }
      } else {
        // T3 Swarm mode: stableRead + createT3Adapter passing now = modifiedMs
        let latestModifiedMs = Date.now();
        let stateFingerprint = '';
        const stable = await stableRead(
          async () => {
            const res = await this.readFullFile(gen, ref, 'state');
            if (!res) return '';
            latestModifiedMs = Math.max(latestModifiedMs, res.modifiedMs);
            stateFingerprint = res.fingerprint;
            return res.text;
          },
          async () => {
            const res = await this.readFullFile(gen, ref, 'board');
            if (!res) return '';
            latestModifiedMs = Math.max(latestModifiedMs, res.modifiedMs);
            return res.text;
          },
          { tries: 3 },
        );
        if (gen !== this.generation) return;

        if (!this.t3Adapter) {
          this.t3Adapter = createT3Adapter({
            projectId: ref.projectId,
            runId: ref.runId,
            projectName: ref.sourceLabel,
          });
        }
        this.lastFingerprint = stateFingerprint;
        const ingested = this.t3Adapter.ingest({
          stateText: stable.stateText,
          boardText: stable.boardText,
          now: latestModifiedMs,
        });
        if (ingested.events.length > 0) {
          this.reader.push(ingested.events);
        }
      }

      if (gen !== this.generation) return;

      const nextReadState = this.reader.state;
      const nextRun = nextReadState.run;

      // Compute transitions BEFORE applying live state
      const effects = transitions(prevRun, nextRun, { historical: effectiveHistorical });

      this.hasInitialLoadCompleted = true;
      this.clearReconnectTimer();

      this.applyReadState(nextReadState, prevRun, effects, effectiveHistorical);
    } catch (err) {
      if (gen !== this.generation) return;
      const msg = err instanceof Error ? err.message : 'Falha ao ler origem local';
      this.scheduleReconnect(gen, msg);
    } finally {
      this.isFetching = false;
      if (this.pendingReconcile && gen === this.generation) {
        this.pendingReconcile = false;
        this.reconcileActiveRun(false);
      }
    }
  }

  private applyReadState(
    nextReadState: ReadState,
    prevRun: RunView | null,
    effects: TransitionEffect[],
    historical: boolean,
  ): void {
    const nextRun = nextReadState.run;
    const issue = nextReadState.issue;

    // Update live cursor
    const nextCursor = receiveCursor(this.state.liveCursor, nextReadState.cursor);
    const displayedRun: RunView | null = nextCursor.paused && nextCursor.shown < nextCursor.received
      ? this.reader.at(nextCursor.shown)
      : nextRun;
    const displayedEvents = nextCursor.paused && nextCursor.shown < nextCursor.received
      ? nextReadState.events.filter((e) => e.seq <= nextCursor.shown)
      : nextReadState.events;

    // Preserve selection by ID across actor count changes (CP5.1)
    let selectedActorId = this.state.selectedActorId;
    if (selectedActorId && displayedRun) {
      const stillExists = displayedRun.actors.some((a) => a.actorId === selectedActorId);
      if (!stillExists) selectedActorId = null;
    }

    let selectedTaskId = this.state.selectedTaskId;
    if (selectedTaskId && displayedRun) {
      const stillExists = displayedRun.tasks.some((t) => t.taskId === selectedTaskId);
      if (!stillExists) selectedTaskId = null;
    }

    // Compute alerts & notifications
    const liveAlerts = alerts(nextRun, { readIds: this.state.prefs.readAlerts });
    const displayedAlerts = displayedRun === nextRun
      ? liveAlerts
      : alerts(displayedRun, { readIds: this.state.prefs.readAlerts });

    if (historical) {
      // Mark already-present open alerts as seen for notification deduplication?
      // Wait: CP7.1 tests five identical alerts -> 1 entry & at most 1 authorized notification!
      // On initial load, notify only if notifications enabled AND not already notified.
      const toNotify = shouldNotify(this.notifiedAlertIds, liveAlerts, this.state.prefs);
      for (const item of toNotify) {
        this.notifiedAlertIds.add(item.id);
        this.backend.notify({ kind: item.kind }).catch(() => {});
      }
    } else {
      const toNotify = shouldNotify(this.notifiedAlertIds, liveAlerts, this.state.prefs);
      for (const item of toNotify) {
        this.notifiedAlertIds.add(item.id);
        this.backend.notify({ kind: item.kind }).catch(() => {});
      }
    }

    // Celebrations & transfers (ONLY live, never historical!)
    const newCelebrations: ActiveCelebration[] = [];
    const newTransfers: ActiveTransfer[] = [];
    let resumedDivergence = this.state.resumedDivergence;
    let announcement = this.state.liveAnnouncement;

    if (!historical && nextRun) {
      const now = Date.now();
      for (const eff of effects) {
        if (this.playedEffectIds.has(eff.id)) continue;

        if (eff.type === 'verified') {
          this.playedEffectIds.add(eff.id);
          newCelebrations.push({ id: eff.id, type: 'verified', taskId: eff.taskId, startedAt: now });
          const taskTitle = nextRun.tasks.find((t) => t.taskId === eff.taskId)?.title ?? eff.taskId;
          announcement = `Entrega verificada: ${taskTitle}.`;
        } else if (eff.type === 'run_done') {
          // Only celebrate run_done if ALL required tasks are verified!
          const allRequiredVerified =
            nextRun.progress.required > 0 && nextRun.progress.verified >= nextRun.progress.required;
          if (allRequiredVerified) {
            this.playedEffectIds.add(eff.id);
            newCelebrations.push({ id: eff.id, type: 'run_done', startedAt: now });
            announcement = `Execução concluída com todas as etapas verificadas.`;
          }
        } else if (eff.type === 'dependency_released' && eff.from && eff.to) {
          this.playedEffectIds.add(eff.id);
          newTransfers.push({ id: eff.id, fromTaskId: eff.from, toTaskId: eff.to, startedAt: now });
        } else if (eff.type === 'blocked') {
          this.playedEffectIds.add(eff.id);
          const taskTitle = nextRun.tasks.find((t) => t.taskId === eff.taskId)?.title ?? eff.taskId;
          announcement = `Atenção necessária em ${taskTitle}.`;
        } else if (eff.type === 'failed') {
          this.playedEffectIds.add(eff.id);
          const taskTitle = nextRun.tasks.find((t) => t.taskId === eff.taskId)?.title ?? eff.taskId;
          announcement = `Falha registrada em ${taskTitle}.`;
        } else if (eff.type === 'invalidated' && eff.taskId && eff.evidenceId) {
          this.playedEffectIds.add(eff.id);
          const task = nextRun.tasks.find((t) => t.taskId === eff.taskId);
          const att = task?.attempts.find((a) => a.attempt === eff.attempt) ?? task?.attempts[task.attempts.length - 1];
          const ev = att?.evidence.find((e) => e.evidenceId === eff.evidenceId);
          resumedDivergence = {
            beforeVerified: prevRun?.progress.verified ?? nextRun.progress.verified + 1,
            afterVerified: nextRun.progress.verified,
            required: nextRun.progress.required,
            taskId: eff.taskId,
            taskTitle: task?.title ?? eff.taskId,
            evidenceId: eff.evidenceId,
            reason: ev?.invalidated?.reason ?? 'revision_changed',
            fromRevision: ev?.revision ?? null,
            toRevision: ev?.invalidated?.revision ?? null,
            at: ev?.invalidated?.at ?? nextRun.updatedAt,
          };
          announcement = `Prova invalidada em ${resumedDivergence.taskTitle}. Progresso atualizado para ${resumedDivergence.afterVerified} de ${resumedDivergence.required}.`;
        }
      }
    }

    // Also detect historical invalidated evidence on open/resume so T19 can explain it
    if (!resumedDivergence && nextRun) {
      for (const task of nextRun.tasks) {
        for (const att of task.attempts) {
          const inv = att.evidence.find((e) => e.invalidated !== null);
          if (inv?.invalidated) {
            resumedDivergence = {
              beforeVerified: Math.min(nextRun.progress.required, nextRun.progress.verified + 1),
              afterVerified: nextRun.progress.verified,
              required: nextRun.progress.required,
              taskId: task.taskId,
              taskTitle: task.title,
              evidenceId: inv.evidenceId,
              reason: inv.invalidated.reason,
              fromRevision: inv.revision ?? null,
              toRevision: inv.invalidated.revision ?? null,
              at: inv.invalidated.at,
            };
            break;
          }
        }
        if (resumedDivergence) break;
      }
    }

    // Determine overlay after reading
    let nextOverlay: ScreenOverlay = this.state.overlay === 'reading' ? null : this.state.overlay;
    if (issue?.code === 'unsupported_version') {
      nextOverlay = 'incompatible';
    } else if (issue && (issue.code === 'invalid' || issue.code === 'conflict' || issue.code === 'too_large' || issue.code === 'gap')) {
      if (this.state.overlay === 'reading') {
        nextOverlay = 'diagnostic';
      }
    }

    const mergedCelebrations = [...this.state.activeCelebrations, ...newCelebrations];
    const mergedTransfers = [...this.state.activeTransfers, ...newTransfers];

    this.setState({
      reading: null,
      overlay: nextOverlay,
      sourceHealth: 'ok',
      sourceError: null,
      reconnectRetry: 0,
      reconnectSecondsLeft: null,
      lastReadAt: Date.now(),
      readState: nextReadState,
      displayedRun,
      displayedEvents,
      liveCursor: nextCursor,
      newEventsCount: cursorNewCount(nextCursor),
      alertsList: displayedAlerts,
      selectedActorId,
      selectedTaskId,
      activeCelebrations: mergedCelebrations,
      celebrationCount: this.state.celebrationCount + newCelebrations.length,
      activeTransfers: mergedTransfers,
      resumedDivergence,
      liveAnnouncement: announcement,
    });

    // Auto-clear ephemeral visual effects after their spec durations (M06 = 900ms, M07 = 600ms)
    if (newCelebrations.length > 0) {
      const ids = new Set(newCelebrations.map((c) => c.id));
      const tid = window.setTimeout(() => {
        this.effectTimers.delete(tid);
        this.setState({
          activeCelebrations: this.state.activeCelebrations.filter((c) => !ids.has(c.id)),
        });
      }, 1050);
      this.effectTimers.add(tid);
    }
    if (newTransfers.length > 0) {
      const ids = new Set(newTransfers.map((t) => t.id));
      const tid = window.setTimeout(() => {
        this.effectTimers.delete(tid);
        this.setState({
          activeTransfers: this.state.activeTransfers.filter((t) => !ids.has(t.id)),
        });
      }, 750);
      this.effectTimers.add(tid);
    }
  }

  // Navigation & selection actions
  setNav(nav: NavTab): void {
    this.setState({ nav, overlay: null });
  }

  setOverlay(overlay: ScreenOverlay): void {
    this.setState({ overlay });
  }

  selectActor(actorId: string | null): void {
    this.setState({ selectedActorId: actorId });
  }

  selectTask(taskId: string | null, openEvidence = false): void {
    this.setState({
      selectedTaskId: taskId,
      overlay: openEvidence && taskId ? 'evidence' : this.state.overlay,
    });
  }

  openStageForTask(taskId: string): void {
    this.setState({
      nav: 'stages',
      overlay: null,
      selectedTaskId: taskId,
    });
  }

  openEvidenceForTask(taskId: string): void {
    this.setState({
      selectedTaskId: taskId,
      overlay: 'evidence',
    });
  }

  setStagesViewMode(mode: 'graph' | 'list'): void {
    this.setState({ stagesViewMode: mode });
  }

  selectEvent(seq: number | null): void {
    this.setState({ selectedEventSeq: seq });
  }

  setTimelineFilters(filters: TimelineFilters): void {
    this.setState({ timelineFilters: filters });
  }

  clearTimelineFilters(): void {
    this.setState({ timelineFilters: {} });
  }

  // Live cursor controls (T12 / T13)
  pauseTimeline(): void {
    const next = pauseCursor(this.state.liveCursor);
    this.applyCursor(next);
  }

  seekTimeline(seq: number): void {
    const next = seekCursor(this.state.liveCursor, seq);
    this.applyCursor(next);
  }

  resumeTimeline(): void {
    const next = resumeCursor(this.state.liveCursor);
    this.applyCursor(next);
  }

  private applyCursor(nextCursor: LiveCursorState): void {
    const rs = this.state.readState;
    const displayedRun = nextCursor.paused && nextCursor.shown < nextCursor.received
      ? this.reader.at(nextCursor.shown)
      : rs.run;
    const displayedEvents = nextCursor.paused && nextCursor.shown < nextCursor.received
      ? rs.events.filter((e) => e.seq <= nextCursor.shown)
      : rs.events;
    const displayedAlerts = alerts(displayedRun, { readIds: this.state.prefs.readAlerts });

    this.setState({
      liveCursor: nextCursor,
      newEventsCount: cursorNewCount(nextCursor),
      displayedRun,
      displayedEvents,
      alertsList: displayedAlerts,
    });
  }

  // Alerts (T16 / T17)
  openAlert(alertId: string): void {
    const currentRead = this.state.prefs.readAlerts;
    const alreadyRead = currentRead.includes(alertId);
    const nextPrefs = alreadyRead
      ? this.state.prefs
      : { ...this.state.prefs, readAlerts: [...currentRead, alertId] };

    if (!alreadyRead) {
      this.backend.setPrefs(nextPrefs).catch(() => {});
    }

    const updatedAlerts = alerts(this.state.displayedRun, { readIds: nextPrefs.readAlerts });
    this.setState({
      prefs: nextPrefs,
      alertsList: updatedAlerts,
      selectedAlertId: alertId,
      overlay: 'action-required',
    });
  }

  // Prefs (T20)
  async updatePrefs(patch: Partial<Prefs>): Promise<void> {
    const nextPrefs: Prefs = { ...this.state.prefs, ...patch };
    await this.backend.setPrefs(nextPrefs);
    const updatedAlerts = alerts(this.state.displayedRun, { readIds: nextPrefs.readAlerts });
    this.setState({ prefs: nextPrefs, alertsList: updatedAlerts });
  }

  // Export (T14 / T15)
  async runExport(format: 'html' | 'json'): Promise<'saved' | 'cancelled'> {
    const { displayedRun, displayedEvents, liveCursor, timelineFilters } = this.state;
    const cutSeq = liveCursor.shown;
    const runSlug = `${displayedRun?.projectId ?? 'enxame'}-${displayedRun?.runId ?? 'run'}-seq${cutSeq}`
      .replace(/[^A-Za-z0-9_.-]/g, '_');
    const suggestedName = `${runSlug}.${format}`;

    const contents = format === 'html'
      ? exportHtml({ run: displayedRun, events: displayedEvents, seq: cutSeq, filters: timelineFilters })
      : exportJson({ run: displayedRun, events: displayedEvents, seq: cutSeq, filters: timelineFilters });

    const result = await this.backend.saveExport({ suggestedName, format, contents });
    this.setState({
      exportStatus: { state: result, format, name: suggestedName },
    });
    return result;
  }

  private exposeTestHooks(): void {
    if (!this.isTest || typeof window === 'undefined' || !this.testHandle) return;
    (window as unknown as Record<string, unknown>).__ENXAME_TEST__ = {
      backend: this.testHandle,
      getState: () => this.state,
      refreshSources: () => this.refreshSources(),
      openRun: async (sourceId: string, runKey: string) => {
        await this.refreshSources();
        const runs = this.state.runsBySource[sourceId] ?? [];
        const target = runs.find((r) => r.runKey === runKey);
        if (!target) throw new Error(`Run not found in state: ${sourceId}/${runKey}`);
        await this.openRun(sourceId, target);
      },
      setNav: (nav: NavTab) => this.setNav(nav),
      setOverlay: (overlay: ScreenOverlay) => this.setOverlay(overlay),
      selectActor: (actorId: string | null) => this.selectActor(actorId),
      selectTask: (taskId: string | null, ev?: boolean) => this.selectTask(taskId, ev),
      openAlert: (alertId: string) => this.openAlert(alertId),
      updatePrefs: (p: Partial<Prefs>) => this.updatePrefs(p),
      pauseTimeline: () => this.pauseTimeline(),
      seekTimeline: (seq: number) => this.seekTimeline(seq),
      resumeTimeline: () => this.resumeTimeline(),
      cancelRead: () => this.cancelRead(),
      retryNow: () => this.retryNow(),
      setDocumentHidden: (hidden: boolean) => this.setState({ documentHidden: hidden }),
      reconcile: () => this.reconcileActiveRun(false),
    };
  }
}

export const sessionStore = new SessionStore();

export function useSession(): SessionSnapshot {
  return useSyncExternalStore(sessionStore.subscribe, sessionStore.getSnapshot, sessionStore.getSnapshot);
}
