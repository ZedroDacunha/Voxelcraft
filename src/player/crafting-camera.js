/**
 * Câmera sobre o ombro para a Mesa de Trabalho (CRAFTING_TABLE).
 *
 * Módulo puro (sem DOM/Three) para calcular o enquadramento e interpolar a
 * transição entre a visão em primeira pessoa e a visão sobre o ombro focada
 * no tampo da bancada. O chamador aplica a pose retornada na câmera real.
 */

export const CRAFTING_CAMERA_DURATION_MS = 320;
export const CRAFTING_CAMERA_MIN_PITCH_DEG = 42;
export const CRAFTING_CAMERA_MAX_PITCH_DEG = 52;
export const CRAFTING_CAMERA_BACK_DISTANCE = 1.15;
export const CRAFTING_CAMERA_SHOULDER_OFFSET = 0.68;
export const CRAFTING_CAMERA_HEIGHT_OFFSET = 0.62;
export const CRAFTING_CAMERA_MIN_DISTANCE = 0.55;
export const CRAFTING_CAMERA_MIN_PLAYER_DISTANCE = 0.55;

const DEG_TO_RAD = Math.PI / 180;
const CAMERA_COLLISION_STEP = 0.1;

export function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}

export function easeInOutCubic(t) {
    const x = clamp(t, 0, 1);
    return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function lerp(a, b, t) {
    return a + (b - a) * t;
}

export function normalizeAngle(angle) {
    let a = angle;
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
}

export function lerpAngle(a, b, t) {
    return a + normalizeAngle(b - a) * t;
}

/**
 * Ângulos de câmera (convenção Three.js Euler YXZ) para olhar de `from` para `to`.
 * yaw=0 olha para -Z; pitch positivo olha para cima; pitch negativo olha para baixo.
 */
export function lookAngles(from, to) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const horizontal = Math.hypot(dx, dz);
    return {
        yaw: Math.atan2(-dx, -dz),
        pitch: Math.atan2(dy, Math.max(0.000001, horizontal)),
    };
}

/** Centro do tampo da bancada (alvo do olhar). */
export function craftingTableFocus(tableX, tableY, tableZ) {
    return { x: tableX + 0.5, y: tableY + 1.0, z: tableZ + 0.5 };
}

function distanceBetween(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function hasClearCameraPath(focus, position, isSolidAt) {
    if (typeof isSolidAt !== 'function') return true;
    const dx = position.x - focus.x;
    const dy = position.y - focus.y;
    const dz = position.z - focus.z;
    const distance = Math.hypot(dx, dy, dz);
    if (!Number.isFinite(distance) || distance < 0.0001) return false;

    const steps = Math.max(1, Math.ceil(distance / CAMERA_COLLISION_STEP));
    for (let i = 1; i <= steps; i++) {
        const t = distance * (i / steps);
        if (isSolidAt(
            Math.floor(focus.x + (dx / distance) * t),
            Math.floor(focus.y + (dy / distance) * t),
            Math.floor(focus.z + (dz / distance) * t),
        )) return false;
    }
    return true;
}

/**
 * Marcha simples do foco até a posição desejada e recua a câmera para antes do
 * primeiro voxel sólido encontrado (evita atravessar parede/teto).
 */
export function pullCameraOutOfSolids(focus, desired, isSolidAt, minDistance = CRAFTING_CAMERA_MIN_DISTANCE) {
    if (typeof isSolidAt !== 'function') return { x: desired.x, y: desired.y, z: desired.z };
    const dx = desired.x - focus.x;
    const dy = desired.y - focus.y;
    const dz = desired.z - focus.z;
    const dist = Math.hypot(dx, dy, dz);
    if (!Number.isFinite(dist) || dist < 0.0001) return { x: desired.x, y: desired.y, z: desired.z };

    const nx = dx / dist;
    const ny = dy / dist;
    const nz = dz / dist;
    const step = CAMERA_COLLISION_STEP;
    const steps = Math.max(1, Math.ceil(dist / step));
    let lastSafeT = 0;

    for (let i = 1; i <= steps; i++) {
        const t = dist * (i / steps);
        const x = focus.x + nx * t;
        const y = focus.y + ny * t;
        const z = focus.z + nz * t;
        if (isSolidAt(Math.floor(x), Math.floor(y), Math.floor(z))) {
            const back = Math.max(0, t - step * 1.5);
            const preferred = Math.min(Math.max(0, minDistance), lastSafeT);
            const safeT = Math.max(preferred, Math.min(lastSafeT, back));
            return {
                x: focus.x + nx * safeT,
                y: focus.y + ny * safeT,
                z: focus.z + nz * safeT,
            };
        }
        lastSafeT = t;
    }

    return { x: desired.x, y: desired.y, z: desired.z };
}

/** Seleciona a primeira pose sem colisão que mantém o tampo visível. */
export function computeCraftingCameraTarget({
    tableX, tableY, tableZ,
    playerX, playerY, playerZ,
    playerEye = 1.62,
    playerYaw = 0,
    backDistance = CRAFTING_CAMERA_BACK_DISTANCE,
    shoulderOffset = CRAFTING_CAMERA_SHOULDER_OFFSET,
    heightOffset = CRAFTING_CAMERA_HEIGHT_OFFSET,
    minDistance = CRAFTING_CAMERA_MIN_DISTANCE,
    minPlayerDistance = CRAFTING_CAMERA_MIN_PLAYER_DISTANCE,
    minPitchDeg = CRAFTING_CAMERA_MIN_PITCH_DEG,
    maxPitchDeg = CRAFTING_CAMERA_MAX_PITCH_DEG,
    isSolidAt = null,
}) {
    const focus = craftingTableFocus(tableX, tableY, tableZ);
    const eye = { x: playerX, y: playerY + playerEye, z: playerZ };

    // Direção horizontal do jogador para a mesa.
    let dx = focus.x - eye.x;
    let dz = focus.z - eye.z;
    const flatLen = Math.hypot(dx, dz);
    let forwardX;
    let forwardZ;
    if (flatLen < 0.0001) {
        forwardX = -Math.sin(playerYaw);
        forwardZ = -Math.cos(playerYaw);
    } else {
        forwardX = dx / flatLen;
        forwardZ = dz / flatLen;
    }

    // Vetor para a direita do jogador quando ele olha para a mesa.
    const rightX = -forwardZ;
    const rightZ = forwardX;

    // Tenta ombros, alturas e a vista frontal antes de recuar por colisão.
    const candidates = [
        { mode: 'right-standard', backDistance, shoulderOffset, heightOffset, adjustPitch: true },
        { mode: 'right-low', backDistance: 1.05, shoulderOffset: 0.68, heightOffset: 0.25 },
        { mode: 'left-standard', backDistance, shoulderOffset: -0.68, heightOffset, adjustPitch: true },
        { mode: 'left-low', backDistance: 1.05, shoulderOffset: -0.68, heightOffset: 0.25 },
        { mode: 'front-diagonal', backDistance: -0.45, shoulderOffset: 0.52, heightOffset: 0.72 },
    ];
    const requestedEyeDistance = Number.isFinite(minPlayerDistance) ? minPlayerDistance : CRAFTING_CAMERA_MIN_PLAYER_DISTANCE;
    const requestedFocusDistance = Number.isFinite(minDistance) ? minDistance : CRAFTING_CAMERA_MIN_DISTANCE;
    const requiredEyeDistance = Math.max(CRAFTING_CAMERA_MIN_PLAYER_DISTANCE, requestedEyeDistance);
    const requiredFocusDistance = Math.max(CRAFTING_CAMERA_MIN_DISTANCE, requestedFocusDistance);

    const candidatePosition = (candidate) => ({
        x: eye.x - forwardX * candidate.backDistance + rightX * candidate.shoulderOffset,
        y: eye.y + candidate.heightOffset,
        z: eye.z - forwardZ * candidate.backDistance + rightZ * candidate.shoulderOffset,
    });
    const isValidPosition = (position) =>
        distanceBetween(position, eye) + 1e-6 >= requiredEyeDistance
        && distanceBetween(position, focus) + 1e-6 >= requiredFocusDistance
        && hasClearCameraPath(focus, position, isSolidAt);
    const makeTarget = (position, mode, { fallback = false, lineOfSight = true } = {}) => {
        const look = lookAngles(position, focus);
        return {
            position,
            focus,
            yaw: look.yaw,
            pitch: look.pitch,
            mode,
            fallback,
            lineOfSight,
            distanceToEye: distanceBetween(position, eye),
        };
    };

    for (const candidate of candidates) {
        const base = candidatePosition(candidate);
        if (!isValidPosition(base)) continue;

        let selected = base;
        if (candidate.adjustPitch) {
            let adjusted = { ...base };
            let look = lookAngles(adjusted, focus);
            let pitchDeg = -look.pitch / DEG_TO_RAD;
            const horizontal = Math.max(0.5, Math.hypot(focus.x - adjusted.x, focus.z - adjusted.z));
            if (pitchDeg < minPitchDeg) {
                adjusted.y += Math.tan(minPitchDeg * DEG_TO_RAD) * horizontal * 0.15;
                look = lookAngles(adjusted, focus);
                pitchDeg = -look.pitch / DEG_TO_RAD;
            }
            if (pitchDeg > maxPitchDeg) {
                adjusted.y -= Math.tan((pitchDeg - maxPitchDeg) * DEG_TO_RAD) * horizontal * 0.35;
            }
            if (isValidPosition(adjusted)) selected = adjusted;
        }
        return makeTarget(selected, candidate.mode);
    }

    // Último recurso: recua um candidato bloqueado, sem entrar na zona da cabeça.
    if (typeof isSolidAt === 'function') {
        for (const candidate of candidates) {
            const desired = candidatePosition(candidate);
            const receded = pullCameraOutOfSolids(focus, desired, isSolidAt, requiredFocusDistance);
            if (isValidPosition(receded)) {
                return makeTarget(receded, `${candidate.mode}-receded`, { fallback: true });
            }
        }
    }

    // Sem nenhuma posição livre, mantém a câmera afastada e expõe o modo degradado.
    const emergency = candidates
        .map(candidate => ({ candidate, position: candidatePosition(candidate) }))
        .filter(({ position }) => distanceBetween(position, eye) + 1e-6 >= requiredEyeDistance)
        .sort((a, b) => distanceBetween(b.position, eye) - distanceBetween(a.position, eye))[0];
    const fallbackPosition = emergency?.position || {
        x: eye.x + forwardX * requiredEyeDistance,
        y: eye.y + 0.25,
        z: eye.z + forwardZ * requiredEyeDistance,
    };
    return makeTarget(fallbackPosition, 'fallback-obstructed', {
        fallback: true,
        lineOfSight: hasClearCameraPath(focus, fallbackPosition, isSolidAt),
    });
}

export function createPose({ x, y, z, yaw, pitch }) {
    return {
        x: Number(x) || 0,
        y: Number(y) || 0,
        z: Number(z) || 0,
        yaw: Number(yaw) || 0,
        pitch: Number(pitch) || 0,
    };
}

export function interpolatePose(from, to, t) {
    return createPose({
        x: lerp(from.x, to.x, t),
        y: lerp(from.y, to.y, t),
        z: lerp(from.z, to.z, t),
        yaw: lerpAngle(from.yaw, to.yaw, t),
        pitch: lerp(from.pitch, to.pitch, t),
    });
}

/**
 * Controlador de estado da transição de câmera da bancada.
 * Não toca na câmera real; o chamador lê a pose em `update()`.
 */
export function createCraftingCameraController({ durationMs = CRAFTING_CAMERA_DURATION_MS } = {}) {
    return {
        active: false,
        mode: 'idle', // idle | entering | active | leaving
        progress: 0,
        durationMs,
        table: null,
        focus: null,
        viewMode: null,
        fallback: false,
        lineOfSight: null,
        from: null,
        to: null,
        homePose: null,
        pose: null,
        onArrive: null,

        open({ table, focus = null, viewMode = 'right-standard', fallback = false, lineOfSight = true, fromPose, toPose, homePose = null, onArrive = null }) {
            this.active = true;
            this.mode = 'entering';
            this.progress = 0;
            this.table = table ? { ...table } : null;
            this.focus = focus ? { ...focus } : null;
            this.viewMode = viewMode;
            this.fallback = Boolean(fallback);
            this.lineOfSight = Boolean(lineOfSight);
            this.from = createPose(fromPose);
            this.to = createPose(toPose);
            // homePose: destino de retorno (olhos do jogador + look.yaw/pitch original).
            this.homePose = createPose(homePose || fromPose);
            this.pose = createPose(fromPose);
            this.onArrive = typeof onArrive === 'function' ? onArrive : null;
        },

        close({ toPose, onArrive = null, fromPose = null }) {
            // Idle: não iniciar leaving nem mover câmera (evita salto ao clicar fechar sem câmera ativa).
            if (this.mode === 'idle' || !this.active) {
                if (typeof onArrive === 'function') onArrive();
                return;
            }
            // entering/active: volta exatamente da pose atual até homePose.
            const current = this.pose ? createPose(this.pose) : (fromPose ? createPose(fromPose) : createPose(toPose || this.homePose || this.from));
            const target = createPose(toPose || this.homePose || this.from || current);
            this.active = true;
            this.mode = 'leaving';
            this.progress = 0;
            this.from = current;
            this.to = target;
            this.pose = current;
            this.onArrive = typeof onArrive === 'function' ? onArrive : null;
        },

        cancel() {
            this.active = false;
            this.mode = 'idle';
            this.progress = 0;
            this.table = null;
            this.focus = null;
            this.viewMode = null;
            this.fallback = false;
            this.lineOfSight = null;
            this.from = null;
            this.to = null;
            this.homePose = null;
            this.pose = null;
            this.onArrive = null;
        },

        /**
         * Avança a transição. Retorna a pose atual (ou null se inativo).
         * @param {number} dtMs
         */
        update(dtMs) {
            if (!this.active || !this.from || !this.to) return null;
            if (this.mode === 'active') {
                this.pose = createPose(this.to);
                return this.pose;
            }
            const duration = Math.max(1, this.durationMs);
            const next = this.progress + (Math.max(0, dtMs) / duration);
            this.progress = next >= 1 - 1e-6 ? 1 : (next <= 0 ? 0 : next);
            const t = easeInOutCubic(this.progress);
            this.pose = interpolatePose(this.from, this.to, t);

            if (this.progress >= 1) {
                const finishedMode = this.mode;
                const onArrive = this.onArrive;
                if (finishedMode === 'entering') {
                    this.mode = 'active';
                    this.pose = createPose(this.to);
                    this.onArrive = null;
                    if (onArrive) onArrive();
                } else if (finishedMode === 'leaving') {
                    const finalPose = createPose(this.to);
                    this.cancel();
                    if (onArrive) onArrive();
                    return finalPose;
                }
            }
            return this.pose;
        },

        getPose() {
            return this.pose ? { ...this.pose } : null;
        },

        isCraftingViewActive() {
            return this.active && (this.mode === 'entering' || this.mode === 'active' || this.mode === 'leaving');
        },

        shouldHideFirstPersonHand() {
            return this.isCraftingViewActive();
        },
    };
}

export function snapshotCraftingGrid(slotsSource, craftN = 3) {
    const slots = [];
    for (let i = 0; i < 9; i++) {
        const s = slotsSource ? slotsSource[i] : null;
        slots.push(s ? { id: s.id, count: s.count, damage: s.damage || 0 } : null);
    }
    return { craftN, slots };
}

export function craftingGridChanged(a, b) {
    if (!a || !b) return true;
    if (a.craftN !== b.craftN) return true;
    for (let i = 0; i < 9; i++) {
        const x = a.slots[i];
        const y = b.slots[i];
        if (!x && !y) continue;
        if (!x || !y) return true;
        if (x.id !== y.id || x.count !== y.count || (x.damage || 0) !== (y.damage || 0)) return true;
    }
    return false;
}

export function buildCraftingGridChange(before, after, { craftResult = null } = {}) {
    const prevSlots = before?.slots || Array(9).fill(null);
    const nextSlots = after?.slots || Array(9).fill(null);
    let fromSlot = null;
    let toSlot = null;
    let itemId = null;
    let count = 0;
    let action = 'update';

    for (let i = 0; i < 9; i++) {
        const p = prevSlots[i];
        const n = nextSlots[i];
        const same = (!p && !n) || (p && n && p.id === n.id && p.count === n.count && (p.damage || 0) === (n.damage || 0));
        if (same) continue;
        if (!p && n) {
            if (action === 'empty' && fromSlot != null) {
                action = 'move';
                toSlot = i;
                itemId = n.id;
                count = n.count;
            } else {
                action = 'fill';
                toSlot = i;
                itemId = n.id;
                count = n.count;
            }
        } else if (p && !n) {
            if (action === 'fill' && toSlot != null) {
                action = 'move';
                fromSlot = i;
                // mantém toSlot/itemId/count do preenchimento
            } else {
                action = 'empty';
                fromSlot = i;
                itemId = p.id;
                count = p.count;
            }
        } else if (p && n) {
            if (p.id === n.id && (p.damage || 0) === (n.damage || 0)) {
                // Mesmo item, contagem diferente: split/merge.
                action = n.count > p.count ? 'fill' : 'empty';
                fromSlot = i;
                toSlot = i;
                itemId = n.id;
                count = Math.abs(n.count - p.count);
            } else {
                action = 'swap';
                fromSlot = i;
                toSlot = i;
                itemId = n.id;
                count = n.count;
            }
        }
    }

    let removed = 0;
    let placed = 0;
    for (let i = 0; i < 9; i++) {
        const p = prevSlots[i];
        const n = nextSlots[i];
        const same = (!p && !n) || (p && n && p.id === n.id && p.count === n.count && (p.damage || 0) === (n.damage || 0));
        if (same) continue;
        if (p && (!n || n.count < p.count || n.id !== p.id)) removed++;
        if (n && (!p || n.count > p.count || n.id !== p.id)) placed++;
    }
    if (removed > 1 && placed === 0) action = 'craft';
    if (removed > 0 && placed > 0 && action !== 'move' && action !== 'swap') action = 'craft';

    return {
        action,
        fromSlot,
        toSlot,
        itemId,
        count,
        craftN: after?.craftN ?? before?.craftN ?? 3,
        slots: nextSlots.map((s) => (s ? { ...s } : null)),
        result: craftResult ? { id: craftResult.id, count: craftResult.count, damage: craftResult.damage || 0 } : null,
    };
}
