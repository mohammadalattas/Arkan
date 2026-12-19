import React, { useState } from 'react';
import { X, RotateCcw, Home, Play, Film, Flag, Music, Swords, Monitor, Smartphone } from 'lucide-react';
import { CareerStats, FighterHUDState, getCountryOption } from '../game/types';
import { SafeMediaImage } from './SafeMediaImage';

const PC_CONTROL_ROWS: Array<{ key: string; action: string }> = [
  { key: 'W / S / A / D', action: 'Move Forward / Back / Strafe Left & Right' },
  { key: 'S (Tap)', action: 'Stop sprint / cancel attack windup' },
  { key: 'Mouse Look', action: '360° aim (Click arena to lock · aim up for HEAD)' },
  { key: 'Right Click', action: 'Attack targeted fighter directly' },
  { key: 'Q', action: 'Left hand punch (style-authentic technique)' },
  { key: 'E', action: 'Right hand punch (style-authentic technique)' },
  { key: 'F', action: 'Kick (Muay Thai shin, Shaolin crescent, Capoeira Meia Lua, Karate Mawashi)' },
  { key: 'Shift', action: 'Block while moving (1–2 HP chip dmg) or escape capture' },
  { key: 'Shift + C', action: 'Capture attacking or grounded limb (standing or on ground)' },
  { key: 'V', action: 'Break captured limb within 2s (standing or on ground · instant KO)' },
  { key: 'Space', action: 'Big jump attack forward (or back-off leap with S)' },
  { key: 'R', action: 'Stand up when knocked down' },
  { key: '1 – 4', action: 'Switch style (1 Muay Thai · 2 Shaolin · 3 Capoeira · 4 Karate)' },
  { key: 'T', action: 'The Town: Switch control (Master / Attacker / Defender)' },
  { key: 'B', action: 'Toggle run / sprint' },
  { key: 'P', action: 'Toggle scoreboard' },
  { key: 'Tab', action: 'Toggle this guide' },
];

const MOBILE_CONTROL_ROWS: Array<{ key: string; action: string }> = [
  { key: 'Left Joystick', action: 'Move forward, back, and strafe in any direction (W/A/S/D)' },
  { key: 'Slide Screen', action: 'Drag anywhere on open screen to rotate 360° camera' },
  { key: 'AIM Circle', action: 'Hold to lock onto nearest target, then slide onto any attack or release' },
  { key: 'L PUNCH / R PUNCH', action: 'Tap or slide from AIM for left or right hand strikes' },
  { key: 'KICK', action: 'Tap or slide from AIM for your style kick' },
  { key: 'BLOCK', action: 'Hold to block (1–2 HP chip dmg), track nearest target, or escape capture' },
  { key: 'CATCH', action: 'Tap or slide from AIM to capture an attacking or grounded limb' },
  { key: 'BREAK', action: 'Tap within 2s of a capture to break the limb (instant KO)' },
  { key: 'JUMP', action: 'Tap or slide from AIM for a forward jump stomp (or leap back)' },
  { key: 'RUN', action: 'Toggle sprint on or off (above left joystick)' },
  { key: 'STOP', action: 'Stop sprint / cancel attack windup immediately' },
  { key: 'STAND', action: 'Stand back up when knocked down (lights up amber)' },
  { key: 'SWAP', action: 'The Town: Switch control (Master / Attacker / Defender)' },
  { key: 'Top Style / Cam', action: 'Switch fighting style (1–4) or toggle 1P / 3P view' },
];

export const ControlsModal: React.FC<{
  onClose: () => void;
  defaultMode?: 'pc' | 'mobile';
}> = ({ onClose, defaultMode = 'pc' }) => {
  const [guideMode, setGuideMode] = useState<'pc' | 'mobile'>(defaultMode);
  const rows = guideMode === 'pc' ? PC_CONTROL_ROWS : MOBILE_CONTROL_ROWS;
  const isMobileGuide = guideMode === 'mobile';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="w-full max-w-3xl bg-[#11151C] border border-white/14 rounded-xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-white/10">
          <div>
            <h2 className="font-display text-2xl font-bold text-white tracking-wide">
              Combat Guide &amp; Controls
            </h2>
            <p className="text-xs text-slate-400">
              {isMobileGuide
                ? 'Touch screen controls & combat rules'
                : 'Press Tab or Esc to close'}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg border border-white/12 bg-[#0B0E14] p-0.5">
              <button
                type="button"
                onClick={() => setGuideMode('pc')}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  guideMode === 'pc'
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Monitor className="w-3.5 h-3.5" />
                PC Mode
              </button>
              <button
                type="button"
                onClick={() => setGuideMode('mobile')}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  guideMode === 'mobile'
                    ? 'bg-sky-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                Mobile Mode
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close controls"
              className="p-2 rounded-lg bg-[#1a202c] hover:bg-[#252d3d] text-slate-300 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-5">
          <div>
            <h3
              className={`text-xs font-semibold mb-2.5 tracking-wide ${
                isMobileGuide ? 'text-sky-400' : 'text-amber-400'
              }`}
            >
              {isMobileGuide ? 'Mobile Touch Controls' : 'PC Key Bindings'}
            </h3>
            <div className="divide-y divide-white/8 border border-white/10 rounded-lg overflow-hidden">
              {rows.map((row) => (
                <div
                  key={row.key}
                  className="flex items-center justify-between gap-3 px-3 py-2 bg-[#151a24] text-xs"
                >
                  <span
                    translate="no"
                    className={`notranslate font-mono-nums font-bold whitespace-nowrap ${
                      isMobileGuide ? 'text-sky-300' : 'text-amber-400'
                    }`}
                  >
                    {row.key}
                  </span>
                  <span className="text-slate-200 text-right">{row.action}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-3">
            <h3
              className={`text-xs font-semibold tracking-wide ${
                isMobileGuide ? 'text-sky-400' : 'text-amber-400'
              }`}
            >
              Arkan Damage &amp; Finisher Rules
            </h3>
            <div className="space-y-2.5 text-xs text-slate-300 leading-relaxed bg-[#151a24] border border-white/10 rounded-lg p-4">
              <p>
                <strong className="text-white">Doubling Streak Damage &amp; Low Block Chip:</strong>{' '}
                Your first unblocked strike takes 1 HP. Every consecutive hit in a row doubles the
                previous damage (1 → 2 → 4 → 8 → 16 → 32 → 64). Blocking resets the streak and
                reduces damage to very low chip damage (1 HP melee, 2 HP jump stomp).
              </p>
              <p>
                <strong className="text-white">2x Headshot Knockdown:</strong>{' '}
                {isMobileGuide
                  ? 'Slide the camera slightly upward or hold AIM to land headshots.'
                  : 'Aim high with the mouse to land headshots.'}{' '}
                Two headshots knock the fighter flat onto the ground and deal 25% max health damage.{' '}
                {isMobileGuide ? (
                  <>
                    Tap <span className="text-sky-300 font-mono-nums">STAND</span> to get back up.
                  </>
                ) : (
                  <>
                    Press <span className="text-amber-400 font-mono-nums">R</span> to stand back up.
                  </>
                )}
              </p>
              <p>
                <strong className="text-white">Jump Stomp &amp; Face Finisher:</strong> Jumping onto
                an opponent&apos;s body (
                {isMobileGuide ? (
                  <span className="text-sky-300 font-mono-nums">JUMP</span>
                ) : (
                  <span className="text-amber-400 font-mono-nums">Space</span>
                )}
                ) deals 25% health unless blocked (2 HP chip if blocked). Jumping onto a downed
                fighter&apos;s <strong className="text-red-400">face</strong> ends the fight
                immediately unless they hold{' '}
                {isMobileGuide ? (
                  <span className="text-sky-300 font-mono-nums">BLOCK</span>
                ) : (
                  <span className="text-amber-400 font-mono-nums">Shift</span>
                )}{' '}
                to block!
              </p>
              <p>
                <strong className="text-white">Capture &amp; Break (Standing or On Ground):</strong>{' '}
                {isMobileGuide ? (
                  <>
                    Tap <span className="text-sky-300 font-mono-nums">CATCH</span> whether standing
                    or downed on the ground to catch an incoming attack or grab a limb. Tap{' '}
                    <span className="text-sky-300 font-mono-nums">BREAK</span> within 2 seconds to
                    break it for an instant KO. If captured, hold{' '}
                    <span className="text-sky-300 font-mono-nums">BLOCK</span> to release.
                  </>
                ) : (
                  <>
                    Press <span className="text-amber-400 font-mono-nums">Shift + C</span> whether
                    standing or downed on the ground to catch an incoming attack or grab a downed
                    opponent&apos;s limb. Press{' '}
                    <span className="text-amber-400 font-mono-nums">V</span> within 2 seconds to
                    break the limb and drain all remaining health! If captured, press{' '}
                    <span className="text-amber-400 font-mono-nums">Shift</span> to release.
                  </>
                )}
              </p>
              <p>
                <strong className="text-white">The Town (2v2 Dojos):</strong> Two allied Dojos fight
                together against two rival Dojos. Step inside either allied Hospital to heal with
                your Healer, protect your Master (losing your Master ends your match), and{' '}
                {isMobileGuide ? (
                  <>
                    tap <span className="text-sky-300 font-mono-nums">SWAP</span>
                  </>
                ) : (
                  <>
                    press <span className="text-amber-400 font-mono-nums">T</span>
                  </>
                )}{' '}
                to switch between your Master, Attackers, and Defenders.
              </p>
            </div>
            {isMobileGuide && (
              <div className="rounded-lg border border-sky-500/25 bg-sky-950/25 px-3.5 py-2.5 text-[11px] text-sky-200 leading-relaxed">
                <strong className="text-white">Quick Tip:</strong> You can tap any attack button
                directly with your thumb, or hold <span className="font-mono-nums font-bold">AIM</span>{' '}
                in the corner and slide onto <span className="font-mono-nums font-bold">BLOCK</span>,{' '}
                <span className="font-mono-nums font-bold">KICK</span>,{' '}
                <span className="font-mono-nums font-bold">L PUNCH</span>,{' '}
                <span className="font-mono-nums font-bold">R PUNCH</span>,{' '}
                <span className="font-mono-nums font-bold">CATCH</span>,{' '}
                <span className="font-mono-nums font-bold">BREAK</span>, or{' '}
                <span className="font-mono-nums font-bold">JUMP</span> in one motion.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export const ScoreboardModal: React.FC<{
  fighters: FighterHUDState[];
  career: CareerStats;
  onClose: () => void;
}> = ({ fighters, career, onClose }) => {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="w-full max-w-2xl bg-[#11151C] border border-white/14 rounded-xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div>
            <h2 className="font-display text-2xl font-bold text-white tracking-wide">
              Arena Scoreboard
            </h2>
            <p className="text-xs text-slate-400">Press P or Esc to close</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close scoreboard"
            className="p-2 rounded-lg bg-[#1a202c] hover:bg-[#252d3d] text-slate-300 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {fighters.length > 0 && (
            <div>
              <h3 className="text-xs font-semibold text-amber-400 mb-2">Current Match</h3>
              <div className="border border-white/10 rounded-lg overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#171c26] text-slate-400 border-b border-white/10">
                    <tr>
                      <th className="py-2.5 px-3 font-medium">Fighter</th>
                      <th className="py-2.5 px-3 font-medium text-right">HP</th>
                      <th className="py-2.5 px-3 font-medium text-right">Damage</th>
                      <th className="py-2.5 px-3 font-medium text-right">Headshots</th>
                      <th className="py-2.5 px-3 font-medium text-right">Breaks</th>
                      <th className="py-2.5 px-3 font-medium text-right">KOs</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/8 bg-[#12161f]">
                    {fighters.map((f) => {
                      const c = getCountryOption(f.countryCode || 'US');
                      return (
                        <tr key={f.id} className={f.isPlayer ? 'bg-amber-500/8' : ''}>
                          <td className="py-2.5 px-3 font-medium text-white">
                            <span className="mr-1.5">{c.flag}</span>
                            {f.name}{' '}
                            <span className="text-slate-400 font-normal">
                              ({f.isPlayer ? 'You' : c.code})
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-nums text-slate-200">
                            {f.hp}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-nums text-slate-200">
                            {f.damageDealt}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-nums text-amber-400">
                            {f.headshotsLanded}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-nums text-red-400">
                            {f.limbsBroken}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-nums font-bold text-white">
                            {f.kos}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div>
            <h3 className="text-xs font-semibold text-amber-400 mb-2">Career Record</h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {[
                { label: 'Wins / Losses', value: `${career.wins} / ${career.losses}` },
                { label: 'Total KOs', value: `${career.totalKOs}` },
                { label: 'Limbs Broken', value: `${career.limbBreaks}` },
                { label: 'Peak Streak Hit', value: `${career.highestStreakDamage} HP` },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="bg-[#151a24] border border-white/10 rounded-lg px-3.5 py-3"
                >
                  <div className="text-[11px] text-slate-400">{stat.label}</div>
                  <div className="font-mono-nums text-lg font-bold text-white mt-0.5">
                    {stat.value}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export const PauseModal: React.FC<{
  onResume: () => void;
  onRestart: () => void;
  onOpenControls: () => void;
  onReturnTitle: () => void;
}> = ({ onResume, onRestart, onOpenControls, onReturnTitle }) => {
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-sm bg-[#11151C] border border-white/14 rounded-xl p-6 shadow-2xl text-center">
        <h2 className="font-display text-3xl font-extrabold text-white tracking-wider">PAUSED</h2>
        <p className="text-xs text-slate-400 mt-1">Match suspended</p>

        <div className="mt-5 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onResume}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm cursor-pointer"
          >
            <Play className="w-4 h-4" /> Resume Fight
          </button>
          <button
            type="button"
            onClick={onRestart}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#1a202c] hover:bg-[#252d3d] text-white text-sm font-medium border border-white/10 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" /> Restart Match
          </button>
          <button
            type="button"
            onClick={onOpenControls}
            className="w-full py-2.5 px-4 rounded-lg bg-[#1a202c] hover:bg-[#252d3d] text-slate-200 text-sm font-medium border border-white/10 cursor-pointer"
          >
            Control Keys
          </button>
          <button
            type="button"
            onClick={onReturnTitle}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#151922] hover:bg-[#1e2430] text-slate-300 text-sm font-medium border border-white/10 cursor-pointer"
          >
            <Home className="w-4 h-4" /> Change Fighter / Arena
          </button>
        </div>
      </div>
    </div>
  );
};

export const GameOverModal: React.FC<{
  playerWon: boolean;
  winnerText: string;
  winnerReason: string;
  winnerCountryCode?: string;
  winnerFlagUrl?: string;
  winnerSongTitle?: string;
  recordedSaved?: boolean;
  isPvpOrSpectate?: boolean;
  fighters: FighterHUDState[];
  onRematch: () => void;
  onOpenMultiplayer?: () => void;
  onReturnTitle: () => void;
}> = ({
  playerWon,
  winnerText,
  winnerReason,
  winnerCountryCode,
  winnerFlagUrl,
  winnerSongTitle,
  recordedSaved,
  isPvpOrSpectate,
  fighters,
  onRematch,
  onOpenMultiplayer,
  onReturnTitle,
}) => {
  const player = fighters.find((f) => f.isPlayer);
  const country = getCountryOption(winnerCountryCode || 'US');

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4">
      <div className="w-full max-w-md bg-[#11151C] border border-white/14 rounded-xl p-6 shadow-2xl text-center">
        {/* Winner Flag Banner */}
        <div className="mb-3 flex flex-col items-center gap-2">
          {winnerFlagUrl ? (
            <SafeMediaImage
              src={winnerFlagUrl}
              alt="Winner custom flag"
              className="h-16 w-28 rounded-lg border border-amber-400/50 object-contain bg-[#0E1117]"
              fallback={
                <div className="flex items-center gap-2 rounded-lg border border-white/12 bg-[#161B25] px-3 py-1.5 text-sm text-white">
                  <span className="text-xl">{country.flag}</span>
                  <span className="font-semibold">{country.name}</span>
                </div>
              }
            />
          ) : (
            <div className="flex items-center gap-2 rounded-lg border border-white/12 bg-[#161B25] px-3 py-1.5 text-sm text-white">
              <span className="text-xl">{country.flag}</span>
              <span className="font-semibold">{country.name}</span>
            </div>
          )}
        </div>

        <div
          className={`font-display text-4xl font-extrabold tracking-wider ${
            playerWon ? 'text-amber-400' : 'text-red-500'
          }`}
        >
          {winnerText}
        </div>
        <p className="text-sm text-slate-300 mt-1.5">{winnerReason}</p>

        {winnerSongTitle && (
          <div className="mt-2 inline-flex items-center gap-1.5 rounded-md border border-sky-400/25 bg-sky-500/10 px-2.5 py-1 text-[11px] text-sky-300">
            <Music className="h-3 w-3" />
            Victory Anthem: {winnerSongTitle}
          </div>
        )}

        {recordedSaved && (
          <div className="mt-2 flex items-center justify-center gap-1.5 text-[11px] text-emerald-400">
            <Film className="h-3.5 w-3.5" />
            Recorded automatically for Spectators in Watch Games
          </div>
        )}

        {player && (
          <div className="grid grid-cols-3 gap-2.5 mt-4">
            <div className="bg-[#161b25] border border-white/10 rounded-lg py-2.5 px-2">
              <div className="text-[11px] text-slate-400">Damage</div>
              <div className="font-mono-nums text-lg font-bold text-white">
                {player.damageDealt}
              </div>
            </div>
            <div className="bg-[#161b25] border border-white/10 rounded-lg py-2.5 px-2">
              <div className="text-[11px] text-slate-400">Headshots</div>
              <div className="font-mono-nums text-lg font-bold text-amber-400">
                {player.headshotsLanded}
              </div>
            </div>
            <div className="bg-[#161b25] border border-white/10 rounded-lg py-2.5 px-2">
              <div className="text-[11px] text-slate-400">Limb Breaks</div>
              <div className="font-mono-nums text-lg font-bold text-red-400">
                {player.limbsBroken}
              </div>
            </div>
          </div>
        )}

        <div className="mt-6 flex items-center gap-2.5">
          {!isPvpOrSpectate && (
            <button
              type="button"
              onClick={onRematch}
              className="flex-1 flex items-center justify-center gap-2 py-3 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-display text-xl font-extrabold tracking-wider cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" /> REMATCH
            </button>
          )}
          {isPvpOrSpectate && onOpenMultiplayer && (
            <button
              type="button"
              onClick={onOpenMultiplayer}
              className="flex-1 flex items-center justify-center gap-2 py-3 px-4 rounded-lg bg-red-600 hover:bg-red-500 text-white font-semibold text-sm cursor-pointer"
            >
              <Swords className="w-4 h-4" /> PvP Lobby
            </button>
          )}
          <button
            type="button"
            onClick={onReturnTitle}
            className="flex-1 flex items-center justify-center gap-2 py-3 px-4 rounded-lg bg-[#1a202c] hover:bg-[#252d3d] text-white font-semibold text-sm border border-white/12 cursor-pointer"
          >
            <Home className="w-4 h-4" /> Arena Select
          </button>
        </div>
      </div>
    </div>
  );
};
