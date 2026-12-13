import React, { useEffect, useState } from 'react';
import { X, Film, Play, RefreshCw, Clock, Swords } from 'lucide-react';
import { isFirestoreReadQuotaExceeded } from '../firebase';
import {
  getArenaConfig,
  getCharacterConfig,
  getCountryOption,
  getReplayRemainingLabel,
  RecordedMatch,
} from '../game/types';
import { fetchRecordedMatches } from '../services/firestoreService';

interface ReplaysModalProps {
  onWatchReplay: (match: RecordedMatch) => void;
  onClose: () => void;
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export const ReplaysModal: React.FC<ReplaysModalProps> = ({ onWatchReplay, onClose }) => {
  const [matches, setMatches] = useState<RecordedMatch[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadMatches = async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await fetchRecordedMatches();
      setMatches(list);
    } catch {
      setError('Could not load recorded spectator games right now.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMatches();
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-white/14 bg-[#11151C] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-500/15 text-sky-400">
              <Film className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-2xl font-bold tracking-wide text-white">
                Recorded Spectator Games
              </h2>
              <p className="text-xs text-slate-400">
                Completed matches stay available for 24 hours, then are automatically deleted from the database
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadMatches}
              className="flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#181D27] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-[#222938] cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5 text-amber-400" />
              Refresh
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close recorded games"
              className="rounded-lg bg-[#1A202C] p-2 text-slate-300 hover:bg-[#252D3D] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5">
          {loading ? (
            <div className="py-12 text-center text-xs text-slate-400">
              Loading recorded 3D matches…
            </div>
          ) : error ? (
            <div className="rounded-lg border border-red-500/35 bg-red-500/10 p-4 text-center text-xs text-red-300">
              {error}
            </div>
          ) : matches.length === 0 ? (
            <div className="rounded-xl border border-white/10 bg-[#151A24] p-10 text-center">
              <Film className="mx-auto h-8 w-8 text-slate-500" />
              <div className="mt-2 font-display text-lg font-bold text-white">
                {isFirestoreReadQuotaExceeded()
                  ? 'Replay Archive Resting (Firebase Free Limit)'
                  : 'No Recorded Matches Yet'}
              </div>
              <p className="mt-1 text-xs text-slate-400">
                {isFirestoreReadQuotaExceeded()
                  ? 'Saved replay reads reset automatically at midnight Pacific under Firebase’s free daily tier. Live PvP Spectating and Solo AI remain active!'
                  : 'Sign in with Google and finish a solo or PvP fight — it will automatically appear here for all spectators!'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {matches.map((m) => {
                const winnerCountry = getCountryOption(m.winnerCountry);
                const winnerChar = getCharacterConfig(m.winnerCharacter);
                const arenaCfg = getArenaConfig(m.arena);
                return (
                  <div
                    key={m.id}
                    className="flex flex-col justify-between rounded-xl border border-white/12 bg-[#151A24] p-4"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <img
                            src={winnerChar.portraitUrl}
                            alt={winnerChar.name}
                            referrerPolicy="no-referrer"
                            className="h-12 w-12 shrink-0 rounded-lg border border-white/15 object-cover object-top bg-[#0E1117]"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-base">{winnerCountry.flag}</span>
                              <span className="font-display text-lg font-bold text-white truncate">
                                {m.winnerName} Won
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-400 truncate">
                              {arenaCfg.name} ·{' '}
                              {m.mode === '1v1' ? '1v1 Duel' : m.mode === '2v2' ? '2v2 Ring' : '4-Way FFA'} ·{' '}
                              {m.isPvp ? 'Online PvP' : 'Arena Match'}
                            </div>
                          </div>
                        </div>

                        <span className="flex items-center gap-1 rounded bg-[#0E1117] px-2 py-1 font-mono-nums text-[11px] text-slate-300 shrink-0">
                          <Clock className="h-3 w-3 text-amber-400" />
                          {formatDuration(m.durationSec)}
                        </span>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-1.5">
                        {m.participants.map((p) => {
                          const c = getCountryOption(p.countryCode);
                          return (
                            <span
                              key={p.id}
                              className="inline-flex items-center gap-1 rounded bg-[#0E1117] border border-white/8 px-2 py-0.5 text-[11px] text-slate-300"
                            >
                              <span>{c.flag}</span>
                              <span>{p.name}</span>
                            </span>
                          );
                        })}
                      </div>
                    </div>

                    <div className="mt-4 flex items-center justify-between border-t border-white/8 pt-3">
                      <span className="flex items-center gap-1.5 text-[11px] text-slate-400">
                        <Swords className="h-3.5 w-3.5 text-amber-400" />
                        <span>{m.replayFrames.length} frames</span>
                        {getReplayRemainingLabel(m) && (
                          <span className="rounded bg-[#0E1117] px-1.5 py-0.5 text-[10px] text-sky-300">
                            {getReplayRemainingLabel(m)}
                          </span>
                        )}
                      </span>
                      <button
                        type="button"
                        onClick={() => onWatchReplay(m)}
                        className="flex items-center gap-1.5 rounded-lg bg-sky-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-sky-400 cursor-pointer"
                      >
                        <Play className="h-3.5 w-3.5" />
                        Watch 3D Replay
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
