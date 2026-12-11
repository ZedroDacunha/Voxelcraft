// Sinalização SDP por convite e canal confiável para estado autoritativo.
import { BLOCKS, ITEMS } from './world-catalog.js';
import { WORLD_HEIGHT } from './world-save-settings.js';
import { isHorizontalFacing } from './world-block-orientation.js';
import { CHAT_INPUT_LIMIT } from './world-chat.js';

export const MAX_BUFFERED_BYTES = 64 * 1024;
const MAX_CRITICAL_QUEUE = 4096;
const MAX_PACKET_BYTES = 256 * 1024;
const CRITICAL_KINDS = new Set(['block', 'weather', 'chat', 'container:request', 'container:update',
    'container:sync', 'drop:spawn', 'drop:pickup', 'drop:remove', 'leave']);

const finiteCoordinate = n => Number.isFinite(n) && Math.abs(n) <= 30000000;
const validStack = stack => stack === null || (stack && Number.isInteger(stack.id) && Object.hasOwn(ITEMS, stack.id) &&
    Number.isInteger(stack.count) && stack.count > 0 && stack.count <= 999 &&
    Number.isInteger(stack.damage ?? 0) && (stack.damage ?? 0) >= 0);
const validSlots = (slots, length) => Array.isArray(slots) && slots.length === length && slots.every(validStack);

export function readSignal(code, type) {
    try {
        if (typeof code !== 'string' || code.length > 65536) throw new Error();
        const [version, seed, kind, sdp] = JSON.parse(atob(code.trim()));
        if (version !== 'Voxelcraft/1' || kind !== type || !Number.isInteger(seed) ||
            seed < 1 || seed > 2147483647 || typeof sdp !== 'string' || !sdp.startsWith('v=0')) throw new Error();
        return { seed, description: { type, sdp } };
    } catch {
        throw new Error(type === 'offer' ? 'Cole o convite completo do anfitrião.' : 'Cole a resposta completa do colega.');
    }
}

export function validPacket(p) {
    if (!p || typeof p !== 'object') return false;
    const coordinate = finiteCoordinate;
    if (p.kind === 'weather') return ['storm', 'rain', 'clear', 'auto'].includes(p.mode);
    if (p.kind === 'pose') return (p.rain === undefined || (Number.isFinite(p.rain) && p.rain >= 0 && p.rain <= 1))
        && (p.storm === undefined || (Number.isFinite(p.storm) && p.storm >= 0 && p.storm <= 1))
        && [p.x, p.y, p.z].every(coordinate) && Number.isFinite(p.yaw)
        && Number.isFinite(p.clock) && p.clock >= 0 && p.clock < 1;
    if (p.kind === 'chat') return typeof p.text === 'string' && p.text.length > 0 && p.text.length <= CHAT_INPUT_LIMIT;
    if (p.kind === 'container:request' || p.kind === 'container:update' || p.kind === 'container:sync') {
        const size = p.type === 'chest' ? 27 : p.type === 'furnace' ? 3 : 0;
        return size > 0 && [p.x, p.y, p.z].every(Number.isInteger) &&
            [p.x, p.y, p.z].every(coordinate) && Number.isInteger(p.rev) && p.rev >= 0 &&
            validSlots(p.slots, size) &&
            (p.type !== 'furnace' || [p.burn, p.burnMax, p.cook].every(n => Number.isFinite(n) && n >= 0));
    }
    if (p.kind === 'drop:spawn') return typeof p.dropId === 'string' && p.dropId.length <= 96 &&
        Number.isInteger(p.itemId) && Object.hasOwn(ITEMS, p.itemId) &&
        Number.isInteger(p.count) && p.count > 0 && p.count <= 999 &&
        [p.x, p.y, p.z, p.vx, p.vy, p.vz].every(Number.isFinite) &&
        [p.x, p.y, p.z].every(coordinate) && [p.vx, p.vy, p.vz].every(n => Math.abs(n) <= 100) &&
        (p.damage === undefined || Number.isInteger(p.damage) && p.damage >= 0);
    if (p.kind === 'drop:pickup') return typeof p.dropId === 'string' && p.dropId.length > 0 && p.dropId.length <= 96;
    if (p.kind === 'drop:remove') return typeof p.dropId === 'string' && p.dropId.length > 0 && p.dropId.length <= 96 &&
        (p.collector === undefined || ['host', 'guest'].includes(p.collector)) &&
        (p.itemId === undefined || Object.hasOwn(ITEMS, p.itemId)) &&
        (p.count === undefined || Number.isInteger(p.count) && p.count > 0 && p.count <= 999) &&
        (p.damage === undefined || Number.isInteger(p.damage) && p.damage >= 0);
    if (p.kind === 'leave') return true;
    return p.kind === 'block' && [p.x, p.z].every(n => Number.isInteger(n) && coordinate(n))
        && Number.isInteger(p.y) && p.y >= 0 && p.y < WORLD_HEIGHT
        && Number.isInteger(p.type) && (p.type === 0 || Object.hasOwn(BLOCKS, p.type))
        && isHorizontalFacing(p.facing);
}

// Estado versionado e idempotente: o host só aceita a revisão esperada e cada
// drop só pode ser confirmado uma vez durante a vida da sala.
export function createOnlineStateAuthority() {
    const containers = new Map();
    const drops = new Map();
    const keyOf = p => `${p.type}:${p.x},${p.y},${p.z}`;
    return {
        readContainer(packet) { return containers.get(keyOf(packet)) ?? null; },
        acceptContainer(packet) {
            if (!validPacket(packet) || !packet.kind.startsWith('container:')) return null;
            const key = keyOf(packet), current = containers.get(key);
            if (packet.kind === 'container:request') return current ? { ...current, slots: current.slots.map(stack => stack ? { ...stack } : null) } : null;
            if (packet.kind === 'container:update') {
                if ((current?.rev ?? 0) !== packet.rev) return current ? { ...current } : null;
                const next = { ...packet, kind: 'container:sync', rev: packet.rev + 1,
                    slots: packet.slots.map(stack => stack ? { ...stack } : null) };
                containers.set(key, next);
                return { ...next, slots: next.slots.map(stack => stack ? { ...stack } : null) };
            }
            if (!current || packet.rev > current.rev) {
                const next = { ...packet, slots: packet.slots.map(stack => stack ? { ...stack } : null) };
                containers.set(key, next);
                return next;
            }
            return null;
        },
        registerDrop(packet) {
            if (!validPacket(packet) || packet.kind !== 'drop:spawn' || drops.has(packet.dropId)) return false;
            drops.set(packet.dropId, { ...packet, collected: false });
            return true;
        },
        collectDrop(dropId) {
            const drop = drops.get(dropId);
            if (!drop || drop.collected) return false;
            drop.collected = true;
            return true;
        },
        removeDrop(dropId) { return drops.delete(dropId); },
        hasDrop(dropId) { return drops.has(dropId) && !drops.get(dropId).collected; },
        clear() { containers.clear(); drops.clear(); },
    };
}

export function createOnlineRoom({ host, seed, onOpen, onClose, onConnectionIssue = () => {} }) {
    const peer = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    let channel, receiver, closed = false, pending = [], criticalQueue = [], drainTimer = null;
    let iceTimer = null, gatherTimer = null, gatherCheck = null, gatherResolve = null, reportedFailure = false;
    const state = createOnlineStateAuthority();
    function stopTimers() {
        if (drainTimer !== null) clearTimeout(drainTimer);
        if (iceTimer !== null) clearTimeout(iceTimer);
        if (gatherTimer !== null) clearTimeout(gatherTimer);
        if (gatherCheck) peer.removeEventListener('icegatheringstatechange', gatherCheck);
        drainTimer = iceTimer = gatherTimer = null;
        gatherCheck = null;
        const resolveGathering = gatherResolve;
        gatherResolve = null;
        resolveGathering?.();
    }
    function close() {
        if (closed) return;
        closed = true;
        stopTimers();
        pending = [];
        criticalQueue = [];
        peer.onconnectionstatechange = peer.oniceconnectionstatechange = null;
        try { channel?.close?.(); } catch {}
        try { peer.close(); } catch {}
        state.clear();
        onClose();
    }
    function failConnection(reason) {
        if (closed || reportedFailure) return;
        reportedFailure = true;
        onConnectionIssue(reason);
        close();
    }
    function flushCritical() {
        if (closed || !channel || channel.readyState !== 'open') return;
        while (criticalQueue.length && channel.bufferedAmount < MAX_BUFFERED_BYTES) {
            const payload = criticalQueue[0];
            try { channel.send(payload); criticalQueue.shift(); }
            catch { failConnection('send-failed'); return; }
        }
        if (criticalQueue.length && drainTimer === null) {
            drainTimer = setTimeout(() => { drainTimer = null; flushCritical(); }, 40);
        }
    }
    function deliver(packet) {
        if (packet.kind === 'leave') { close(); return; }
        if (!validPacket(packet)) return;
        if (receiver) receiver(packet);
        else if (pending.length < 8192) pending.push(packet);
        else close();
    }
    function attach(dataChannel) {
        if (channel || dataChannel.label !== 'voxelcraft/1') { dataChannel.close(); return; }
        channel = dataChannel;
        channel.bufferedAmountLowThreshold = Math.floor(MAX_BUFFERED_BYTES / 2);
        channel.onbufferedamountlow = flushCritical;
        channel.onopen = () => { if (!closed) { flushCritical(); onOpen(); } };
        channel.onclose = () => close();
        channel.onerror = () => failConnection('data-channel-error');
        channel.onmessage = ({ data }) => {
            if (closed || typeof data !== 'string' || data.length > MAX_PACKET_BYTES) return;
            let packet;
            try { packet = JSON.parse(data); } catch { return; }
            deliver(packet);
        };
    }
    peer.onconnectionstatechange = () => {
        if (peer.connectionState === 'failed') failConnection('connection-failed');
        else if (peer.connectionState === 'closed') close();
    };
    peer.oniceconnectionstatechange = () => {
        if (peer.iceConnectionState === 'failed') failConnection('ice-failed');
        else if (peer.iceConnectionState === 'disconnected' && iceTimer === null) {
            iceTimer = setTimeout(() => {
                iceTimer = null;
                if (peer.iceConnectionState === 'disconnected') failConnection('ice-timeout');
            }, 15000);
        } else if (peer.iceConnectionState === 'connected' || peer.iceConnectionState === 'completed') {
            if (iceTimer !== null) clearTimeout(iceTimer);
            iceTimer = null;
        }
    };
    if (host) attach(peer.createDataChannel('voxelcraft/1'));
    else peer.ondatachannel = event => attach(event.channel);
    async function makeCode() {
        await peer.setLocalDescription(host ? await peer.createOffer() : await peer.createAnswer());
        if (peer.iceGatheringState !== 'complete') await new Promise(resolve => {
            gatherResolve = resolve;
            const finish = () => {
                if (gatherTimer !== null) clearTimeout(gatherTimer);
                gatherTimer = null;
                if (gatherCheck) peer.removeEventListener('icegatheringstatechange', gatherCheck);
                gatherCheck = null;
                gatherResolve = null;
                resolve();
            };
            gatherCheck = () => { if (peer.iceGatheringState === 'complete') finish(); };
            gatherTimer = setTimeout(finish, 10000);
            peer.addEventListener('icegatheringstatechange', gatherCheck);
            gatherCheck();
        });
        const description = peer.localDescription;
        if (closed || !description?.sdp.includes('a=candidate:')) {
            failConnection('ice-no-candidates');
            throw new Error('A rede não forneceu candidatos ICE. A conexão direta pode estar bloqueada pelo NAT/firewall; tentem outra rede ou Wi-Fi.');
        }
        return btoa(JSON.stringify(['Voxelcraft/1', seed, description.type, description.sdp]));
    }
    return {
        host, seed, makeCode, close, state,
        leave() { this.send({ kind: 'leave' }); close(); },
        get connected() { return !closed && channel?.readyState === 'open'; },
        get closed() { return closed; },
        get queuedCritical() { return criticalQueue.length; },
        applySignal(signal) {
            if (signal.seed !== seed) throw new Error('Essa resposta pertence a outra partida.');
            return peer.setRemoteDescription(signal.description);
        },
        receive(callback) {
            receiver = callback;
            for (const packet of pending) receiver(packet);
            pending = [];
        },
        send(packet) {
            if (closed || !channel || channel.readyState !== 'open' || !validPacket(packet)) return false;
            let payload;
            try { payload = JSON.stringify(packet); } catch { return false; }
            if (payload.length > MAX_PACKET_BYTES) return false;
            if (packet.kind === 'pose') {
                if (channel.bufferedAmount >= MAX_BUFFERED_BYTES) return false;
                try { channel.send(payload); return true; } catch { return false; }
            }
            if (!CRITICAL_KINDS.has(packet.kind)) return false;
            if (criticalQueue.length >= MAX_CRITICAL_QUEUE) {
                failConnection('critical-queue-overflow');
                return false;
            }
            criticalQueue.push(payload);
            flushCritical();
            return true;
        },
    };
}
