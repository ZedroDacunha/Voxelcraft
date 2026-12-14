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

const DEG_TO_RAD = Math.PI / 180;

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
    if (dist < 0.0001) return { x: desired.x, y: desired.y, z: desired.z };

    const nx = dx / dist;
    const ny = dy / dist;
    const nz = dz / dist;
    const step = 0.2;
    let safeT = Math.min(minDistance, dist);

    for (let t = minDistance; t <= dist + 0.001; t += step) {
        const clampedT = Math.min(t, dist);
        const x = focus.x + nx * clampedT;
        const y = focus.y + ny * clampedT;
        const z = focus.z + nz * clampedT;
        if (isSolidAt(Math.floor(x), Math.floor(y), Math.floor(z))) {
            const back = Math.max(minDistance, clampedT - step - 0.2);
            return {
                x: focus.x + nx * back,
                y: focus.y + ny * back,
                z: focus.z + nz * back,
            };
        }
        safeT = clampedT;
        if (clampedT >= dist) break;
    }

    // Verifica também o ponto final (quando o passo cai exatamente fora).
    if (isSolidAt(Math.floor(desired.x), Math.floor(desired.y), Math.floor(desired.z))) {
        const back = Math.max(minDistance, safeT - 0.2);
        return { x: focus.x + nx * back, y: focus.y + ny * back, z: focus.z + nz * back };
    }

    return { x: desired.x, y: desired.y, z: desired.z };
}

/**
 * Calcula a pose alvo da câmera sobre o ombro direito olhando para o tampo.
 */
export function computeCraftingCameraTarget({ tableX, tableY, tableZ, playerX, playerY, playerZ, playerEye = 1.62, playerYaw = 0, minDistance = 0.55, isSolidAt = null }) {
    const focus = craftingTableFocus(tableX, tableY, tableZ);
    const eye = { x: playerX, y: playerY + playerEye, z: playerZ };
    const dx = focus.x - eye.x, dz = focus.z - eye.z, len = Math.hypot(dx, dz);
    const fx = len < 0.0001 ? -Math.sin(playerYaw) : dx / len;
    const fz = len < 0.0001 ? -Math.cos(playerYaw) : dz / len;
    const rx = -fz, rz = fx;
    const candidates = [
        { mode: 'right-standard', back: 0.85, side: 0.72, height: 0.45 },
        { mode: 'right-low', back: 0.82, side: 0.72, height: 0.22 },
        { mode: 'left-standard', back: 0.85, side: -0.72, height: 0.45 },
        { mode: 'left-low', back: 1.05, side: -0.68, height: 0.25 },
        { mode: 'front-diagonal', back: -0.38, side: 0.72, height: 0.88 },
    ];
    const distEye = p => Math.hypot(p.x-eye.x,p.y-eye.y,p.z-eye.z);
    const clear = (from,to) => {
        if (typeof isSolidAt !== 'function') return true;
        const vx=to.x-from.x, vy=to.y-from.y, vz=to.z-from.z;
        const n=Math.max(1,Math.ceil(Math.hypot(vx,vy,vz)/0.1));
        for(let i=1;i<=n;i++){const t=i/n;if(isSolidAt(Math.floor(from.x+vx*t),Math.floor(from.y+vy*t),Math.floor(from.z+vz*t)))return false;}
        return true;
    };
    let chosen=null;
    for(const c of candidates){
        const p={x:eye.x-fx*c.back+rx*c.side,y:eye.y+c.height,z:eye.z-fz*c.back+rz*c.side};
        if(c.mode.endsWith('standard')){
            const horizontal=Math.hypot(focus.x-p.x,focus.z-p.z);
            p.y=Math.max(p.y,focus.y+horizontal*Math.tan(CRAFTING_CAMERA_MIN_PITCH_DEG*Math.PI/180));
        }
        if(distEye(p)<minDistance)continue;
        if(typeof isSolidAt==='function'&&(isSolidAt(Math.floor(p.x),Math.floor(p.y),Math.floor(p.z))||!clear(focus,p)))continue;
        chosen={...c,position:p};break;
    }
    if(!chosen){
        const c=candidates[4],p={x:eye.x+fx*0.38+rx*c.side,y:eye.y+c.height,z:eye.z+fz*0.38+rz*c.side};
        if(distEye(p)<minDistance)p.y=eye.y+minDistance;
        chosen={...c,mode:'fallback-front',position:p};
    }
    const look=lookAngles(chosen.position,focus);
    return {position:chosen.position,focus,yaw:look.yaw,pitch:look.pitch,mode:chosen.mode,eyeDistance:distEye(chosen.position)};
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
        from: null,
        to: null,
        homePose: null,
        pose: null,
        onArrive: null,

        open({ table, fromPose, toPose, homePose = null, onArrive = null }) {
            this.active = true;
            this.mode = 'entering';
            this.progress = 0;
            this.table = table ? { ...table } : null;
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
