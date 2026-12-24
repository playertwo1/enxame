import type {
  BlockReason,
  InvalidReason,
  Provider,
  TaskStatus,
} from '../../../../contracts/event-v1';
import type { ReviewStatusKind } from '../lib/enxame';

export function formatAbsoluteTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

export function formatAbsoluteDateTime(iso: string | number | null | undefined): string {
  if (iso === null || iso === undefined) return '—';
  const d = typeof iso === 'number' ? new Date(iso) : new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  const dd = String(d.getDate()).padStart(2, '0');
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${dd}/${mo} ${hh}:${mm}:${ss}`;
}

export function formatRelativeTime(isoOrMs: string | number | null | undefined, nowMs = Date.now()): string {
  if (isoOrMs === null || isoOrMs === undefined) return '—';
  const targetMs = typeof isoOrMs === 'number' ? isoOrMs : Date.parse(isoOrMs);
  if (!Number.isFinite(targetMs)) return '—';
  const diffSec = Math.max(0, Math.floor((nowMs - targetMs) / 1000));
  if (diffSec < 5) return 'agora';
  if (diffSec < 60) return `há ${diffSec} s`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `há ${diffMin} min`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `há ${diffHr} h`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay === 1) return 'ontem';
  return `há ${diffDay} dias`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

export const BLOCK_REASON_LABEL: Record<BlockReason, string> = {
  dependency: 'Aguardando dependência',
  human: 'Aguardando decisão humana',
  permission: 'Aguardando permissão no host',
  quota: 'Cota esgotada (sem troca automática)',
  environment: 'Ambiente indisponível',
  unknown: 'Bloqueio sem motivo declarado',
};

export const INVALID_REASON_LABEL: Record<InvalidReason, string> = {
  revision_changed: 'Revisão do repositório alterada',
  artifact_changed: 'Artefato aprovado foi modificado',
  artifact_missing: 'Artefato aprovado não foi encontrado',
  check_failed: 'Nova checagem falhou',
  superseded: 'Substituída por prova mais recente',
};

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  planned: 'Planejada',
  working: 'Em execução',
  blocked: 'Bloqueada',
  reported: 'Entrega declarada',
  verified: 'Verificada',
  failed: 'Falhou',
  cancelled: 'Cancelada',
};

export const PROVIDER_LABEL: Record<Provider, string> = {
  claude: 'Claude',
  codex: 'Codex',
  antigravity: 'Antigravity',
  grok: 'Grok',
  opencode: 'OpenCode',
  cursor: 'Cursor',
  other: 'Outro',
  unknown: 'Desconhecido',
};

export const REVIEW_STATUS_LABEL: Record<ReviewStatusKind, string> = {
  absent: 'Revisão ausente',
  approved: 'Revisão aprovada',
  rejected: 'Revisão reprovada',
  not_run: 'Revisão não executada',
};

export const ISSUE_CODE_LABEL: Record<string, string> = {
  gap: 'Lacuna na sequência de eventos',
  conflict: 'Conflito de sequência ou identidade',
  invalid: 'Registro inválido no diário',
  unsupported_version: 'Versão de contrato não suportada',
  too_large: 'Registro excede o limite de tamanho',
};
