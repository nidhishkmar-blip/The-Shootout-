import { useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Link2,
  LogIn,
  LogOut,
  Plus,
  RotateCcw,
  Search,
  Shield,
  Target,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { MpConnectionStatus } from '../game/mpClient';
import { COMPETITIONS, TEAMS, getTeamById, resolveTeamWithTakers } from '../game/teams';
import { CompetitionId, MpRoomState, SquadGroup, SquadPlayer } from '../game/types';
import { TeamCrest } from './TeamCrest';

interface MultiplayerLobbyProps {
  connectionStatus: MpConnectionStatus;
  roomState: MpRoomState | null;
  playerName: string;
  initialRoomCode: string;
  errorMessage: string | null;
  onDismissError: () => void;
  onChangeName: (name: string) => void;
  onCreateRoom: (teamId: string, takerIds: string[]) => void;
  onJoinRoom: (roomCode: string, teamId: string, takerIds: string[]) => void;
  onUpdateSelection: (teamId: string, takerIds: string[], ready?: boolean) => void;
  onLeaveRoom: () => void;
  onGoOfflineQuickMatch: () => void;
}

const GROUPS: { id: SquadGroup; label: string }[] = [
  { id: 'FW', label: 'Forwards' },
  { id: 'MF', label: 'Midfielders' },
  { id: 'DF', label: 'Defenders' },
  { id: 'GK', label: 'Goalkeepers' },
];

function defaultTakers(teamId: string): string[] {
  return getTeamById(teamId).attackers.map((a) => a.id);
}

function groupAccent(g: SquadGroup): string {
  if (g === 'FW') return 'text-emerald-300';
  if (g === 'MF') return 'text-amber-300';
  if (g === 'DF') return 'text-sky-300';
  return 'text-violet-300';
}

export function MultiplayerLobby({
  connectionStatus,
  roomState,
  playerName,
  initialRoomCode,
  errorMessage,
  onDismissError,
  onChangeName,
  onCreateRoom,
  onJoinRoom,
  onUpdateSelection,
  onLeaveRoom,
  onGoOfflineQuickMatch,
}: MultiplayerLobbyProps) {
  const clubPickerRef = useRef<HTMLElement | null>(null);
  const [joinCode, setJoinCode] = useState(initialRoomCode);
  const [compFilter, setCompFilter] = useState<CompetitionId | 'all'>('all');
  const [teamQuery, setTeamQuery] = useState('');
  const [copiedMode, setCopiedMode] = useState<'code' | 'link' | null>(null);

  const [localTeamId, setLocalTeamId] = useState('rma');
  const [localTakerIds, setLocalTakerIds] = useState<string[]>(() => defaultTakers('rma'));

  const scrollToClubPicker = () => {
    clubPickerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const myPlayer = roomState ? roomState.players[roomState.yourSeat] : null;
  const oppSeat = roomState?.yourSeat === 'P1' ? 'P2' : 'P1';
  const oppPlayer = roomState ? roomState.players[oppSeat] : null;

  const activeTeamId = myPlayer?.teamId ?? localTeamId;
  const activeTakerIds = myPlayer?.takerIds ?? localTakerIds;
  const baseTeam = getTeamById(activeTeamId);
  const resolvedTeam = resolveTeamWithTakers(baseTeam, activeTakerIds);

  const oppTeam = oppPlayer ? resolveTeamWithTakers(getTeamById(oppPlayer.teamId), oppPlayer.takerIds) : null;

  const filteredTeams = useMemo(() => {
    const q = teamQuery.trim().toLowerCase();
    return TEAMS.filter((t) => {
      if (compFilter !== 'all' && t.competitionId !== compFilter) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.shortName.toLowerCase().includes(q) ||
        t.code.toLowerCase().includes(q)
      );
    });
  }, [compFilter, teamQuery]);

  const selectedPlayers = useMemo(() => {
    return activeTakerIds
      .map((id) => baseTeam.squad.find((p) => p.id === id))
      .filter((p): p is SquadPlayer => Boolean(p));
  }, [activeTakerIds, baseTeam]);

  const handlePickTeam = (nextTeamId: string) => {
    const nextTakers = defaultTakers(nextTeamId);
    if (roomState) {
      onUpdateSelection(nextTeamId, nextTakers, false);
    } else {
      setLocalTeamId(nextTeamId);
      setLocalTakerIds(nextTakers);
    }
  };

  const handleToggleTaker = (playerId: string) => {
    let next: string[];
    if (activeTakerIds.includes(playerId)) {
      next = activeTakerIds.filter((id) => id !== playerId);
    } else {
      if (activeTakerIds.length >= 5) return;
      next = [...activeTakerIds, playerId];
    }
    if (roomState) {
      onUpdateSelection(activeTeamId, next, false);
    } else {
      setLocalTakerIds(next);
    }
  };

  const handleAutoTopFive = () => {
    const next = defaultTakers(activeTeamId);
    if (roomState) {
      onUpdateSelection(activeTeamId, next, false);
    } else {
      setLocalTakerIds(next);
    }
  };

  const handleClearTakers = () => {
    if (roomState) {
      onUpdateSelection(activeTeamId, [], false);
    } else {
      setLocalTakerIds([]);
    }
  };

  const copyText = (text: string, mode: 'code' | 'link') => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedMode(mode);
    setTimeout(() => setCopiedMode(null), 1800);
  };

  const inviteUrl = roomState
    ? `${window.location.origin}${window.location.pathname}?room=${roomState.roomCode}`
    : '';

  const canReady = Boolean(roomState && oppPlayer?.connected && activeTakerIds.length === 5);

  return (
    <div className="flex-1 bg-[#0B1218] py-7 md:py-9 px-4 sm:px-6 md:px-8">
      <div className="w-full max-w-6xl mx-auto flex flex-col gap-6 animate-fade-up">
        {/* Top Lobby Heading */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/10 pb-5">
          <div>
            <p className="text-xs font-medium text-amber-300/90 mb-1">
              Live Online Penalty Shootout
            </p>
            <h1 className="font-display font-extrabold text-4xl sm:text-5xl tracking-tight text-white">
              Multiplayer Lobby
            </h1>
          </div>

          <div className="flex items-center gap-3">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium ${
                connectionStatus === 'CONNECTED'
                  ? 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-amber-400/30 bg-amber-500/10 text-amber-300'
              }`}
            >
              {connectionStatus === 'CONNECTED' ? (
                <Wifi className="w-3.5 h-3.5" />
              ) : (
                <WifiOff className="w-3.5 h-3.5" />
              )}
              {connectionStatus === 'CONNECTED' ? 'Connected' : 'Connecting...'}
            </span>
            <button
              type="button"
              onClick={onGoOfflineQuickMatch}
              className="px-3.5 py-1.5 rounded-lg border border-white/15 bg-white/5 text-xs font-medium text-slate-200 hover:bg-white/10 transition-colors whitespace-nowrap"
            >
              Play Offline
            </button>
          </div>
        </div>

        {/* Inline Error Banner */}
        {errorMessage && (
          <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl border border-rose-400/35 bg-rose-500/12 text-rose-200 text-sm">
            <span>{errorMessage}</span>
            <button
              type="button"
              onClick={onDismissError}
              className="text-rose-200 hover:text-white"
              aria-label="Dismiss error"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Entry Screen: Create or Join Room */}
        {!roomState && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="rounded-2xl bg-[#111B24] border border-white/12 p-6 sm:p-7 flex flex-col gap-5">
              <div>
                <h2 className="font-display font-bold text-2xl text-white">
                  Host a Match
                </h2>
                <p className="mt-1 text-sm text-slate-300">
                  Create a private room code and send the link to your friend. You both pick
                  your own club and 5 penalty takers.
                </p>
              </div>

              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-slate-300">Your Name</span>
                <input
                  type="text"
                  maxLength={24}
                  value={playerName}
                  onChange={(e) => onChangeName(e.target.value)}
                  placeholder="Enter display name"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B1218] border border-white/15 text-white placeholder:text-slate-500 text-sm focus:outline-none focus:border-amber-400"
                />
              </label>

              <button
                type="button"
                onClick={() => onCreateRoom(activeTeamId, activeTakerIds)}
                className="mt-1 inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-amber-500 text-slate-950 font-semibold text-sm sm:text-base hover:bg-amber-400 active:scale-[0.98] transition-all shadow-[0_8px_24px_rgba(245,158,11,0.22)]"
              >
                <Plus className="w-4 h-4" />
                Create Room
              </button>
            </section>

            <section className="rounded-2xl bg-[#111B24] border border-white/12 p-6 sm:p-7 flex flex-col gap-5">
              <div>
                <h2 className="font-display font-bold text-2xl text-white">
                  Join a Match
                </h2>
                <p className="mt-1 text-sm text-slate-300">
                  Enter the 6-character code shared by your friend to jump straight into their
                  room.
                </p>
              </div>

              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-slate-300">Room Code</span>
                <input
                  type="text"
                  maxLength={6}
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                  placeholder="ABC123"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#0B1218] border border-white/15 text-white placeholder:text-slate-500 font-mono text-lg tracking-[0.22em] uppercase focus:outline-none focus:border-sky-400"
                />
              </label>

              <button
                type="button"
                disabled={joinCode.trim().length !== 6}
                onClick={() => onJoinRoom(joinCode, activeTeamId, activeTakerIds)}
                className="mt-1 inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl border border-sky-400/40 bg-sky-500/20 text-sky-100 font-semibold text-sm sm:text-base hover:bg-sky-500/30 disabled:opacity-40 disabled:cursor-not-allowed active:scale-[0.98] transition-all"
              >
                <LogIn className="w-4 h-4" />
                Join Room
              </button>
            </section>
          </div>
        )}

        {/* Active Room View */}
        {roomState && myPlayer && (
          <div className="flex flex-col gap-6">
            {/* Room Code & Invite Strip */}
            <section className="rounded-2xl bg-[#111B24] border border-white/12 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-4">
                <div>
                  <p className="text-[11px] font-medium text-slate-400 uppercase tracking-wider">
                    Room Code
                  </p>
                  <p className="font-mono font-extrabold text-3xl tracking-[0.2em] text-amber-300 leading-tight">
                    {roomState.roomCode}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => copyText(roomState.roomCode, 'code')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/8 hover:bg-white/14 border border-white/12 text-xs font-medium text-white transition-colors"
                  >
                    {copiedMode === 'code' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedMode === 'code' ? 'Copied' : 'Copy Code'}
                  </button>
                  <button
                    type="button"
                    onClick={() => copyText(inviteUrl, 'link')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/8 hover:bg-white/14 border border-white/12 text-xs font-medium text-white transition-colors"
                  >
                    {copiedMode === 'link' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Link2 className="w-3.5 h-3.5" />}
                    {copiedMode === 'link' ? 'Link Copied' : 'Copy Invite Link'}
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={onLeaveRoom}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg border border-white/15 bg-white/5 text-xs font-medium text-slate-300 hover:text-white hover:bg-white/10 transition-colors self-start md:self-auto"
              >
                <LogOut className="w-3.5 h-3.5" />
                Leave Room
              </button>
            </section>

            {/* Dual Player Presence Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* You */}
              <button
                type="button"
                onClick={scrollToClubPicker}
                title="Scroll to Choose Your Club"
                className="w-full text-left rounded-2xl bg-[#111B24] border border-amber-400/35 hover:border-amber-400/65 hover:bg-[#15212C] active:scale-[0.99] transition-all p-4 flex items-center justify-between gap-4 cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <TeamCrest team={resolvedTeam} size="md" />
                  <div className="min-w-0">
                    <p className="text-xs text-amber-300 font-medium">
                      You ({roomState.yourSeat}) · {myPlayer.name}
                    </p>
                    <p className="font-display font-bold text-xl text-white truncate">
                      {resolvedTeam.name}
                    </p>
                    <p className="text-xs font-mono font-tabular text-slate-300">
                      {resolvedTeam.ovr} OVR · {activeTakerIds.length}/5 takers
                    </p>
                  </div>
                </div>
                <span
                  className={`px-3 py-1 rounded-full text-xs font-semibold shrink-0 ${
                    myPlayer.ready
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                      : 'bg-white/8 text-slate-300 border border-white/15'
                  }`}
                >
                  {myPlayer.ready ? 'Ready' : 'Picking'}
                </span>
              </button>

              {/* Opponent */}
              <div className="rounded-2xl bg-[#111B24] border border-white/12 p-4 flex items-center justify-between gap-4">
                {oppPlayer && oppTeam ? (
                  <>
                    <div className="flex items-center gap-3.5 min-w-0">
                      <TeamCrest team={oppTeam} size="md" />
                      <div className="min-w-0">
                        <p className="text-xs text-sky-300 font-medium">
                          Opponent ({oppSeat}) · {oppPlayer.name}
                        </p>
                        <p className="font-display font-bold text-xl text-white truncate">
                          {oppTeam.name}
                        </p>
                        <p className="text-xs font-mono font-tabular text-slate-300">
                          {oppTeam.ovr} OVR · {oppPlayer.connected ? 'Online' : 'Reconnecting...'}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`px-3 py-1 rounded-full text-xs font-semibold shrink-0 ${
                        oppPlayer.ready
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                          : 'bg-white/8 text-slate-300 border border-white/15'
                      }`}
                    >
                      {oppPlayer.ready ? 'Ready' : 'Picking'}
                    </span>
                  </>
                ) : (
                  <div className="flex items-center gap-3 text-slate-400 py-2">
                    <Users className="w-5 h-5 text-slate-500" />
                    <div>
                      <p className="text-sm font-medium text-white">Waiting for opponent...</p>
                      <p className="text-xs text-slate-400">
                        Share room code <span className="font-mono text-amber-300">{roomState.roomCode}</span> or the invite link.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Ready Toggle Action Bar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl bg-[#111B24] border border-white/12 px-5 py-4">
              <div className="flex items-center gap-2.5 text-sm text-slate-200">
                <Shield className="w-4 h-4 text-sky-300 shrink-0" />
                <span>
                  Higher-rated team kicks first. Both players shoot with their chosen 5 and keep
                  with the trackpad.
                </span>
              </div>
              <button
                type="button"
                disabled={!canReady}
                onClick={() => onUpdateSelection(activeTeamId, activeTakerIds, !myPlayer.ready)}
                className={`inline-flex items-center justify-center gap-2 px-7 py-3 rounded-xl font-semibold text-sm transition-all whitespace-nowrap shrink-0 ${
                  myPlayer.ready
                    ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                    : 'bg-amber-500 text-slate-950 hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed'
                }`}
              >
                <Check className="w-4 h-4" />
                {myPlayer.ready
                  ? 'Ready — Cancel'
                  : oppPlayer?.connected
                  ? 'Ready for Shootout'
                  : 'Waiting for Player 2'}
              </button>
            </div>

            {/* Club Picker & Custom 5-Taker Squad Picker */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Left: 36 Clubs Grid */}
              <section
                ref={clubPickerRef}
                className="lg:col-span-5 scroll-mt-4 rounded-2xl bg-[#111B24] border border-white/10 p-4 flex flex-col gap-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display font-bold text-xl text-white">Choose Your Club</h2>
                  <span className="text-xs font-mono text-slate-400">{filteredTeams.length} clubs</span>
                </div>

                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={teamQuery}
                    onChange={(e) => setTeamQuery(e.target.value)}
                    placeholder="Search club..."
                    className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#0B1218] border border-white/12 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                  />
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCompFilter('all')}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                      compFilter === 'all'
                        ? 'bg-amber-500 text-slate-950'
                        : 'bg-white/6 text-slate-300 hover:bg-white/12'
                    }`}
                  >
                    All
                  </button>
                  {COMPETITIONS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setCompFilter(c.id)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                        compFilter === c.id
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-white/6 text-slate-300 hover:bg-white/12'
                      }`}
                    >
                      {c.shortName}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[420px] overflow-y-auto pr-1">
                  {filteredTeams.map((t) => {
                    const selected = t.id === activeTeamId;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => handlePickTeam(t.id)}
                        className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-left transition-all ${
                          selected
                            ? 'bg-amber-500/15 border-amber-400/60'
                            : 'bg-[#0B1218]/65 border-white/8 hover:border-white/25'
                        }`}
                      >
                        <TeamCrest team={t} size="sm" />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-white truncate">{t.shortName}</p>
                          <p className="text-[11px] font-mono text-slate-400">{t.ovr} OVR</p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Right: Choose Any 5 Penalty Takers (incl. GK/DF) */}
              <section className="lg:col-span-7 rounded-2xl bg-[#111B24] border border-white/10 p-4 flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Target className="w-4 h-4 text-amber-300" />
                    <h2 className="font-display font-bold text-xl text-white">
                      Your 5 Penalty Takers ({activeTakerIds.length}/5)
                    </h2>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleAutoTopFive}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-white/8 hover:bg-white/14 text-[11px] font-medium text-slate-200"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Auto Top 5
                    </button>
                    <button
                      type="button"
                      onClick={handleClearTakers}
                      className="px-2.5 py-1 rounded-md bg-white/6 hover:bg-white/12 text-[11px] font-medium text-slate-300"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                {/* Selected 5 Chips */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {selectedPlayers.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleToggleTaker(p.id)}
                      className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-amber-500/15 border border-amber-400/45 text-left hover:bg-amber-500/22 transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-white truncate">{p.shortName}</p>
                        <p className="text-[10px] font-mono text-amber-200">
                          {p.position} · {p.ovr}
                        </p>
                      </div>
                      <X className="w-3.5 h-3.5 text-amber-200 shrink-0" />
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-slate-400">
                  All players shoot strictly by their stats — you can pick forwards, midfielders,
                  defenders, or even the goalkeeper.
                </p>

                <div className="flex flex-col gap-3 max-h-[360px] overflow-y-auto pr-1">
                  {GROUPS.map((g) => {
                    const members = baseTeam.squad
                      .filter((p) => p.group === g.id)
                      .sort((a, b) => b.ovr - a.ovr);
                    if (members.length === 0) return null;
                    return (
                      <div key={g.id}>
                        <p className={`text-[11px] font-semibold uppercase tracking-wider mb-1.5 ${groupAccent(g.id)}`}>
                          {g.label}
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                          {members.map((p) => {
                            const isPicked = activeTakerIds.includes(p.id);
                            const isDisabled = !isPicked && activeTakerIds.length >= 5;
                            return (
                              <button
                                key={p.id}
                                type="button"
                                disabled={isDisabled}
                                onClick={() => handleToggleTaker(p.id)}
                                className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border text-left transition-colors ${
                                  isPicked
                                    ? 'bg-amber-500/18 border-amber-400/55 text-white'
                                    : 'bg-[#0B1218]/65 border-white/8 text-slate-200 hover:border-white/25 disabled:opacity-40 disabled:cursor-not-allowed'
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="font-mono font-bold text-xs text-amber-300 w-6 shrink-0">
                                    {p.ovr}
                                  </span>
                                  <div className="min-w-0">
                                    <p className="text-xs font-medium truncate">{p.name}</p>
                                    <p className="text-[10px] text-slate-400">
                                      {p.position} · #{p.number}
                                      {p.gkStats ? ` · KIC ${p.gkStats.kicking}` : p.outfieldStats ? ` · SHO ${p.outfieldStats.sho}` : ''}
                                    </p>
                                  </div>
                                </div>
                                {isPicked && <Check className="w-3.5 h-3.5 text-amber-300 shrink-0" />}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
