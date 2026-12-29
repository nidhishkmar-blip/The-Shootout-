import { useEffect, useState } from 'react';
import { Team } from '../game/types';

interface TeamCrestProps {
  team: Pick<Team, 'code' | 'name' | 'logoUrl' | 'crestPrimary' | 'crestSecondary' | 'crestAccent' | 'competitionId'>;
  size?: 'xs' | 'sm' | 'md' | 'lg';
}

function getContrastText(hex: string): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62 ? '#0F172A' : '#FFFFFF';
}

export function TeamCrest({ team, size = 'md' }: TeamCrestProps) {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [team.logoUrl]);

  const dim =
    size === 'xs'
      ? 'w-5 h-5'
      : size === 'sm'
      ? 'w-8 h-8'
      : size === 'lg'
      ? 'w-14 h-14'
      : 'w-10 h-10';

  if (team.logoUrl && !imgFailed) {
    return (
      <span
        className={`${dim} shrink-0 inline-flex items-center justify-center rounded-md`}
        title={team.name}
      >
        <img
          key={team.logoUrl}
          src={team.logoUrl}
          alt={`${team.name} crest`}
          onError={() => setImgFailed(true)}
          className="w-full h-full object-contain drop-shadow-[0_2px_4px_rgba(0,0,0,0.55)]"
          loading="lazy"
        />
      </span>
    );
  }

  const isNation = team.competitionId === 'nations';
  const textColor = getContrastText(team.crestPrimary);

  return (
    <svg
      viewBox="0 0 40 44"
      className={`${dim} shrink-0 drop-shadow-[0_2px_4px_rgba(0,0,0,0.4)]`}
      aria-hidden="true"
    >
      {isNation ? (
        <>
          <circle cx="20" cy="22" r="18" fill={team.crestPrimary} stroke={team.crestAccent} strokeWidth="2.5" />
          <path d="M4 22 A16 16 0 0 1 36 22 Z" fill={team.crestSecondary} opacity="0.28" />
        </>
      ) : (
        <>
          <path
            d="M4 7 L20 3 L36 7 L36 23 C36 33 27 39 20 42 C13 39 4 33 4 23 Z"
            fill={team.crestPrimary}
            stroke={team.crestAccent}
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          <path
            d="M6.5 9.2 L20 5.8 L33.5 9.2 L33.5 22.8 C33.5 24 33.4 25 33.1 26 L6.9 26 C6.6 25 6.5 24 6.5 22.8 Z"
            fill={team.crestSecondary}
            opacity="0.28"
          />
        </>
      )}
      <text
        x="20"
        y="25.5"
        textAnchor="middle"
        fill={textColor}
        fontFamily="Barlow Condensed, sans-serif"
        fontWeight="800"
        fontSize={team.code.length > 2 ? '11.5' : '13'}
        letterSpacing="0.4"
      >
        {team.code}
      </text>
    </svg>
  );
}
