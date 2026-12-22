import type {
  ActorView,
  EnxameEvent,
  Provider,
  Role,
  RunView,
  TaskView,
} from '../../../../contracts/event-v1';

// @ts-expect-error workspace JS module without .d.ts (packages/ is read-only)
import * as vmRaw from '../../../../packages/view-model/src/index.js';
// @ts-expect-error workspace JS module without .d.ts (packages/ is read-only)
import * as t3Raw from '../../../../packages/t3-adapter/src/index.js';

export {
  LIMITS,
  PROHIBITED_FIELDS,
  canonical,
  createLineDecoder,
  createReader,
  validateEvent,
  type LineDecoder,
  type Reader,
} from '@enxame/core';

export type VisualStateId =
  | 'initializing'
  | 'planning'
  | 'working'
  | 'researching'
  | 'coding'
  | 'reviewing'
  | 'testing'
  | 'waiting_dependency'
  | 'waiting_human'
  | 'blocked'
  | 'quota'
  | 'no_signal'
  | 'reconnecting'
  | 'failed'
  | 'reported'
  | 'verified'
  | 'cancelled'
  | 'resting';

export type VisualTone = 'neutral' | 'active' | 'warn' | 'danger' | 'ok' | 'muted';
export type VisualSprite = 'trabalho' | 'repouso' | 'parado';

export interface VisualStateInfo {
  readonly state: VisualStateId;
  readonly label: string;
  readonly icon: string;
  readonly tone: VisualTone;
  readonly sprite: VisualSprite;
  readonly priority: number;
}

export interface PresenceInfo {
  status: 'active' | 'idle' | 'offline' | 'late' | 'unknown';
  declared: 'active' | 'idle' | 'offline' | 'unknown';
  activity: string | null;
  heartbeatSec: number | null;
  late: boolean;
  elapsedMs: number | null;
  thresholdMs: number | null;
  lastSeenAt: string | null;
}

export type ReviewStatusKind = 'absent' | 'approved' | 'rejected' | 'not_run';

export interface GraphNode {
  taskId: string;
  task: TaskView;
  index: number;
  layer: number;
  deps: string[];
  missingDeps: string[];
  hasMissingDep: boolean;
  dependents: string[];
  reviewState: ReviewStatusKind;
}

export interface GraphEdge {
  from: string;
  to: string;
  missing: boolean;
}

export interface GraphResult {
  nodes: GraphNode[];
  edges: GraphEdge[];
  layers: string[][];
  order: string[];
  predecessors: Record<string, string[]>;
  successors: Record<string, string[]>;
  missingDeps: Array<{ taskId: string; depId: string }>;
  hasMissingDep: boolean;
  hasCycle: boolean;
}

export type LayoutMode = 'empty' | 'solo' | 'duo' | 'map' | 'grid' | 'virtual';

export interface LayoutPosition {
  actorId: string;
  index: number;
  order: number;
  slot: { x: number; y: number; row: number; col: number };
}

export interface LayoutResult {
  mode: LayoutMode;
  count: number;
  virtualized: boolean;
  columns: number;
  positions: LayoutPosition[];
}

export interface TimelineFilters {
  text?: string;
  actorId?: string;
  phaseId?: string;
  kinds?: string[];
}

export interface TimelineItem {
  seq: number;
  at: string;
  type: string;
  actorId: string;
  taskId: string | null;
  phaseId: string | null;
  kind: string;
  kinds: string[];
  summary: string;
  event: EnxameEvent;
}

export interface TimelineResult {
  items: TimelineItem[];
  total: number;
  filtered: number;
}

export interface LiveCursorState {
  readonly received: number;
  readonly shown: number;
  readonly paused: boolean;
}

export interface TransitionEffect {
  id: string;
  type:
    | 'joined'
    | 'retried'
    | 'verified'
    | 'failed'
    | 'blocked'
    | 'invalidated'
    | 'dependency_released'
    | 'phase_done'
    | 'run_done';
  actorId?: string;
  taskId?: string;
  attempt?: number;
  reason?: string;
  evidenceId?: string;
  from?: string;
  to?: string;
  phaseId?: string;
  outcome?: string;
}

export interface AlertItem {
  id: string;
  runId: string;
  taskId: string;
  taskTitle: string;
  attempt: number;
  reason: string;
  notifyKind: 'human' | 'quota' | 'blocked';
  status: 'open' | 'resolved';
  open: boolean;
  resolved: boolean;
  read: boolean;
  message: string;
  actionHint: string | null;
  since: string;
}

export interface T3IngestResult {
  events: EnxameEvent[];
  status: 'ok' | 'partial';
  unknownStatuses: string[];
}

export interface T3Adapter {
  ingest(input: {
    stateText: string;
    boardText?: string;
    now?: string | number | Date;
  }): T3IngestResult;
}

export const VISUAL_STATES: Readonly<Record<VisualStateId, VisualStateInfo>> = vmRaw.VISUAL_STATES;
export const presence: (run: RunView | null, actor: ActorView | null, nowMs?: number) => PresenceInfo = vmRaw.presence;
export const visualState: (
  run: RunView | null,
  actorOrTask: ActorView | TaskView | null,
  options?: { sourceHealth?: 'ok' | 'reconnecting' | 'lost'; nowMs?: number },
) => VisualStateInfo = vmRaw.visualState;
export const reviewStatus: (task: TaskView | null | undefined) => ReviewStatusKind = vmRaw.reviewStatus;
export const graph: (run: RunView | null) => GraphResult = vmRaw.graph;
export const layout: (actors: ActorView[] | null | undefined) => LayoutResult = vmRaw.layout;
export const nextEligible: (run: RunView | null) => TaskView | null = vmRaw.nextEligible;
export const foldForSearch: (value: unknown) => string = vmRaw.foldForSearch;
export const classifyEventKinds: (ev: EnxameEvent) => string[] = vmRaw.classifyEventKinds;
export const formatEventSummary: (
  ev: EnxameEvent,
  actorNames: Map<string, string>,
  taskTitles: Map<string, string>,
) => string = vmRaw.formatEventSummary;
export const timeline: (
  events: EnxameEvent[],
  run: RunView | null,
  filters?: TimelineFilters,
) => TimelineResult = vmRaw.timeline;
export const createLiveCursor: (initial?: {
  received?: number;
  shown?: number;
  paused?: boolean;
}) => LiveCursorState = vmRaw.createLiveCursor;
export const pauseCursor: (cursor: LiveCursorState) => LiveCursorState = vmRaw.pauseCursor;
export const resumeCursor: (cursor: LiveCursorState) => LiveCursorState = vmRaw.resumeCursor;
export const receiveCursor: (cursor: LiveCursorState, seq: number) => LiveCursorState = vmRaw.receiveCursor;
export const seekCursor: (cursor: LiveCursorState, seq: number) => LiveCursorState = vmRaw.seekCursor;
export const cursorNewCount: (cursor: LiveCursorState) => number = vmRaw.cursorNewCount;
export const liveCursor: {
  readonly create: typeof createLiveCursor;
  readonly pause: typeof pauseCursor;
  readonly resume: typeof resumeCursor;
  readonly receive: typeof receiveCursor;
  readonly seek: typeof seekCursor;
  readonly newCount: typeof cursorNewCount;
} = vmRaw.liveCursor;
export const transitions: (
  prevRun: RunView | null,
  nextRun: RunView | null,
  options?: { historical?: boolean },
) => TransitionEffect[] = vmRaw.transitions;
export const alerts: (
  run: RunView | null,
  options?: { resolvedIds?: Iterable<string>; readIds?: Iterable<string> },
) => AlertItem[] = vmRaw.alerts;
export const shouldNotify: (
  prevIds: Iterable<string> | null | undefined,
  alertsList: AlertItem[],
  prefs: { notifications?: boolean; notifyKinds?: string[] } | null | undefined,
) => Array<{ id: string; kind: 'human' | 'quota' | 'blocked' | 'signal'; alert: AlertItem }> = vmRaw.shouldNotify;
export const backoff: (n: number) => number = vmRaw.backoff;
export const exportJson: (args?: {
  run?: RunView | null;
  events?: EnxameEvent[];
  seq?: number;
  filters?: TimelineFilters;
  cutAt?: string;
}) => string = vmRaw.exportJson;
export const exportHtml: (args?: {
  run?: RunView | null;
  events?: EnxameEvent[];
  seq?: number;
  filters?: TimelineFilters;
  cutAt?: string;
  images?: Record<string, string>;
}) => string = vmRaw.exportHtml;
export const demoEvents: (options?: { actors?: number }) => EnxameEvent[] = vmRaw.demoEvents;

export const createT3Adapter: (config: {
  projectId: string;
  runId: string;
  projectName?: string;
}) => T3Adapter = t3Raw.createT3Adapter;
export const stableRead: (
  readState: () => Promise<string | null | undefined> | string | null | undefined,
  readBoard: () => Promise<string | null | undefined> | string | null | undefined,
  options?: { tries?: number },
) => Promise<{ stateText: string; boardText: string; partial: boolean; tries: number }> = t3Raw.stableRead;
export const inferProvider: (provider?: unknown, model?: unknown) => Provider = t3Raw.inferProvider;
export const inferRole: (role?: unknown, name?: unknown) => Role = t3Raw.inferRole;
export const isValidLabel: (value: unknown) => boolean = t3Raw.isValidLabel;
export const sanitizeDiskId: (value: unknown, fallback?: string) => string = t3Raw.sanitizeDiskId;
export const sanitizeLabel: (value: unknown, fallback?: string | null) => string | null = t3Raw.sanitizeLabel;
export const sanitizeOptionalId: (value: unknown) => string | null = t3Raw.sanitizeOptionalId;
