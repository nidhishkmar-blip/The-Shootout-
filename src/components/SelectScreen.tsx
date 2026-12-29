import { useEffect, useState } from 'react';
import { ArrowRight, Check, RotateCcw, Search, Shield, Shuffle, Target, Users, X } from 'lucide-react';
import {
  COMPETITIONS,
  TEAMS,
  getTeamById,
  getTeamsByCompetition,
  resolveTeamWithTakers,
} from '../game/teams';
import { CompetitionId, SquadGroup, SquadPlayer, Team } from '../game/types';
import { KitJersey } from './KitJersey';
import { TeamCrest } from './TeamCrest';

interface SelectScreenProps {
  userTeamId: string;
  oppTeamId: string;
  userTakerIds: string[];
  onSelectUserTeam: (id: string) => void;
  onSelectOppTeam: (id: string) => void;
  onToggleUserTaker: (playerId: string) => void;
  onResetUserTakers: () => void;
  onClearUserTakers: () => void;
  onRandomize: () => void;
  onStartShootout: () => void;
  onOpenPlayers: () => void;
}

const GROUP_LABELS: Record<SquadGroup, string> = {
  FW: 'Forwards',
  MF: 'Midfielders',
  DF: 'Defenders',
  GK: 'Goalkeepers',
};

const GROUP_ORDER: SquadGroup[] = ['FW', 'MF', 'DF', 'GK'];

function SquadRow({
  player,
  selectable,
  selectedOrder,
  selectionFull,
  onToggle,
}: {
  player: SquadPlayer;
  selectable: boolean;
  selectedOrder: number | null; // 1..5 if selected by user, else null
  selectionFull: boolean;
  onToggle?: () => void;
}) {
  const isGk = player.group === 'GK';
  const isSelected = selectedOrder !== null;
  const statSummary =
    isGk && player.gkStats
      ? `KIC ${player.gkStats.kicking} · DIV ${player.gkStats.diving} · REF ${player.gkStats.reflexes} · SPD ${player.gkStats.speed}`
      : player.outfieldStats
      ? `PAC ${player.outfieldStats.pac} · SHO ${player.outfieldStats.sho} · PAS ${player.outfieldStats.pas} · DRI ${player.outfieldStats.dri}`
      : '';

  const disabled = selectable && !isSelected && selectionFull;

  const content = (
    <>
      {selectable ? (
        <span
          className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 border transition-colors ${
            isSelected
              ? 'bg-amber-400 border-amber-300 text-slate-950'
              : disabled
              ? 'border-white/10 text-slate-600'
              : 'border-white/25 text-transparent group-hover:border-amber-300/60'
          }`}
        >
          {isSelected ? selectedOrder : '+'}
        </span>
      ) : player.isStartingGk ? (
        <Shield className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
      ) : player.isTopTaker ? (
        <Target className="w-3.5 h-3.5 text-sky-300 shrink-0" />
      ) : (
        <span className="w-3.5 text-center font-mono text-[10px] text-slate-500 shrink-0">
          {player.number}
        </span>
      )}

      <KitJersey kit={player.kit} number={player.number} isKeeper={isGk} size="sm" />

      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <p className="text-xs font-semibold text-white truncate">{player.name}</p>
          {player.cap && (
            <span className="text-[9px] font-bold px-1 rounded bg-white/15 text-amber-200 shrink-0">
              C
            </span>
          )}
          {isSelected && (
            <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-amber-400/22 text-amber-300 whitespace-nowrap shrink-0">
              {isGk ? 'GK Taker' : 'Taker'}
            </span>
          )}
          {!selectable && player.isTopTaker && (
            <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-sky-400/20 text-sky-300 whitespace-nowrap shrink-0">
              Top 5
            </span>
          )}
          {player.isStartingGk && (
            <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-emerald-400/20 text-emerald-300 whitespace-nowrap shrink-0">
              Start GK
            </span>
          )}
        </div>
        <p className="text-[10px] text-slate-400 truncate mt-0.5 font-mono font-tabular">
          {player.position} · {player.nat} · {player.foot} · {statSummary}
        </p>
      </div>

      <span
        className={`font-mono font-tabular text-xs font-bold shrink-0 ${
          isSelected
            ? 'text-amber-300'
            : player.isStartingGk
            ? 'text-emerald-300'
            : !selectable && player.isTopTaker
            ? 'text-sky-300'
            : 'text-slate-200'
        }`}
      >
        {player.ovr}
      </span>
    </>
  );

  if (selectable) {
    return (
      <button
        type="button"
        onClick={onToggle}
        disabled={disabled}
        aria-pressed={isSelected}
        className={`group w-full text-left flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg border transition-colors ${
          isSelected
            ? 'bg-amber-500/12 border-amber-400/40 hover:bg-amber-500/18'
            : disabled
            ? 'bg-white/2 border-transparent opacity-45 cursor-not-allowed'
            : 'bg-white/3 border-transparent hover:bg-white/8 hover:border-white/15 cursor-pointer'
        }`}
      >
        {content}
      </button>
    );
  }

  return (
    <div
      className={`flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg border ${
        player.isTopTaker
          ? 'bg-sky-500/8 border-sky-400/20'
          : player.isStartingGk
          ? 'bg-emerald-500/10 border-emerald-400/20'
          : 'bg-white/3 border-transparent'
      }`}
    >
      {content}
    </div>
  );
}

interface SidePickerProps {
  label: string;
  accentClass: string;
  borderActiveClass: string;
  badgeBgClass: string;
  selectedTeamId: string;
  onSelectTeam: (id: string) => void;
  // User-only custom 5-taker picker props
  customTakerIds?: string[];
  onToggleTaker?: (playerId: string) => void;
  onResetTakers?: () => void;
  onClearTakers?: () => void;
}

function SideTeamPicker({
  label,
  accentClass,
  borderActiveClass,
  badgeBgClass,
  selectedTeamId,
  onSelectTeam,
  customTakerIds,
  onToggleTaker,
  onResetTakers,
  onClearTakers,
}: SidePickerProps) {
  const selectedTeam = getTeamById(selectedTeamId);
  const isUserSide = Boolean(customTakerIds && onToggleTaker);
  const [compId, setCompId] = useState<CompetitionId | 'all'>('all');
  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState<SquadGroup | 'ALL'>('ALL');

  useEffect(() => {
    setGroupFilter('ALL');
  }, [selectedTeam.id]);

  const compTeams: Team[] = getTeamsByCompetition(compId);
  const query = search.trim().toLowerCase();
  const filteredTeams = query
    ? TEAMS.filter(
        (t) =>
          t.name.toLowerCase().includes(query) ||
          t.code.toLowerCase().includes(query) ||
          t.country.toLowerCase().includes(query)
      )
    : compTeams;

  const groupedSquad = GROUP_ORDER.map((g) => ({
    group: g,
    players: selectedTeam.squad
      .filter((p) => p.group === g)
      .sort((a, b) => b.ovr - a.ovr || a.name.localeCompare(b.name)),
  })).filter(
    (section) =>
      section.players.length > 0 && (groupFilter === 'ALL' || section.group === groupFilter)
  );

  const chosenPlayers = isUserSide && customTakerIds
    ? customTakerIds
        .map((id) => selectedTeam.squad.find((p) => p.id === id))
        .filter((p): p is SquadPlayer => Boolean(p))
    : [];
  const selectionFull = chosenPlayers.length >= 5;

  return (
    <section className="flex flex-col gap-4 rounded-2xl bg-[#101922] border border-white/10 p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className={`font-display font-bold text-2xl ${accentClass}`}>
          {label}
        </h2>
        <span className="font-mono font-tabular text-xs text-slate-400">
          {filteredTeams.length} {filteredTeams.length === 1 ? 'club' : 'clubs'}
        </span>
      </div>

      {/* Quick Club Search */}
      <div className="relative">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search all 36 UCL clubs or countries..."
          className="w-full pl-8 pr-3 py-2 rounded-lg bg-[#0B1218] border border-white/10 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400/60"
        />
      </div>

      {/* Competition Tabs */}
      {!query && (
        <div
          className="flex flex-wrap gap-1.5"
          role="tablist"
          aria-label={`${label} region selector`}
        >
          <button
            type="button"
            role="tab"
            aria-selected={compId === 'all'}
            onClick={() => setCompId('all')}
            className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 border ${
              compId === 'all'
                ? `${badgeBgClass} border-transparent text-slate-950 font-semibold`
                : 'bg-white/4 border-white/10 text-slate-300 hover:bg-white/10 hover:text-white'
            }`}
          >
            All (36)
          </button>
          {COMPETITIONS.map((comp) => {
            const active = comp.id === compId;
            return (
              <button
                key={comp.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setCompId(comp.id)}
                className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 border ${
                  active
                    ? `${badgeBgClass} border-transparent text-slate-950 font-semibold`
                    : 'bg-white/4 border-white/10 text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                {comp.shortName}
              </button>
            );
          })}
        </div>
      )}

      {/* Scrollable Team Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[248px] overflow-y-auto pr-1">
        {filteredTeams.map((team) => {
          const isSelected = team.id === selectedTeamId;
          return (
            <button
              key={team.id}
              type="button"
              onClick={() => onSelectTeam(team.id)}
              aria-pressed={isSelected}
              className={`text-left p-2.5 rounded-xl border transition-all flex items-center gap-2.5 ${
                isSelected
                  ? `bg-[#162432] ${borderActiveClass}`
                  : 'bg-[#131E28] border-white/8 hover:border-white/25 hover:bg-[#16232F]'
              }`}
            >
              <TeamCrest team={team} size="md" />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-sm text-white truncate">
                    {team.name}
                  </span>
                  {isSelected && (
                    <span
                      className={`inline-flex items-center justify-center w-4 h-4 rounded-full ${badgeBgClass} text-slate-950 shrink-0`}
                    >
                      <Check className="w-3 h-3 stroke-[3]" />
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-400 truncate mt-0.5">
                  {team.country} · {team.squad.length} players
                </p>
              </div>
              <span className="font-display font-bold text-2xl leading-none text-white font-tabular shrink-0">
                {team.ovr}
              </span>
            </button>
          );
        })}
        {filteredTeams.length === 0 && (
          <p className="col-span-full text-xs text-slate-400 py-6 text-center">
            No clubs match &ldquo;{search}&rdquo;.
          </p>
        )}
      </div>

      {/* Selected Team FULL Squad Preview (+ Interactive 5-Taker Picker for User Side) */}
      <div className="mt-1 pt-4 border-t border-white/10">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <TeamCrest team={selectedTeam} size="sm" />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white truncate">
                {selectedTeam.name} · Full Squad ({selectedTeam.squad.length})
              </p>
              <p className="text-[10px] text-slate-400">
                {isUserSide
                  ? 'Tap any 5 players below to shoot — including your GK'
                  : `Opponent auto top 5 · ${selectedTeam.goalkeeper.shortName} starts in goal`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1">
            {(['ALL', 'FW', 'MF', 'DF', 'GK'] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGroupFilter(g)}
                className={`px-2 py-1 rounded text-[10px] font-semibold transition-colors ${
                  groupFilter === g
                    ? `${badgeBgClass} text-slate-950`
                    : 'bg-white/6 text-slate-300 hover:bg-white/12'
                }`}
              >
                {g}
              </button>
            ))}
          </div>
        </div>

        {/* Interactive Chosen 5 Penalty Takers Strip (Your Team only) */}
        {isUserSide && customTakerIds && onToggleTaker && onResetTakers && onClearTakers && (
          <div className="mb-3 p-2.5 rounded-xl bg-[#0B1218] border border-amber-400/25">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-2">
                <Target className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                <span className="text-xs font-semibold text-white">
                  Choose Your 5 Attackers ({chosenPlayers.length}/5)
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onResetTakers}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] font-medium bg-white/6 text-slate-200 hover:bg-white/14 transition-colors"
                >
                  <RotateCcw className="w-3 h-3" />
                  Auto Top 5
                </button>
                {chosenPlayers.length > 0 && (
                  <button
                    type="button"
                    onClick={onClearTakers}
                    className="px-2 py-1 rounded text-[10px] font-medium bg-white/6 text-slate-300 hover:bg-rose-500/20 hover:text-rose-200 transition-colors"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
              {[0, 1, 2, 3, 4].map((slot) => {
                const p = chosenPlayers[slot];
                if (!p) {
                  return (
                    <div
                      key={slot}
                      className="px-2 py-1.5 rounded-lg border border-dashed border-white/15 bg-white/2 text-center"
                    >
                      <p className="text-[10px] text-slate-500 font-medium">
                        #{slot + 1} Pick
                      </p>
                    </div>
                  );
                }
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onToggleTaker(p.id)}
                    title={`Remove ${p.name}`}
                    className="group px-2 py-1.5 rounded-lg border border-amber-400/35 bg-amber-500/12 hover:bg-rose-500/18 hover:border-rose-400/45 transition-colors text-left flex items-center justify-between gap-1.5 min-w-0"
                  >
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold text-white truncate">
                        {p.shortName}
                      </p>
                      <p className="text-[9px] text-amber-300/90 font-mono">
                        {p.position} · {p.ovr}
                      </p>
                    </div>
                    <X className="w-3 h-3 text-slate-400 group-hover:text-rose-300 shrink-0" />
                  </button>
                );
              })}
            </div>
            <p className="mt-1.5 text-[10px] text-slate-400">
              {selectionFull
                ? '5/5 ready — tap any selected player to swap. All players shoot strictly by their stats.'
                : `Pick ${5 - chosenPlayers.length} more player${5 - chosenPlayers.length === 1 ? '' : 's'} from the squad below. All players shoot strictly by their stats.`}
            </p>
          </div>
        )}

        <div className="max-h-[420px] overflow-y-auto pr-1 flex flex-col gap-3">
          {groupedSquad.map((section) => (
            <div key={section.group} className="flex flex-col gap-1">
              <div className="flex items-center justify-between px-1 pb-0.5 border-b border-white/8">
                <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">
                  {GROUP_LABELS[section.group]}
                </span>
                <span className="font-mono text-[10px] text-slate-500">
                  {section.players.length}
                </span>
              </div>
              {section.players.map((p) => {
                const orderIdx =
                  isUserSide && customTakerIds ? customTakerIds.indexOf(p.id) : -1;
                return (
                  <SquadRow
                    key={p.id}
                    player={p}
                    selectable={isUserSide}
                    selectedOrder={orderIdx >= 0 ? orderIdx + 1 : null}
                    selectionFull={selectionFull}
                    onToggle={onToggleTaker ? () => onToggleTaker(p.id) : undefined}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export function SelectScreen({
  userTeamId,
  oppTeamId,
  userTakerIds,
  onSelectUserTeam,
  onSelectOppTeam,
  onToggleUserTaker,
  onResetUserTakers,
  onClearUserTakers,
  onRandomize,
  onStartShootout,
  onOpenPlayers,
}: SelectScreenProps) {
  const baseUserTeam = getTeamById(userTeamId);
  const userTeam = resolveTeamWithTakers(baseUserTeam, userTakerIds);
  const oppTeam = getTeamById(oppTeamId);
  const ready = userTakerIds.length === 5;
  const firstTeam = oppTeam.ovr > userTeam.ovr ? oppTeam : userTeam;
  const firstReason =
    oppTeam.ovr === userTeam.ovr
      ? 'Equal OVR · You shoot first'
      : `Higher OVR (${firstTeam.ovr}) shoots first`;

  return (
    <div className="flex-1 flex flex-col bg-[#0B1218]">
      <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 md:px-8 py-6 md:py-7 flex-1 flex flex-col gap-6">
        {/* Heading row */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/10 pb-4">
          <div>
            <p className="text-xs font-medium text-amber-300/90 mb-1">
              UEFA Champions League · Pick Your Club, Opponent &amp; 5 Penalty Takers
            </p>
            <h1 className="font-display font-bold text-3xl sm:text-4xl tracking-tight text-white">
              Choose Your Team &amp; Shooters
            </h1>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto">
            <button
              type="button"
              onClick={onOpenPlayers}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-white/15 bg-white/5 text-slate-200 text-sm font-medium hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
            >
              <Users className="w-4 h-4 text-amber-300" />
              All Players
            </button>

            <button
              type="button"
              onClick={onRandomize}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-white/15 bg-white/5 text-slate-200 text-sm font-medium hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
            >
              <Shuffle className="w-4 h-4" />
              Random Matchup
            </button>
          </div>
        </div>

        {/* Dual Side-by-Side Team Pickers */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
          <SideTeamPicker
            label="1. Your Team"
            accentClass="text-amber-300"
            borderActiveClass="border-amber-400 shadow-[0_0_0_1px_rgba(245,158,11,0.45)]"
            badgeBgClass="bg-amber-400"
            selectedTeamId={userTeamId}
            onSelectTeam={onSelectUserTeam}
            customTakerIds={userTakerIds}
            onToggleTaker={onToggleUserTaker}
            onResetTakers={onResetUserTakers}
            onClearTakers={onClearUserTakers}
          />
          <SideTeamPicker
            label="2. Opponent Team"
            accentClass="text-sky-300"
            borderActiveClass="border-sky-400 shadow-[0_0_0_1px_rgba(56,189,248,0.45)]"
            badgeBgClass="bg-sky-400"
            selectedTeamId={oppTeamId}
            onSelectTeam={onSelectOppTeam}
          />
        </div>
      </div>

      {/* Sticky matchup launch bar */}
      <div className="sticky bottom-0 z-20 border-t border-white/12 bg-[#0D161E]/95 backdrop-blur-md">
        <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 md:px-8 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 md:gap-5 min-w-0 flex-wrap">
            <div className="flex items-center gap-2.5 min-w-0">
              <TeamCrest team={userTeam} size="sm" />
              <div className="min-w-0">
                <p className="font-semibold text-sm text-white truncate">
                  {userTeam.name}
                </p>
                <p className="text-xs text-amber-300/90 font-mono font-tabular">
                  {userTeam.ovr} OVR · {userTakerIds.length}/5 picked
                </p>
              </div>
            </div>

            <span className="font-display font-bold text-lg text-slate-500 shrink-0">
              vs
            </span>

            <div className="flex items-center gap-2.5 min-w-0">
              <TeamCrest team={oppTeam} size="sm" />
              <div className="min-w-0">
                <p className="font-semibold text-sm text-white truncate">
                  {oppTeam.name}
                </p>
                <p className="text-xs text-sky-300/90 font-mono font-tabular">
                  {oppTeam.ovr} OVR · Opponent
                </p>
              </div>
            </div>

            <div className="hidden lg:flex items-center gap-1.5 pl-4 ml-2 border-l border-white/12 text-xs text-slate-300 whitespace-nowrap">
              <span className="font-semibold text-white">{firstTeam.shortName}</span>
              <span>· {firstReason}</span>
            </div>
          </div>

          <button
            type="button"
            disabled={!ready}
            onClick={onStartShootout}
            className="inline-flex items-center justify-center gap-2 px-7 py-3 rounded-lg bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 active:scale-[0.98] disabled:opacity-45 disabled:cursor-not-allowed transition-all whitespace-nowrap shrink-0 shadow-[0_6px_20px_rgba(245,158,11,0.25)]"
          >
            {ready
              ? 'Kick Off Shootout'
              : `Pick ${5 - userTakerIds.length} More Attacker${5 - userTakerIds.length === 1 ? '' : 's'}`}
            {ready && <ArrowRight className="w-4 h-4" />}
          </button>
        </div>
      </div>
    </div>
  );
}
