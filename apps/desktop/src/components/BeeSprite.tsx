import { useEffect, useState, useSyncExternalStore } from 'react';
import type { Role } from '../../../../contracts/event-v1';
import type { VisualSprite } from '../lib/enxame';
import {
  ROLE_LABEL_PT,
  ROLE_TO_CHARACTER,
  actorPhaseOffsetMs,
  beeAtlasUrl,
  beeMeta,
  beePortraitUrl,
  getArtManifests,
  stationImageUrl,
  stationMeta,
  subscribeArtManifests,
} from '../art/manifest';

// Cache image availability across renders so we never flicker or draw fallback bees.
const imageProbeCache = new Map<string, 'ok' | 'missing'>();

function useAssetAvailable(url: string): boolean {
  const [status, setStatus] = useState<'pending' | 'ok' | 'missing'>(() => {
    return imageProbeCache.get(url) ?? 'pending';
  });

  useEffect(() => {
    const cached = imageProbeCache.get(url);
    if (cached) {
      setStatus(cached);
      return;
    }
    let alive = true;
    const img = new Image();
    img.onload = () => {
      if (img.naturalWidth > 0) {
        imageProbeCache.set(url, 'ok');
        if (alive) setStatus('ok');
      } else {
        imageProbeCache.set(url, 'missing');
        if (alive) setStatus('missing');
      }
    };
    img.onerror = () => {
      imageProbeCache.set(url, 'missing');
      if (alive) setStatus('missing');
    };
    img.src = url;
    return () => {
      alive = false;
    };
  }, [url]);

  return status === 'ok';
}

export function useArtManifests() {
  return useSyncExternalStore(subscribeArtManifests, getArtManifests, getArtManifests);
}

interface BeeSpriteProps {
  actorId: string;
  role: Role;
  sprite: VisualSprite;
  reducedMotion: boolean;
  documentHidden: boolean;
  sizePx?: number;
}

/**
 * Renders the 9x384 horizontal WebP bee atlas using CSS steps(1, end) keyframes.
 * Never renders a substitute bee, emoji, or icon if the asset file is missing.
 */
export function BeeSprite({
  actorId,
  role,
  sprite,
  reducedMotion,
  documentHidden,
  sizePx = 112,
}: BeeSpriteProps) {
  const manifests = useArtManifests();
  const url = beeAtlasUrl(role);
  const available = useAssetAvailable(url);

  if (!available) return null;

  const { work, rest, frameCount } = manifests.bees;
  const shouldAnimate = !reducedMotion && !documentHidden && (sprite === 'trabalho' || sprite === 'repouso');
  const animName = sprite === 'repouso' ? 'enxame-bee-rest' : 'enxame-bee-work';
  const durationMs = sprite === 'repouso' ? rest.totalMs : work.totalMs;
  const phaseMs = actorPhaseOffsetMs(actorId, durationMs);

  const style: React.CSSProperties = {
    width: `${sizePx}px`,
    height: `${sizePx}px`,
    backgroundImage: `url("${url}")`,
    backgroundSize: `${frameCount * 100}% 100%`,
    backgroundRepeat: 'no-repeat',
    backgroundPosition: '0% 0%',
    animationName: shouldAnimate ? animName : 'none',
    animationDuration: `${durationMs}ms`,
    animationTimingFunction: 'steps(1, end)',
    animationIterationCount: 'infinite',
    animationDelay: shouldAnimate ? `-${phaseMs}ms` : '0ms',
    animationPlayState: shouldAnimate ? 'running' : 'paused',
  };

  return (
    <span
      className="bee-sprite"
      data-sprite-mode={sprite}
      data-character={ROLE_TO_CHARACTER[role]}
      data-animating={shouldAnimate ? 'true' : 'false'}
      style={style}
      aria-hidden="true"
    />
  );
}

interface StationArtProps {
  actorId: string;
  role: Role;
  sprite: VisualSprite;
  reducedMotion: boolean;
  documentHidden: boolean;
  scale?: 'solo' | 'map' | 'grid' | 'narrow';
}

/**
 * Renders the isometric station WebP (640x480) with the bee anchored at manifest pes{x, y}.
 * If art files are absent, renders only the clean isometric island pedestal (no substitute bee or emoji).
 */
export function StationArt({
  actorId,
  role,
  sprite,
  reducedMotion,
  documentHidden,
  scale = 'map',
}: StationArtProps) {
  useArtManifests();
  const stUrl = stationImageUrl(role);
  const stAvailable = useAssetAvailable(stUrl);
  const beeUrl = beeAtlasUrl(role);
  const beeAvailable = useAssetAvailable(beeUrl);
  const stMeta = stationMeta(role);
  const bMeta = beeMeta(role);

  const leftPct = (stMeta.pes.x / Math.max(1, stMeta.width)) * 100;
  const topPct = stAvailable
    ? (stMeta.pes.y / Math.max(1, stMeta.height)) * 100
    : 72;
  const beeFootX = (bMeta.base.x / Math.max(1, bMeta.quadro)) * 100;
  const beeFootY = (bMeta.base.y / Math.max(1, bMeta.quadro)) * 100;
  const beeSize = scale === 'solo' ? 148 : scale === 'narrow' ? 76 : scale === 'grid' ? 80 : 124;

  return (
    <div className="station-stage-art" data-has-station={stAvailable ? 'true' : 'false'} data-has-bee={beeAvailable ? 'true' : 'false'}>
      {stAvailable ? (
        <img
          src={stUrl}
          alt=""
          className="station-image"
          width={stMeta.width}
          height={stMeta.height}
          draggable={false}
        />
      ) : (
        <div className="station-pedestal" aria-hidden="true">
          <svg viewBox="0 0 240 132" className="station-pedestal-svg">
            <polygon
              points="120,14 218,62 120,110 22,62"
              className="pedestal-top"
            />
            <polygon
              points="22,62 120,110 120,124 22,76"
              className="pedestal-left"
            />
            <polygon
              points="218,62 120,110 120,124 218,76"
              className="pedestal-right"
            />
            <polyline
              points="24,75 120,123 216,75"
              className="pedestal-rim"
            />
            <polygon
              points="120,24 200,62 120,100 40,62"
              className="pedestal-inner"
            />
          </svg>
          {!beeAvailable && <span className="station-pedestal-role">{ROLE_LABEL_PT[role]}</span>}
        </div>
      )}

      {beeAvailable && (
        <div
          className="station-bee-anchor"
          style={{
            left: `${leftPct.toFixed(2)}%`,
            top: `${topPct.toFixed(2)}%`,
            transform: `translate(-${beeFootX.toFixed(2)}%, -${beeFootY.toFixed(2)}%)`,
          }}
        >
          <BeeSprite
            actorId={actorId}
            role={role}
            sprite={sprite}
            reducedMotion={reducedMotion}
            documentHidden={documentHidden}
            sizePx={beeSize}
          />
        </div>
      )}
    </div>
  );
}

interface BeePortraitProps {
  role: Role;
  size?: number;
}

/** Renders rosto/<Nome>.webp if available; otherwise renders nothing (never a substitute bee/emoji). */
export function BeePortrait({ role, size = 32 }: BeePortraitProps) {
  const url = beePortraitUrl(role);
  const available = useAssetAvailable(url);
  if (!available) return null;
  return (
    <img
      src={url}
      alt=""
      width={size}
      height={size}
      className="bee-portrait"
      draggable={false}
    />
  );
}

export function SidebarBeehive() {
  const url = '/arte/colmeia.webp';
  const available = useAssetAvailable(url);
  if (!available) return null;
  return (
    <div className="sidebar-beehive-wrap" aria-hidden="true">
      <img src={url} alt="" className="sidebar-beehive-img" draggable={false} />
    </div>
  );
}
