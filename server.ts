import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';

type CharacterId = 'asian' | 'african' | 'western' | 'middle_eastern';
type FightStyleId = 1 | 2 | 3 | 4;
type ArenaId = 'street' | 'ring' | 'mall' | 'beach';
type MatchModeId = '1v1' | '2v2' | 'ffa';

const VALID_CHARACTERS: CharacterId[] = ['asian', 'african', 'western', 'middle_eastern'];
const VALID_ARENAS: ArenaId[] = ['street', 'ring', 'mall', 'beach'];
const VALID_MODES: MatchModeId[] = ['1v1', '2v2', 'ffa'];

interface SeatData {
  seatIndex: number;
  clientId: string | null;
  uid: string;
  displayName: string;
  countryCode: string;
  countryName: string;
  flagImageUrl: string;
  entranceSongUrl: string;
  entranceSongTitle: string;
  team: number;
  characterId: CharacterId | null;
  styleId: FightStyleId | null;
  isAI: boolean;
}

interface Room {
  roomId: string;
  roomName: string;
  hostClientId: string;
  hostName: string;
  arena: ArenaId;
  mode: MatchModeId;
  status: 'waiting' | 'countdown' | 'playing' | 'finished';
  maxPlayers: number;
  countdownEndsAt: number | null;
  countdownTimer: NodeJS.Timeout | null;
  seats: SeatData[];
  spectators: Set<string>;
  liveStates: Map<number, Record<string, unknown>>;
  createdAt: number;
}

interface ClientConn {
  clientId: string;
  ws: WebSocket;
  roomId: string | null;
  isSpectator: boolean;
  isAlive: boolean;
}

const allowedOrigins = new Set(
  (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean),
);

function isOriginAllowed(origin: string | undefined): boolean {
  if (allowedOrigins.size === 0) return true;
  if (!origin) return true;
  const normalized = origin.trim().replace(/\/+$/, '');
  return allowedOrigins.has(normalized);
}

function sanitizeStr(input: unknown, maxLen: number, fallback = ''): string {
  if (typeof input !== 'string') return fallback;
  return input.trim().slice(0, maxLen) || fallback;
}

function sanitizeHttpsUrl(input: unknown): string {
  if (typeof input !== 'string') return '';
  const trimmed = input.trim().slice(0, 500);
  if (trimmed.startsWith('https://')) return trimmed;
  return '';
}

function getTeamForSeat(mode: MatchModeId, seatIndex: number): number {
  if (mode === '2v2') return seatIndex < 2 ? 0 : 1;
  return seatIndex;
}

function getMaxPlayersForMode(mode: MatchModeId): number {
  return mode === '1v1' ? 2 : 4;
}

const clients = new Map<string, ClientConn>();
const rooms = new Map<string, Room>();
let nextId = 1;

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${(nextId++).toString(36)}`;
}

function sendJson(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function serializeRoomSummary(room: Room) {
  return {
    roomId: room.roomId,
    roomName: room.roomName,
    hostName: room.hostName,
    arena: room.arena,
    mode: room.mode,
    status: room.status,
    seatedCount: room.seats.filter((s) => s.clientId !== null || s.isAI).length,
    maxPlayers: room.maxPlayers,
    spectatorCount: room.spectators.size,
  };
}

function serializeRoomState(room: Room) {
  return {
    ...serializeRoomSummary(room),
    hostClientId: room.hostClientId,
    countdownEndsAt: room.countdownEndsAt,
    seats: room.seats,
  };
}

function broadcastRoomList(): void {
  const list = Array.from(rooms.values())
    .filter((r) => r.status !== 'finished')
    .sort((a, b) => b.createdAt - a.createdAt)
    .map(serializeRoomSummary);

  const msg = JSON.stringify({ type: 'rooms:list', rooms: list });
  for (const client of clients.values()) {
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(msg);
    }
  }
}

function broadcastToRoom(room: Room, payload: unknown, excludeClientId?: string): void {
  const raw = JSON.stringify(payload);
  for (const seat of room.seats) {
    if (seat.clientId && seat.clientId !== excludeClientId) {
      const c = clients.get(seat.clientId);
      if (c && c.ws.readyState === WebSocket.OPEN) {
        c.ws.send(raw);
      }
    }
  }
  for (const specId of room.spectators) {
    if (specId !== excludeClientId) {
      const c = clients.get(specId);
      if (c && c.ws.readyState === WebSocket.OPEN) {
        c.ws.send(raw);
      }
    }
  }
}

function cancelCountdown(room: Room): void {
  if (room.countdownTimer) {
    clearTimeout(room.countdownTimer);
    room.countdownTimer = null;
  }
  room.countdownEndsAt = null;
  if (room.status === 'countdown') {
    room.status = 'waiting';
  }
}

function checkAutoLaunch(room: Room): void {
  if (room.status !== 'waiting' && room.status !== 'countdown') return;

  const allFilled = room.seats.every((s) => s.clientId !== null || s.isAI);
  const allSelected = room.seats.every((s) => s.characterId !== null && s.styleId !== null);

  if (allFilled && allSelected) {
    if (room.status !== 'countdown') {
      room.status = 'countdown';
      room.countdownEndsAt = Date.now() + 3000;
      broadcastToRoom(room, { type: 'room:state', room: serializeRoomState(room) });
      broadcastRoomList();

      room.countdownTimer = setTimeout(() => {
        room.countdownTimer = null;
        if (room.status !== 'countdown') return;
        const stillReady = room.seats.every(
          (s) => (s.clientId !== null || s.isAI) && s.characterId !== null && s.styleId !== null,
        );
        if (!stillReady) {
          room.status = 'waiting';
          room.countdownEndsAt = null;
          broadcastToRoom(room, { type: 'room:state', room: serializeRoomState(room) });
          broadcastRoomList();
          return;
        }
        room.status = 'playing';
        room.countdownEndsAt = null;
        room.liveStates.clear();
        broadcastToRoom(room, { type: 'match:start', room: serializeRoomState(room) });
        broadcastRoomList();
      }, 3000);
    }
  } else if (room.status === 'countdown') {
    cancelCountdown(room);
  }
}

function leaveCurrentRoom(client: ClientConn): void {
  if (!client.roomId) return;
  const room = rooms.get(client.roomId);
  client.roomId = null;
  client.isSpectator = false;
  if (!room) return;

  room.spectators.delete(client.clientId);
  const seat = room.seats.find((s) => s.clientId === client.clientId);
  if (seat) {
    seat.clientId = null;
    seat.uid = '';
    seat.displayName = '';
    seat.countryCode = 'US';
    seat.countryName = 'United States';
    seat.flagImageUrl = '';
    seat.entranceSongUrl = '';
    seat.entranceSongTitle = '';
    seat.characterId = null;
    seat.styleId = null;
    seat.isAI = false;
    cancelCountdown(room);
  }

  const remainingHumans = room.seats.filter((s) => s.clientId !== null);
  if (remainingHumans.length === 0) {
    cancelCountdown(room);
    broadcastToRoom(room, { type: 'room:closed', reason: 'All fighters left the arena.' });
    for (const specId of room.spectators) {
      const sc = clients.get(specId);
      if (sc) {
        sc.roomId = null;
        sc.isSpectator = false;
      }
    }
    rooms.delete(room.roomId);
  } else {
    if (room.hostClientId === client.clientId) {
      const nextHost = remainingHumans[0];
      room.hostClientId = nextHost.clientId!;
      room.hostName = nextHost.displayName;
    }
    broadcastToRoom(room, { type: 'room:state', room: serializeRoomState(room) });
  }
  broadcastRoomList();
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (req, res) => {
    const origin = req.headers.origin;
    if (origin && isOriginAllowed(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    res.json({
      ok: true,
      service: 'arkan-pvp-ws',
      rooms: rooms.size,
      clients: clients.size,
      uptimeSec: Math.round(process.uptime()),
    });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 64 * 1024,
    verifyClient: (info, done) => {
      if (!isOriginAllowed(info.origin)) {
        done(false, 403, 'Origin not allowed');
        return;
      }
      done(true);
    },
  });

  // Broadcast consolidated PvP snapshots at 20 Hz for active rooms
  const snapshotInterval = setInterval(() => {
    for (const room of rooms.values()) {
      if (room.status !== 'playing' || room.liveStates.size === 0) continue;
      const fighters = Array.from(room.liveStates.values());
      broadcastToRoom(room, { type: 'pvp:snapshot', fighters, serverTime: Date.now() });
    }
  }, 50);

  // 25s heartbeat keeps WebSockets alive across Render/Railway/Cloud Run proxies and clears dead clients
  const heartbeatInterval = setInterval(() => {
    for (const client of clients.values()) {
      if (!client.isAlive) {
        client.ws.terminate();
        continue;
      }
      client.isAlive = false;
      if (client.ws.readyState === WebSocket.OPEN) {
        client.ws.ping();
      }
    }
  }, 25000);

  wss.on('connection', (ws) => {
    const clientId = makeId('cli');
    const client: ClientConn = {
      clientId,
      ws,
      roomId: null,
      isSpectator: false,
      isAlive: true,
    };
    clients.set(clientId, client);

    ws.on('pong', () => {
      client.isAlive = true;
    });

    sendJson(ws, {
      type: 'welcome',
      clientId,
      rooms: Array.from(rooms.values())
        .filter((r) => r.status !== 'finished')
        .map(serializeRoomSummary),
    });

    ws.on('message', (rawBuf) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawBuf.toString());
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;

      switch (msg.type) {
        case 'rooms:get': {
          sendJson(ws, {
            type: 'rooms:list',
            rooms: Array.from(rooms.values())
              .filter((r) => r.status !== 'finished')
              .sort((a, b) => b.createdAt - a.createdAt)
              .map(serializeRoomSummary),
          });
          break;
        }

        case 'room:create': {
          leaveCurrentRoom(client);
          const mode: MatchModeId = VALID_MODES.includes(msg.mode as MatchModeId)
            ? (msg.mode as MatchModeId)
            : '1v1';
          const arena: ArenaId = VALID_ARENAS.includes(msg.arena as ArenaId)
            ? (msg.arena as ArenaId)
            : 'ring';
          const maxPlayers = getMaxPlayersForMode(mode);
          const profile = (msg.profile ?? {}) as Record<string, unknown>;
          const displayName = sanitizeStr(profile.displayName, 36, 'Challenger');
          const roomName = sanitizeStr(msg.roomName, 40, `${displayName}'s Arena`);

          const seats: SeatData[] = Array.from({ length: maxPlayers }, (_, idx) => ({
            seatIndex: idx,
            clientId: null,
            uid: '',
            displayName: '',
            countryCode: 'US',
            countryName: 'United States',
            flagImageUrl: '',
            entranceSongUrl: '',
            entranceSongTitle: '',
            team: getTeamForSeat(mode, idx),
            characterId: null,
            styleId: null,
            isAI: false,
          }));

          seats[0] = {
            seatIndex: 0,
            clientId: client.clientId,
            uid: sanitizeStr(profile.uid, 80, client.clientId),
            displayName,
            countryCode: sanitizeStr(profile.countryCode, 2, 'US').toUpperCase(),
            countryName: sanitizeStr(profile.countryName, 40, 'United States'),
            flagImageUrl: sanitizeHttpsUrl(profile.flagImageUrl),
            entranceSongUrl: sanitizeHttpsUrl(profile.entranceSongUrl),
            entranceSongTitle: sanitizeStr(profile.entranceSongTitle, 60, 'Arkan Arena Walkout'),
            team: getTeamForSeat(mode, 0),
            characterId: null,
            styleId: null,
            isAI: false,
          };

          const roomId = makeId('rm');
          const room: Room = {
            roomId,
            roomName,
            hostClientId: client.clientId,
            hostName: displayName,
            arena,
            mode,
            status: 'waiting',
            maxPlayers,
            countdownEndsAt: null,
            countdownTimer: null,
            seats,
            spectators: new Set(),
            liveStates: new Map(),
            createdAt: Date.now(),
          };
          rooms.set(roomId, room);
          client.roomId = roomId;
          client.isSpectator = false;

          sendJson(ws, { type: 'room:joined', seatIndex: 0, isSpectator: false, room: serializeRoomState(room) });
          broadcastRoomList();
          break;
        }

        case 'room:join': {
          const roomId = sanitizeStr(msg.roomId, 64);
          const room = rooms.get(roomId);
          if (!room) {
            sendJson(ws, { type: 'error', message: 'Room not found.' });
            return;
          }
          if (room.status !== 'waiting' && room.status !== 'countdown') {
            sendJson(ws, { type: 'error', message: 'Match already underway — join as Spectator instead!' });
            return;
          }
          const openSeat = room.seats.find((s) => s.clientId === null && !s.isAI);
          if (!openSeat) {
            sendJson(ws, { type: 'error', message: 'Room is full — you can watch as Spectator.' });
            return;
          }
          leaveCurrentRoom(client);
          const profile = (msg.profile ?? {}) as Record<string, unknown>;
          openSeat.clientId = client.clientId;
          openSeat.uid = sanitizeStr(profile.uid, 80, client.clientId);
          openSeat.displayName = sanitizeStr(profile.displayName, 36, 'Challenger');
          openSeat.countryCode = sanitizeStr(profile.countryCode, 2, 'US').toUpperCase();
          openSeat.countryName = sanitizeStr(profile.countryName, 40, 'United States');
          openSeat.flagImageUrl = sanitizeHttpsUrl(profile.flagImageUrl);
          openSeat.entranceSongUrl = sanitizeHttpsUrl(profile.entranceSongUrl);
          openSeat.entranceSongTitle = sanitizeStr(profile.entranceSongTitle, 60, 'Arkan Arena Walkout');
          openSeat.characterId = null;
          openSeat.styleId = null;
          openSeat.isAI = false;

          client.roomId = room.roomId;
          client.isSpectator = false;

          sendJson(ws, {
            type: 'room:joined',
            seatIndex: openSeat.seatIndex,
            isSpectator: false,
            room: serializeRoomState(room),
          });
          broadcastToRoom(room, { type: 'room:state', room: serializeRoomState(room) }, client.clientId);
          broadcastRoomList();
          break;
        }

        case 'room:spectate': {
          const roomId = sanitizeStr(msg.roomId, 64);
          const room = rooms.get(roomId);
          if (!room) {
            sendJson(ws, { type: 'error', message: 'Match room no longer exists.' });
            return;
          }
          leaveCurrentRoom(client);
          room.spectators.add(client.clientId);
          client.roomId = room.roomId;
          client.isSpectator = true;

          sendJson(ws, {
            type: 'room:joined',
            seatIndex: -1,
            isSpectator: true,
            room: serializeRoomState(room),
          });
          if (room.status === 'playing') {
            sendJson(ws, { type: 'match:start', room: serializeRoomState(room) });
          }
          broadcastToRoom(room, { type: 'room:state', room: serializeRoomState(room) }, client.clientId);
          broadcastRoomList();
          break;
        }

        case 'seat:select': {
          if (!client.roomId || client.isSpectator) return;
          const room = rooms.get(client.roomId);
          if (!room || (room.status !== 'waiting' && room.status !== 'countdown')) return;
          const seat = room.seats.find((s) => s.clientId === client.clientId);
          if (!seat) return;

          if (msg.characterId !== undefined) {
            const charId = msg.characterId as CharacterId | null;
            if (charId === null) {
              seat.characterId = null;
              cancelCountdown(room);
            } else if (VALID_CHARACTERS.includes(charId)) {
              const taken = room.seats.some(
                (s) => s.seatIndex !== seat.seatIndex && s.characterId === charId,
              );
              if (taken) {
                sendJson(ws, {
                  type: 'error',
                  message: 'Character already chosen by another fighter! Pick from the remaining characters.',
                });
                return;
              }
              seat.characterId = charId;
            }
          }

          if (msg.styleId !== undefined) {
            const styleVal = Number(msg.styleId);
            if ([1, 2, 3, 4].includes(styleVal)) {
              seat.styleId = styleVal as FightStyleId;
            }
          }

          checkAutoLaunch(room);
          broadcastToRoom(room, { type: 'room:state', room: serializeRoomState(room) });
          broadcastRoomList();
          break;
        }

        case 'room:fill_ai': {
          if (!client.roomId) return;
          const room = rooms.get(client.roomId);
          if (!room || room.hostClientId !== client.clientId || room.status !== 'waiting') return;

          const usedChars = new Set<CharacterId>(
            room.seats.map((s) => s.characterId).filter((c): c is CharacterId => c !== null),
          );
          const aiNames: Record<CharacterId, { name: string; cc: string; cn: string; style: FightStyleId }> = {
            asian: { name: 'Kenji (AI)', cc: 'JP', cn: 'Japan', style: 2 },
            african: { name: 'Kofi (AI)', cc: 'GH', cn: 'Ghana', style: 3 },
            western: { name: 'Viktor (AI)', cc: 'DE', cn: 'Germany', style: 4 },
            middle_eastern: { name: 'Tariq (AI)', cc: 'SA', cn: 'Saudi Arabia', style: 1 },
          };

          for (const seat of room.seats) {
            if (seat.clientId === null && !seat.isAI) {
              const nextChar = VALID_CHARACTERS.find((c) => !usedChars.has(c)) ?? 'asian';
              usedChars.add(nextChar);
              const meta = aiNames[nextChar];
              seat.isAI = true;
              seat.uid = `ai_${seat.seatIndex}`;
              seat.displayName = meta.name;
              seat.countryCode = meta.cc;
              seat.countryName = meta.cn;
              seat.characterId = nextChar;
              seat.styleId = meta.style;
            }
          }

          checkAutoLaunch(room);
          broadcastToRoom(room, { type: 'room:state', room: serializeRoomState(room) });
          broadcastRoomList();
          break;
        }

        case 'room:leave': {
          leaveCurrentRoom(client);
          break;
        }

        case 'pvp:state': {
          if (!client.roomId || client.isSpectator) return;
          const room = rooms.get(client.roomId);
          if (!room || room.status !== 'playing') return;
          const state = msg.state as Record<string, unknown> | undefined;
          if (!state || typeof state.seatIndex !== 'number') return;

          // Verify caller owns this seat or is host reporting AI seat
          const targetSeat = room.seats[state.seatIndex];
          if (!targetSeat) return;
          const isOwnSeat = targetSeat.clientId === client.clientId;
          const isHostForAI = targetSeat.isAI && room.hostClientId === client.clientId;
          if (!isOwnSeat && !isHostForAI) return;

          room.liveStates.set(state.seatIndex, state);
          break;
        }

        case 'pvp:event': {
          if (!client.roomId || client.isSpectator) return;
          const room = rooms.get(client.roomId);
          if (!room || room.status !== 'playing') return;
          const event = msg.event as Record<string, unknown> | undefined;
          if (!event || typeof event.type !== 'string') return;
          broadcastToRoom(room, { type: 'pvp:event', event }, client.clientId);
          break;
        }

        case 'pvp:finish': {
          if (!client.roomId || client.isSpectator) return;
          const room = rooms.get(client.roomId);
          if (!room || room.status !== 'playing') return;
          const isSeatedFighter = room.seats.some((s) => s.clientId === client.clientId);
          if (!isSeatedFighter) return;
          room.status = 'finished';
          broadcastToRoom(room, {
            type: 'match:ended',
            winnerText: sanitizeStr(msg.winnerText, 80, 'Match Finished'),
            winnerReason: sanitizeStr(msg.winnerReason, 120, ''),
          });
          broadcastRoomList();
          break;
        }
      }
    });

    ws.on('close', () => {
      leaveCurrentRoom(client);
      clients.delete(clientId);
    });
  });

  // Vite middleware in dev, static SPA if dist/ exists, or standalone WebSocket status endpoint
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const wsOnly = process.env.WS_ONLY === 'true';

  if (process.env.NODE_ENV !== 'production' && !wsOnly) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    const indexHtml = path.join(distPath, 'index.html');
    if (!wsOnly && fs.existsSync(indexHtml)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(indexHtml);
      });
    } else {
      app.get('/', (_req, res) => {
        res.json({
          ok: true,
          service: 'arkan-pvp-ws',
          wsPath: '/ws',
          healthPath: '/api/health',
        });
      });
    }
  }

  const PORT = Number(process.env.PORT) || 3000;
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Arkan Multiplayer Server running on http://0.0.0.0:${PORT} (ws: /ws)`);
  });

  const shutdown = () => {
    clearInterval(snapshotInterval);
    clearInterval(heartbeatInterval);
    for (const c of clients.values()) {
      c.ws.close(1001, 'Server restarting');
    }
    wss.close(() => {
      server.close(() => process.exit(0));
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
