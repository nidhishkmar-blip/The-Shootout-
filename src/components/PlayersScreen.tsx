import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Search, Shield } from 'lucide-react';
import { ALL_PLAYERS, TEAMS, getTeamById } from '../game/teams';
import { SquadGroup, SquadPlayer } from '../game/types';
import { TeamCrest } from './TeamCrest';

interface PlayersScreenProps {
  onGoToTeams: () => void;
}

type SortKey = 'ovr' | 'name' | 'pac' | 'sho' | 'pas' | 'dri' | 'def' | 'phy';

const PAGE_SIZE = 60;

function statValue(player: SquadPlayer, key: SortKey): number {
  if (key === 'ovr') return player.ovr;
  if (player.group === 'GK' && player.gkStats) {
    if (key === 'pac') return player.gkStats.diving;
    if (key === 'sho') return player.gkStats.handling;
    if (key === 'pas') return player.gkStats.kicking;
    if (key === 'dri') return player.gkStats.reflexes;
    if (key === 'def') return player.gkStats.speed;
    if (key === 'phy') return player.gkStats.positioning;
  }
  if (player.outfieldStats) {
    if (key === 'pac') return player.outfieldStats.pac;
    if (key === 'sho') return player.outfieldStats.sho;
    if (key === 'pas') return player.outfieldStats.pas;
    if (key === 'dri') return player.outfieldStats.dri;
    if (key === 'def') return player.outfieldStats.def;
    if (key === 'phy') return player.outfieldStats.phy;
  }
  return 0;
}

function ovrBadgeClass(ovr: number): string {
  if (ovr >= 88) return 'bg-amber-400 text-slate-950';
  if (ovr >= 83) return 'bg-emerald-400/90 text-slate-950';
  if (ovr >= 78) return 'bg-sky-400/85 text-slate-950';
  return 'bg-white/12 text-slate-100';
}

export function PlayersScreen({ onGoToTeams }: PlayersScreenProps) {
  const [search, setSearch] = useState('');
  const [teamFilter, setTeamFilter] = useState<string>('all');
  const [groupFilter, setGroupFilter] = useState<SquadGroup | 'ALL'>('ALL');
  const [sortKey, setSortKey] = useState<SortKey>('ovr');
  const [sortDesc, setSortDesc] = useState<boolean>(true);
  const [page, setPage] = useState<number>(1);

  const sortedTeams = useMemo(
    () => [...TEAMS].sort((a, b) => a.name.localeCompare(b.name)),
    []
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = ALL_PLAYERS.filter((p) => {
      if (teamFilter !== 'all' && p.teamId !== teamFilter) return false;
      if (groupFilter !== 'ALL' && p.group !== groupFilter) return false;
      if (q) {
        const hit =
          p.name.toLowerCase().includes(q) ||
          p.teamName.toLowerCase().includes(q) ||
          p.teamCode.toLowerCase().includes(q) ||
          p.position.toLowerCase().includes(q) ||
          p.nat.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (sortKey === 'name') {
        return sortDesc ? b.name.localeCompare(a.name) : a.name.localeCompare(b.name);
      }
      const diff = statValue(a, sortKey) - statValue(b, sortKey);
      if (diff !== 0) return sortDesc ? -diff : diff;
      return b.ovr - a.ovr || a.name.localeCompare(b.name);
    });

    return list;
  }, [search, teamFilter, groupFilter, sortKey, sortDesc]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const isGkOnly = groupFilter === 'GK';

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDesc((d) => !d);
    } else {
      setSortKey(key);
      setSortDesc(key !== 'name');
    }
    setPage(1);
  };

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) return null;
    return sortDesc ? (
      <ArrowDown className="w-3 h-3 inline ml-0.5 text-amber-300" />
    ) : (
      <ArrowUp className="w-3 h-3 inline ml-0.5 text-amber-300" />
    );
  };

  return (
    <div className="flex-1 bg-[#0B1218]">
      <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 md:px-8 py-6 md:py-7 flex flex-col gap-5">
        {/* Heading */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/10 pb-4">
          <div>
            <p className="text-xs font-medium text-amber-300/90 mb-1">
              Male Players · All {TEAMS.length} UEFA Champions League Clubs in The Shootout
            </p>
            <h1 className="font-display font-bold text-3xl sm:text-4xl tracking-tight text-white">
              All Players &amp; Ratings
            </h1>
          </div>

          <div className="flex items-center gap-3 self-start sm:self-auto">
            <span className="font-mono font-tabular text-xs text-slate-400">
              {filtered.length} of {ALL_PLAYERS.length} players
            </span>
            <button
              type="button"
              onClick={onGoToTeams}
              className="px-4 py-2 rounded-lg bg-amber-500 text-slate-950 font-semibold text-xs sm:text-sm hover:bg-amber-400 transition-colors whitespace-nowrap"
            >
              Choose Teams
            </button>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="flex flex-col lg:flex-row lg:items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search player, club, position, or country..."
              className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-[#101922] border border-white/12 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400/60"
            />
          </div>

          <select
            value={teamFilter}
            onChange={(e) => {
              setTeamFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by club"
            className="px-3 py-2.5 rounded-xl bg-[#101922] border border-white/12 text-sm text-white focus:outline-none focus:border-amber-400/60 min-w-[190px]"
          >
            <option value="all">All 36 Clubs</option>
            {sortedTeams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.squad.length})
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#101922] border border-white/12 self-start lg:self-auto">
            {(['ALL', 'FW', 'MF', 'DF', 'GK'] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => {
                  setGroupFilter(g);
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  groupFilter === g
                    ? 'bg-amber-400 text-slate-950'
                    : 'text-slate-300 hover:bg-white/8 hover:text-white'
                }`}
              >
                {g === 'ALL' ? 'All' : g}
              </button>
            ))}
          </div>
        </div>

        {/* Data Table */}
        <section className="rounded-2xl bg-[#101922] border border-white/10 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[760px]">
              <thead>
                <tr className="border-b border-white/10 bg-[#0D161E] text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <th className="py-3 pl-4 pr-2 w-16">
                    <button type="button" onClick={() => handleSort('ovr')} className="hover:text-white">
                      OVR{renderSortIcon('ovr')}
                    </button>
                  </th>
                  <th className="py-3 px-2">
                    <button type="button" onClick={() => handleSort('name')} className="hover:text-white">
                      Player{renderSortIcon('name')}
                    </button>
                  </th>
                  <th className="py-3 px-2">Club</th>
                  <th className="py-3 px-2 text-center w-16">Pos</th>
                  <th className="py-3 px-2 text-center w-14">
                    <button type="button" onClick={() => handleSort('pac')} className="hover:text-white">
                      {isGkOnly ? 'DIV' : 'PAC'}{renderSortIcon('pac')}
                    </button>
                  </th>
                  <th className="py-3 px-2 text-center w-14">
                    <button type="button" onClick={() => handleSort('sho')} className="hover:text-white">
                      {isGkOnly ? 'HAN' : 'SHO'}{renderSortIcon('sho')}
                    </button>
                  </th>
                  <th className="py-3 px-2 text-center w-14">
                    <button type="button" onClick={() => handleSort('pas')} className="hover:text-white">
                      {isGkOnly ? 'KIC' : 'PAS'}{renderSortIcon('pas')}
                    </button>
                  </th>
                  <th className="py-3 px-2 text-center w-14">
                    <button type="button" onClick={() => handleSort('dri')} className="hover:text-white">
                      {isGkOnly ? 'REF' : 'DRI'}{renderSortIcon('dri')}
                    </button>
                  </th>
                  <th className="py-3 px-2 text-center w-14">
                    <button type="button" onClick={() => handleSort('def')} className="hover:text-white">
                      {isGkOnly ? 'SPD' : 'DEF'}{renderSortIcon('def')}
                    </button>
                  </th>
                  <th className="py-3 pl-2 pr-4 text-center w-14">
                    <button type="button" onClick={() => handleSort('phy')} className="hover:text-white">
                      {isGkOnly ? 'POS' : 'PHY'}{renderSortIcon('phy')}
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/6 text-xs sm:text-sm">
                {pageItems.map((p) => {
                  const team = getTeamById(p.teamId);
                  const isGk = p.group === 'GK';
                  const s1 = isGk ? p.gkStats?.diving : p.outfieldStats?.pac;
                  const s2 = isGk ? p.gkStats?.handling : p.outfieldStats?.sho;
                  const s3 = isGk ? p.gkStats?.kicking : p.outfieldStats?.pas;
                  const s4 = isGk ? p.gkStats?.reflexes : p.outfieldStats?.dri;
                  const s5 = isGk ? p.gkStats?.speed : p.outfieldStats?.def;
                  const s6 = isGk ? p.gkStats?.positioning : p.outfieldStats?.phy;

                  return (
                    <tr
                      key={p.id}
                      className="hover:bg-white/4 transition-colors"
                    >
                      <td className="py-2.5 pl-4 pr-2">
                        <span
                          className={`inline-flex items-center justify-center w-9 h-7 rounded-md font-display font-extrabold text-base leading-none font-tabular ${ovrBadgeClass(
                            p.ovr
                          )}`}
                        >
                          {p.ovr}
                        </span>
                      </td>

                      <td className="py-2.5 px-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-semibold text-white truncate">
                            {p.name}
                          </span>
                          {p.isStartingGk && (
                            <span
                              title="Starting goalkeeper"
                              className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-400/18 text-emerald-300 whitespace-nowrap shrink-0"
                            >
                              <Shield className="w-2.5 h-2.5" />
                              GK
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          #{p.number} · {p.nat} · {p.foot} foot
                          {isGk && !isGkOnly ? ' · DIV / HAN / KIC / REF / SPD / POS' : ''}
                        </p>
                      </td>

                      <td className="py-2.5 px-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <TeamCrest team={team} size="xs" />
                          <span className="text-slate-200 text-xs sm:text-sm truncate">
                            {p.teamName}
                          </span>
                        </div>
                      </td>

                      <td className="py-2.5 px-2 text-center">
                        <span
                          className={`inline-block px-1.5 py-0.5 rounded text-[11px] font-mono font-semibold ${
                            isGk
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : p.group === 'FW'
                              ? 'bg-rose-500/15 text-rose-300'
                              : p.group === 'MF'
                              ? 'bg-sky-500/15 text-sky-300'
                              : 'bg-slate-500/20 text-slate-300'
                          }`}
                        >
                          {p.position}
                        </span>
                      </td>

                      <td className="py-2.5 px-2 text-center font-mono font-tabular text-slate-200">{s1}</td>
                      <td className="py-2.5 px-2 text-center font-mono font-tabular text-slate-200">{s2}</td>
                      <td className="py-2.5 px-2 text-center font-mono font-tabular text-slate-200">{s3}</td>
                      <td className="py-2.5 px-2 text-center font-mono font-tabular text-slate-200">{s4}</td>
                      <td className="py-2.5 px-2 text-center font-mono font-tabular text-slate-400">{s5}</td>
                      <td className="py-2.5 pl-2 pr-4 text-center font-mono font-tabular text-slate-300">{s6}</td>
                    </tr>
                  );
                })}
                {pageItems.length === 0 && (
                  <tr>
                    <td colSpan={10} className="py-12 text-center text-sm text-slate-400">
                      No players match your filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination & key note */}
          <div className="px-4 py-3 border-t border-white/10 bg-[#0D161E] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-400">
            <p>
              Showing {(safePage - 1) * PAGE_SIZE + (pageItems.length ? 1 : 0)}–
              {(safePage - 1) * PAGE_SIZE + pageItems.length} of {filtered.length} players
              {!isGkOnly ? ' · Goalkeeper rows show DIV / HAN / KIC / REF / SPD / POS' : ''}
            </p>

            <div className="flex items-center gap-2 self-end sm:self-auto">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-white/12 bg-white/5 text-slate-200 disabled:opacity-40 hover:bg-white/10 transition-colors"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Prev
              </button>
              <span className="font-mono font-tabular text-slate-200 px-2">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-white/12 bg-white/5 text-slate-200 disabled:opacity-40 hover:bg-white/10 transition-colors"
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
