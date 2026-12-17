/**
 * Braço direito articulado do personagem sobre a Mesa de Trabalho
 * (Parte 3 da bancada imersiva).
 *
 * Sem DOM nem imports de Three/estado do jogo: `THREE`, cena, alvo por
 * quadrante (`getSlotWorldPosition`), fábrica de miniatura (`createItemPreview`),
 * aparência (`getArmAppearance`) e iluminação voxel (`lightObject`) entram por
 * parâmetro — o mesmo padrão de `crafting-table-items.js`.
 *
 * Partes:
 *  - `solveTwoBoneArmIK`: solucionador puro de cinemática inversa de dois ossos
 *    (ombro → cotovelo → mão) com clamp suave de alcance e `poleHint`.
 *  - `sampleArmArc`: interpolação ease-in-out com arco parabólico positivo em Y
 *    para a mão nunca atravessar blocos ou itens apoiados no tampo.
 *  - `createCraftingTableArm`: hierarquia 3D em espaço de mundo, fila limitada
 *    e coalescida de gestos (`fill`, `empty`, `move`, `swap`, `craft`, `open`,
 *    `close`), iluminação voxel e ciclo de vida limpo (`clear` / `dispose`).
 */

const UNIT = 1.8 / 32;
const DEFAULT_UPPER_LEN = 0.36;
const DEFAULT_LOWER_LEN = 0.38;
const MAX_REACH_FACTOR = 0.985;
const MAX_STRETCH_FACTOR = 2.6;
const MAX_QUEUE = 5;
const NORMAL_DURATION = 0.28;
const FAST_DURATION = 0.18;
const HAND_LIFT_Y = 0.11;
const DEFAULT_ARC_HEIGHT = 0.15;

const DEFAULT_COLORS = Object.freeze({
    sleeve: 0x536b47,
    forearm: 0xc9b994,
    cuff: 0xaa9c7d,
    skin: 0xb77c5f,
});

const ARMOR_TIER_COLORS = Object.freeze({
    copper: 0xb64f2a,
    iron: 0x9ba8ad,
    gold: 0xc0841b,
    diamond: 0x3eaec5,
});

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const smoothstep = (t) => {
    const u = clamp(Number.isFinite(t) ? t : 0, 0, 1);
    return u * u * (3 - 2 * u);
};
const safeNum = (v, fallback = 0) => (Number.isFinite(v) ? v : fallback);

function readVec(v, fallbackX = 0, fallbackY = 0, fallbackZ = 0) {
    return {
        x: safeNum(v?.x, fallbackX),
        y: safeNum(v?.y, fallbackY),
        z: safeNum(v?.z, fallbackZ),
    };
}

function writeVec(out, x, y, z) {
    out.x = x;
    out.y = y;
    out.z = z;
    return out;
}

/**
 * Interpola de `from` até `to` com ease-in-out cúbico e arco parabólico
 * positivo em `Y` (pico exato em `t = 0.5`).
 */
export function sampleArmArc(from, to, t, arcHeight = DEFAULT_ARC_HEIGHT, out = {}) {
    const a = readVec(from);
    const b = readVec(to);
    const e = smoothstep(t);
    const lift = Math.max(0, safeNum(arcHeight, 0)) * 4 * e * (1 - e);
    return writeVec(
        out,
        a.x + (b.x - a.x) * e,
        a.y + (b.y - a.y) * e + lift,
        a.z + (b.z - a.z) * e,
    );
}

/**
 * Cinemática inversa analítica para dois ossos (ombro → cotovelo → mão).
 *
 * A distância efetiva da mão é limitada em `[|upper - lower| + eps,
 * (upper + lower) * 0.985]` para nunca gerar `NaN` nem hiperextensão.
 * `poleHint` orienta o plano de dobra (preferencialmente para fora/baixo).
 */
export function solveTwoBoneArmIK({
    shoulder,
    target,
    upperLen = DEFAULT_UPPER_LEN,
    lowerLen = DEFAULT_LOWER_LEN,
    poleHint = { x: 0.7, y: -0.7, z: 0 },
} = {}, out = {}) {
    const s = readVec(shoulder);
    const tgt = readVec(target, s.x, s.y - DEFAULT_UPPER_LEN, s.z);
    const u = Math.max(1e-4, safeNum(upperLen, DEFAULT_UPPER_LEN));
    const l = Math.max(1e-4, safeNum(lowerLen, DEFAULT_LOWER_LEN));
    const pole = readVec(poleHint, 0.7, -0.7, 0);

    let dx = tgt.x - s.x;
    let dy = tgt.y - s.y;
    let dz = tgt.z - s.z;
    let rawDist = Math.hypot(dx, dy, dz);

    let dirX;
    let dirY;
    let dirZ;
    if (rawDist < 1e-6) {
        const pLen = Math.hypot(pole.x, pole.y, pole.z);
        if (pLen > 1e-6) {
            dirX = pole.x / pLen;
            dirY = pole.y / pLen;
            dirZ = pole.z / pLen;
        } else {
            dirX = 0;
            dirY = -1;
            dirZ = 0;
        }
        rawDist = 0;
    } else {
        dirX = dx / rawDist;
        dirY = dy / rawDist;
        dirZ = dz / rawDist;
    }

    const minDist = Math.max(1e-4, Math.abs(u - l) + 1e-4);
    const maxDist = Math.max(minDist, (u + l) * MAX_REACH_FACTOR);
    const dist = clamp(rawDist, minDist, maxDist);

    const handX = s.x + dirX * dist;
    const handY = s.y + dirY * dist;
    const handZ = s.z + dirZ * dist;

    // Projeta `poleHint` no plano perpendicular ao vetor ombro→mão.
    const dot = pole.x * dirX + pole.y * dirY + pole.z * dirZ;
    let bendX = pole.x - dirX * dot;
    let bendY = pole.y - dirY * dot;
    let bendZ = pole.z - dirZ * dot;
    let bendLen = Math.hypot(bendX, bendY, bendZ);
    if (bendLen < 1e-6) {
        // Fallback perpendicular determinístico (preferindo eixo para baixo/fora).
        const fx = Math.abs(dirY) < 0.9 ? 0 : 1;
        const fy = Math.abs(dirY) < 0.9 ? -1 : 0;
        const fdot = fx * dirX + fy * dirY;
        bendX = fx - dirX * fdot;
        bendY = fy - dirY * fdot;
        bendZ = -dirZ * fdot;
        bendLen = Math.hypot(bendX, bendY, bendZ) || 1;
    }
    bendX /= bendLen;
    bendY /= bendLen;
    bendZ /= bendLen;

    const cosAngle = clamp((u * u + dist * dist - l * l) / (2 * u * dist), -1, 1);
    const along = u * cosAngle;
    const perp = Math.sqrt(Math.max(0, u * u - along * along));

    const elbow = out.elbow ? writeVec(out.elbow, 0, 0, 0) : { x: 0, y: 0, z: 0 };
    const hand = out.hand ? writeVec(out.hand, 0, 0, 0) : { x: 0, y: 0, z: 0 };
    writeVec(elbow, s.x + dirX * along + bendX * perp, s.y + dirY * along + bendY * perp, s.z + dirZ * along + bendZ * perp);
    writeVec(hand, handX, handY, handZ);

    out.elbow = elbow;
    out.hand = hand;
    return out;
}

function validSlot(index) {
    if (!Number.isInteger(index)) return null;
    return index >= 0 && index <= 8 ? index : null;
}

function copyItem(item) {
    if (!item || item.id == null) return null;
    return { id: item.id, count: Math.max(1, Number(item.count) || 1), damage: item.damage || 0 };
}

function itemKey(item) {
    if (!item || item.id == null) return '';
    return `${item.id}:${item.damage || 0}`;
}

function resolveColorHex(value, fallback) {
    return Number.isFinite(value) ? value : fallback;
}

/**
 * Normaliza a descrição de um evento de grade num gesto de coreografia.
 * Devolve `null` quando o evento não produz alcance (ex.: `open` ou `close`).
 */
function buildGesture(change) {
    if (!change || typeof change !== 'object') return null;
    const action = change.action;
    if (action === 'open' || action === 'close') return null;

    const fromSlot = validSlot(change.fromSlot);
    const toSlot = validSlot(change.toSlot);
    const payloadItem = change.itemId != null
        ? { id: change.itemId, count: change.count || 1, damage: 0 }
        : null;
    const slotItem = (idx) => (idx != null && Array.isArray(change.slots) ? copyItem(change.slots[idx]) : null);
    const resultItem = copyItem(change.result);

    if (action === 'fill') {
        const targetSlot = toSlot ?? fromSlot;
        if (targetSlot == null) return null;
        return {
            action: 'fill',
            fromSlot: null,
            toSlot: targetSlot,
            item: payloadItem ?? slotItem(targetSlot),
            result: null,
            duration: NORMAL_DURATION,
            elapsed: 0,
        };
    }
    if (action === 'empty') {
        const sourceSlot = fromSlot ?? toSlot;
        if (sourceSlot == null) return null;
        return {
            action: 'empty',
            fromSlot: sourceSlot,
            toSlot: null,
            item: payloadItem ?? slotItem(sourceSlot),
            result: null,
            duration: NORMAL_DURATION,
            elapsed: 0,
        };
    }
    if (action === 'move') {
        const sourceSlot = fromSlot ?? toSlot;
        const targetSlot = toSlot ?? fromSlot;
        if (sourceSlot == null || targetSlot == null) return null;
        return {
            action: 'move',
            fromSlot: sourceSlot,
            toSlot: targetSlot,
            item: payloadItem ?? slotItem(targetSlot) ?? slotItem(sourceSlot),
            result: null,
            duration: NORMAL_DURATION + 0.04,
            elapsed: 0,
        };
    }
    if (action === 'swap') {
        const targetSlot = toSlot ?? fromSlot ?? 4;
        return {
            action: 'swap',
            fromSlot: fromSlot ?? targetSlot,
            toSlot: targetSlot,
            item: payloadItem ?? slotItem(targetSlot),
            result: null,
            duration: 0.24,
            elapsed: 0,
        };
    }
    if (action === 'craft') {
        return {
            action: 'craft',
            fromSlot: fromSlot ?? toSlot ?? 4,
            toSlot: 4,
            item: payloadItem,
            result: resultItem ?? payloadItem,
            duration: 0.26,
            elapsed: 0,
        };
    }
    if (action === 'update') {
        const targetSlot = toSlot ?? fromSlot;
        if (targetSlot == null) return null;
        return {
            action: 'fill',
            fromSlot: null,
            toSlot: targetSlot,
            item: payloadItem ?? slotItem(targetSlot),
            result: null,
            duration: 0.24,
            elapsed: 0,
        };
    }
    return null;
}

function sameGestureTarget(a, b) {
    return a && b && a.action === b.action && a.fromSlot === b.fromSlot && a.toSlot === b.toSlot;
}

/**
 * Fábrica do braço direito articulado sobre a bancada de trabalho.
 */
export function createCraftingTableArm({
    THREE,
    scene,
    getSlotWorldPosition,
    createItemPreview = null,
    getArmAppearance = null,
    lightObject = null,
    upperLen = DEFAULT_UPPER_LEN,
    lowerLen = DEFAULT_LOWER_LEN,
} = {}) {
    if (!THREE || !scene || typeof getSlotWorldPosition !== 'function') {
        throw new Error('createCraftingTableArm precisa de THREE, scene e getSlotWorldPosition');
    }

    const baseUpper = Math.max(0.1, safeNum(upperLen, DEFAULT_UPPER_LEN));
    const baseLower = Math.max(0.1, safeNum(lowerLen, DEFAULT_LOWER_LEN));
    const thickness = 3.85 * UNIT;
    const armDepth = 4.0 * UNIT;

    const root = new THREE.Group();
    root.name = 'crafting-table-arm';
    root.visible = false;

    const ownGeometries = [];
    const ownMaterials = [];
    const registerGeo = (geo) => { ownGeometries.push(geo); return geo; };
    const registerMat = (mat) => { ownMaterials.push(mat); return mat; };

    const sleeveMat = registerMat(new THREE.MeshLambertMaterial({ color: DEFAULT_COLORS.sleeve }));
    const forearmMat = registerMat(new THREE.MeshLambertMaterial({ color: DEFAULT_COLORS.forearm }));
    const cuffMat = registerMat(new THREE.MeshLambertMaterial({ color: DEFAULT_COLORS.cuff }));
    const skinMat = registerMat(new THREE.MeshLambertMaterial({ color: DEFAULT_COLORS.skin }));
    const armorMat = registerMat(new THREE.MeshLambertMaterial({ color: ARMOR_TIER_COLORS.iron }));

    // Segmento superior (ombro → cotovelo) estendendo em -Y a partir da origem.
    const upperArm = new THREE.Group();
    upperArm.name = 'crafting-upper-arm';
    const upperMeshGeo = registerGeo(new THREE.BoxGeometry(thickness, 1, armDepth));
    upperMeshGeo.translate(0, -0.5, 0);
    const upperMesh = new THREE.Mesh(upperMeshGeo, sleeveMat);
    upperMesh.name = 'crafting-upper-sleeve';
    upperMesh.frustumCulled = false;
    upperArm.add(upperMesh);

    const shoulderPadGeo = registerGeo(new THREE.BoxGeometry(thickness * 1.22, 0.34, armDepth * 1.22));
    shoulderPadGeo.translate(0, -0.17, 0);
    const shoulderPad = new THREE.Mesh(shoulderPadGeo, armorMat);
    shoulderPad.name = 'crafting-shoulder-pad';
    shoulderPad.visible = false;
    shoulderPad.frustumCulled = false;
    upperArm.add(shoulderPad);

    // Segmento inferior (cotovelo → mão) com manga creme, punho e mão.
    const forearm = new THREE.Group();
    forearm.name = 'crafting-forearm';
    const forearmSleeveGeo = registerGeo(new THREE.BoxGeometry(thickness * 1.04, 0.62, armDepth * 1.04));
    forearmSleeveGeo.translate(0, -0.31, 0);
    const forearmSleeve = new THREE.Mesh(forearmSleeveGeo, forearmMat);
    forearmSleeve.name = 'crafting-forearm-sleeve';
    forearmSleeve.frustumCulled = false;
    forearm.add(forearmSleeve);

    const cuffGeo = registerGeo(new THREE.BoxGeometry(thickness * 1.08, 0.08, armDepth * 1.08));
    cuffGeo.translate(0, -0.66, 0);
    const cuffMesh = new THREE.Mesh(cuffGeo, cuffMat);
    cuffMesh.name = 'crafting-forearm-cuff';
    cuffMesh.frustumCulled = false;
    forearm.add(cuffMesh);

    const handGeo = registerGeo(new THREE.BoxGeometry(thickness * 0.96, 0.3, armDepth * 0.96));
    handGeo.translate(0, -0.85, 0);
    const handMesh = new THREE.Mesh(handGeo, skinMat);
    handMesh.name = 'crafting-hand';
    handMesh.frustumCulled = false;
    forearm.add(handMesh);

    const handTipAnchor = new THREE.Group();
    handTipAnchor.name = 'crafting-hand-tip';
    handTipAnchor.position.set(0, -1, 0);
    forearm.add(handTipAnchor);

    root.add(upperArm, forearm);

    // Cache de miniaturas acopladas à mão (evita recriar geometria a cada clique).
    const previewCache = new Map();
    let heldKey = '';
    let heldPreview = null;

    // Estado de coreografia e ciclo de vida.
    const queue = [];
    let currentGesture = null;
    let station = null;
    let disposed = false;
    let appearanceSignature = '';

    // Scratches sem alocação por quadro.
    const _down = new THREE.Vector3(0, -1, 0);
    const _dir = new THREE.Vector3();
    const _quat = new THREE.Quaternion();
    const _shoulder = { x: 0, y: 0, z: 0 };
    const _rest = { x: 0, y: 0, z: 0 };
    const _pole = { x: 0, y: -1, z: 0 };
    const _from = { x: 0, y: 0, z: 0 };
    const _to = { x: 0, y: 0, z: 0 };
    const _mid = { x: 0, y: 0, z: 0 };
    const _target = { x: 0, y: 0, z: 0 };
    const _ik = { elbow: { x: 0, y: 0, z: 0 }, hand: { x: 0, y: 0, z: 0 } };

    function setHeldItem(item) {
        const nextKey = itemKey(item);
        if (nextKey === heldKey) return;
        if (heldPreview && heldPreview.parent === handTipAnchor) handTipAnchor.remove(heldPreview);
        heldPreview = null;
        heldKey = '';
        if (!nextKey || typeof createItemPreview !== 'function') return;

        let entry = previewCache.get(nextKey);
        if (entry === undefined) {
            entry = createItemPreview(item) || null;
            previewCache.set(nextKey, entry);
        }
        if (!entry) return;
        heldPreview = entry;
        heldKey = nextKey;
        handTipAnchor.add(heldPreview);
        refreshLightingRegistration();
    }

    function refreshLightingRegistration() {
        if (!root.parent) return;
        root.removeFromParent();
        scene.add(root);
    }

    function applyAppearance() {
        if (typeof getArmAppearance !== 'function') return;
        const info = getArmAppearance() || {};
        const armorTier = typeof info.armorTier === 'string' && Object.hasOwn(ARMOR_TIER_COLORS, info.armorTier)
            ? info.armorTier : null;
        const sleeveColor = resolveColorHex(info.sleeveColor, DEFAULT_COLORS.sleeve);
        const forearmColor = resolveColorHex(info.forearmColor, DEFAULT_COLORS.forearm);
        const cuffColor = resolveColorHex(info.cuffColor, DEFAULT_COLORS.cuff);
        const skinColor = resolveColorHex(info.skinColor, DEFAULT_COLORS.skin);
        const sig = `${sleeveColor}|${forearmColor}|${cuffColor}|${skinColor}|${armorTier ?? ''}`;
        if (sig === appearanceSignature) return;
        appearanceSignature = sig;
        sleeveMat.color.setHex(sleeveColor);
        forearmMat.color.setHex(forearmColor);
        cuffMat.color.setHex(cuffColor);
        skinMat.color.setHex(skinColor);
        if (armorTier) {
            armorMat.color.setHex(ARMOR_TIER_COLORS[armorTier]);
            shoulderPad.visible = true;
            upperMesh.visible = true;
        } else {
            shoulderPad.visible = false;
            upperMesh.visible = true;
        }
    }

    function orientSegment(group, from, to, len) {
        group.position.set(from.x, from.y, from.z);
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const dz = to.z - from.z;
        const dist = Math.hypot(dx, dy, dz);
        if (dist > 1e-5) {
            _dir.set(dx / dist, dy / dist, dz / dist);
            _quat.setFromUnitVectors(_down, _dir);
            group.quaternion.copy(_quat);
        }
        group.scale.set(1, Math.max(1e-3, len), 1);
    }

    function readSlotTarget(slotIndex, out) {
        getSlotWorldPosition(slotIndex, out);
        out.y += HAND_LIFT_Y;
        return out;
    }

    function startNextGesture() {
        currentGesture = queue.shift() || null;
        if (currentGesture && queue.length > 0) {
            currentGesture.duration = Math.min(currentGesture.duration, FAST_DURATION);
        }
        if (!currentGesture) {
            setHeldItem(null);
            root.visible = false;
            if (root.parent) root.removeFromParent();
        }
    }

    function enqueueChange(change) {
        if (disposed || !change) return false;
        if (change.action === 'close') {
            clear();
            return false;
        }
        if (change.station && [change.station.x, change.station.y, change.station.z].every(Number.isFinite)) {
            station = { x: change.station.x, y: change.station.y, z: change.station.z };
        }
        if (change.action === 'open') {
            queue.length = 0;
            currentGesture = null;
            setHeldItem(null);
            root.visible = false;
            if (root.parent) root.removeFromParent();
            return false;
        }
        const gesture = buildGesture(change);
        if (!gesture) return false;

        // Compacta entradas idênticas seguidas (cliques rápidos no mesmo slot).
        const last = queue[queue.length - 1];
        if (sameGestureTarget(last, gesture)) {
            last.item = gesture.item ?? last.item;
            last.result = gesture.result ?? last.result;
            last.duration = FAST_DURATION;
        } else {
            if (queue.length >= MAX_QUEUE) queue.shift();
            queue.push(gesture);
        }

        // Se já está animando quando chega novo gesto, acelera para manter sincronia.
        if (currentGesture) {
            const targetDuration = FAST_DURATION;
            if (currentGesture.duration > targetDuration) {
                const progress = clamp(currentGesture.elapsed / Math.max(1e-4, currentGesture.duration), 0, 1);
                currentGesture.duration = targetDuration;
                currentGesture.elapsed = progress * targetDuration;
            }
        } else {
            startNextGesture();
        }
        return true;
    }

    function computeRigFrame(context) {
        const yaw = safeNum(context?.yaw, 0);
        const playerPos = context?.playerPos || { x: 0, y: 0, z: 0 };
        const eyeY = safeNum(context?.eyeY, 1.62);
        const thirdView = Boolean(context?.thirdViewActive);
        const fwdX = -Math.sin(yaw);
        const fwdZ = -Math.cos(yaw);
        const rightX = Math.cos(yaw);
        const rightZ = -Math.sin(yaw);

        if (thirdView && context?.shoulderWorld && [context.shoulderWorld.x, context.shoulderWorld.y, context.shoulderWorld.z].every(Number.isFinite)) {
            writeVec(_shoulder, context.shoulderWorld.x, context.shoulderWorld.y, context.shoulderWorld.z);
        } else if (thirdView) {
            writeVec(
                _shoulder,
                safeNum(playerPos.x) + rightX * (6.08 * UNIT),
                safeNum(playerPos.y) + 24 * UNIT,
                safeNum(playerPos.z) + rightZ * (6.08 * UNIT),
            );
        } else {
            writeVec(
                _shoulder,
                safeNum(playerPos.x) + rightX * 0.34 + fwdX * 0.06,
                safeNum(playerPos.y) + eyeY - 0.24,
                safeNum(playerPos.z) + rightZ * 0.34 + fwdZ * 0.06,
            );
        }

        writeVec(
            _rest,
            _shoulder.x + fwdX * 0.24 + rightX * 0.14,
            _shoulder.y - 0.34,
            _shoulder.z + fwdZ * 0.24 + rightZ * 0.14,
        );
        writeVec(
            _pole,
            rightX * 0.85 - fwdX * 0.15,
            -0.85,
            rightZ * 0.85 - fwdZ * 0.15,
        );
    }

    function sampleGesture(gesture, progress) {
        if (gesture.action === 'fill') {
            readSlotTarget(gesture.toSlot, _to);
            if (progress < 0.55) {
                setHeldItem(gesture.item);
                sampleArmArc(_rest, _to, progress / 0.55, DEFAULT_ARC_HEIGHT, _target);
            } else {
                setHeldItem(null);
                sampleArmArc(_to, _rest, (progress - 0.55) / 0.45, DEFAULT_ARC_HEIGHT * 0.6, _target);
            }
            return;
        }
        if (gesture.action === 'empty') {
            readSlotTarget(gesture.fromSlot, _to);
            if (progress < 0.5) {
                setHeldItem(null);
                sampleArmArc(_rest, _to, progress / 0.5, DEFAULT_ARC_HEIGHT * 0.8, _target);
            } else {
                setHeldItem(gesture.item);
                sampleArmArc(_to, _rest, (progress - 0.5) / 0.5, DEFAULT_ARC_HEIGHT * 0.6, _target);
            }
            return;
        }
        if (gesture.action === 'move') {
            readSlotTarget(gesture.fromSlot, _from);
            readSlotTarget(gesture.toSlot, _to);
            if (progress < 0.3) {
                setHeldItem(null);
                sampleArmArc(_rest, _from, progress / 0.3, DEFAULT_ARC_HEIGHT * 0.7, _target);
            } else if (progress < 0.72) {
                setHeldItem(gesture.item);
                sampleArmArc(_from, _to, (progress - 0.3) / 0.42, DEFAULT_ARC_HEIGHT, _target);
            } else {
                setHeldItem(null);
                sampleArmArc(_to, _rest, (progress - 0.72) / 0.28, DEFAULT_ARC_HEIGHT * 0.5, _target);
            }
            return;
        }
        if (gesture.action === 'swap') {
            readSlotTarget(gesture.toSlot, _to);
            if (progress < 0.5) {
                setHeldItem(null);
                sampleArmArc(_rest, _to, progress / 0.5, DEFAULT_ARC_HEIGHT * 0.65, _target);
            } else {
                setHeldItem(gesture.item);
                sampleArmArc(_to, _rest, (progress - 0.5) / 0.5, DEFAULT_ARC_HEIGHT * 0.55, _target);
            }
            return;
        }
        // craft: varredura rápida até o centro da mesa (slot 4) recolhendo o resultado.
        readSlotTarget(gesture.fromSlot ?? 0, _from);
        readSlotTarget(4, _mid);
        if (progress < 0.45) {
            setHeldItem(null);
            sampleArmArc(_rest, _from, progress / 0.45, DEFAULT_ARC_HEIGHT * 0.5, _target);
        } else if (progress < 0.68) {
            setHeldItem(gesture.result);
            sampleArmArc(_from, _mid, (progress - 0.45) / 0.23, DEFAULT_ARC_HEIGHT * 0.35, _target);
        } else {
            setHeldItem(gesture.result);
            sampleArmArc(_mid, _rest, (progress - 0.68) / 0.32, DEFAULT_ARC_HEIGHT * 0.6, _target);
        }
    }

    function update(dt, context = {}) {
        if (disposed) return api;
        if (context?.station && [context.station.x, context.station.y, context.station.z].every(Number.isFinite)) {
            station = { x: context.station.x, y: context.station.y, z: context.station.z };
        }
        if (!currentGesture && queue.length > 0) startNextGesture();
        if (!currentGesture) {
            if (root.visible) root.visible = false;
            return api;
        }

        const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
        currentGesture.elapsed += step;
        const progress = clamp(currentGesture.elapsed / Math.max(1e-4, currentGesture.duration), 0, 1);

        if (root.parent !== scene) scene.add(root);
        root.visible = true;
        applyAppearance();
        computeRigFrame(context);
        sampleGesture(currentGesture, progress);

        // Permite alcance visual confortável até a bancada sem hiperextender o solver.
        const distToTarget = Math.hypot(_target.x - _shoulder.x, _target.y - _shoulder.y, _target.z - _shoulder.z);
        const baseReach = (baseUpper + baseLower) * 0.9;
        const scale = distToTarget > baseReach
            ? Math.min(MAX_STRETCH_FACTOR, distToTarget / baseReach)
            : 1;
        const curUpper = baseUpper * scale;
        const curLower = baseLower * scale;

        solveTwoBoneArmIK({
            shoulder: _shoulder,
            target: _target,
            upperLen: curUpper,
            lowerLen: curLower,
            poleHint: _pole,
        }, _ik);

        orientSegment(upperArm, _shoulder, _ik.elbow, curUpper);
        orientSegment(forearm, _ik.elbow, _ik.hand, curLower);

        if (lightObject && station) {
            lightObject(root, station.x + 0.5, station.y + 1.25, station.z + 0.5);
        }

        if (progress >= 1) startNextGesture();
        return api;
    }

    function isActive() {
        return !disposed && (Boolean(currentGesture) || queue.length > 0);
    }

    function isAnimating() {
        return !disposed && Boolean(currentGesture);
    }

    function clear() {
        if (disposed) return api;
        queue.length = 0;
        currentGesture = null;
        station = null;
        setHeldItem(null);
        root.visible = false;
        if (root.parent) root.removeFromParent();
        return api;
    }

    function disposePreviewEntry(entry) {
        if (!entry) return;
        const geos = new Set();
        const mats = new Set();
        if (typeof entry.traverse === 'function') {
            entry.traverse((part) => {
                if (!part.isMesh) return;
                if (part.geometry) geos.add(part.geometry);
                for (const m of Array.isArray(part.material) ? part.material : [part.material]) {
                    if (m) mats.add(m);
                }
            });
        } else {
            if (entry.geometry) geos.add(entry.geometry);
            if (entry.material) mats.add(entry.material);
        }
        geos.forEach((g) => g.dispose?.());
        mats.forEach((m) => m.dispose?.());
    }

    function dispose() {
        if (disposed) return;
        clear();
        disposed = true;
        for (const entry of previewCache.values()) disposePreviewEntry(entry);
        previewCache.clear();
        for (const geo of ownGeometries) geo.dispose?.();
        ownGeometries.length = 0;
        for (const mat of ownMaterials) mat.dispose?.();
        ownMaterials.length = 0;
    }

    const api = {
        root,
        upperArm,
        forearm,
        handTipAnchor,
        enqueueChange,
        update,
        isActive,
        isAnimating,
        clear,
        dispose,
    };

    return api;
}
