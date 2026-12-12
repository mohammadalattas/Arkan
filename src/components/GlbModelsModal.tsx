import React, { useState } from 'react';
import {
  X,
  Box,
  Upload,
  Trash2,
  ExternalLink,
  CheckCircle2,
  Sparkles,
  ShieldAlert,
} from 'lucide-react';
import { CHARACTERS, CharacterId } from '../game/types';
import {
  GlbSlotMeta,
  removeCharacterGlb,
  uploadCharacterGlb,
} from '../game/glbLoader';

interface GlbModelsModalProps {
  isAdmin: boolean;
  glbMeta: Partial<Record<CharacterId, GlbSlotMeta>>;
  onModelsChanged: () => void;
  onNotify: (msg: string) => void;
  onClose: () => void;
}

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const GlbModelsModal: React.FC<GlbModelsModalProps> = ({
  isAdmin,
  glbMeta,
  onModelsChanged,
  onNotify,
  onClose,
}) => {
  const [busyId, setBusyId] = useState<CharacterId | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!isAdmin) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
        <div className="w-full max-w-md rounded-xl border border-red-500/35 bg-[#11151C] p-6 text-center shadow-2xl">
          <ShieldAlert className="mx-auto h-8 w-8 text-red-400" />
          <h2 className="mt-2 font-display text-xl font-bold text-white">
            Admin Access Required
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Only administrators can add or replace 3D character models.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="mt-4 rounded-lg bg-[#1A202C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#252D3D] cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    );
  }

  const handleFileChange = async (charId: CharacterId, file: File | null) => {
    if (!file) return;
    setError(null);
    setBusyId(charId);
    try {
      const meta = await uploadCharacterGlb(charId, file);
      onModelsChanged();
      onNotify(
        meta.hasSkeleton
          ? `Loaded rigged Meshy 3D model (${meta.boneCount} bones) for ${charId.replace('_', ' ')}!`
          : `Loaded 3D GLB model for ${charId.replace('_', ' ')}! Tip: Enable Auto-Rig in Meshy for full limb animation.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load GLB model.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRemove = async (charId: CharacterId) => {
    setBusyId(charId);
    try {
      await removeCharacterGlb(charId);
      onModelsChanged();
      onNotify('Reverted fighter to built-in portrait-sculpted 3D character.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-white/14 bg-[#11151C] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
              <Box className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-2xl font-bold tracking-wide text-white">
                Meshy 3D Character Models (.GLB)
              </h2>
              <p className="text-xs text-slate-400">
                Download your Meshy 3D sculpts as .glb (with Auto-Rig for full martial arts limb motion) and upload them here
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close 3D models modal"
            className="rounded-lg bg-[#1A202C] p-2 text-slate-300 hover:bg-[#252D3D] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-400/30 bg-amber-500/10 p-3.5 text-xs text-amber-100">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div>
              <strong className="text-white">How to get photorealistic Meshy 3D fighters:</strong>{' '}
              Open any of your 4 Meshy links below → click <strong>Rig / Auto-Rig</strong> (optional, enables live punches &amp; kicks on the Meshy skeleton) → <strong>Download .GLB</strong> → upload it into the matching fighter card. Models are saved in your browser automatically.
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-red-500/35 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {CHARACTERS.map((char) => {
              const meta = glbMeta[char.id];
              const isBusy = busyId === char.id;
              return (
                <div
                  key={char.id}
                  className="flex gap-3.5 rounded-xl border border-white/12 bg-[#151A24] p-3.5"
                >
                  <img
                    src={char.portraitUrl}
                    alt={char.name}
                    referrerPolicy="no-referrer"
                    className="h-28 w-20 shrink-0 rounded-lg border border-white/15 object-cover object-top bg-[#0E1117]"
                  />

                  <div className="flex flex-1 flex-col justify-between min-w-0">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display text-lg font-bold text-white">
                          {char.name} · {char.origin}
                        </span>
                        {meta ? (
                          <span className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                            <CheckCircle2 className="h-3 w-3" /> GLB ACTIVE
                          </span>
                        ) : (
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                            Built-In 3D
                          </span>
                        )}
                      </div>

                      {meta ? (
                        <div className="mt-1 text-[11px] text-slate-300 truncate">
                          {meta.fileName} ({formatMb(meta.sizeBytes)}) ·{' '}
                          {meta.hasSkeleton ? `Rigged (${meta.boneCount} bones)` : 'Static 3D Sculpt'}
                        </div>
                      ) : (
                        <div className="mt-1 text-[11px] text-slate-400">
                          Using built-in realistic portrait-mapped 3D rig
                        </div>
                      )}

                      <a
                        href={char.meshyShareUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-amber-400 hover:text-amber-300"
                      >
                        Open on Meshy.ai <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>

                    <div className="mt-3 flex items-center gap-2">
                      <label className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950 hover:bg-amber-400 cursor-pointer">
                        <Upload className="h-3.5 w-3.5" />
                        {isBusy ? 'Loading…' : meta ? 'Replace .GLB' : 'Upload .GLB'}
                        <input
                          type="file"
                          accept=".glb,.gltf"
                          disabled={isBusy}
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0] ?? null;
                            e.target.value = '';
                            handleFileChange(char.id, f);
                          }}
                        />
                      </label>

                      {meta && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleRemove(char.id)}
                          title="Revert to built-in 3D fighter"
                          className="rounded-lg border border-red-500/35 bg-red-500/15 p-1.5 text-red-300 hover:bg-red-500/25 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
