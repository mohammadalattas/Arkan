import {
  ArenaId,
  CharacterId,
  FightStyleId,
  GlbSlotId,
  MatchModeId,
  PlayerProfile,
  PvpCombatEvent,
  PvpFighterSyncState,
  RoomState,
  RoomSummary,
} from '../game/types';
import { normalizeFlexibleHttpsUrl } from '../game/mediaUrl';

export interface ServerGlbModelSummary {
  characterId: GlbSlotId;
  fileName: string;
  sizeBytes: number;
  version: number;
  hasSkeleton: boolean;
  boneCount: number;
  updatedByUid?: string;
  updatedByName: string;
  updatedAt: number;
  url: string;
}

export interface ServerGlbDeletedEntry {
  characterId: GlbSlotId;
  deletedAt: number;
}

export interface MultiplayerCallbacks {
  onConnected?: (clientId: string) => void;
  onDisconnected?: () => void;
  onRoomsList?: (rooms: RoomSummary[]) => void;
  onRoomJoined?: (seatIndex: number, isSpectator: boolean, room: RoomState) => void;
  onRoomState?: (room: RoomState) => void;
  onRoomClosed?: (reason: string, finished?: boolean) => void;
  onMatchStart?: (room: RoomState) => void;
  onPvpSnapshot?: (fighters: PvpFighterSyncState[]) => void;
  onPvpEvent?: (event: PvpCombatEvent) => void;
  onMatchEnded?: (winnerText: string, winnerReason: string) => void;
  onGlbModelsUpdated?: (
    models: ServerGlbModelSummary[],
    deletedModels?: ServerGlbDeletedEntry[],
  ) => void;
  onError?: (message: string) => void;
}

function resolveWebSocketUrl(rawConfigured: string): {
  url: string | null;
  missingExternalConfig: boolean;
} {
  const trimmed = rawConfigured.trim();
  if (trimmed) {
    const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)
      ? trimmed
      : `wss://${trimmed}`;
    try {
      const parsed = new URL(withScheme);
      if (parsed.protocol === 'https:') {
        parsed.protocol = 'wss:';
      } else if (parsed.protocol === 'http:') {
        parsed.protocol = 'ws:';
      } else if (parsed.protocol !== 'wss:' && parsed.protocol !== 'ws:') {
        return { url: null, missingExternalConfig: true };
      }
      if (!parsed.pathname || parsed.pathname === '/') {
        parsed.pathname = '/ws';
      }
      return { url: parsed.toString(), missingExternalConfig: false };
    } catch {
      return { url: null, missingExternalConfig: true };
    }
  }

  // GitHub Pages serves static files only and cannot accept same-origin WebSockets
  const host = window.location.hostname.toLowerCase();
  if (host.endsWith('.github.io')) {
    return { url: null, missingExternalConfig: true };
  }

  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return {
    url: `${protocol}//${window.location.host}/ws`,
    missingExternalConfig: false,
  };
}

export function resolveServerHttpUrl(apiPath: string): string | null {
  const normalizedPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  const rawConfigured = String(import.meta.env.VITE_WS_URL || '').trim();
  if (rawConfigured) {
    const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(rawConfigured)
      ? rawConfigured
      : `https://${rawConfigured}`;
    try {
      const parsed = new URL(withScheme);
      if (parsed.protocol === 'wss:') parsed.protocol = 'https:';
      else if (parsed.protocol === 'ws:') parsed.protocol = 'http:';
      return `${parsed.origin}${normalizedPath}`;
    } catch {
      return null;
    }
  }
  if (typeof window === 'undefined') return null;
  if (window.location.hostname.toLowerCase().endsWith('.github.io')) {
    return null;
  }
  return `${window.location.origin}${normalizedPath}`;
}

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private callbacks: MultiplayerCallbacks = {};
  private reconnectTimer: number | null = null;
  private reconnectAttempt = 0;
  private closedManually = false;
  private missingExternalConfig = false;
  private activeUrl: string | null = null;
  public clientId: string | null = null;

  public setCallbacks(cb: MultiplayerCallbacks): void {
    this.callbacks = cb;
  }

  public isMissingExternalWsConfig(): boolean {
    return this.missingExternalConfig;
  }

  public getActiveWsUrl(): string | null {
    return this.activeUrl;
  }

  public connect(): void {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.closedManually = false;
    const configuredWsUrl = String(import.meta.env.VITE_WS_URL || '');
    const resolved = resolveWebSocketUrl(configuredWsUrl);
    this.missingExternalConfig = resolved.missingExternalConfig;
    this.activeUrl = resolved.url;

    if (!resolved.url) {
      this.callbacks.onDisconnected?.();
      return;
    }

    try {
      const ws = new WebSocket(resolved.url);
      this.ws = ws;

      ws.onmessage = (ev) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(ev.data);
        } catch {
          return;
        }

        switch (msg.type) {
          case 'welcome':
            this.reconnectAttempt = 0;
            this.clientId = String(msg.clientId || '');
            this.callbacks.onConnected?.(this.clientId);
            if (Array.isArray(msg.rooms)) {
              this.callbacks.onRoomsList?.(msg.rooms as RoomSummary[]);
            }
            if (Array.isArray(msg.glbModels)) {
              this.callbacks.onGlbModelsUpdated?.(
                msg.glbModels as ServerGlbModelSummary[],
                Array.isArray(msg.deletedGlbModels)
                  ? (msg.deletedGlbModels as ServerGlbDeletedEntry[])
                  : undefined,
              );
            }
            break;
          case 'rooms:list':
            if (Array.isArray(msg.rooms)) {
              this.callbacks.onRoomsList?.(msg.rooms as RoomSummary[]);
            }
            break;
          case 'glb:updated':
            if (Array.isArray(msg.models)) {
              this.callbacks.onGlbModelsUpdated?.(
                msg.models as ServerGlbModelSummary[],
                Array.isArray(msg.deletedModels)
                  ? (msg.deletedModels as ServerGlbDeletedEntry[])
                  : undefined,
              );
            }
            break;
          case 'room:joined':
            this.callbacks.onRoomJoined?.(
              Number(msg.seatIndex ?? -1),
              Boolean(msg.isSpectator),
              msg.room as RoomState,
            );
            break;
          case 'room:state':
            this.callbacks.onRoomState?.(msg.room as RoomState);
            break;
          case 'room:closed':
            this.callbacks.onRoomClosed?.(
              String(msg.reason || 'Room closed'),
              Boolean(msg.finished),
            );
            break;
          case 'match:start':
            this.callbacks.onMatchStart?.(msg.room as RoomState);
            break;
          case 'pvp:snapshot':
            if (Array.isArray(msg.fighters)) {
              this.callbacks.onPvpSnapshot?.(msg.fighters as PvpFighterSyncState[]);
            }
            break;
          case 'pvp:event':
            if (msg.event) {
              this.callbacks.onPvpEvent?.(msg.event as PvpCombatEvent);
            }
            break;
          case 'match:ended':
            this.callbacks.onMatchEnded?.(
              String(msg.winnerText || 'Match Finished'),
              String(msg.winnerReason || ''),
            );
            break;
          case 'error':
            this.callbacks.onError?.(String(msg.message || 'Server error'));
            break;
        }
      };

      ws.onclose = () => {
        this.ws = null;
        this.callbacks.onDisconnected?.();
        if (!this.closedManually) {
          const delayMs = Math.min(10000, 2500 + this.reconnectAttempt * 1500);
          this.reconnectAttempt += 1;
          this.reconnectTimer = window.setTimeout(() => this.connect(), delayMs);
        }
      };

      ws.onerror = () => {
        // Handled by onclose reconnect
      };
    } catch {
      // Ignore connection setup error; will retry
    }
  }

  public disconnect(): void {
    this.closedManually = true;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.ws?.close();
    this.ws = null;
  }

  private send(payload: unknown): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  public requestRooms(): void {
    this.send({ type: 'rooms:get' });
  }

  public createRoom(params: {
    roomName: string;
    arena: ArenaId;
    mode: MatchModeId;
    profile: PlayerProfile;
  }): void {
    this.send({
      type: 'room:create',
      roomName: params.roomName,
      arena: params.arena,
      mode: params.mode,
      profile: {
        uid: params.profile.uid,
        displayName: params.profile.displayName,
        countryCode: params.profile.countryCode,
        countryName: params.profile.countryName,
        flagImageUrl:
          params.profile.flagStatus === 'active'
            ? normalizeFlexibleHttpsUrl(params.profile.flagImageUrl)
            : '',
        entranceSongUrl:
          params.profile.songStatus === 'active'
            ? normalizeFlexibleHttpsUrl(params.profile.entranceSongUrl)
            : '',
        entranceSongTitle:
          params.profile.songStatus === 'active'
            ? params.profile.entranceSongTitle
            : 'Arkan Arena Walkout',
      },
    });
  }

  public joinRoom(roomId: string, profile: PlayerProfile): void {
    this.send({
      type: 'room:join',
      roomId,
      profile: {
        uid: profile.uid,
        displayName: profile.displayName,
        countryCode: profile.countryCode,
        countryName: profile.countryName,
        flagImageUrl:
          profile.flagStatus === 'active' ? normalizeFlexibleHttpsUrl(profile.flagImageUrl) : '',
        entranceSongUrl:
          profile.songStatus === 'active' ? normalizeFlexibleHttpsUrl(profile.entranceSongUrl) : '',
        entranceSongTitle:
          profile.songStatus === 'active' ? profile.entranceSongTitle : 'Arkan Arena Walkout',
      },
    });
  }

  public spectateRoom(roomId: string): void {
    this.send({ type: 'room:spectate', roomId });
  }

  public selectCharacterAndStyle(characterId?: CharacterId | null, styleId?: FightStyleId): void {
    const payload: Record<string, unknown> = { type: 'seat:select' };
    if (characterId !== undefined) payload.characterId = characterId;
    if (styleId !== undefined) payload.styleId = styleId;
    this.send(payload);
  }

  public fillEmptySeatsWithAI(): void {
    this.send({ type: 'room:fill_ai' });
  }

  public leaveRoom(): void {
    this.send({ type: 'room:leave' });
  }

  public sendFighterState(state: PvpFighterSyncState, immediate = false): void {
    this.send({ type: 'pvp:state', state, immediate });
  }

  public sendCombatEvent(event: PvpCombatEvent): void {
    this.send({ type: 'pvp:event', event });
  }

  public sendMatchFinish(winnerText: string, winnerReason: string): void {
    this.send({ type: 'pvp:finish', winnerText, winnerReason });
  }
}

export const multiplayerClient = new MultiplayerClient();
