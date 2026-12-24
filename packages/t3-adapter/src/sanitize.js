/**
 * Pure sanitization, identity derivation, and classification helpers for T3 Swarm snapshots.
 * Zero Node built-ins; safe for browser and Node ESM.
 */
import { isDiskId, isId, isLabel } from '@enxame/core';

const CONTROL_RE = /[\x00-\x1f\x7f-\x9f]/g;

export { isLabel as isValidLabel };

/** @type {readonly string[]} */
export const VALID_ROLES = Object.freeze([
  'coordination', 'code', 'review', 'test', 'design', 'build',
  'handoff', 'research', 'docs', 'security', 'bugfix', 'release',
]);

const ROLE_SET = new Set(VALID_ROLES);

/** @type {Record<string, string>} */
export const ACTIVITY_BY_ROLE = Object.freeze({
  coordination: 'planning',
  code: 'coding',
  review: 'reviewing',
  test: 'testing',
  design: 'working',
  build: 'working',
  handoff: 'working',
  research: 'researching',
  docs: 'working',
  security: 'reviewing',
  bugfix: 'coding',
  release: 'working',
});

/**
 * Compute a deterministic 32-bit FNV-1a hex digest (8 chars).
 * @param {string} input
 * @returns {string}
 */
export function fnv1aHex(input) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * Fold accents and lowercase a string for deterministic matching.
 * @param {unknown} value
 * @returns {string}
 */
export function foldAscii(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/**
 * Validate and sanitize a disk identifier (projectId / runId).
 * @param {unknown} raw
 * @param {string} fallback
 * @returns {string}
 */
export function sanitizeDiskId(raw, fallback = 't3-swarm') {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (isDiskId(s)) return s;
  const cleaned = foldAscii(s)
    .replace(/[^a-z0-9_-]+/gi, '-')
    .replace(/^[-_]+|[-_]+$/g, '')
    .slice(0, 64);
  if (isDiskId(cleaned)) return cleaned;
  return fallback;
}

/**
 * Sanitize untrusted text into a safe v1 contract Label or fallback.
 * @param {unknown} raw
 * @param {string | null} [fallback='T3 Swarm']
 * @returns {string | null}
 */
export function sanitizeLabel(raw, fallback = 'T3 Swarm') {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw
    .replace(CONTROL_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return fallback;
  const truncated = [...cleaned].slice(0, 80).join('').trim();
  return isLabel(truncated) ? truncated : fallback;
}

/**
 * Sanitize an arbitrary external ID into the v1 Id pattern if possible.
 * @param {unknown} raw
 * @returns {string | null}
 */
export function sanitizeOptionalId(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (isId(trimmed)) return trimmed;
  const slug = foldAscii(trimmed)
    .replace(/[^a-z0-9_.:-]+/gi, '-')
    .replace(/^[-_.:]+|[-_.:]+$/g, '')
    .slice(0, 64);
  return isId(slug) ? slug : null;
}

/**
 * Create a collision-safe, deterministic actorId registry for a run.
 * @returns {{ resolve: (rawName: string) => string }}
 */
export function createActorRegistry() {
  const byName = new Map();
  const usedIds = new Set();

  /**
   * Derive a stable valid Id from a member name, resolving collisions deterministically.
   * @param {string} rawName
   * @returns {string}
   */
  function resolve(rawName) {
    const key = String(rawName);
    if (byName.has(key)) return byName.get(key);

    if (key === 'coordinator') {
      byName.set(key, 'coordinator');
      usedIds.add('coordinator');
      return 'coordinator';
    }

    let base = foldAscii(key)
      .replace(/[^a-z0-9_.:-]+/gi, '-')
      .replace(/^[^a-z0-9]+|[-_.:]+$/gi, '')
      .replace(/-{2,}/g, '-');

    if (!base || !isId(`task:${base.slice(0, 52)}`)) {
      base = `actor-${fnv1aHex(key).slice(0, 6)}`;
    }
    // Reserve room for "task:" prefix (5 chars) and collision suffix (up to 6 chars).
    base = base.slice(0, 52);

    let candidate = base;
    if (usedIds.has(candidate)) {
      candidate = `${base.slice(0, 47)}-${fnv1aHex(key).slice(0, 4)}`;
      let counter = 2;
      while (usedIds.has(candidate)) {
        const suffix = `-${counter++}`;
        candidate = `${base.slice(0, 52 - suffix.length)}${suffix}`;
      }
    }

    byName.set(key, candidate);
    usedIds.add(candidate);
    return candidate;
  }

  return { resolve };
}

/**
 * Map a T3 Swarm provider/model string by prefix to a contract Provider enum.
 * @param {unknown} providerRaw
 * @param {unknown} [modelRaw]
 * @returns {'claude' | 'codex' | 'antigravity' | 'grok' | 'opencode' | 'cursor' | 'other' | 'unknown'}
 */
export function inferProvider(providerRaw, modelRaw) {
  const candidates = [providerRaw, modelRaw];
  for (const raw of candidates) {
    const s = foldAscii(raw).trim();
    if (!s) continue;
    if (/^(?:claude|anthropic|opus|sonnet|haiku)/.test(s)) return 'claude';
    if (/^(?:codex|gpt|openai|o1|o3|o4)/.test(s)) return 'codex';
    if (/^(?:agy|antigravity|gemini|google)/.test(s)) return 'antigravity';
    if (/^(?:grok|xai)/.test(s)) return 'grok';
    if (/^opencode/.test(s)) return 'opencode';
    if (/^cursor/.test(s)) return 'cursor';
    if (s === 'other') return 'other';
  }
  return 'unknown';
}

const ROLE_KEYWORDS = [
  ['coordination', /\b(?:coordinat\w*|coorden\w*|maestrin\w*|orchestr\w*|orquestr\w*|lead)\b/],
  ['security', /\b(?:secur\w*|segur\w*|auth\w*|permis\w*|guard\w*|vuln\w*|privac\w*)\b/],
  ['review', /\b(?:review\w*|revis\w*|audit\w*)\b/],
  ['test', /\b(?:test\w*|qa|spec\w*|e2e|cientist\w*|verif\w*)\b/],
  ['bugfix', /\b(?:bug\w*|fix\w*|hotfix\w*|correc\w*|corrig\w*|bombeir\w*|debug\w*|patch\w*)\b/],
  ['design', /\b(?:design\w*|ui|ux|css|artist\w*|visual|layout|craft|figma)\b/],
  ['build', /\b(?:build\w*|infra\w*|ci|cd|vite|webpack|cargo|gradle|bundle\w*|engenheir\w*|devops|docker)\b/],
  ['handoff', /\b(?:handoff\w*|passagem|carteir\w*|triag\w*|rout\w*|rotea\w*)\b/],
  ['research', /\b(?:research\w*|pesquis\w*|explor\w*|investigat\w*|discover\w*|bench\w*)\b/],
  ['docs', /\b(?:docs?|readme|arquivist\w*|manual|guide|guia|document\w*)\b/],
  ['release', /\b(?:releas\w*|deploy\w*|distribu\w*|publish\w*|publica\w*|astronaut\w*|ship\w*|install\w*)\b/],
  ['code', /\b(?:code\w*|codig\w*|dev\w*|impl\w*|feat\w*|backend|frontend|api|sdk)\b/],
];

/**
 * Infer a contract Role from role and name fields using pt/en keywords, defaulting to 'code'.
 * @param {unknown} roleRaw
 * @param {unknown} [nameRaw]
 * @returns {'coordination' | 'code' | 'review' | 'test' | 'design' | 'build' | 'handoff' | 'research' | 'docs' | 'security' | 'bugfix' | 'release'}
 */
export function inferRole(roleRaw, nameRaw = '') {
  const exact = foldAscii(roleRaw).trim();
  if (ROLE_SET.has(exact)) return /** @type {any} */ (exact);

  const normalizedRole = exact.replace(/[^a-z0-9]+/g, ' ');
  for (const [role, re] of ROLE_KEYWORDS) {
    if (re.test(normalizedRole)) return /** @type {any} */ (role);
  }

  const normalizedName = foldAscii(nameRaw).replace(/[^a-z0-9]+/g, ' ');
  for (const [role, re] of ROLE_KEYWORDS) {
    if (re.test(normalizedName)) return /** @type {any} */ (role);
  }

  return 'code';
}

/**
 * Parse a timestamp input (ISO string, Date, or epoch ms) into epoch milliseconds.
 * @param {unknown} value
 * @param {number} fallbackMs
 * @returns {number}
 */
export function parseUtcMs(value, fallbackMs) {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value);
  if (value instanceof Date && Number.isFinite(value.getTime())) return Math.trunc(value.getTime());
  if (typeof value === 'string' && value.trim()) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed) && parsed >= 0) return Math.trunc(parsed);
  }
  return fallbackMs;
}

/**
 * Format epoch milliseconds as strict contract Utc string (YYYY-MM-DDTHH:mm:ss.sssZ).
 * @param {number} ms
 * @returns {string}
 */
export function formatUtc(ms) {
  const clamped = Math.max(0, Math.min(253402300799999, Math.trunc(ms)));
  return new Date(clamped).toISOString();
}
