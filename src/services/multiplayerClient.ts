import {
  ArenaId,
  CharacterId,
  FightStyleId,
  MatchModeId,
  PlayerProfile,
  PvpCombatEvent,
  PvpFighterSyncState,
  RoomState,
  RoomSummary,
} from '../game/types';

export interface MultiplayerCallbacks {
  onConnected?: (clientId: string) => void;
  onDisconnected?: () => void;
  onRoomsList?: (rooms: RoomSummary[]) => void;
  onRoomJoined?: (seatIndex: number, isSpectator: boolean, room: RoomState) => void;
  onRoomState?: (room: RoomState) => void;
  onRoomClosed?: (reason: string) => void;
  onMatchStart?: (room: RoomState) => void;
  onPvpSnapshot?: (fighters: PvpFighterSyncState[]) => void;
  onPvpEvent?: (event: PvpCombatEvent) => void;
  onMatchEnded?: (winnerText: string, winnerReason: string) => void;
  onError?: (message: string) => void;
}

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private callbacks: MultiplayerCallbacks = {};
  private reconnectTimer: number | null = null;
  private closedManually = false;
  public clientId: string | null = null;

  public setCallbacks(cb: MultiplayerCallbacks): void {
    this.callbacks = cb;
  }

  public connect(): void {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.closedManually = false;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const configuredWsUrl = (import.meta.env.VITE_WS_URL || '').trim();
    const url = configuredWsUrl || `${protocol}//${window.location.host}/ws`;

    try {
      const ws = new WebSocket(url);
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
            this.clientId = String(msg.clientId || '');
            this.callbacks.onConnected?.(this.clientId);
            if (Array.isArray(msg.rooms)) {
              this.callbacks.onRoomsList?.(msg.rooms as RoomSummary[]);
            }
            break;
          case 'rooms:list':
            if (Array.isArray(msg.rooms)) {
              this.callbacks.onRoomsList?.(msg.rooms as RoomSummary[]);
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
            this.callbacks.onRoomClosed?.(String(msg.reason || 'Room closed'));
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
          this.reconnectTimer = window.setTimeout(() => this.connect(), 2500);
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
        flagImageUrl: params.profile.flagStatus === 'active' ? params.profile.flagImageUrl : '',
        entranceSongUrl: params.profile.songStatus === 'active' ? params.profile.entranceSongUrl : '',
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
        flagImageUrl: profile.flagStatus === 'active' ? profile.flagImageUrl : '',
        entranceSongUrl: profile.songStatus === 'active' ? profile.entranceSongUrl : '',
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

  public sendFighterState(state: PvpFighterSyncState): void {
    this.send({ type: 'pvp:state', state });
  }

  public sendCombatEvent(event: PvpCombatEvent): void {
    this.send({ type: 'pvp:event', event });
  }

  public sendMatchFinish(winnerText: string, winnerReason: string): void {
    this.send({ type: 'pvp:finish', winnerText, winnerReason });
  }
}

export const multiplayerClient = new MultiplayerClient();
