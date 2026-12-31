import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import WebSocket from 'ws';
import { AuthoritativeMultiplayerServer } from '../server/multiplayerServer.ts';
import { PROTOCOL_VERSION, type ServerMessage } from '../shared/protocol.ts';

interface TestClient {
  ws: WebSocket;
  messages: ServerMessage[];
  send: (payload: Record<string, unknown>) => void;
  waitFor: <T extends ServerMessage['type']>(
    type: T,
    timeoutMs?: number,
    predicate?: (msg: Extract<ServerMessage, { type: T }>) => boolean,
  ) => Promise<Extract<ServerMessage, { type: T }>>;
  close: () => Promise<void>;
}

async function startTestServer() {
  const httpServer = http.createServer((_req, res) => {
    res.writeHead(200);
    res.end('ok');
  });
  const mp = new AuthoritativeMultiplayerServer(httpServer);
  await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const port = (httpServer.address() as AddressInfo).port;
  const wsUrl = `ws://127.0.0.1:${port}/ws`;

  return {
    wsUrl,
    mp,
    close: async () => {
      mp.close();
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    },
  };
}

async function connectClient(wsUrl: string): Promise<TestClient> {
  const ws = new WebSocket(wsUrl);
  const messages: ServerMessage[] = [];
  const listeners: Array<(msg: ServerMessage) => void> = [];

  ws.on('message', (raw) => {
    const parsed = JSON.parse(raw.toString()) as ServerMessage;
    messages.push(parsed);
    for (const fn of [...listeners]) fn(parsed);
  });

  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', (err) => reject(err));
  });

  return {
    ws,
    messages,
    send(payload) {
      ws.send(JSON.stringify({ v: PROTOCOL_VERSION, ...payload }));
    },
    waitFor(type, timeoutMs = 3000, predicate) {
      const existing = messages.find(
        (m) => m.type === type && (!predicate || predicate(m as never)),
      );
      if (existing) {
        return Promise.resolve(existing as never);
      }
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          const idx = listeners.indexOf(onMsg);
          if (idx >= 0) listeners.splice(idx, 1);
          reject(new Error(`Timed out waiting for message type "${type}"`));
        }, timeoutMs);

        const onMsg = (msg: ServerMessage) => {
          if (msg.type === type && (!predicate || predicate(msg as never))) {
            clearTimeout(timer);
            const idx = listeners.indexOf(onMsg);
            if (idx >= 0) listeners.splice(idx, 1);
            resolve(msg as never);
          }
        };
        listeners.push(onMsg);
      });
    },
    async close() {
      if (ws.readyState === WebSocket.CLOSED) return;
      await new Promise<void>((resolve) => {
        ws.once('close', () => resolve());
        ws.close();
      });
    },
  };
}

test('shared-screen room creation, single-use QR pairing token enforcement, slot isolation, and authoritative match start', async () => {
  const srv = await startTestServer();
  const host = await connectClient(srv.wsUrl);
  const phone1 = await connectClient(srv.wsUrl);
  const phone2 = await connectClient(srv.wsUrl);
  const attackerPhone = await connectClient(srv.wsUrl);

  try {
    // 1. Host creates shared-screen room
    host.send({
      type: 'room:create',
      mode: 'shared_screen',
      rounds: 2,
      roundDurationSec: 60,
    });
    const hostJoined = await host.waitFor('room:joined');
    assert.equal(hostJoined.assignedSlot, 'host');
    assert.equal(hostJoined.roomCode.length, 6);
    const { roomCode, pairingTokens } = hostJoined;

    // 2. Invalid room code returns structured ROOM_NOT_FOUND error
    attackerPhone.send({ type: 'room:join', roomCode: 'ZZZZZZ' });
    const notFound = await attackerPhone.waitFor('error');
    assert.equal(notFound.code, 'ROOM_NOT_FOUND');

    // 3. Phone 1 claims Slot 1 via single-use QR pairing token
    phone1.send({
      type: 'controller:join',
      roomCode,
      pairingToken: pairingTokens.slot1,
      displayName: 'AlphaPhone',
    });
    const p1Joined = await phone1.waitFor('room:joined');
    assert.equal(p1Joined.assignedSlot, 1);
    assert.ok(p1Joined.reconnectToken);

    // 4. Attacker tries reusing Slot 1 single-use QR token -> rejected
    attackerPhone.messages.length = 0;
    attackerPhone.send({
      type: 'controller:join',
      roomCode,
      pairingToken: pairingTokens.slot1,
    });
    const reuseErr = await attackerPhone.waitFor('error');
    assert.equal(reuseErr.code, 'TOKEN_ALREADY_USED');

    // 5. Phone 2 claims Slot 2
    phone2.send({
      type: 'controller:join',
      roomCode,
      pairingToken: pairingTokens.slot2,
      displayName: 'BetaPhone',
    });
    const p2Joined = await phone2.waitFor('room:joined');
    assert.equal(p2Joined.assignedSlot, 2);

    // 6. Both phones ready up and host starts match
    phone1.send({ type: 'controller:ready', ready: true });
    phone2.send({ type: 'controller:ready', ready: true });
    await host.waitFor('room:ready_state', 3000, (m) => m.canStart === true);

    host.send({ type: 'match:request_start' });
    const stateMsg = await host.waitFor('match:state');
    assert.equal(stateMsg.state.phase, 'countdown');

    // 7. Host (not a fighter slot) tries sending combat input -> rejected with UNAUTHORIZED_SLOT
    host.messages.length = 0;
    host.send({ type: 'input:punch', seq: 1, punch: 'jab' });
    const unauthErr = await host.waitFor('error');
    assert.equal(unauthErr.code, 'UNAUTHORIZED_SLOT');

    // 8. Phone 1 disconnects mid-match -> server broadcasts connection:reconnecting -> Phone 1 reconnects with reconnectToken
    await phone1.close();
    const reconnecting = await host.waitFor('connection:reconnecting');
    assert.equal(reconnecting.slot, 1);

    const phone1Reconnected = await connectClient(srv.wsUrl);
    try {
      phone1Reconnected.send({
        type: 'controller:join',
        roomCode,
        reconnectToken: p1Joined.reconnectToken,
      });
      const recovered = await host.waitFor('connection:recovered');
      assert.equal(recovered.slot, 1);

      // Reconnected phone receives live match:state immediately and seq=1 inputs are accepted (lastSeq reset!)
      const resumedState = await phone1Reconnected.waitFor('match:state');
      assert.ok(resumedState.state.matchId);
      phone1Reconnected.send({ type: 'input:guard', seq: 1, active: true });
      await new Promise((r) => setTimeout(r, 80));
    } finally {
      await phone1Reconnected.close();
    }
  } finally {
    await host.close();
    await phone1.close();
    await phone2.close();
    await attackerPhone.close();
    await srv.close();
  }
});

test('server rejects unowned cosmetic spoofing from unauthenticated guests', async () => {
  const srv = await startTestServer();
  const guest = await connectClient(srv.wsUrl);
  try {
    guest.send({
      type: 'room:create',
      mode: 'online_private',
      rounds: 2,
      roundDurationSec: 60,
      displayName: 'GuestSpoofer',
      fighterId: 'vanguard',
      gloveId: 'titanium_wrap', // Paid 900 CR cosmetic — guest does not own it
    });
    const joined = await guest.waitFor('room:joined');
    assert.equal(
      joined.slots[0].gloveId,
      'obsidian_pro',
      'Server must sanitize unowned paid gloveId back to free default',
    );
  } finally {
    await guest.close();
    await srv.close();
  }
});

test('quick matchmaking pairs two real players into an authoritative live room', async () => {
  const srv = await startTestServer();
  const c1 = await connectClient(srv.wsUrl);
  const c2 = await connectClient(srv.wsUrl);

  try {
    c1.send({
      type: 'matchmaking:join',
      queueType: 'quick_match',
      displayName: 'BoxerOne',
      fighterId: 'vanguard',
    });
    await c1.waitFor('matchmaking:status');

    c2.send({
      type: 'matchmaking:join',
      queueType: 'quick_match',
      displayName: 'BoxerTwo',
      fighterId: 'titan',
    });

    const [j1, j2] = await Promise.all([
      c1.waitFor('room:joined'),
      c2.waitFor('room:joined'),
    ]);

    assert.equal(j1.roomCode, j2.roomCode);
    assert.equal(j1.assignedSlot, 1);
    assert.equal(j2.assignedSlot, 2);

    const [s1, s2] = await Promise.all([
      c1.waitFor('match:state'),
      c2.waitFor('match:state'),
    ]);
    assert.equal(s1.state.matchId, s2.state.matchId);
  } finally {
    await c1.close();
    await c2.close();
    await srv.close();
  }
});
