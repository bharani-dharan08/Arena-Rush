import {
  PROTOCOL_VERSION,
  type ClientMessage,
  type DodgeDirection,
  type FighterId,
  type PunchType,
  type RoomMode,
  type ServerMessage,
} from '../shared/protocol.ts';

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private status: ConnectionStatus = 'disconnected';
  private seq = 1;
  private pingInterval: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private latencyMs = 0;
  private manualClose = false;

  private lastJoinInfo: {
    roomCode: string;
    reconnectToken: string;
    isController: boolean;
  } | null = null;

  private messageListeners = new Set<(msg: ServerMessage) => void>();
  private statusListeners = new Set<(status: ConnectionStatus, latencyMs: number) => void>();

  public getStatus(): ConnectionStatus {
    return this.status;
  }

  public getLatencyMs(): number {
    return this.latencyMs;
  }

  public onMessage(cb: (msg: ServerMessage) => void): () => void {
    this.messageListeners.add(cb);
    return () => this.messageListeners.delete(cb);
  }

  public onStatusChange(cb: (status: ConnectionStatus, latencyMs: number) => void): () => void {
    this.statusListeners.add(cb);
    return () => this.statusListeners.delete(cb);
  }

  private emitStatus(status: ConnectionStatus): void {
    this.status = status;
    for (const cb of this.statusListeners) {
      cb(status, this.latencyMs);
    }
  }

  public connect(): Promise<void> {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return Promise.resolve();
    }
    this.manualClose = false;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    return new Promise((resolve, reject) => {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/ws`;
      this.emitStatus(this.status === 'reconnecting' ? 'reconnecting' : 'connecting');

      const ws = new WebSocket(url);
      this.ws = ws;

      const timeout = setTimeout(() => {
        if (ws.readyState !== WebSocket.OPEN) {
          ws.close();
          reject(new Error('Multiplayer server connection timed out.'));
        }
      }, 8000);

      ws.onopen = () => {
        clearTimeout(timeout);
        this.emitStatus('connected');
        this.startPingLoop();
        if (this.lastJoinInfo) {
          this.seq = 1;
          this.send({
            v: PROTOCOL_VERSION,
            type: 'controller:join',
            roomCode: this.lastJoinInfo.roomCode,
            reconnectToken: this.lastJoinInfo.reconnectToken,
          });
        }
        resolve();
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as ServerMessage;
          if (msg.type === 'pong') {
            this.latencyMs = Math.max(0, Math.round(Date.now() - msg.ts));
            this.emitStatus('connected');
            return;
          }
          if (msg.type === 'room:joined' && msg.reconnectToken) {
            this.lastJoinInfo = {
              roomCode: msg.roomCode,
              reconnectToken: msg.reconnectToken,
              isController: true,
            };
          }
          for (const cb of this.messageListeners) {
            cb(msg);
          }
        } catch {
          // Ignore invalid messages
        }
      };

      ws.onerror = () => {
        clearTimeout(timeout);
        if (this.status === 'connecting') {
          reject(new Error('Could not connect to the Arena Rush multiplayer server.'));
        }
      };

      ws.onclose = () => {
        clearTimeout(timeout);
        this.stopPingLoop();
        if (!this.manualClose && this.lastJoinInfo) {
          this.emitStatus('reconnecting');
          this.reconnectTimer = setTimeout(() => {
            void this.connect().catch(() => {
              this.emitStatus('disconnected');
            });
          }, 1500);
        } else {
          this.emitStatus('disconnected');
        }
      };
    });
  }

  public disconnect(): void {
    this.manualClose = true;
    this.lastJoinInfo = null;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.stopPingLoop();
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.emitStatus('disconnected');
  }

  public clearReconnectSession(): void {
    this.lastJoinInfo = null;
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    this.pingInterval = setInterval(() => {
      this.send({
        v: PROTOCOL_VERSION,
        type: 'ping',
        ts: Date.now(),
        lastRttMs: this.latencyMs,
      });
    }, 2500);
  }

  private stopPingLoop(): void {
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
  }

  public send(msg: ClientMessage): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    try {
      this.ws.send(JSON.stringify(msg));
      return true;
    } catch {
      return false;
    }
  }

  public createRoom(params: {
    mode: RoomMode;
    rounds: number;
    roundDurationSec: number;
    displayName?: string;
    fighterId?: FighterId;
    gloveId?: string;
    idToken?: string | null;
  }): boolean {
    this.seq = 1;
    return this.send({
      v: PROTOCOL_VERSION,
      type: 'room:create',
      mode: params.mode,
      rounds: params.rounds,
      roundDurationSec: params.roundDurationSec,
      displayName: params.displayName,
      fighterId: params.fighterId,
      gloveId: params.gloveId,
      idToken: params.idToken ?? undefined,
    });
  }

  public joinRoom(params: {
    roomCode: string;
    displayName?: string;
    fighterId?: FighterId;
    gloveId?: string;
    idToken?: string | null;
    asSpectator?: boolean;
  }): boolean {
    this.seq = 1;
    return this.send({
      v: PROTOCOL_VERSION,
      type: 'room:join',
      roomCode: params.roomCode,
      displayName: params.displayName,
      fighterId: params.fighterId,
      gloveId: params.gloveId,
      idToken: params.idToken ?? undefined,
      asSpectator: params.asSpectator,
    });
  }

  public joinController(params: {
    roomCode: string;
    pairingToken?: string;
    preferredSlot?: 1 | 2;
    displayName?: string;
    fighterId?: FighterId;
    gloveId?: string;
    idToken?: string | null;
  }): boolean {
    this.seq = 1;
    return this.send({
      v: PROTOCOL_VERSION,
      type: 'controller:join',
      roomCode: params.roomCode,
      pairingToken: params.pairingToken,
      preferredSlot: params.preferredSlot,
      displayName: params.displayName,
      fighterId: params.fighterId,
      gloveId: params.gloveId,
      idToken: params.idToken ?? undefined,
    });
  }

  public setReady(ready: boolean): boolean {
    return this.send({ v: PROTOCOL_VERSION, type: 'controller:ready', ready });
  }

  public selectFighter(fighterId: FighterId, gloveId?: string): boolean {
    return this.send({ v: PROTOCOL_VERSION, type: 'fighter:select', fighterId, gloveId });
  }

  public requestStart(): boolean {
    return this.send({ v: PROTOCOL_VERSION, type: 'match:request_start' });
  }

  public requestRematch(): boolean {
    return this.send({ v: PROTOCOL_VERSION, type: 'match:request_rematch' });
  }

  public joinMatchmaking(params: {
    queueType: 'quick_match' | 'ranked';
    displayName?: string;
    fighterId?: FighterId;
    gloveId?: string;
    idToken?: string | null;
  }): boolean {
    return this.send({
      v: PROTOCOL_VERSION,
      type: 'matchmaking:join',
      queueType: params.queueType,
      displayName: params.displayName,
      fighterId: params.fighterId,
      gloveId: params.gloveId,
      idToken: params.idToken ?? undefined,
    });
  }

  public leaveMatchmaking(): boolean {
    return this.send({ v: PROTOCOL_VERSION, type: 'matchmaking:leave' });
  }

  public leaveRoom(): boolean {
    this.lastJoinInfo = null;
    return this.send({ v: PROTOCOL_VERSION, type: 'room:leave' });
  }

  public sendMove(x: number, z: number): boolean {
    return this.send({
      v: PROTOCOL_VERSION,
      type: 'input:move',
      seq: this.seq++,
      x,
      z,
      ts: Date.now(),
    });
  }

  public sendPunch(punch: PunchType): boolean {
    return this.send({
      v: PROTOCOL_VERSION,
      type: 'input:punch',
      seq: this.seq++,
      punch,
      ts: Date.now(),
    });
  }

  public sendGuard(active: boolean): boolean {
    return this.send({
      v: PROTOCOL_VERSION,
      type: 'input:guard',
      seq: this.seq++,
      active,
      ts: Date.now(),
    });
  }

  public sendDodge(direction: DodgeDirection): boolean {
    return this.send({
      v: PROTOCOL_VERSION,
      type: 'input:dodge',
      seq: this.seq++,
      direction,
      ts: Date.now(),
    });
  }
}

export const multiplayerClient = new MultiplayerClient();
