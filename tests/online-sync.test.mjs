import test from 'node:test';
import assert from 'node:assert/strict';
import { createOnlineRoom, createOnlineStateAuthority, MAX_BUFFERED_BYTES, validPacket } from '../world-online.js';
import { ID } from '../world-catalog.js';

const chest = (rev, count) => ({
    kind: 'container:update', type: 'chest', x: 4, y: 5, z: -2, rev,
    slots: Array.from({ length: 27 }, (_, i) => i === 0 && count ? { id: ID.STONE, count } : null),
});
const furnace = (rev, count) => ({
    kind: 'container:update', type: 'furnace', x: 8, y: 9, z: 1, rev,
    slots: [{ id: ID.IRON_ORE, count }, null, null], burn: 4, burnMax: 10, cook: 2,
});

test('host versiona containers e rejeita duas edições concorrentes da mesma revisão', () => {
    const host = createOnlineStateAuthority();
    const guest = createOnlineStateAuthority();
    const first = host.acceptContainer(chest(0, 12));
    assert.equal(first.rev, 1);
    guest.acceptContainer(first);
    const accepted = host.acceptContainer({ ...chest(1, 11), kind: 'container:update' });
    assert.equal(accepted.rev, 2);
    guest.acceptContainer(accepted);
    const stale = host.acceptContainer({ ...chest(1, 10), kind: 'container:update' });
    assert.equal(stale.rev, 2);
    assert.deepEqual(guest.readContainer(first).slots, accepted.slots);
    assert.equal(host.readContainer(chest(0, 0)).slots[0].count, 11);
});

test('fornalha replica slots, combustível e progresso com revisão crescente', () => {
    const host = createOnlineStateAuthority();
    const guest = createOnlineStateAuthority();
    const sync = host.acceptContainer(furnace(0, 3));
    assert.equal(sync.rev, 1);
    assert.equal(sync.burn, 4);
    assert.equal(sync.burnMax, 10);
    assert.equal(sync.cook, 2);
    assert.deepEqual(guest.acceptContainer(sync).slots, sync.slots);
    assert.equal(host.acceptContainer({ ...furnace(1, 2), kind: 'container:update', burn: 3, cook: 4 }).rev, 2);
});

test('coleta de drop é idempotente mesmo com pedidos concorrentes', () => {
    const state = createOnlineStateAuthority();
    const drop = { kind: 'drop:spawn', dropId: 'room-1:1', itemId: ID.APPLE, count: 1,
        x: 1, y: 2, z: 3, vx: 0, vy: 2, vz: 0 };
    assert.equal(validPacket(drop), true);
    assert.equal(state.registerDrop(drop), true);
    assert.equal(state.registerDrop(drop), false);
    const results = Array.from({ length: 20 }, () => state.collectDrop(drop.dropId));
    assert.equal(results.filter(Boolean).length, 1);
    assert.equal(state.hasDrop(drop.dropId), false);
});

test('pose respeita backpressure e mensagens críticas aguardam na ordem', t => {
    const sent = [];
    const channel = {
        label: 'voxelcraft/1', readyState: 'open', bufferedAmount: MAX_BUFFERED_BYTES,
        bufferedAmountLowThreshold: 0, onbufferedamountlow: null,
        send(value) { sent.push(JSON.parse(value)); },
        close() { this.readyState = 'closed'; },
    };
    class Peer {
        createDataChannel() { return channel; }
        close() {}
    }
    const original = globalThis.RTCPeerConnection;
    globalThis.RTCPeerConnection = Peer;
    t.after(() => { if (original) globalThis.RTCPeerConnection = original; else delete globalThis.RTCPeerConnection; });
    const room = createOnlineRoom({ host: true, seed: 4, onOpen() {}, onClose() {} });
    const pose = { kind: 'pose', x: 0, y: 1, z: 0, yaw: 0, clock: 0 };
    assert.equal(room.send(pose), false);
    const a = { kind: 'chat', text: 'primeira' }, b = { kind: 'chat', text: 'segunda' };
    assert.equal(room.send(a), true);
    assert.equal(room.send(b), true);
    assert.equal(room.queuedCritical, 2);
    channel.bufferedAmount = 0;
    channel.onbufferedamountlow();
    assert.deepEqual(sent, [a, b]);
    assert.equal(room.queuedCritical, 0);
    room.close();
    room.close();
    assert.equal(room.closed, true);
});

test('fechar sala limpa fila, timers e callbacks sem notificar duas vezes', t => {
    const channel = {
        label: 'voxelcraft/1', readyState: 'open', bufferedAmount: MAX_BUFFERED_BYTES,
        send() {}, close() { this.readyState = 'closed'; },
    };
    let peer;
    class Peer {
        constructor() { peer = this; }
        createDataChannel() { return channel; }
        close() { this.closed = true; }
    }
    const original = globalThis.RTCPeerConnection;
    globalThis.RTCPeerConnection = Peer;
    t.after(() => { if (original) globalThis.RTCPeerConnection = original; else delete globalThis.RTCPeerConnection; });
    let closes = 0;
    const room = createOnlineRoom({ host: true, seed: 9, onOpen() {}, onClose() { closes++; } });
    room.send({ kind: 'chat', text: 'aguardando drenagem' });
    room.close();
    room.close();
    assert.equal(closes, 1);
    assert.equal(room.queuedCritical, 0);
    assert.equal(peer.closed, true);
    assert.equal(peer.oniceconnectionstatechange, null);
    assert.equal(peer.onconnectionstatechange, null);
});
