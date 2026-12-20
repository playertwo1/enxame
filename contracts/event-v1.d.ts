/** Contrato v1. Propriedades extras são recusadas em todos os níveis. */
export type Id = string;      // ^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$ (projectId/runId: sem . e :)
export type Label = string;   // 1..80, ver contracts/README.md
export type Utc = string;     // 2026-12-20T17:00:00.000Z (sempre Z, milissegundos)
export type Revision = string;// ^[0-9a-f]{7,64}$
export type Sha256 = string;  // ^[0-9a-f]{64}$

export type Source = 'enxame' | 't3-swarm' | 'antigravity' | 'codex' | 'claude-code' | 'other' | 'demo';
export type Role = 'coordination' | 'code' | 'review' | 'test' | 'design' | 'build' | 'handoff'
  | 'research' | 'docs' | 'security' | 'bugfix' | 'release';
export type Provider = 'claude' | 'codex' | 'antigravity' | 'grok' | 'opencode' | 'cursor' | 'other' | 'unknown';
export type TaskStatus = 'planned' | 'working' | 'blocked' | 'reported' | 'verified' | 'failed' | 'cancelled';
export type Presence = 'active' | 'idle' | 'offline' | 'unknown';
export type Activity = 'starting' | 'planning' | 'working' | 'researching' | 'coding' | 'reviewing' | 'testing' | 'resting';
export type BlockReason = 'dependency' | 'human' | 'permission' | 'quota' | 'environment' | 'unknown';
export type DecisionReason = 'simple' | 'coupled' | 'high_risk' | 'no_subagent' | 'user_request'
  | 'independent_parts' | 'saves_context' | 'parallel' | 'independent_review';
export type Verdict = 'PASS' | 'FAIL' | 'NOT_RUN';
export type EvidenceKind = 'test' | 'build' | 'diff' | 'artifact' | 'manual';
export type InvalidReason = 'revision_changed' | 'artifact_changed' | 'artifact_missing' | 'check_failed' | 'superseded';

export interface PlanTask { taskId: Id; title: Label; role: Role; deps: Id[]; required: boolean; phaseId?: Id; checkpoint?: boolean }
export interface PlanPhase { phaseId: Id; title: Label; parentId?: Id }

interface Base { v: 1; projectId: Id; runId: Id; seq: number; at: Utc; source: Source; actorId: Id }
interface OnTask { taskId: Id; attempt: number } // attempt >= 1

export type EnxameEvent = Base & (
  | { type: 'run.started'; data: { projectName: Label; title: Label; coordinatorId: Id; heartbeatSec?: number; origin?: Id } }
  | { type: 'run.finished'; data: { outcome: 'completed' | 'failed' | 'cancelled' } }
  | { type: 'decision.recorded'; data: { mode: 'solo' | 'delegated'; reason: DecisionReason } }
  | { type: 'plan.set'; data: { open: boolean; tasks: PlanTask[]; phases?: PlanPhase[] } }
  | { type: 'actor.joined'; data: { name: Label; role: Role; provider: Provider; modelRequested?: Label; modelConfirmed?: Label; threadId?: Id } }
  | { type: 'actor.presence'; data: { presence: Presence; activity?: Activity } }          // sobre o próprio actorId
  | ({ type: 'task.planned'; taskId: Id; status?: 'planned'; data: Omit<PlanTask, 'taskId'> })  // só coordenador; acrescenta uma tarefa
  | ({ type: 'task.started'; status?: 'working'; data?: { activity?: Activity } } & OnTask)  // também retoma de blocked; atribui actorId
  | ({ type: 'task.blocked'; status?: 'blocked'; data: { reason: BlockReason; waitingOn?: Id } } & OnTask)
  | ({ type: 'task.reported'; status?: 'reported'; evidenceId?: Id } & OnTask)
  | ({ type: 'task.failed'; status?: 'failed'; evidenceId?: Id } & OnTask)
  | ({ type: 'task.cancelled'; status?: 'cancelled' } & OnTask)
  | ({ type: 'task.retried'; status?: 'planned' } & OnTask)                                 // attempt = nova tentativa (anterior + 1)
  | ({ type: 'task.verified'; status?: 'verified'; evidenceId: Id; data: { revision: Revision } } & OnTask)
  | ({ type: 'evidence.recorded'; evidenceId: Id; data: { kind: EvidenceKind; result: Verdict; label: Label; revision?: Revision; artifact?: RelPath; artifactSha256?: Sha256; exitCode?: number } } & OnTask)
  | ({ type: 'evidence.invalidated'; evidenceId: Id; data: { reason: InvalidReason; revision?: Revision } } & OnTask)
  | ({ type: 'review.completed'; data: { verdict: Verdict; independent: boolean; revision?: Revision } } & OnTask)
);
export type RelPath = string; // relativo, com /, sem .. nem raiz, até 200

/* ---------- Projeção: saída de packages/core ---------- */
export interface EvidenceView { evidenceId: Id; kind: EvidenceKind; result: Verdict; label: Label; revision?: Revision; artifact?: RelPath; artifactSha256?: Sha256; exitCode?: number; actorId: Id; seq: number; at: Utc; invalidated: null | { reason: InvalidReason; seq: number; at: Utc; revision?: Revision } }
export interface ReviewView { verdict: Verdict; independent: boolean; revision?: Revision; actorId: Id; seq: number; at: Utc }
export interface AttemptView { attempt: number; status: TaskStatus; actorId: Id | null; block: null | { reason: BlockReason; waitingOn?: Id; since: Utc }; startedAt: Utc | null; updatedAt: Utc; evidence: EvidenceView[]; reviews: ReviewView[]; verifiedBy: Id | null /* evidenceId */ }
export interface TaskView extends PlanTask { status: TaskStatus; attempt: number; attempts: AttemptView[]; actorId: Id | null; updatedAt: Utc; updatedSeq: number; removed: boolean /* saiu do plano, histórico preservado */ }
export interface ActorView { actorId: Id; name: Label; role: Role; provider: Provider; modelRequested: Label | null; modelConfirmed: Label | null; threadId: Id | null; presence: Presence; activity: Activity | null; lastEventAt: Utc; lastPresenceAt: Utc | null; currentTaskId: Id | null; order: number /* ordem de entrada, estável */ }
export interface RunView {
  projectId: Id; runId: Id; source: Source; projectName: Label; title: Label; coordinatorId: Id;
  startedAt: Utc; updatedAt: Utc; heartbeatSec: number | null; outcome: null | 'completed' | 'failed' | 'cancelled';
  decision: null | { mode: 'solo' | 'delegated'; reason: DecisionReason; seq: number };
  actors: ActorView[]; tasks: TaskView[]; phases: PlanPhase[]; planOpen: boolean;
  planChanges: { seq: number; at: Utc; before: number; after: number }[];
  progress: { verified: number; required: number; percent: number | null; byStatus: Record<TaskStatus, number> };
  rejections: { seq: number; code: string }[];
}
export interface ReadState {
  run: RunView | null; cursor: number /* último seq aplicado */; events: EnxameEvent[] /* aplicados, em ordem */;
  pendingSeqs: number[]; duplicates: number;
  issue: null | { code: 'gap' | 'conflict' | 'invalid' | 'unsupported_version' | 'too_large'; seq: number | null; line: number | null; foundVersion?: number };
}
/* packages/core/src/index.js exporta:
   validateEvent(value): { ok: true; event } | { ok: false; code; path }
   createReader(): Reader;  reader.push(events|unknown[]) ; reader.state: ReadState ; reader.at(seq): RunView | null (replay até seq)
   createLineDecoder(): { push(Uint8Array): unknown-json-lines ; tail: number de bytes incompletos }  (tolera corte em UTF-8)
   canonical(value): string ; LIMITS ; PROHIBITED_FIELDS */

/* ---------- IPC Tauri (apps/desktop) ---------- */
export interface SourceRoot { sourceId: string; label: string /* só o nome da pasta */; kind: 'enxame' | 't3-swarm' | 'empty' | 'unknown' }
export interface RunRef { runKey: string /* opaco, do backend */; kind: 'enxame' | 't3-swarm'; projectId: string; runId: string; sizeBytes: number; modifiedMs: number }
export interface Batch { base64: string; offset: number; nextOffset: number; size: number; modifiedMs: number; fingerprint: string /* muda se o arquivo foi truncado/trocado */ }
export interface Backend {
  pickSource(): Promise<SourceRoot | null>;
  listSources(): Promise<SourceRoot[]>;
  revokeSource(sourceId: string): Promise<void>;                 // encerra observadores
  listRuns(sourceId: string): Promise<RunRef[]>;
  readBatch(a: { sourceId: string; runKey: string; file: 'events' | 'state' | 'board'; offset: number; maxBytes: number }): Promise<Batch>;
  watch(a: { sourceId: string; runKey: string; generation: number }): Promise<void>;   // cancela o observador anterior
  unwatch(): Promise<void>;
  onChange(cb: (e: { generation: number }) => void): Promise<() => void>;
  getPrefs(): Promise<Prefs>; setPrefs(p: Prefs): Promise<void>;
  saveExport(a: { suggestedName: string; format: 'html' | 'json'; contents: string }): Promise<'saved' | 'cancelled'>; // gravação atômica
  notify(a: { kind: 'human' | 'quota' | 'blocked' | 'signal' }): Promise<void>;        // texto fixo, sem projeto nem caminho
}
export interface Prefs { motion: 'system' | 'reduce' | 'full'; notifications: boolean; notifyKinds: ('human' | 'quota' | 'blocked' | 'signal')[]; compact: 'auto' | 'always'; lastRun: null | { sourceId: string; runKey: string }; readAlerts: string[] }
