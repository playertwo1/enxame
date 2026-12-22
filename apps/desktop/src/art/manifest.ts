import type { Role } from '../../../../contracts/event-v1';

export type BeeCharacter =
  | 'Maestrina'
  | 'Dev'
  | 'Revisora'
  | 'Cientista'
  | 'Artista'
  | 'Engenheira'
  | 'Carteira'
  | 'Exploradora'
  | 'Arquivista'
  | 'Guarda'
  | 'Bombeira'
  | 'Astronauta';

export const ROLE_TO_CHARACTER: Readonly<Record<Role, BeeCharacter>> = Object.freeze({
  coordination: 'Maestrina',
  code: 'Dev',
  review: 'Revisora',
  test: 'Cientista',
  design: 'Artista',
  build: 'Engenheira',
  handoff: 'Carteira',
  research: 'Exploradora',
  docs: 'Arquivista',
  security: 'Guarda',
  bugfix: 'Bombeira',
  release: 'Astronauta',
});

export const ROLE_LABEL_PT: Readonly<Record<Role, string>> = Object.freeze({
  coordination: 'Coordenação',
  code: 'Código',
  review: 'Revisão',
  test: 'Testes',
  design: 'Design',
  build: 'Build',
  handoff: 'Passagem',
  research: 'Pesquisa',
  docs: 'Documentação',
  security: 'Segurança',
  bugfix: 'Correção',
  release: 'Distribuição',
});

export interface SpriteCycleSpec {
  frames: number[];
  /** Per-frame durations in milliseconds. */
  durationsMs: number[];
  totalMs: number;
}

export interface BeeEntry {
  arquivo: string;
  quadro: number;
  frameCount: number;
  work: SpriteCycleSpec;
  rest: SpriteCycleSpec;
  /** Foot anchor inside the quadro x quadro frame. */
  base: { x: number; y: number };
}

export interface BeeManifest {
  frameWidth: number;
  frameHeight: number;
  frameCount: number;
  work: SpriteCycleSpec;
  rest: SpriteCycleSpec;
  entries: Partial<Record<BeeCharacter, BeeEntry>>;
}

export interface StationEntry {
  arquivo?: string;
  width: number;
  height: number;
  pes: { x: number; y: number };
}

export interface StationManifest {
  defaultWidth: number;
  defaultHeight: number;
  entries: Partial<Record<Role, StationEntry>>;
}

export interface ArtManifests {
  loaded: boolean;
  bees: BeeManifest;
  stations: StationManifest;
}

function buildCycle(frames: number[], durationsMs: number[]): SpriteCycleSpec {
  const safeDurations = frames.map((_, i) => {
    const d = durationsMs[i];
    return typeof d === 'number' && Number.isFinite(d) && d > 0 ? d : 150;
  });
  const totalMs = safeDurations.reduce((acc, v) => acc + v, 0) || 1200;
  return { frames, durationsMs: safeDurations, totalMs };
}

const DEFAULT_WORK_CYCLE = buildCycle(
  [0, 1, 2, 3, 4, 5, 4, 3, 2, 1],
  [240, 130, 130, 160, 130, 220, 130, 160, 130, 130],
);

const DEFAULT_REST_CYCLE = buildCycle(
  [6, 7, 8, 7],
  [750, 380, 850, 380],
);

export const DEFAULT_BEE_BASE = Object.freeze({ x: 192, y: 358 });

export const DEFAULT_STATION: StationEntry = Object.freeze({
  width: 640,
  height: 480,
  pes: { x: 320, y: 310 },
});

const DEFAULT_MANIFESTS: ArtManifests = {
  loaded: false,
  bees: {
    frameWidth: 384,
    frameHeight: 384,
    frameCount: 9,
    work: DEFAULT_WORK_CYCLE,
    rest: DEFAULT_REST_CYCLE,
    entries: {},
  },
  stations: {
    defaultWidth: 640,
    defaultHeight: 480,
    entries: {},
  },
};

function parseBeeEntry(name: BeeCharacter, raw: unknown): BeeEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const arquivo = typeof obj.arquivo === 'string' ? obj.arquivo : `${name}.webp`;
  const quadro = typeof obj.quadro === 'number' && obj.quadro > 0 ? obj.quadro : 384;

  const workFrames = Array.isArray(obj.trabalho)
    ? obj.trabalho.filter((n): n is number => typeof n === 'number')
    : DEFAULT_WORK_CYCLE.frames;
  const workTimes = Array.isArray(obj.tempos)
    ? obj.tempos.filter((n): n is number => typeof n === 'number')
    : DEFAULT_WORK_CYCLE.durationsMs;

  const restFrames = Array.isArray(obj.repouso)
    ? obj.repouso.filter((n): n is number => typeof n === 'number')
    : DEFAULT_REST_CYCLE.frames;
  const restTimes = Array.isArray(obj.temposRepouso)
    ? obj.temposRepouso.filter((n): n is number => typeof n === 'number')
    : DEFAULT_REST_CYCLE.durationsMs;

  const maxFrame = Math.max(8, ...workFrames, ...restFrames);
  const frameCount = maxFrame + 1;

  const baseRaw = obj.base as Record<string, unknown> | undefined;
  const base =
    baseRaw && typeof baseRaw.x === 'number' && typeof baseRaw.y === 'number'
      ? { x: baseRaw.x, y: baseRaw.y }
      : { ...DEFAULT_BEE_BASE };

  return {
    arquivo,
    quadro,
    frameCount,
    work: buildCycle(workFrames, workTimes),
    rest: buildCycle(restFrames, restTimes),
    base,
  };
}

function parseBeeManifest(raw: unknown): BeeManifest {
  if (!raw || typeof raw !== 'object') return DEFAULT_MANIFESTS.bees;
  const obj = raw as Record<string, unknown>;
  const entries: Partial<Record<BeeCharacter, BeeEntry>> = {};
  let firstEntry: BeeEntry | null = null;

  for (const ch of Object.values(ROLE_TO_CHARACTER)) {
    const parsed = parseBeeEntry(ch, obj[ch]);
    if (parsed) {
      entries[ch] = parsed;
      if (!firstEntry) firstEntry = parsed;
    }
  }

  return {
    frameWidth: firstEntry?.quadro ?? 384,
    frameHeight: firstEntry?.quadro ?? 384,
    frameCount: firstEntry?.frameCount ?? 9,
    work: firstEntry?.work ?? DEFAULT_WORK_CYCLE,
    rest: firstEntry?.rest ?? DEFAULT_REST_CYCLE,
    entries,
  };
}

function parseStationEntry(raw: unknown, dw: number, dh: number): StationEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const arquivo = typeof obj.arquivo === 'string' ? obj.arquivo : undefined;
  const width = typeof obj.largura === 'number' ? obj.largura : (typeof obj.width === 'number' ? obj.width : dw);
  const height = typeof obj.altura === 'number' ? obj.altura : (typeof obj.height === 'number' ? obj.height : dh);
  const pesRaw = obj.pes ?? obj.feet ?? obj.ancora ?? obj.base;
  if (pesRaw && typeof pesRaw === 'object') {
    const p = pesRaw as Record<string, unknown>;
    if (typeof p.x === 'number' && typeof p.y === 'number') {
      return { arquivo, width, height, pes: { x: p.x, y: p.y } };
    }
  }
  return { arquivo, width, height, pes: { ...DEFAULT_STATION.pes } };
}

function parseStationManifest(raw: unknown): StationManifest {
  if (!raw || typeof raw !== 'object') return DEFAULT_MANIFESTS.stations;
  const obj = raw as Record<string, unknown>;
  const dw = typeof obj.largura === 'number' ? obj.largura : (typeof obj.width === 'number' ? obj.width : 640);
  const dh = typeof obj.altura === 'number' ? obj.altura : (typeof obj.height === 'number' ? obj.height : 480);
  const entries: Partial<Record<Role, StationEntry>> = {};

  const mapSource = (obj.estacoes ?? obj.stations ?? obj.papeis ?? obj) as Record<string, unknown>;
  for (const role of Object.keys(ROLE_TO_CHARACTER) as Role[]) {
    const parsed = parseStationEntry(mapSource[role], dw, dh);
    if (parsed) entries[role] = parsed;
  }

  return { defaultWidth: dw, defaultHeight: dh, entries };
}

let cachedManifests: ArtManifests = DEFAULT_MANIFESTS;
let loadPromise: Promise<ArtManifests> | null = null;
const listeners = new Set<() => void>();

async function safeFetchJson(url: string): Promise<unknown | null> {
  try {
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) return null;
    const txt = await res.text();
    if (!txt.trim() || txt.trim().startsWith('<')) return null;
    return JSON.parse(txt);
  } catch {
    return null;
  }
}

export function loadArtManifests(): Promise<ArtManifests> {
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    const [beeRaw, stationRaw] = await Promise.all([
      safeFetchJson('/arte/abelhas/manifesto.json'),
      safeFetchJson('/arte/estacoes/manifesto.json'),
    ]);
    cachedManifests = {
      loaded: true,
      bees: parseBeeManifest(beeRaw),
      stations: parseStationManifest(stationRaw),
    };
    injectSpriteKeyframes(cachedManifests.bees);
    for (const cb of listeners) cb();
    return cachedManifests;
  })();
  return loadPromise;
}

export function getArtManifests(): ArtManifests {
  return cachedManifests;
}

export function subscribeArtManifests(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Generate CSS keyframes with steps(1, end) honoring exact manifest frame durations. */
function buildKeyframesCss(name: string, cycle: SpriteCycleSpec, frameCount: number): string {
  const denom = Math.max(1, frameCount - 1);
  let elapsed = 0;
  const stops: string[] = [];
  for (let i = 0; i < cycle.frames.length; i++) {
    const pct = (elapsed / cycle.totalMs) * 100;
    const frame = Math.max(0, Math.min(frameCount - 1, cycle.frames[i] ?? 0));
    const posX = (frame / denom) * 100;
    stops.push(`${pct.toFixed(3)}% { background-position: ${posX.toFixed(4)}% 0; }`);
    elapsed += cycle.durationsMs[i] ?? 150;
  }
  const lastFrame = Math.max(0, Math.min(frameCount - 1, cycle.frames[cycle.frames.length - 1] ?? 0));
  stops.push(`100% { background-position: ${((lastFrame / denom) * 100).toFixed(4)}% 0; }`);
  return `@keyframes ${name} {\n  ${stops.join('\n  ')}\n}`;
}

export function injectSpriteKeyframes(manifest: BeeManifest): void {
  if (typeof document === 'undefined') return;
  const id = 'enxame-sprite-keyframes';
  let styleEl = document.getElementById(id) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = id;
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = [
    buildKeyframesCss('enxame-bee-work', manifest.work, manifest.frameCount),
    buildKeyframesCss('enxame-bee-rest', manifest.rest, manifest.frameCount),
  ].join('\n');
}

export function beeMeta(role: Role): BeeEntry {
  const ch = ROLE_TO_CHARACTER[role] ?? 'Dev';
  const entry = cachedManifests.bees.entries[ch];
  if (entry) return entry;
  return {
    arquivo: `${ch}.webp`,
    quadro: cachedManifests.bees.frameWidth,
    frameCount: cachedManifests.bees.frameCount,
    work: cachedManifests.bees.work,
    rest: cachedManifests.bees.rest,
    base: { ...DEFAULT_BEE_BASE },
  };
}

export function beeAtlasUrl(role: Role): string {
  const entry = beeMeta(role);
  return `/arte/abelhas/${entry.arquivo}`;
}

export function beePortraitUrl(role: Role): string {
  const character = ROLE_TO_CHARACTER[role] ?? 'Dev';
  return `/arte/abelhas/rosto/${character}.webp`;
}

export function stationMeta(role: Role): StationEntry {
  const m = cachedManifests.stations;
  return m.entries[role] ?? {
    arquivo: `${role}.webp`,
    width: m.defaultWidth,
    height: m.defaultHeight,
    pes: { ...DEFAULT_STATION.pes },
  };
}

export function stationImageUrl(role: Role): string {
  const meta = stationMeta(role);
  return `/arte/estacoes/${meta.arquivo ?? `${role}.webp`}`;
}

export function beehiveImageUrl(): string {
  return '/arte/colmeia.webp';
}

/** Deterministic phase offset (ms) per actorId so sibling bees animate asynchronously. */
export function actorPhaseOffsetMs(actorId: string, totalMs: number): number {
  let hash = 2166136261;
  for (let i = 0; i < actorId.length; i++) {
    hash ^= actorId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const safeTotal = Math.max(100, totalMs);
  return Math.abs(hash) % safeTotal;
}

// Inject defaults immediately so first paint has valid keyframes even before fetch completes.
injectSpriteKeyframes(DEFAULT_MANIFESTS.bees);
