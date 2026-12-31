import crypto from 'node:crypto';
import type { IncomingMessage, Server as HttpServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import {
  ClientMessageSchema,
  PROTOCOL_VERSION,
  type FighterId,
  type MatchCompletedPayload,
  type RoomMode,
  type RoomSlotSnapshot,
  type ServerMessage,
} from '../shared/protocol.ts';
import { BoxingSimulation } from '../shared/combatEngine.ts';
import { COSMETICS_CATALOG } from '../shared/catalog.ts';
import { verifyBearerToken } from '../middleware/auth.ts';
import { finalizeAuthoritativeMatch, getOrCreateProfile } from '../db/repository.ts';

const FREE_GLOVE_IDS = new Set(
  COSMETICS_CATALOG.filter((c) => c.category === 'glove' && c.price === 0).map((c) => c.id),
);
const ALL_GLOVE_IDS = new Set(
  COSMETICS_CATALOG.filter((c) => c.category === 'glove').map((c) => c.id),
);

function sanitizeGloveId(requested: string | undefined, owned: Set<string>): string {
  if (requested && ALL_GLOVE_IDS.has(requested) && (FREE_GLOVE_IDS.has(requested) || owned.has(requested))) {
    return requested;
  }
  return 'obsidian_pro';
}

interface PairingTokenRecord {
  token: string;
  slot: 1 | 2;
  expiresAt: number;
  used: boolean;
}

interface ConnectedSlot {
  slot: 1 | 2;
  ws: WebSocket | null;
  connected: boolean;
  reconnecting: boolean;
  reconnectToken: string;
  reconnectDeadline: number;
  ready: boolean;
  displayName: string;
  fighterId: FighterId;
  gloveId: string;
  isController: boolean;
  uid: string | null;
  ownedCosmetics: Set<string>;
  rating: number;
  latencyMs: number;
  lastSeq: number;
  wantsRematch: boolean;
}

interface GameRoom {
  roomCode: string;
  mode: RoomMode;
  rounds: number;
  roundDurationSec: number;
  hostWs: WebSocket | null;
  spectators: Set<WebSocket>;
  slots: [ConnectedSlot, ConnectedSlot];
  pairingTokens: [PairingTokenRecord, PairingTokenRecord];
  simulation: BoxingSimulation | null;
  finalizingMatchId: string | null;
  startedAt: Date | null;
  tickInterval: ReturnType<typeof setInterval> | null;
  createdAt: number;
  lastActivityAt: number;
}

interface SocketMeta {
  id: string;
  ip: string;
  roomCode: string | null;
  role: 'host' | 'slot1' | 'slot2' | 'spectator' | null;
  msgCountWindowStart: number;
  msgCount: number;
}

interface QueueEntry {
  ws: WebSocket;
  queueType: 'quick_match' | 'ranked';
  displayName: string;
  fighterId: FighterId;
  gloveId: string;
  uid: string | null;
  rating: number;
  joinedAt: number;
}

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const TICK_MS = 1000 / 30; // 30Hz authoritative server tick
const RECONNECT_GRACE_MS = 15000;
const PAIRING_TTL_MS = 5 * 60 * 1000;

function generateRoomCode(): string {
  const bytes = crypto.randomBytes(6);
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
  }
  return code;
}

function generateSecureToken(bytes = 18): string {
  return crypto.randomBytes(bytes).toString('base64url');
}

function createEmptySlot(slot: 1 | 2): ConnectedSlot {
  return {
    slot,
    ws: null,
    connected: false,
    reconnecting: false,
    reconnectToken: generateSecureToken(16),
    reconnectDeadline: 0,
    ready: false,
    displayName: slot === 1 ? 'Corner 1' : 'Corner 2',
    fighterId: slot === 1 ? 'vanguard' : 'striker',
    gloveId: 'obsidian_pro',
    isController: false,
    uid: null,
    ownedCosmetics: new Set(FREE_GLOVE_IDS),
    rating: 1000,
    latencyMs: 0,
    lastSeq: -1,
    wantsRematch: false,
  };
}

export class AuthoritativeMultiplayerServer {
  private wss: WebSocketServer;
  private rooms = new Map<string, GameRoom>();
  private socketMeta = new Map<WebSocket, SocketMeta>();
  private joinAttemptRate = new Map<string, { count: number; resetAt: number }>();
  private matchmakingQueue: QueueEntry[] = [];
  private maintenanceTimer: ReturnType<typeof setInterval>;

  constructor(httpServer: HttpServer) {
    this.wss = new WebSocketServer({ server: httpServer, path: '/ws' });
    this.wss.on('connection', (ws, req) => this.handleConnection(ws, req));

    this.maintenanceTimer = setInterval(() => {
      this.processMatchmaking();
      this.cleanupStaleRooms();
    }, 1000);
  }

  public getStats() {
    return {
      activeRooms: this.rooms.size,
      connectedClients: this.socketMeta.size,
      queuedPlayers: this.matchmakingQueue.length,
    };
  }

  public close(): void {
    clearInterval(this.maintenanceTimer);
    for (const room of this.rooms.values()) {
      if (room.tickInterval) clearInterval(room.tickInterval);
    }
    this.rooms.clear();
    this.wss.close();
  }

  private send(ws: WebSocket | null | undefined, msg: ServerMessage): void {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // Ignore broken pipe; close handler cleans up
    }
  }

  private broadcastRoom(room: GameRoom, msg: ServerMessage): void {
    const targets = new Set<WebSocket>();
    if (room.hostWs) targets.add(room.hostWs);
    if (room.slots[0].ws) targets.add(room.slots[0].ws);
    if (room.slots[1].ws) targets.add(room.slots[1].ws);
    for (const spec of room.spectators) targets.add(spec);

    const serialized = JSON.stringify(msg);
    for (const client of targets) {
      if (client.readyState === WebSocket.OPEN) {
        try {
          client.send(serialized);
        } catch {
          // ignore
        }
      }
    }
  }

  private handleConnection(ws: WebSocket, req: IncomingMessage): void {
    const ip =
      (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ||
      req.socket.remoteAddress ||
      'unknown';

    this.socketMeta.set(ws, {
      id: generateSecureToken(8),
      ip,
      roomCode: null,
      role: null,
      msgCountWindowStart: Date.now(),
      msgCount: 0,
    });

    ws.on('message', (raw) => {
      void this.handleMessage(ws, raw.toString());
    });

    ws.on('close', () => {
      this.handleDisconnect(ws);
    });

    ws.on('error', () => {
      this.handleDisconnect(ws);
    });
  }

  private checkJoinRateLimit(ip: string): boolean {
    const now = Date.now();
    const record = this.joinAttemptRate.get(ip);
    if (!record || now > record.resetAt) {
      this.joinAttemptRate.set(ip, { count: 1, resetAt: now + 60_000 });
      return true;
    }
    if (record.count >= 25) {
      return false;
    }
    record.count += 1;
    return true;
  }

  private async resolveIdentity(
    idToken?: string,
    fallbackName?: string,
  ): Promise<{ uid: string | null; displayName: string; rating: number; ownedCosmetics: Set<string> }> {
    const cleanFallback = (fallbackName?.trim() || 'Contender').slice(0, 24);
    if (!idToken) {
      return {
        uid: null,
        displayName: cleanFallback,
        rating: 1000,
        ownedCosmetics: new Set(FREE_GLOVE_IDS),
      };
    }
    const decoded = await verifyBearerToken(`Bearer ${idToken}`);
    if (!decoded) {
      return {
        uid: null,
        displayName: cleanFallback,
        rating: 1000,
        ownedCosmetics: new Set(FREE_GLOVE_IDS),
      };
    }
    try {
      const profile = await getOrCreateProfile({
        uid: decoded.uid,
        email: decoded.email ?? `${decoded.uid}@arena-rush.local`,
        displayName: decoded.name ?? cleanFallback,
        avatarUrl: decoded.picture ?? null,
      });
      const owned = new Set<string>(FREE_GLOVE_IDS);
      for (const item of profile.inventory ?? []) {
        owned.add(item.cosmeticId);
      }
      return {
        uid: decoded.uid,
        displayName: profile.displayName,
        rating: profile.rating.rating,
        ownedCosmetics: owned,
      };
    } catch {
      return {
        uid: decoded.uid,
        displayName: decoded.name || cleanFallback,
        rating: 1000,
        ownedCosmetics: new Set(FREE_GLOVE_IDS),
      };
    }
  }

  private async handleMessage(ws: WebSocket, rawText: string): Promise<void> {
    const meta = this.socketMeta.get(ws);
    if (!meta) return;

    // Input rate limiting: max 60 messages per second per socket
    const now = Date.now();
    if (now - meta.msgCountWindowStart >= 1000) {
      meta.msgCountWindowStart = now;
      meta.msgCount = 0;
    }
    meta.msgCount += 1;
    if (meta.msgCount > 65) {
      this.send(ws, {
        v: PROTOCOL_VERSION,
        type: 'error',
        code: 'RATE_LIMITED',
        message: 'Input rate limit exceeded. Slow down message transmission.',
      });
      return;
    }

    if (rawText.length > 8192) {
      this.send(ws, {
        v: PROTOCOL_VERSION,
        type: 'error',
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Message payload exceeds maximum allowed size.',
      });
      return;
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      this.send(ws, {
        v: PROTOCOL_VERSION,
        type: 'error',
        code: 'INVALID_JSON',
        message: 'Malformed JSON payload.',
      });
      return;
    }

    const parsed = ClientMessageSchema.safeParse(parsedJson);
    if (!parsed.success) {
      this.send(ws, {
        v: PROTOCOL_VERSION,
        type: 'error',
        code: 'INVALID_SCHEMA',
        message: 'Message failed protocol validation.',
      });
      return;
    }

    const msg = parsed.data;

    if (msg.type === 'ping') {
      this.send(ws, {
        v: PROTOCOL_VERSION,
        type: 'pong',
        ts: msg.ts,
        serverTs: Date.now(),
      });
      if (meta.roomCode && (meta.role === 'slot1' || meta.role === 'slot2')) {
        const room = this.rooms.get(meta.roomCode);
        if (room && typeof msg.lastRttMs === 'number') {
          const slot = room.slots[meta.role === 'slot1' ? 0 : 1];
          slot.latencyMs = Math.max(0, Math.min(999, Math.round(msg.lastRttMs)));
        }
      }
      return;
    }

    switch (msg.type) {
      case 'room:create': {
        this.leaveCurrentRoom(ws);
        const identity = await this.resolveIdentity(msg.idToken, msg.displayName);
        const roomCode = generateRoomCode();
        const nowTs = Date.now();
        const slot1 = createEmptySlot(1);
        const slot2 = createEmptySlot(2);

        const room: GameRoom = {
          roomCode,
          mode: msg.mode,
          rounds: msg.rounds,
          roundDurationSec: msg.roundDurationSec,
          hostWs: ws,
          spectators: new Set(),
          slots: [slot1, slot2],
          pairingTokens: [
            {
              token: generateSecureToken(12),
              slot: 1,
              expiresAt: nowTs + PAIRING_TTL_MS,
              used: false,
            },
            {
              token: generateSecureToken(12),
              slot: 2,
              expiresAt: nowTs + PAIRING_TTL_MS,
              used: false,
            },
          ],
          simulation: null,
          finalizingMatchId: null,
          startedAt: null,
          tickInterval: null,
          createdAt: nowTs,
          lastActivityAt: nowTs,
        };

        // In online_private or individual_mobile, creator occupies Slot 1 directly.
        // In shared_screen, creator is the big-screen Host display while phones join Slot 1 & Slot 2.
        let assignedSlot: 1 | 2 | 'host' = 'host';
        let reconnectToken: string | undefined;

        if (msg.mode !== 'shared_screen') {
          slot1.ws = ws;
          slot1.connected = true;
          slot1.displayName = identity.displayName;
          slot1.fighterId = msg.fighterId ?? 'vanguard';
          slot1.ownedCosmetics = identity.ownedCosmetics;
          slot1.gloveId = sanitizeGloveId(msg.gloveId, identity.ownedCosmetics);
          slot1.uid = identity.uid;
          slot1.rating = identity.rating;
          slot1.ready = true;
          assignedSlot = 1;
          reconnectToken = slot1.reconnectToken;
          meta.role = 'slot1';
        } else {
          meta.role = 'host';
        }

        meta.roomCode = roomCode;
        this.rooms.set(roomCode, room);

        this.send(ws, {
          v: PROTOCOL_VERSION,
          type: 'room:joined',
          roomCode,
          mode: room.mode,
          assignedSlot,
          pairingTokens: {
            slot1: room.pairingTokens[0].token,
            slot2: room.pairingTokens[1].token,
          },
          reconnectToken,
          slots: this.serializeSlots(room),
          rounds: room.rounds,
          roundDurationSec: room.roundDurationSec,
        });
        break;
      }

      case 'room:join': {
        if (!this.checkJoinRateLimit(meta.ip)) {
          this.send(ws, {
            v: PROTOCOL_VERSION,
            type: 'error',
            code: 'JOIN_RATE_LIMITED',
            message: 'Too many room join attempts. Wait a minute before trying again.',
          });
          return;
        }
        const code = msg.roomCode.toUpperCase();
        const room = this.rooms.get(code);
        if (!room) {
          this.send(ws, {
            v: PROTOCOL_VERSION,
            type: 'error',
            code: 'ROOM_NOT_FOUND',
            message: `Room ${code} was not found or has expired.`,
          });
          return;
        }

        this.leaveCurrentRoom(ws);
        room.lastActivityAt = Date.now();
        const identity = await this.resolveIdentity(msg.idToken, msg.displayName);

        if (msg.asSpectator) {
          room.spectators.add(ws);
          meta.roomCode = room.roomCode;
          meta.role = 'spectator';
          this.send(ws, {
            v: PROTOCOL_VERSION,
            type: 'room:joined',
            roomCode: room.roomCode,
            mode: room.mode,
            assignedSlot: 'spectator',
            pairingTokens: {
              slot1: room.pairingTokens[0].token,
              slot2: room.pairingTokens[1].token,
            },
            slots: this.serializeSlots(room),
            rounds: room.rounds,
            roundDurationSec: room.roundDurationSec,
          });
          return;
        }

        const openSlot = !room.slots[0].connected
          ? room.slots[0]
          : !room.slots[1].connected
            ? room.slots[1]
            : null;

        if (!openSlot) {
          this.send(ws, {
            v: PROTOCOL_VERSION,
            type: 'error',
            code: 'ROOM_FULL',
            message: 'Both fighter corners are already occupied in this room.',
          });
          return;
        }

        openSlot.ws = ws;
        openSlot.connected = true;
        openSlot.reconnecting = false;
        openSlot.isController = false;
        openSlot.displayName = identity.displayName;
        openSlot.fighterId = msg.fighterId ?? (openSlot.slot === 1 ? 'vanguard' : 'striker');
        openSlot.ownedCosmetics = identity.ownedCosmetics;
        openSlot.gloveId = sanitizeGloveId(msg.gloveId, identity.ownedCosmetics);
        openSlot.uid = identity.uid;
        openSlot.rating = identity.rating;
        openSlot.ready = false;
        openSlot.lastSeq = -1;

        meta.roomCode = room.roomCode;
        meta.role = openSlot.slot === 1 ? 'slot1' : 'slot2';

        this.send(ws, {
          v: PROTOCOL_VERSION,
          type: 'room:joined',
          roomCode: room.roomCode,
          mode: room.mode,
          assignedSlot: openSlot.slot,
          pairingTokens: {
            slot1: room.pairingTokens[0].token,
            slot2: room.pairingTokens[1].token,
          },
          reconnectToken: openSlot.reconnectToken,
          slots: this.serializeSlots(room),
          rounds: room.rounds,
          roundDurationSec: room.roundDurationSec,
        });

        this.broadcastRoomState(room);
        break;
      }

      case 'controller:join': {
        if (!this.checkJoinRateLimit(meta.ip)) {
          this.send(ws, {
            v: PROTOCOL_VERSION,
            type: 'error',
            code: 'JOIN_RATE_LIMITED',
            message: 'Too many pairing attempts. Please wait a moment.',
          });
          return;
        }
        const code = msg.roomCode.toUpperCase();
        const room = this.rooms.get(code);
        if (!room) {
          this.send(ws, {
            v: PROTOCOL_VERSION,
            type: 'error',
            code: 'ROOM_NOT_FOUND',
            message: `Room ${code} does not exist.`,
          });
          return;
        }

        this.leaveCurrentRoom(ws);
        room.lastActivityAt = Date.now();

        // Check reconnect token first
        if (msg.reconnectToken) {
          const matched = room.slots.find(
            (s) => s.reconnectToken === msg.reconnectToken && s.reconnecting,
          );
          if (matched) {
            matched.ws = ws;
            matched.connected = true;
            matched.reconnecting = false;
            matched.reconnectDeadline = 0;
            // Reset monotonic sequence counter so freshly reconnected client inputs are accepted immediately
            matched.lastSeq = -1;
            meta.roomCode = room.roomCode;
            meta.role = matched.slot === 1 ? 'slot1' : 'slot2';

            this.send(ws, {
              v: PROTOCOL_VERSION,
              type: 'room:joined',
              roomCode: room.roomCode,
              mode: room.mode,
              assignedSlot: matched.slot,
              pairingTokens: {
                slot1: room.pairingTokens[0].token,
                slot2: room.pairingTokens[1].token,
              },
              reconnectToken: matched.reconnectToken,
              slots: this.serializeSlots(room),
              rounds: room.rounds,
              roundDurationSec: room.roundDurationSec,
            });
            this.broadcastRoom(room, {
              v: PROTOCOL_VERSION,
              type: 'connection:recovered',
              slot: matched.slot,
            });
            this.broadcastRoomState(room);
            if (room.simulation) {
              this.send(ws, {
                v: PROTOCOL_VERSION,
                type: 'match:state',
                state: room.simulation.getSnapshot(),
              });
            }
            return;
          }
        }

        // Determine target slot via pairingToken or preferredSlot
        let targetSlot: ConnectedSlot | null = null;
        if (msg.pairingToken) {
          const tokenRec = room.pairingTokens.find((t) => t.token === msg.pairingToken);
          if (!tokenRec) {
            this.send(ws, {
              v: PROTOCOL_VERSION,
              type: 'error',
              code: 'INVALID_PAIRING_TOKEN',
              message: 'QR pairing token is invalid. Ask host for a fresh code.',
            });
            return;
          }
          if (tokenRec.used) {
            this.send(ws, {
              v: PROTOCOL_VERSION,
              type: 'error',
              code: 'TOKEN_ALREADY_USED',
              message: 'This single-use QR pairing token has already been claimed.',
            });
            return;
          }
          if (Date.now() > tokenRec.expiresAt) {
            this.send(ws, {
              v: PROTOCOL_VERSION,
              type: 'error',
              code: 'TOKEN_EXPIRED',
              message: 'This QR pairing link has expired. Refresh the room QR.',
            });
            return;
          }
          const candidate = room.slots[tokenRec.slot - 1];
          if (candidate.connected) {
            this.send(ws, {
              v: PROTOCOL_VERSION,
              type: 'error',
              code: 'SLOT_OCCUPIED',
              message: `Player ${candidate.slot} corner is already connected.`,
            });
            return;
          }
          tokenRec.used = true;
          targetSlot = candidate;
        } else {
          if (msg.preferredSlot && !room.slots[msg.preferredSlot - 1].connected) {
            targetSlot = room.slots[msg.preferredSlot - 1];
          } else if (!room.slots[0].connected) {
            targetSlot = room.slots[0];
          } else if (!room.slots[1].connected) {
            targetSlot = room.slots[1];
          }
        }

        if (!targetSlot) {
          this.send(ws, {
            v: PROTOCOL_VERSION,
            type: 'error',
            code: 'ROOM_FULL',
            message: 'Both controller slots are already taken.',
          });
          return;
        }

        const identity = await this.resolveIdentity(
          msg.idToken,
          msg.displayName || `Phone P${targetSlot.slot}`,
        );

        targetSlot.ws = ws;
        targetSlot.connected = true;
        targetSlot.reconnecting = false;
        targetSlot.isController = true;
        targetSlot.displayName = identity.displayName;
        targetSlot.fighterId =
          msg.fighterId ?? (targetSlot.slot === 1 ? 'vanguard' : 'striker');
        targetSlot.ownedCosmetics = identity.ownedCosmetics;
        targetSlot.gloveId = sanitizeGloveId(msg.gloveId, identity.ownedCosmetics);
        targetSlot.uid = identity.uid;
        targetSlot.rating = identity.rating;
        targetSlot.ready = false;
        targetSlot.lastSeq = -1;
        targetSlot.reconnectToken = generateSecureToken(16);

        meta.roomCode = room.roomCode;
        meta.role = targetSlot.slot === 1 ? 'slot1' : 'slot2';

        this.send(ws, {
          v: PROTOCOL_VERSION,
          type: 'room:joined',
          roomCode: room.roomCode,
          mode: room.mode,
          assignedSlot: targetSlot.slot,
          pairingTokens: {
            slot1: room.pairingTokens[0].token,
            slot2: room.pairingTokens[1].token,
          },
          reconnectToken: targetSlot.reconnectToken,
          slots: this.serializeSlots(room),
          rounds: room.rounds,
          roundDurationSec: room.roundDurationSec,
        });

        this.broadcastRoomState(room);
        break;
      }

      case 'controller:ready': {
        const ctx = this.requireSlotContext(ws);
        if (!ctx) return;
        ctx.slot.ready = msg.ready;
        ctx.room.lastActivityAt = Date.now();
        this.broadcastRoomState(ctx.room);
        break;
      }

      case 'fighter:select': {
        const ctx = this.requireSlotContext(ws);
        if (!ctx) return;
        if (ctx.room.simulation && ctx.room.simulation.phase !== 'completed') {
          this.send(ws, {
            v: PROTOCOL_VERSION,
            type: 'error',
            code: 'MATCH_IN_PROGRESS',
            message: 'Cannot switch fighters during an active bout.',
          });
          return;
        }
        ctx.slot.fighterId = msg.fighterId;
        if (msg.gloveId) {
          ctx.slot.gloveId = sanitizeGloveId(msg.gloveId, ctx.slot.ownedCosmetics);
        }
        ctx.room.lastActivityAt = Date.now();
        this.broadcastRoomState(ctx.room);
        break;
      }

      case 'match:request_start': {
        if (!meta.roomCode) {
          this.send(ws, {
            v: PROTOCOL_VERSION,
            type: 'error',
            code: 'NOT_IN_ROOM',
            message: 'Join or create a room first.',
          });
          return;
        }
        const room = this.rooms.get(meta.roomCode);
        if (!room) return;
        if (meta.role !== 'host' && meta.role !== 'slot1') {
          this.send(ws, {
            v: PROTOCOL_VERSION,
            type: 'error',
            code: 'FORBIDDEN',
            message: 'Only the room host can start the bout.',
          });
          return;
        }
        const [s1, s2] = room.slots;
        if (!s1.connected || !s2.connected) {
          this.send(ws, {
            v: PROTOCOL_VERSION,
            type: 'error',
            code: 'PLAYERS_MISSING',
            message: 'Both Player 1 and Player 2 must be connected before starting.',
          });
          return;
        }
        if (!s1.ready || !s2.ready) {
          this.send(ws, {
            v: PROTOCOL_VERSION,
            type: 'error',
            code: 'PLAYERS_NOT_READY',
            message: 'Both fighters must ready up before the bell rings.',
          });
          return;
        }
        this.startRoomMatch(room);
        break;
      }

      case 'match:request_rematch': {
        const room = meta.roomCode ? this.rooms.get(meta.roomCode) : null;
        if (!room || !room.simulation || room.simulation.phase !== 'completed') {
          return;
        }
        if (meta.role === 'host') {
          if (room.slots[0].connected && room.slots[1].connected) {
            this.startRoomMatch(room);
          }
          return;
        }
        if (meta.role === 'slot1' || meta.role === 'slot2') {
          const slot = room.slots[meta.role === 'slot1' ? 0 : 1];
          slot.wantsRematch = true;
          if (
            room.slots[0].wantsRematch &&
            room.slots[1].wantsRematch &&
            room.slots[0].connected &&
            room.slots[1].connected
          ) {
            this.startRoomMatch(room);
          } else {
            this.broadcastRoomState(room);
          }
        }
        break;
      }

      case 'input:move':
      case 'input:punch':
      case 'input:guard':
      case 'input:dodge': {
        const ctx = this.requireSlotContext(ws);
        if (!ctx || !ctx.room.simulation) return;
        if (ctx.room.simulation.phase !== 'fighting' && ctx.room.simulation.phase !== 'countdown') {
          return;
        }
        // Monotonic sequence guard: ignore stale or duplicate packets
        if (msg.seq <= ctx.slot.lastSeq) {
          return;
        }
        ctx.slot.lastSeq = msg.seq;
        ctx.room.lastActivityAt = Date.now();

        const nowSec = Date.now() / 1000;
        if (msg.type === 'input:move') {
          ctx.room.simulation.setMoveInput(ctx.slot.slot, msg.x, msg.z, nowSec);
        } else if (msg.type === 'input:punch') {
          ctx.room.simulation.queuePunchInput(ctx.slot.slot, msg.punch);
        } else if (msg.type === 'input:guard') {
          ctx.room.simulation.setGuardInput(ctx.slot.slot, msg.active);
        } else if (msg.type === 'input:dodge') {
          ctx.room.simulation.queueDodgeInput(ctx.slot.slot, msg.direction);
        }
        break;
      }

      case 'matchmaking:join': {
        this.removeFromQueue(ws);
        this.leaveCurrentRoom(ws);
        const identity = await this.resolveIdentity(msg.idToken, msg.displayName);

        if (msg.queueType === 'ranked' && !identity.uid) {
          this.send(ws, {
            v: PROTOCOL_VERSION,
            type: 'error',
            code: 'AUTH_REQUIRED_FOR_RANKED',
            message: 'Sign in with your account to enter Ranked Matchmaking.',
          });
          return;
        }

        this.matchmakingQueue.push({
          ws,
          queueType: msg.queueType,
          displayName: identity.displayName,
          fighterId: msg.fighterId ?? 'vanguard',
          gloveId: sanitizeGloveId(msg.gloveId, identity.ownedCosmetics),
          uid: identity.uid,
          rating: identity.rating,
          joinedAt: Date.now(),
        });

        this.send(ws, {
          v: PROTOCOL_VERSION,
          type: 'matchmaking:status',
          searching: true,
          queueType: msg.queueType,
          waitSec: 0,
          playersInQueue: this.matchmakingQueue.filter(
            (q) => q.queueType === msg.queueType,
          ).length,
        });
        this.processMatchmaking();
        break;
      }

      case 'matchmaking:leave': {
        this.removeFromQueue(ws);
        this.send(ws, {
          v: PROTOCOL_VERSION,
          type: 'matchmaking:status',
          searching: false,
          queueType: 'quick_match',
          waitSec: 0,
          playersInQueue: this.matchmakingQueue.length,
        });
        break;
      }

      case 'room:leave': {
        this.leaveCurrentRoom(ws);
        break;
      }
    }
  }

  private requireSlotContext(
    ws: WebSocket,
  ): { room: GameRoom; slot: ConnectedSlot } | null {
    const meta = this.socketMeta.get(ws);
    if (!meta || !meta.roomCode || (meta.role !== 'slot1' && meta.role !== 'slot2')) {
      this.send(ws, {
        v: PROTOCOL_VERSION,
        type: 'error',
        code: 'UNAUTHORIZED_SLOT',
        message: 'Only an assigned fighter slot can send combat inputs.',
      });
      return null;
    }
    const room = this.rooms.get(meta.roomCode);
    if (!room) return null;
    const slot = room.slots[meta.role === 'slot1' ? 0 : 1];
    // Verify socket ownership of slot — one phone can never control both fighters
    if (slot.ws !== ws) {
      this.send(ws, {
        v: PROTOCOL_VERSION,
        type: 'error',
        code: 'SLOT_OWNERSHIP_MISMATCH',
        message: 'Socket is not authorized for this fighter slot.',
      });
      return null;
    }
    return { room, slot };
  }

  private startRoomMatch(room: GameRoom): void {
    if (room.tickInterval) {
      clearInterval(room.tickInterval);
      room.tickInterval = null;
    }

    room.slots[0].wantsRematch = false;
    room.slots[1].wantsRematch = false;
    room.slots[0].lastSeq = -1;
    room.slots[1].lastSeq = -1;
    room.finalizingMatchId = null;
    room.startedAt = new Date();

    const matchId = `m_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
    room.simulation = new BoxingSimulation({
      matchId,
      rounds: room.rounds,
      roundDurationSec: room.roundDurationSec,
      p1: {
        fighterId: room.slots[0].fighterId,
        gloveId: room.slots[0].gloveId,
        displayName: room.slots[0].displayName,
      },
      p2: {
        fighterId: room.slots[1].fighterId,
        gloveId: room.slots[1].gloveId,
        displayName: room.slots[1].displayName,
      },
    });

    this.broadcastRoom(room, {
      v: PROTOCOL_VERSION,
      type: 'match:state',
      state: room.simulation.getSnapshot(),
    });

    let lastTickTime = Date.now();
    room.tickInterval = setInterval(() => {
      const sim = room.simulation;
      if (!sim) return;

      const now = Date.now();
      const dt = Math.min((now - lastTickTime) / 1000, 0.05);
      lastTickTime = now;

      // Check reconnection grace deadlines during an active match
      for (const s of room.slots) {
        if (s.reconnecting && s.reconnectDeadline > 0 && now > s.reconnectDeadline) {
          s.reconnecting = false;
          const forfeit = sim.resolveForfeit(s.slot);
          void this.completeRoomMatch(room, forfeit.winnerSlot, forfeit.winReason);
          return;
        }
      }

      sim.clearStaleMoveInputs(now / 1000, 0.55);
      const events = sim.step(dt);

      if (events.countdownTick !== null) {
        this.broadcastRoom(room, {
          v: PROTOCOL_VERSION,
          type: 'match:countdown',
          secondsLeft: events.countdownTick,
          round: sim.round,
        });
      }

      for (const hit of events.hits) {
        this.broadcastRoom(room, {
          v: PROTOCOL_VERSION,
          type: 'combat:confirmed_hit',
          hit,
        });
      }

      for (const kd of events.knockdowns) {
        this.broadcastRoom(room, {
          v: PROTOCOL_VERSION,
          type: 'combat:knockdown',
          event: kd,
        });
      }

      if (events.roundEnded) {
        this.broadcastRoom(room, {
          v: PROTOCOL_VERSION,
          type: 'match:round_end',
          round: events.roundEnded.round,
          nextRound: events.roundEnded.nextRound,
        });
      }

      this.broadcastRoom(room, {
        v: PROTOCOL_VERSION,
        type: 'match:state',
        state: sim.getSnapshot(),
      });

      if (events.matchCompleted) {
        void this.completeRoomMatch(
          room,
          events.matchCompleted.winnerSlot,
          events.matchCompleted.winReason,
        );
      }
    }, TICK_MS);
  }

  private async completeRoomMatch(
    room: GameRoom,
    winnerSlot: 1 | 2 | null,
    winReason: 'ko' | 'tko' | 'decision' | 'forfeit' | 'draw',
  ): Promise<void> {
    if (room.tickInterval) {
      clearInterval(room.tickInterval);
      room.tickInterval = null;
    }

    const sim = room.simulation;
    if (!sim) return;
    if (room.finalizingMatchId === sim.matchId) return;
    room.finalizingMatchId = sim.matchId;

    const endedAt = new Date();
    const startedAt = room.startedAt ?? new Date(endedAt.getTime() - 1000);
    const durationMs = Math.max(1000, endedAt.getTime() - startedAt.getTime());

    const persistedOutcome = await finalizeAuthoritativeMatch({
      matchId: sim.matchId,
      mode: room.mode,
      startedAt,
      endedAt,
      winnerSlot,
      winReason,
      durationMs,
      players: [
        {
          uid: room.slots[0].uid,
          fighterId: room.slots[0].fighterId,
          damageDealt: sim.fighters[0].damageDealt,
          knockdowns: sim.fighters[0].knockdowns,
        },
        {
          uid: room.slots[1].uid,
          fighterId: room.slots[1].fighterId,
          damageDealt: sim.fighters[1].damageDealt,
          knockdowns: sim.fighters[1].knockdowns,
        },
      ],
    });

    if (persistedOutcome.rewards[0]) {
      room.slots[0].rating = persistedOutcome.rewards[0].ratingAfter;
    }
    if (persistedOutcome.rewards[1]) {
      room.slots[1].rating = persistedOutcome.rewards[1].ratingAfter;
    }

    const payload: MatchCompletedPayload = {
      matchId: sim.matchId,
      mode: room.mode,
      winnerSlot,
      winReason,
      durationMs,
      roundsCompleted: sim.round,
      persisted: persistedOutcome.persisted,
      stats: [
        {
          slot: 1,
          displayName: room.slots[0].displayName,
          damageDealt: Math.round(sim.fighters[0].damageDealt),
          hitsLanded: sim.fighters[0].hitsLanded,
          hitsThrown: sim.fighters[0].hitsThrown,
          knockdowns: sim.fighters[1].knockdowns,
          ratingBefore: persistedOutcome.rewards[0]?.ratingBefore,
          ratingAfter: persistedOutcome.rewards[0]?.ratingAfter,
          xpEarned: persistedOutcome.rewards[0]?.xpEarned,
          currencyEarned: persistedOutcome.rewards[0]?.currencyEarned,
        },
        {
          slot: 2,
          displayName: room.slots[1].displayName,
          damageDealt: Math.round(sim.fighters[1].damageDealt),
          hitsLanded: sim.fighters[1].hitsLanded,
          hitsThrown: sim.fighters[1].hitsThrown,
          knockdowns: sim.fighters[0].knockdowns,
          ratingBefore: persistedOutcome.rewards[1]?.ratingBefore,
          ratingAfter: persistedOutcome.rewards[1]?.ratingAfter,
          xpEarned: persistedOutcome.rewards[1]?.xpEarned,
          currencyEarned: persistedOutcome.rewards[1]?.currencyEarned,
        },
      ],
    };

    this.broadcastRoom(room, {
      v: PROTOCOL_VERSION,
      type: 'match:completed',
      result: payload,
    });
  }

  private processMatchmaking(): void {
    const now = Date.now();
    // Prune closed sockets
    this.matchmakingQueue = this.matchmakingQueue.filter(
      (q) => q.ws.readyState === WebSocket.OPEN,
    );

    const byType: Record<'quick_match' | 'ranked', QueueEntry[]> = {
      quick_match: [],
      ranked: [],
    };
    for (const q of this.matchmakingQueue) {
      byType[q.queueType].push(q);
    }

    for (const queueType of ['quick_match', 'ranked'] as const) {
      const list = byType[queueType];
      const matched = new Set<QueueEntry>();

      for (let i = 0; i < list.length; i++) {
        const a = list[i];
        if (matched.has(a)) continue;

        const waitA = (now - a.joinedAt) / 1000;
        const ratingWindow = queueType === 'ranked' ? 120 + waitA * 18 : 10_000;

        for (let j = i + 1; j < list.length; j++) {
          const b = list[j];
          if (matched.has(b)) continue;
          if (a.uid && b.uid && a.uid === b.uid) continue;

          if (Math.abs(a.rating - b.rating) <= ratingWindow) {
            matched.add(a);
            matched.add(b);
            this.createMatchedRoom(a, b, queueType);
            break;
          }
        }
      }

      // Broadcast wait updates to remaining queued players
      for (const entry of list) {
        if (!matched.has(entry)) {
          this.send(entry.ws, {
            v: PROTOCOL_VERSION,
            type: 'matchmaking:status',
            searching: true,
            queueType,
            waitSec: Math.floor((now - entry.joinedAt) / 1000),
            playersInQueue: list.length - matched.size,
          });
        }
      }

      if (matched.size > 0) {
        this.matchmakingQueue = this.matchmakingQueue.filter((q) => !matched.has(q));
      }
    }
  }

  private createMatchedRoom(
    a: QueueEntry,
    b: QueueEntry,
    mode: 'quick_match' | 'ranked',
  ): void {
    const roomCode = generateRoomCode();
    const now = Date.now();
    const s1 = createEmptySlot(1);
    const s2 = createEmptySlot(2);

    s1.ws = a.ws;
    s1.connected = true;
    s1.ready = true;
    s1.displayName = a.displayName;
    s1.fighterId = a.fighterId;
    s1.gloveId = a.gloveId;
    s1.uid = a.uid;
    s1.rating = a.rating;

    s2.ws = b.ws;
    s2.connected = true;
    s2.ready = true;
    s2.displayName = b.displayName;
    s2.fighterId = b.fighterId;
    s2.gloveId = b.gloveId;
    s2.uid = b.uid;
    s2.rating = b.rating;

    const room: GameRoom = {
      roomCode,
      mode,
      rounds: mode === 'ranked' ? 3 : 2,
      roundDurationSec: 90,
      hostWs: a.ws,
      spectators: new Set(),
      slots: [s1, s2],
      pairingTokens: [
        { token: generateSecureToken(12), slot: 1, expiresAt: now + PAIRING_TTL_MS, used: true },
        { token: generateSecureToken(12), slot: 2, expiresAt: now + PAIRING_TTL_MS, used: true },
      ],
      simulation: null,
      finalizingMatchId: null,
      startedAt: null,
      tickInterval: null,
      createdAt: now,
      lastActivityAt: now,
    };

    const metaA = this.socketMeta.get(a.ws);
    const metaB = this.socketMeta.get(b.ws);
    if (metaA) {
      metaA.roomCode = roomCode;
      metaA.role = 'slot1';
    }
    if (metaB) {
      metaB.roomCode = roomCode;
      metaB.role = 'slot2';
    }

    this.rooms.set(roomCode, room);

    this.send(a.ws, {
      v: PROTOCOL_VERSION,
      type: 'room:joined',
      roomCode,
      mode,
      assignedSlot: 1,
      pairingTokens: { slot1: room.pairingTokens[0].token, slot2: room.pairingTokens[1].token },
      reconnectToken: s1.reconnectToken,
      slots: this.serializeSlots(room),
      rounds: room.rounds,
      roundDurationSec: room.roundDurationSec,
    });
    this.send(b.ws, {
      v: PROTOCOL_VERSION,
      type: 'room:joined',
      roomCode,
      mode,
      assignedSlot: 2,
      pairingTokens: { slot1: room.pairingTokens[0].token, slot2: room.pairingTokens[1].token },
      reconnectToken: s2.reconnectToken,
      slots: this.serializeSlots(room),
      rounds: room.rounds,
      roundDurationSec: room.roundDurationSec,
    });

    this.startRoomMatch(room);
  }

  private removeFromQueue(ws: WebSocket): void {
    this.matchmakingQueue = this.matchmakingQueue.filter((q) => q.ws !== ws);
  }

  private leaveCurrentRoom(ws: WebSocket): void {
    const meta = this.socketMeta.get(ws);
    if (!meta || !meta.roomCode) return;

    const room = this.rooms.get(meta.roomCode);
    meta.roomCode = null;
    const prevRole = meta.role;
    meta.role = null;

    if (!room) return;

    if (prevRole === 'spectator') {
      room.spectators.delete(ws);
      return;
    }

    if (prevRole === 'host' && room.hostWs === ws) {
      room.hostWs = null;
    }

    if (prevRole === 'slot1' || prevRole === 'slot2') {
      const slot = room.slots[prevRole === 'slot1' ? 0 : 1];
      if (slot.ws === ws) {
        slot.ws = null;
        slot.connected = false;
        slot.ready = false;
        // Refresh pairing token for vacated slot in lobby
        if (!room.simulation || room.simulation.phase === 'completed') {
          room.pairingTokens[slot.slot - 1] = {
            token: generateSecureToken(12),
            slot: slot.slot,
            expiresAt: Date.now() + PAIRING_TTL_MS,
            used: false,
          };
        }
      }
    }

    this.broadcastRoomState(room);
  }

  private handleDisconnect(ws: WebSocket): void {
    this.removeFromQueue(ws);
    const meta = this.socketMeta.get(ws);
    this.socketMeta.delete(ws);
    if (!meta || !meta.roomCode) return;

    const room = this.rooms.get(meta.roomCode);
    if (!room) return;

    if (meta.role === 'spectator') {
      room.spectators.delete(ws);
      return;
    }

    if (meta.role === 'host' && room.hostWs === ws) {
      room.hostWs = null;
    }

    if (meta.role === 'slot1' || meta.role === 'slot2') {
      const slot = room.slots[meta.role === 'slot1' ? 0 : 1];
      if (slot.ws === ws) {
        slot.ws = null;
        slot.connected = false;
        const inActiveMatch =
          room.simulation &&
          room.simulation.phase !== 'lobby' &&
          room.simulation.phase !== 'completed';

        if (inActiveMatch) {
          slot.reconnecting = true;
          slot.reconnectDeadline = Date.now() + RECONNECT_GRACE_MS;
          this.broadcastRoom(room, {
            v: PROTOCOL_VERSION,
            type: 'connection:reconnecting',
            slot: slot.slot,
            graceSeconds: Math.round(RECONNECT_GRACE_MS / 1000),
          });
        } else {
          slot.ready = false;
          room.pairingTokens[slot.slot - 1] = {
            token: generateSecureToken(12),
            slot: slot.slot,
            expiresAt: Date.now() + PAIRING_TTL_MS,
            used: false,
          };
        }
      }
    }

    this.broadcastRoomState(room);
  }

  private broadcastRoomState(room: GameRoom): void {
    const slots = this.serializeSlots(room);
    this.broadcastRoom(room, {
      v: PROTOCOL_VERSION,
      type: 'room:player_updated',
      roomCode: room.roomCode,
      slots,
      pairingTokens: {
        slot1: room.pairingTokens[0].token,
        slot2: room.pairingTokens[1].token,
      },
    });
    this.broadcastRoom(room, {
      v: PROTOCOL_VERSION,
      type: 'room:ready_state',
      roomCode: room.roomCode,
      canStart:
        room.slots[0].connected &&
        room.slots[1].connected &&
        room.slots[0].ready &&
        room.slots[1].ready,
      slots,
    });
  }

  private serializeSlots(room: GameRoom): [RoomSlotSnapshot, RoomSlotSnapshot] {
    return [
      this.serializeSlot(room.slots[0]),
      this.serializeSlot(room.slots[1]),
    ];
  }

  private serializeSlot(s: ConnectedSlot): RoomSlotSnapshot {
    return {
      slot: s.slot,
      connected: s.connected,
      reconnecting: s.reconnecting,
      ready: s.ready,
      displayName: s.displayName,
      fighterId: s.fighterId,
      gloveId: s.gloveId,
      isController: s.isController,
      isAuthenticated: Boolean(s.uid),
      rating: s.rating,
      latencyMs: s.latencyMs,
    };
  }

  private cleanupStaleRooms(): void {
    const now = Date.now();
    for (const [code, room] of this.rooms.entries()) {
      const anyConnected =
        (room.hostWs && room.hostWs.readyState === WebSocket.OPEN) ||
        room.slots[0].connected ||
        room.slots[1].connected ||
        room.slots[0].reconnecting ||
        room.slots[1].reconnecting;

      if (!anyConnected && now - room.lastActivityAt > 120_000) {
        if (room.tickInterval) clearInterval(room.tickInterval);
        this.rooms.delete(code);
      }
    }
  }
}
