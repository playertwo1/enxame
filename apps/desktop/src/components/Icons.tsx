import type { Role } from '../../../../contracts/event-v1';

interface IconProps {
  size?: number;
  className?: string;
}

const baseProps = (size: number, className?: string) => ({
  width: size,
  height: size,
  viewBox: '0 0 20 20',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  className,
  'aria-hidden': true as const,
});

/** Enxame honeycomb brand emblem (matches painel.png top-left gold cluster). */
export function EnxameBrandMark({ size = 28, className }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" className={className} aria-hidden="true">
      <path d="M16 3.5L21.5 6.7V13.1L16 16.3L10.5 13.1V6.7L16 3.5Z" fill="#ffc94d" />
      <path d="M9.6 15.2L15.1 18.4V24.8L9.6 28L4.1 24.8V18.4L9.6 15.2Z" fill="#ffc94d" fillOpacity="0.88" />
      <path d="M22.4 15.2L27.9 18.4V24.8L22.4 28L16.9 24.8V18.4L22.4 15.2Z" fill="#ffc94d" fillOpacity="0.65" />
    </svg>
  );
}

/** Single-stroke navigation & UI icons */
export function IconProjects({ size = 18, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M2.5 5.5A1.5 1.5 0 0 1 4 4h3.5l1.8 2H16a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 16 16H4a1.5 1.5 0 0 1-1.5-1.5v-9Z" />
    </svg>
  );
}

export function IconHive({ size = 18, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M10 2.5L16.5 6.25V13.75L10 17.5L3.5 13.75V6.25L10 2.5Z" />
      <path d="M10 7.2L12.6 8.7V11.7L10 13.2L7.4 11.7V8.7L10 7.2Z" />
    </svg>
  );
}

export function IconStages({ size = 18, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M10 3L17 6.8L10 10.6L3 6.8L10 3Z" />
      <path d="M3 10.2L10 14L17 10.2" />
      <path d="M3 13.6L10 17.4L17 13.6" />
    </svg>
  );
}

export function IconHistory({ size = 18, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M3.2 10A6.8 6.8 0 1 0 5.3 5.1" />
      <path d="M3 3.5V6.5H6" />
      <path d="M10 6.2V10L12.6 11.6" />
    </svg>
  );
}

export function IconAlerts({ size = 18, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M10 3a4.5 4.5 0 0 0-4.5 4.5v3L4 13h12l-1.5-2.5v-3A4.5 4.5 0 0 0 10 3Z" />
      <path d="M8.2 15.5a2 2 0 0 0 3.6 0" />
    </svg>
  );
}

export function IconPrefs({ size = 18, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <circle cx="10" cy="10" r="2.6" />
      <path d="M10 2.6v1.9M10 15.5v1.9M2.6 10h1.9M15.5 10h1.9M4.8 4.8l1.3 1.3M13.9 13.9l1.3 1.3M15.2 4.8l-1.3 1.3M6.1 13.9l-1.3 1.3" />
    </svg>
  );
}

export function IconExport({ size = 18, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M10 3.2v8.8" />
      <path d="M6.8 8.8L10 12l3.2-3.2" />
      <path d="M3.5 13.5v2a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5v-2" />
    </svg>
  );
}

export function IconDiagnostic({ size = 18, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M2.5 10h3l2-5 3 10 2-5h5" />
    </svg>
  );
}

export function IconClose({ size = 16, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M5 5l10 10M15 5L5 15" />
    </svg>
  );
}

export function IconPlay({ size = 16, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M6.2 4.5L15.2 10L6.2 15.5V4.5Z" />
    </svg>
  );
}

export function IconPause({ size = 16, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M6.5 4.5v11M13.5 4.5v11" />
    </svg>
  );
}

export function IconSearch({ size = 16, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <circle cx="8.8" cy="8.8" r="5" />
      <path d="M12.6 12.6L16.8 16.8" />
    </svg>
  );
}

export function IconRefresh({ size = 16, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M16.2 10A6.2 6.2 0 1 1 14.3 5.5" />
      <path d="M14.5 2.8v3.2h-3.2" />
    </svg>
  );
}

export function IconLink({ size = 16, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M8.2 11.8l3.6-3.6" />
      <path d="M11 6.2l1.2-1.2a2.6 2.6 0 0 1 3.7 3.7L14.7 10" />
      <path d="M9 13.8l-1.2 1.2a2.6 2.6 0 1 1-3.7-3.7L5.3 10" />
    </svg>
  );
}

export function IconCheck({ size = 16, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M4.2 10.4L8.2 14.2L15.8 6.2" />
    </svg>
  );
}

export function IconShieldCheck({ size = 16, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M10 2.5L16 4.8V9.6C16 13.4 13.5 16.3 10 17.5C6.5 16.3 4 13.4 4 9.6V4.8L10 2.5Z" />
      <path d="M7.2 10.2L9.2 12.2L13 8.2" />
    </svg>
  );
}

export function IconHourglass({ size = 16, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M5.5 3h9M5.5 17h9" />
      <path d="M6.5 3v2.5a3.5 3.5 0 0 0 3.5 3.5a3.5 3.5 0 0 0 3.5-3.5V3" />
      <path d="M6.5 17v-2.5a3.5 3.5 0 0 1 3.5-3.5a3.5 3.5 0 0 1 3.5 3.5V17" />
    </svg>
  );
}

export function IconLock({ size = 16, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <rect x="4.5" y="9" width="11" height="8" rx="1.8" />
      <path d="M7 9V6.5a3 3 0 0 1 6 0V9" />
    </svg>
  );
}

export function IconGauge({ size = 16, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M3.5 13.5a6.8 6.8 0 1 1 13 0" />
      <path d="M10 12.5L13.6 8.2" />
      <circle cx="10" cy="13" r="1" fill="currentColor" />
    </svg>
  );
}

export function IconWifiOff({ size = 16, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M3 3l14 14" />
      <path d="M6.2 11.4a5.4 5.4 0 0 1 3.8-1.4" />
      <path d="M3.5 8.5a9.2 9.2 0 0 1 3.2-1.8M11.6 6.2a9.2 9.2 0 0 1 4.9 2.3" />
      <circle cx="10" cy="15.2" r="0.9" fill="currentColor" />
    </svg>
  );
}

export function IconCross({ size = 16, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <circle cx="10" cy="10" r="7" />
      <path d="M7.2 7.2l5.6 5.6M12.8 7.2l-5.6 5.6" />
    </svg>
  );
}

export function IconMoon({ size = 16, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M15.4 11.8A6.2 6.2 0 0 1 8.2 4.6a6.4 6.4 0 1 0 7.2 7.2Z" />
    </svg>
  );
}

export function IconFileCheck({ size = 16, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M5 3h6.5L15 6.5V16a1.5 1.5 0 0 1-1.5 1.5h-8A1.5 1.5 0 0 1 4 16V4.5A1.5 1.5 0 0 1 5.5 3Z" />
      <path d="M7.5 11.6L9.4 13.4L12.8 9.8" />
    </svg>
  );
}

export function IconBolt({ size = 16, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M11 2.5L4.8 11H10l-1 6.5L15.2 9H10l1-6.5Z" />
    </svg>
  );
}

export function IconFlag({ size = 16, className }: IconProps) {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M5 3v14" />
      <path d="M5 4h9.5l-1.8 3.2L14.5 10.5H5" />
    </svg>
  );
}

export function IconRole({ role, size = 16, className }: IconProps & { role: Role }) {
  switch (role) {
    case 'coordination':
      return (
        <svg {...baseProps(size, className)}>
          <path d="M3 14.5L4.5 6.5L8 10L10 5L12 10L15.5 6.5L17 14.5H3Z" />
        </svg>
      );
    case 'code':
      return (
        <svg {...baseProps(size, className)}>
          <path d="M6.8 6.2L3 10l3.8 3.8M13.2 6.2L17 10l-3.8 3.8M11.2 4.8L8.8 15.2" />
        </svg>
      );
    case 'review':
      return <IconSearch size={size} className={className} />;
    case 'test':
      return (
        <svg {...baseProps(size, className)}>
          <path d="M7.5 3h5M8.5 3v4.8L4.6 14.8A1.5 1.5 0 0 0 5.9 17h8.2a1.5 1.5 0 0 0 1.3-2.2L11.5 7.8V3" />
          <path d="M6.8 13h6.4" />
        </svg>
      );
    case 'design':
      return (
        <svg {...baseProps(size, className)}>
          <path d="M14.5 3.5l2 2L8 14l-3.5 1 1-3.5L14.5 3.5Z" />
          <path d="M4.5 16.5h11" />
        </svg>
      );
    case 'build':
      return (
        <svg {...baseProps(size, className)}>
          <path d="M13.8 4.2a3.5 3.5 0 0 0-4.6 4.6L4 14l2 2 5.2-5.2a3.5 3.5 0 0 0 4.6-4.6l-2 2-1.8-.2-.2-1.8 2-2Z" />
        </svg>
      );
    case 'handoff':
      return (
        <svg {...baseProps(size, className)}>
          <rect x="3" y="5" width="14" height="10" rx="1.6" />
          <path d="M3.5 6l6.5 4.8L16.5 6" />
        </svg>
      );
    case 'research':
      return (
        <svg {...baseProps(size, className)}>
          <circle cx="10" cy="10" r="7" />
          <path d="M12.8 7.2L11.2 11.2L7.2 12.8L8.8 8.8L12.8 7.2Z" />
        </svg>
      );
    case 'docs':
      return (
        <svg {...baseProps(size, className)}>
          <path d="M4 4.5A1.5 1.5 0 0 1 5.5 3H10v14H5.5A1.5 1.5 0 0 1 4 15.5v-11Z" />
          <path d="M16 4.5A1.5 1.5 0 0 0 14.5 3H10v14h4.5a1.5 1.5 0 0 0 1.5-1.5v-11Z" />
        </svg>
      );
    case 'security':
      return <IconShieldCheck size={size} className={className} />;
    case 'bugfix':
      return (
        <svg {...baseProps(size, className)}>
          <path d="M10 3.2c2.2 2.4 4.5 4.6 4.5 8a4.5 4.5 0 1 1-9 0c0-2.1 1-3.8 2.2-5.2.3 1.2 1.1 2 1.8 2.2-.2-1.8.1-3.5.5-5Z" />
        </svg>
      );
    case 'release':
      return (
        <svg {...baseProps(size, className)}>
          <path d="M10 2.8c2.8 1.8 4.2 4.8 4.2 8.2l-2.2 2.2H8L5.8 11c0-3.4 1.4-6.4 4.2-8.2Z" />
          <circle cx="10" cy="8.5" r="1.2" />
          <path d="M8 13.2L6.8 16.5M12 13.2l1.2 3.3" />
        </svg>
      );
  }
}

/** Semantic status glyph corresponding to visualState().icon */
export function IconVisualState({ icon, size = 14, className }: IconProps & { icon: string }) {
  switch (icon) {
    case 'link':
      return <IconHourglass size={size} className={className} />;
    case 'hand':
    case 'pause-circle':
      return <IconLock size={size} className={className} />;
    case 'gauge':
      return <IconGauge size={size} className={className} />;
    case 'wifi-off':
      return <IconWifiOff size={size} className={className} />;
    case 'refresh':
      return <IconRefresh size={size} className={className} />;
    case 'alert-triangle':
    case 'x-circle':
      return <IconCross size={size} className={className} />;
    case 'shield-check':
      return <IconShieldCheck size={size} className={className} />;
    case 'file-check':
      return <IconFileCheck size={size} className={className} />;
    case 'moon':
      return <IconMoon size={size} className={className} />;
    case 'flag':
      return <IconFlag size={size} className={className} />;
    case 'search':
      return <IconSearch size={size} className={className} />;
    default:
      return <IconBolt size={size} className={className} />;
  }
}
