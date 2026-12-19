import React, { useEffect, useState } from 'react';
import { X, Trophy, Megaphone, Flag, Music, RefreshCw, AlertOctagon } from 'lucide-react';
import { isFirestoreReadQuotaExceeded } from '../firebase';
import { formatUsd, getCountryOption, PlayerProfile } from '../game/types';
import { fetchChampionRankings } from '../services/firestoreService';
import { SafeMediaImage } from './SafeMediaImage';

interface RankingsModalProps {
  currentUid: string | null;
  onSponsorPlayer: (target: PlayerProfile) => void;
  onReportTarget: (params: {
    targetType: 'flag' | 'song';
    targetId: string;
    targetOwnerName: string;
    previewUrl: string;
  }) => void;
  onClose: () => void;
}

export const RankingsModal: React.FC<RankingsModalProps> = ({
  currentUid,
  onSponsorPlayer,
  onReportTarget,
  onClose,
}) => {
  const [players, setPlayers] = useState<PlayerProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadRankings = async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await fetchChampionRankings();
      setPlayers(list);
    } catch {
      setError('Could not load global champion rankings right now.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRankings();
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-white/14 bg-[#11151C] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
              <Trophy className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-2xl font-bold tracking-wide text-white">
                Global Champion Ranking Board
              </h2>
              <p className="text-xs text-slate-400">
                World standings by country · Sponsor top fighters or report inappropriate custom flags &amp; entrance songs
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadRankings}
              className="flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#181D27] px-3 py-2 text-xs font-medium text-slate-200 hover:bg-[#222938] cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5 text-amber-400" />
              Refresh
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close rankings"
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
              Loading champion standings…
            </div>
          ) : error ? (
            <div className="rounded-lg border border-red-500/35 bg-red-500/10 p-4 text-center text-xs text-red-300">
              {error}
            </div>
          ) : players.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">
              {isFirestoreReadQuotaExceeded()
                ? 'Leaderboard reads are temporarily paused under Firebase’s free daily quota (resets automatically at midnight Pacific). Solo AI & Online PvP remain active!'
                : 'No ranked fighters yet. Sign in with Google and win a match to claim #1!'}
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-white/10">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/10 bg-[#171C26] text-slate-400">
                  <tr>
                    <th className="px-3 py-2.5 font-medium">Rank</th>
                    <th className="px-3 py-2.5 font-medium">Fighter</th>
                    <th className="px-3 py-2.5 font-medium">Country</th>
                    <th className="px-3 py-2.5 text-right font-medium">Points</th>
                    <th className="px-3 py-2.5 text-right font-medium">W / L</th>
                    <th className="px-3 py-2.5 text-right font-medium">KOs</th>
                    <th className="px-3 py-2.5 text-right font-medium">Breaks</th>
                    <th className="px-3 py-2.5 text-right font-medium">Ad Price</th>
                    <th className="px-3 py-2.5 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/8 bg-[#12161F]">
                  {players.map((p, i) => {
                    const country = getCountryOption(p.countryCode);
                    const isSelf = p.uid === currentUid;
                    const hasCustomFlag = p.flagStatus === 'active' && Boolean(p.flagImageUrl);
                    const hasCustomSong = p.songStatus === 'active' && Boolean(p.entranceSongUrl);
                    return (
                      <tr key={p.uid} className={isSelf ? 'bg-amber-500/10' : 'hover:bg-white/[0.02]'}>
                        <td className="px-3 py-2.5 font-mono-nums font-bold text-amber-400">
                          #{i + 1}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-2">
                            {hasCustomFlag ? (
                              <SafeMediaImage
                                src={p.flagImageUrl}
                                alt={`${p.displayName} custom flag`}
                                className="h-5 w-8 rounded border border-white/15 object-contain bg-[#181D27]"
                                fallback={<span className="text-base">{country.flag}</span>}
                              />
                            ) : (
                              <span className="text-base">{country.flag}</span>
                            )}
                            <div>
                              <div className="font-semibold text-white">
                                {p.displayName}
                                {isSelf && (
                                  <span className="ml-1.5 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300">
                                    You
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-400">
                                Walkout: {p.songStatus === 'active' ? p.entranceSongTitle : 'Default Anthem'}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-slate-200 whitespace-nowrap">
                          <span className="mr-1.5">{country.flag}</span>
                          {p.countryName || country.name} ({country.code})
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono-nums font-bold text-amber-300">
                          {p.points}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono-nums text-slate-200">
                          {p.wins} / {p.losses}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono-nums text-slate-200">
                          {p.kos}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono-nums text-red-400">
                          {p.limbsBroken}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono-nums text-emerald-400">
                          ${formatUsd(p.adSlotPriceUsd)}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            {!isSelf && (
                              <button
                                type="button"
                                onClick={() => onSponsorPlayer(p)}
                                className="inline-flex items-center gap-1 rounded bg-amber-500/18 px-2 py-1 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/30 cursor-pointer"
                              >
                                <Megaphone className="h-3 w-3" />
                                Sponsor
                              </button>
                            )}
                            {hasCustomFlag && !isSelf && (
                              <button
                                type="button"
                                title="Report custom flag for nudity or bad language"
                                onClick={() =>
                                  onReportTarget({
                                    targetType: 'flag',
                                    targetId: p.uid,
                                    targetOwnerName: p.displayName,
                                    previewUrl: p.flagImageUrl,
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded border border-red-500/30 bg-red-500/10 px-2 py-1 text-[11px] text-red-300 hover:bg-red-500/20 cursor-pointer"
                              >
                                <Flag className="h-3 w-3" />
                                <AlertOctagon className="h-3 w-3" />
                              </button>
                            )}
                            {hasCustomSong && !isSelf && (
                              <button
                                type="button"
                                title="Report custom entrance audio for bad language"
                                onClick={() =>
                                  onReportTarget({
                                    targetType: 'song',
                                    targetId: p.uid,
                                    targetOwnerName: p.displayName,
                                    previewUrl: p.entranceSongUrl,
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded border border-red-500/30 bg-red-500/10 px-2 py-1 text-[11px] text-red-300 hover:bg-red-500/20 cursor-pointer"
                              >
                                <Music className="h-3 w-3" />
                                <AlertOctagon className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
