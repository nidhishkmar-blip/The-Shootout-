import { KitStyle } from '../game/types';

interface KitJerseyProps {
  kit: KitStyle;
  number: number;
  isKeeper?: boolean;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export function KitJersey({
  kit,
  number,
  isKeeper = false,
  size = 'md',
  className = '',
}: KitJerseyProps) {
  const dimensions =
    size === 'sm' ? 'w-10 h-10' : size === 'lg' ? 'w-20 h-20' : 'w-14 h-14';
  const uid = `kit-${kit.pattern}-${kit.primary.replace('#', '')}-${kit.secondary.replace('#', '')}-${number}`;

  return (
    <svg
      viewBox="0 0 80 80"
      className={`${dimensions} shrink-0 drop-shadow-[0_4px_10px_rgba(0,0,0,0.45)] ${className}`}
      aria-hidden="true"
    >
      <defs>
        <clipPath id={uid}>
          <path d="M23 12 L10 24 L17 34 L24 29 L24 68 Q40 72 56 68 L56 29 L63 34 L70 24 L57 12 L48 16 Q40 20 32 16 Z" />
        </clipPath>
        <linearGradient id={`${uid}-shade`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.16" />
          <stop offset="48%" stopColor="#FFFFFF" stopOpacity="0" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0.32" />
        </linearGradient>
      </defs>

      {/* Base jersey silhouette */}
      <g clipPath={`url(#${uid})`}>
        <rect x="0" y="0" width="80" height="80" fill={kit.primary} />

        {kit.pattern === 'stripes' && (
          <>
            <rect x="20" y="0" width="8" height="80" fill={kit.secondary} />
            <rect x="36" y="0" width="8" height="80" fill={kit.secondary} />
            <rect x="52" y="0" width="8" height="80" fill={kit.secondary} />
          </>
        )}

        {kit.pattern === 'hoops' && (
          <>
            <rect x="0" y="25" width="80" height="8" fill={kit.secondary} opacity="0.92" />
            <rect x="0" y="42" width="80" height="8" fill={kit.secondary} opacity="0.92" />
            <rect x="0" y="59" width="80" height="8" fill={kit.secondary} opacity="0.92" />
          </>
        )}

        {kit.pattern === 'sash' && (
          <polygon points="10,72 28,72 68,10 50,10" fill={kit.secondary} opacity="0.9" />
        )}

        {kit.pattern === 'chevron' && (
          <polygon
            points="16,28 40,42 64,28 64,39 40,53 16,39"
            fill={kit.secondary}
            opacity="0.92"
          />
        )}

        {kit.pattern === 'halves' && (
          <rect x="40" y="0" width="40" height="80" fill={kit.secondary} />
        )}

        {/* Long sleeve cuffs indicator for goalkeepers */}
        {isKeeper && (
          <>
            <rect x="8" y="24" width="16" height="4" fill={kit.accent} transform="rotate(-48 16 26)" />
            <rect x="56" y="24" width="16" height="4" fill={kit.accent} transform="rotate(48 64 26)" />
          </>
        )}

        {/* Subtle lighting gradient */}
        <rect x="0" y="0" width="80" height="80" fill={`url(#${uid}-shade)`} />

        {/* Collar trim */}
        <path
          d="M28 11 Q40 23 52 11"
          fill="none"
          stroke={kit.accent}
          strokeWidth="3.5"
        />
      </g>

      {/* Crisp jersey outline */}
      <path
        d="M23 12 L10 24 L17 34 L24 29 L24 68 Q40 72 56 68 L56 29 L63 34 L70 24 L57 12 L48 16 Q40 20 32 16 Z"
        fill="none"
        stroke="rgba(255,255,255,0.22)"
        strokeWidth="1.25"
      />

      {/* High-contrast squad number */}
      <text
        x="40"
        y="49"
        textAnchor="middle"
        dominantBaseline="middle"
        className="font-display font-extrabold"
        fill={kit.numberColor}
        fontSize={number >= 10 ? '25' : '28'}
        stroke={kit.numberColor === '#FFFFFF' || kit.numberColor === '#FEF3C7' || kit.numberColor === '#FDE68A' ? 'rgba(0,0,0,0.45)' : 'rgba(255,255,255,0.35)'}
        strokeWidth="1.2"
        paintOrder="stroke"
      >
        {number}
      </text>
    </svg>
  );
}
