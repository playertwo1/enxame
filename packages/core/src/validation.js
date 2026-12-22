const idPattern = '[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}';
const diskPattern = '[A-Za-z0-9][A-Za-z0-9_-]{0,63}';
const reserved = '^(?:[Cc][Oo][Nn]|[Pp][Rr][Nn]|[Aa][Uu][Xx]|[Nn][Uu][Ll]|[Cc][Oo][Mm][1-9]|[Ll][Pp][Tt][1-9])$';
// Com fronteira e comprimento mínimo: task-1 e desk-ui são nomes legítimos.
const secret = '(?:(?<![A-Za-z0-9])[sS][kK]-[A-Za-z0-9_-]{12,}|[gG][hH][pPoO]_|[gG][iI][tT][hH][uU][bB]_[pP][aA][tT]_|AKIA|AIza|[xX][oO][xX][a-zA-Z]-|[bB][eE][aA][rR][eE][rR][ \\t]+|-----BEGIN |eyJ[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+|[sS][eE][nN][hH][aA]\\s*=|[tT][oO][kK][eE][nN]\\s*=)';
const absolute = '(?:[A-Za-z]:[\\\\/]|\\\\|(?:^|[\\s"\'=\`([{])/)';
const control = '[\\x00-\\x1f\\x7f-\\x9f]';
const safeText = '(?:' + secret + '|' + absolute + '|' + control + ')';

export const LIMITS = Object.freeze({ lineBytes: 16 * 1024 });
export const PROHIBITED_FIELDS = Object.freeze([
  'prompt', 'prompts', 'conversation', 'conversations', 'messages', 'env', 'environment',
  'shell', 'command', 'commandLine', 'credentials', 'password', 'token', 'secret', 'absolutePath',
]);

// The same structural rules generate the published schema and drive the browser validator.
const str = (pattern) => ({ type: 'string', pattern: '^(?:' + pattern + ')$(?![\\s\\S])' });
const choice = (...values) => ({ enum: values });
const int = (minimum) => ({
  type: 'integer', minimum: minimum ?? Number.MIN_SAFE_INTEGER, maximum: Number.MAX_SAFE_INTEGER,
});
const obj = (properties, optional = []) => ({
  type: 'object', additionalProperties: false, properties,
  required: Object.keys(properties).filter(key => !optional.includes(key)),
});
const array = items => ({ type: 'array', items });
const id = { ...str(idPattern), not: { pattern: secret } };
export const diskId = { ...str(diskPattern), not: { pattern: reserved + '|' + secret } };
const label = { type: 'string', minLength: 1, maxLength: 80, not: { pattern: safeText } };
const relPath = {
  ...str('[^/:]+(?:/[^/:]+)*'), maxLength: 200,
  not: { pattern: '(?:' + safeText + '|(?:^|/)(?:\\.{1,2}|[^/]*[. ])(?:/|$)|[<>|?*])' },
};
const utc = str('[0-9]{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12][0-9]|3[01])|(?:0[469]|11)-(?:0[1-9]|[12][0-9]|30)|02-(?:0[1-9]|1[0-9]|2[0-8]))T(?:[01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]\\.[0-9]{3}Z|(?:[0-9]{2}(?:0[48]|[2468][048]|[13579][26])|(?:00|0[48]|[2468][048]|[13579][26])00)-02-29T(?:[01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]\\.[0-9]{3}Z');
const revision = str('[0-9a-f]{7,64}');
const role = choice('coordination', 'code', 'review', 'test', 'design', 'build', 'handoff',
  'research', 'docs', 'security', 'bugfix', 'release');
const activity = choice('starting', 'planning', 'working', 'researching', 'coding', 'reviewing', 'testing', 'resting');
const verdict = choice('PASS', 'FAIL', 'NOT_RUN');
const taskPlan = { title: label, role, deps: array(id), required: { type: 'boolean' }, phaseId: id, checkpoint: { type: 'boolean' } };
const optionalPlan = ['phaseId', 'checkpoint'];
const base = {
  v: { const: 1 }, projectId: diskId, runId: diskId, seq: int(1), at: utc,
  source: choice('enxame', 't3-swarm', 'antigravity', 'codex', 'claude-code', 'other', 'demo'), actorId: id,
};
const onTask = { taskId: id, attempt: int(1) };
const evidence = { evidenceId: id };
const shapes = new Map();
function event(type, fields, optional) {
  shapes.set(type, obj({ ...base, type: { const: type }, ...fields }, optional));
}
function task(type, status, fields = {}, optional = []) {
  event(type, { ...onTask, status: { const: status }, ...fields }, ['status', ...optional]);
}
event('run.started', { data: obj({ projectName: label, title: label, coordinatorId: id, heartbeatSec: int(1), origin: id }, ['heartbeatSec', 'origin']) });
event('run.finished', { data: obj({ outcome: choice('completed', 'failed', 'cancelled') }) });
event('decision.recorded', { data: obj({
  mode: choice('solo', 'delegated'),
  reason: choice('simple', 'coupled', 'high_risk', 'no_subagent', 'user_request',
    'independent_parts', 'saves_context', 'parallel', 'independent_review'),
}) });
event('plan.set', { data: obj({
  open: { type: 'boolean' }, tasks: array(obj({ taskId: id, ...taskPlan }, optionalPlan)),
  phases: array(obj({ phaseId: id, title: label, parentId: id }, ['parentId'])),
}, ['phases']) });
event('actor.joined', { data: obj({
  name: label, role, provider: choice('claude', 'codex', 'antigravity', 'grok', 'opencode', 'cursor', 'other', 'unknown'),
  modelRequested: label, modelConfirmed: label, threadId: id,
}, ['modelRequested', 'modelConfirmed', 'threadId']) });
event('actor.presence', { data: obj({ presence: choice('active', 'idle', 'offline', 'unknown'), activity }, ['activity']) });
event('task.planned', { taskId: id, status: { const: 'planned' }, data: obj(taskPlan, optionalPlan) }, ['status']);
task('task.started', 'working', { data: obj({ activity }, ['activity']) }, ['data']);
task('task.blocked', 'blocked', { data: obj({
  reason: choice('dependency', 'human', 'permission', 'quota', 'environment', 'unknown'), waitingOn: id,
}, ['waitingOn']) });
task('task.reported', 'reported', evidence, ['evidenceId']);
task('task.failed', 'failed', evidence, ['evidenceId']);
task('task.cancelled', 'cancelled');
task('task.retried', 'planned');
task('task.verified', 'verified', { ...evidence, data: obj({ revision }) });
event('evidence.recorded', { ...onTask, ...evidence, data: obj({
  kind: choice('test', 'build', 'diff', 'artifact', 'manual'), result: verdict, label, revision,
  artifact: relPath, artifactSha256: str('[0-9a-f]{64}'), exitCode: int(),
}, ['revision', 'artifact', 'artifactSha256', 'exitCode']) });
event('evidence.invalidated', { ...onTask, ...evidence, data: obj({
  reason: choice('revision_changed', 'artifact_changed', 'artifact_missing', 'check_failed', 'superseded'), revision,
}, ['revision']) });
event('review.completed', { ...onTask, data: obj({ verdict, independent: { type: 'boolean' }, revision }, ['revision']) });

const baseRefs = Object.fromEntries(Object.keys(base).map(key => [key, { $ref: '#/$defs/' + key }]));
export const eventSchema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  title: 'Enxame event v1',
  $defs: base,
  oneOf: [...shapes.values()].map(shape => ({ ...shape, properties: { ...shape.properties, ...baseRefs } })),
};

const patterns = new Map();
function matches(pattern, value) {
  if (!patterns.has(pattern)) patterns.set(pattern, new RegExp(pattern, 'u'));
  return patterns.get(pattern).test(value);
}

export function isDiskId(value) {
  return typeof value === 'string' && matches(diskId.pattern, value) && !matches(diskId.not.pattern, value);
}

/** Return the first invalid path. Unknown property names are deliberately omitted. */
function invalid(rule, value, path) {
  if (Object.hasOwn(rule, 'const') && value !== rule.const) return path;
  if (rule.enum && !rule.enum.includes(value)) return path;
  switch (rule.type) {
    case 'object': {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return path;
      const prototype = Object.getPrototypeOf(value);
      if (prototype !== Object.prototype && prototype !== null) return path;
      for (const key of rule.required) {
        if (!Object.hasOwn(value, key)) return path + '.' + key;
      }
      for (const key of Object.keys(value)) {
        if (!Object.hasOwn(rule.properties, key)) return path;
        const problem = invalid(rule.properties[key], value[key], path + '.' + key);
        if (problem) return problem;
      }
      break;
    }
    case 'array':
      if (!Array.isArray(value)) return path;
      for (let i = 0; i < value.length; i++) {
        const problem = invalid(rule.items, value[i], path + '[' + i + ']');
        if (problem) return problem;
      }
      break;
    case 'integer':
      if (!Number.isSafeInteger(value) || value < rule.minimum || value > rule.maximum) return path;
      break;
    case 'boolean':
      if (typeof value !== 'boolean') return path;
      break;
    case 'string': {
      if (typeof value !== 'string' || !value.isWellFormed()) return path;
      if (rule.pattern && !matches(rule.pattern, value)) return path;
      if (rule.not && matches(rule.not.pattern, value)) return path;
      if (rule.maxLength) {
        const length = [...value].length;
        if (length < (rule.minLength ?? 0) || length > rule.maxLength) return path;
      }
      break;
    }
  }
  return null;
}

/** Mesmas regras do evento, para quem precisa higienizar antes de montar um. */
export const isId = value => invalid(id, value, '$') === null;
export const isLabel = value => invalid(label, value, '$') === null;

/** @param {unknown} value */
export function validateEvent(value) {
  if (typeof value?.v === 'number' && value.v !== 1) {
    return { ok: false, code: 'unsupported_version', path: '$.v' };
  }
  const shape = shapes.get(value?.type);
  const path = shape ? invalid(shape, value, '$') : '$.type';
  return path ? { ok: false, code: 'invalid', path } : { ok: true, event: value };
}
