/**
 * Braço direito articulado do personagem sobre a Mesa de Trabalho
 * (Parte 3 da bancada imersiva).
 *
 * Reutiliza diretamente a hierarquia real do jogador (`playerModel.rightArm` e
 * `locomotionRig.elbows[1]`), preservando geometria, proporções, textura,
 * roupa (`player-outfit.js`), armadura equipada (`playerArmor.sync()`) e
 * iluminação voxel (`playerLighting`).
 *
 * Regras rígidas:
 *  - ZERO `scale` dinâmico: todos os ossos do braço (`rightArm`, `elbow`,
 *    `handTipAnchor`) permanecem com escala `(1, 1, 1)` em qualquer distância.
 *  - `solveTwoBoneArmIK` limita o alcance em `[minReach, maxReach]` com
 *    comprimentos medidos diretamente da geometria/pivôs reais.
 *  - Quando o quadrante está além de `maxReach`, apenas o tronco inclina
 *    suavemente à frente (até `MAX_TORSO_LEAN`), deslocando o pivô do ombro
 *    de forma rígida em torno da cintura; o braço nunca estica nem descola.
 */

const UNIT = 1.8 / 32;
const DEFAULT_UPPER_LEN = 5 * UNIT;
const DEFAULT_LOWER_LEN = 7 * UNIT;
const MAX_REACH_FACTOR = 0.985;
const MAX_TORSO_LEAN = 0.35;
const MAX_QUEUE = 5;
const NORMAL_DURATION = 0.28;
const FAST_DURATION = 0.18;
const HAND_LIFT_Y = 0.08;
const DEFAULT_ARC_HEIGHT = 0.14;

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
 * Mede os comprimentos rígidos reais do braço direito (`upperLen`: ombro→cotovelo
 * e `lowerLen`: cotovelo→extremidade da mão) a partir da hierarquia do modelo.
 */
export function measureRightArmLengths(rightArm, elbow) {
    const ex = safeNum(elbow?.position?.x, 0);
    const ey = safeNum(elbow?.position?.y, -DEFAULT_UPPER_LEN);
    const ez = safeNum(elbow?.position?.z, 0);
    const rawUpper = Math.hypot(ex, ey, ez);
    const upperLen = rawUpper > 1e-4 ? rawUpper : DEFAULT_UPPER_LEN;

    let lowerLen = DEFAULT_LOWER_LEN;
    const hand = elbow?.getObjectByName?.('hand');
    if (hand?.geometry) {
        if (!hand.geometry.boundingBox && typeof hand.geometry.computeBoundingBox === 'function') {
            hand.geometry.computeBoundingBox();
        }
        const box = hand.geometry.boundingBox;
        if (box) {
            const hy = safeNum(hand.position?.y, 0);
            const tip = Math.max(Math.abs(hy + safeNum(box.min?.y, 0)), Math.abs(hy + safeNum(box.max?.y, 0)));
            if (tip > 1e-4) lowerLen = tip;
        }
    }
    return { upperLen, lowerLen };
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
 * Cinemática inversa analítica rígida para dois ossos (ombro → cotovelo → mão).
 *
 * A distância da mão é limitada em `[minReach, (upperLen + lowerLen) * 0.985]`
 * garantindo `|elbow - shoulder| === upperLen` e `|hand - elbow| === lowerLen`
 * sem `NaN` nem hiperextensão. `poleHint` orienta o cotovelo para fora/baixo.
 */
export function solveTwoBoneArmIK({
    shoulder,
    target,
    upperLen = DEFAULT_UPPER_LEN,
    lowerLen = DEFAULT_LOWER_LEN,
    poleHint = { x: 0.75, y: -0.65, z: -0.2 },
} = {}, out = {}) {
    const s = readVec(shoulder);
    const u = Math.max(1e-4, safeNum(upperLen, DEFAULT_UPPER_LEN));
    const l = Math.max(1e-4, safeNum(lowerLen, DEFAULT_LOWER_LEN));
    const tgt = readVec(target, s.x, s.y - u, s.z);
    const pole = readVec(poleHint, 0.75, -0.65, -0.2);

    const dx = tgt.x - s.x;
    const dy = tgt.y - s.y;
    const dz = tgt.z - s.z;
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

    const maxReach = Math.max(1e-4, (u + l) * MAX_REACH_FACTOR);
    const minReach = Math.min(maxReach, Math.max(0.08, Math.abs(u - l) + 0.04));
    const dist = clamp(rawDist, minReach, maxReach);

    const handX = s.x + dirX * dist;
    const handY = s.y + dirY * dist;
    const handZ = s.z + dirZ * dist;

    // Projeta `poleHint` perpendicular ao eixo ombro→mão.
    const dot = pole.x * dirX + pole.y * dirY + pole.z * dirZ;
    let bendX = pole.x - dirX * dot;
    let bendY = pole.y - dirY * dot;
    let bendZ = pole.z - dirZ * dot;
    let bendLen = Math.hypot(bendX, bendY, bendZ);
    if (bendLen < 1e-6) {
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
        return { action: 'fill', fromSlot: null, toSlot: targetSlot, item: payloadItem ?? slotItem(targetSlot), result: null, duration: NORMAL_DURATION, elapsed: 0 };
    }
    if (action === 'empty') {
        const sourceSlot = fromSlot ?? toSlot;
        if (sourceSlot == null) return null;
        return { action: 'empty', fromSlot: sourceSlot, toSlot: null, item: payloadItem ?? slotItem(sourceSlot), result: null, duration: NORMAL_DURATION, elapsed: 0 };
    }
    if (action === 'move') {
        const sourceSlot = fromSlot ?? toSlot;
        const targetSlot = toSlot ?? fromSlot;
        if (sourceSlot == null || targetSlot == null) return null;
        return { action: 'move', fromSlot: sourceSlot, toSlot: targetSlot, item: payloadItem ?? slotItem(targetSlot) ?? slotItem(sourceSlot), result: null, duration: NORMAL_DURATION + 0.04, elapsed: 0 };
    }
    if (action === 'swap') {
        const targetSlot = toSlot ?? fromSlot ?? 4;
        return { action: 'swap', fromSlot: fromSlot ?? targetSlot, toSlot: targetSlot, item: payloadItem ?? slotItem(targetSlot), result: null, duration: 0.24, elapsed: 0 };
    }
    if (action === 'craft') {
        return { action: 'craft', fromSlot: fromSlot ?? toSlot ?? 4, toSlot: 4, item: payloadItem, result: resultItem ?? payloadItem, duration: 0.26, elapsed: 0 };
    }
    if (action === 'update') {
        const targetSlot = toSlot ?? fromSlot;
        if (targetSlot == null) return null;
        return { action: 'fill', fromSlot: null, toSlot: targetSlot, item: payloadItem ?? slotItem(targetSlot), result: null, duration: 0.24, elapsed: 0 };
    }
    return null;
}

function sameGestureTarget(a, b) {
    return a && b && a.action === b.action && a.fromSlot === b.fromSlot && a.toSlot === b.toSlot;
}

/**
 * Monta uma rotação ortonormal sem torção nem escala: os ossos do personagem
 * apontam ao longo de `-Y` local em repouso (`refRight = +X` preserva a face
 * frontal `+Z` da manga e do punho).
 */
function setBoneDirection(targetQuat, dir, refRight, yAxis, xAxis, zAxis, basis) {
    const len = Math.hypot(dir.x, dir.y, dir.z);
    if (len < 1e-6) return;
    yAxis.set(-dir.x / len, -dir.y / len, -dir.z / len);
    xAxis.copy(refRight).addScaledVector(yAxis, -refRight.dot(yAxis));
    if (xAxis.lengthSq() < 1e-6) {
        xAxis.set(Math.abs(yAxis.x) < 0.9 ? 1 : 0, 0, Math.abs(yAxis.x) < 0.9 ? 0 : 1);
        xAxis.addScaledVector(yAxis, -xAxis.dot(yAxis));
    }
    xAxis.normalize();
    zAxis.crossVectors(xAxis, yAxis).normalize();
    basis.makeBasis(xAxis, yAxis, zAxis);
    targetQuat.setFromRotationMatrix(basis);
}

/**
 * Fábrica do controlador de bancada usando o **braço direito real** do
 * personagem (`playerModel.rightArm` + `locomotionRig.elbows[1]`).
 */
export function createCraftingTableArm({
    THREE,
    playerModel,
    elbow,
    getSlotWorldPosition,
    createItemPreview = null,
    playerArmor = null,
    heldItemAnchor = null,
} = {}) {
    if (!THREE || !playerModel?.root || !playerModel?.rightArm || !elbow || typeof getSlotWorldPosition !== 'function') {
        throw new Error('createCraftingTableArm precisa de THREE, playerModel, elbow e getSlotWorldPosition');
    }

    const { root, rightArm, torso } = playerModel;
    const { upperLen, lowerLen } = measureRightArmLengths(rightArm, elbow);
    const maxReach = (upperLen + lowerLen) * MAX_REACH_FACTOR;

    // Âncora leve para a miniatura do item da grade na ponta real da mão.
    const handTipAnchor = new THREE.Group();
    handTipAnchor.name = 'crafting-hand-tip';
    handTipAnchor.position.set(0, -lowerLen, 0.04);
    handTipAnchor.scale.set(1, 1, 1);
    elbow.add(handTipAnchor);

    // Captura da pose de repouso rígida do ombro direito (antes de qualquer inclinação).
    const restRightArmPos = rightArm.position.clone();
    const waistY = torso ? torso.position.y : 12 * UNIT;
    const shoulderFromWaist = restRightArmPos.y - waistY;
    const resolvedHeldAnchor = heldItemAnchor ?? elbow.getObjectByName?.('heldItem') ?? null;

    // Coleta as ombreiras/peitorais uma vez (zero `traverse` por quadro).
    const chestRightPivots = [];
    const chestLeftPivots = [];
    const chestTorsoPivots = [];
    function refreshArmorPivots() {
        chestRightPivots.length = 0;
        chestLeftPivots.length = 0;
        chestTorsoPivots.length = 0;
        root.traverse((part) => {
            if (part.name === 'chest-right-pivot') chestRightPivots.push(part);
            else if (part.name === 'chest-left-pivot') chestLeftPivots.push(part);
            else if (part.name === 'chest-torso-pivot') chestTorsoPivots.push(part);
        });
    }
    refreshArmorPivots();

    // Cache de miniaturas acopladas à mão durante o transporte.
    const previewCache = new Map();
    let heldKey = '';
    let heldPreview = null;

    // Estado da fila e override temporário do modelo.
    const queue = [];
    let currentGesture = null;
    let disposed = false;
    let overrideActive = false;
    let startedInThirdPerson = false;
    let overrideInThirdPerson = false;
    const savedVisibility = new Map();
    const savedRightArmQuat = new THREE.Quaternion();
    const savedElbowQuat = new THREE.Quaternion();
    let savedTorsoRotX = 0;
    let savedHeldVisible = true;
    const savedRootScale = new THREE.Vector3(1, 1, 1);

    // Scratches sem alocação por quadro.
    const _invRoot = new THREE.Matrix4();
    const _basis = new THREE.Matrix4();
    const _refRight = new THREE.Vector3(1, 0, 0);
    const _yAxis = new THREE.Vector3();
    const _xAxis = new THREE.Vector3();
    const _zAxis = new THREE.Vector3();
    const _upperDir = new THREE.Vector3();
    const _lowerDir = new THREE.Vector3();
    const _upperQuat = new THREE.Quaternion();
    const _upperQuatInv = new THREE.Quaternion();
    const _elbowQuat = new THREE.Quaternion();
    const _targetWorld = new THREE.Vector3();
    const _slotScratch = { x: 0, y: 0, z: 0 };
    const _shoulderLocal = { x: 0, y: 0, z: 0 };
    const _restLocal = { x: 0, y: 0, z: 0 };
    const _fromLocal = { x: 0, y: 0, z: 0 };
    const _toLocal = { x: 0, y: 0, z: 0 };
    const _midLocal = { x: 0, y: 0, z: 0 };
    const _targetLocal = { x: 0, y: 0, z: 0 };
    const _poleLocal = { x: 0.75, y: -0.65, z: -0.2 };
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
    }

    function snapshotVisibilityParts() {
        savedVisibility.clear();
        const parts = [root, playerModel.head, torso, playerModel.leftArm, rightArm,
            playerModel.leftLeg, playerModel.rightLeg,
            ...chestRightPivots, ...chestLeftPivots, ...chestTorsoPivots];
        for (const part of parts) {
            if (part) savedVisibility.set(part, part.visible);
        }
    }

    function beginOverride(thirdViewActive) {
        if (overrideActive) return;
        if (chestRightPivots.length === 0) refreshArmorPivots();
        overrideActive = true;
        startedInThirdPerson = Boolean(thirdViewActive);
        overrideInThirdPerson = startedInThirdPerson;
        snapshotVisibilityParts();
        savedRightArmQuat.copy(rightArm.quaternion);
        savedElbowQuat.copy(elbow.quaternion);
        savedTorsoRotX = torso ? torso.rotation.x : 0;
        savedRootScale.copy(root.scale);
        if (resolvedHeldAnchor) {
            savedHeldVisible = resolvedHeldAnchor.visible;
            resolvedHeldAnchor.visible = false;
        }
    }

    function endOverride(currentThirdView = overrideInThirdPerson) {
        if (!overrideActive) return;
        const restoreVis = !startedInThirdPerson && !currentThirdView;
        overrideActive = false;
        setHeldItem(null);
        rightArm.position.copy(restRightArmPos);
        rightArm.quaternion.copy(savedRightArmQuat);
        rightArm.scale.set(1, 1, 1);
        elbow.quaternion.copy(savedElbowQuat);
        elbow.scale.set(1, 1, 1);
        handTipAnchor.scale.set(1, 1, 1);
        if (torso) torso.rotation.x = savedTorsoRotX;
        if (restoreVis) {
            root.scale.copy(savedRootScale);
            for (const [part, vis] of savedVisibility) part.visible = vis;
        }
        savedVisibility.clear();
        if (resolvedHeldAnchor) resolvedHeldAnchor.visible = savedHeldVisible;
        playerArmor?.sync?.();
    }

    function applyFirstPersonVisibility(showBody) {
        root.visible = true;
        rightArm.visible = true;
        if (playerModel.head) playerModel.head.visible = false;
        if (playerModel.leftArm) playerModel.leftArm.visible = false;
        for (const pivot of chestLeftPivots) pivot.visible = false;
        for (const pivot of chestTorsoPivots) pivot.visible = Boolean(showBody && pivot.parent?.visible);
        for (const pivot of chestRightPivots) pivot.visible = Boolean(pivot.parent?.visible);
        if (torso) torso.visible = Boolean(showBody);
        if (playerModel.leftLeg) playerModel.leftLeg.visible = Boolean(showBody);
        if (playerModel.rightLeg) playerModel.rightLeg.visible = Boolean(showBody);
    }

    function worldSlotToLocal(slotIndex, out) {
        getSlotWorldPosition(slotIndex, _slotScratch);
        _targetWorld.set(_slotScratch.x, _slotScratch.y + HAND_LIFT_Y, _slotScratch.z);
        _targetWorld.applyMatrix4(_invRoot);
        return writeVec(out, _targetWorld.x, _targetWorld.y, _targetWorld.z);
    }

    function startNextGesture() {
        currentGesture = queue.shift() || null;
        if (currentGesture && queue.length > 0) {
            currentGesture.duration = Math.min(currentGesture.duration, FAST_DURATION);
        }
        if (!currentGesture) endOverride(overrideInThirdPerson);
    }

    function enqueueChange(change) {
        if (disposed || !change) return false;
        if (change.action === 'close') {
            clear();
            return false;
        }
        if (change.action === 'open') {
            queue.length = 0;
            currentGesture = null;
            endOverride(overrideInThirdPerson);
            return false;
        }
        const gesture = buildGesture(change);
        if (!gesture) return false;

        const last = queue[queue.length - 1];
        if (sameGestureTarget(last, gesture)) {
            last.item = gesture.item ?? last.item;
            last.result = gesture.result ?? last.result;
            last.duration = FAST_DURATION;
        } else {
            if (queue.length >= MAX_QUEUE) queue.shift();
            queue.push(gesture);
        }

        if (currentGesture) {
            if (currentGesture.duration > FAST_DURATION) {
                const progress = clamp(currentGesture.elapsed / Math.max(1e-4, currentGesture.duration), 0, 1);
                currentGesture.duration = FAST_DURATION;
                currentGesture.elapsed = progress * FAST_DURATION;
            }
        } else {
            startNextGesture();
        }
        return true;
    }

    function sampleGestureLocal(gesture, progress) {
        writeVec(
            _restLocal,
            restRightArmPos.x + 0.04,
            restRightArmPos.y - 0.50,
            restRightArmPos.z + 0.24,
        );
        if (gesture.action === 'fill') {
            worldSlotToLocal(gesture.toSlot, _toLocal);
            if (progress < 0.55) {
                setHeldItem(gesture.item);
                sampleArmArc(_restLocal, _toLocal, progress / 0.55, DEFAULT_ARC_HEIGHT, _targetLocal);
            } else {
                setHeldItem(null);
                sampleArmArc(_toLocal, _restLocal, (progress - 0.55) / 0.45, DEFAULT_ARC_HEIGHT * 0.6, _targetLocal);
            }
            return;
        }
        if (gesture.action === 'empty') {
            worldSlotToLocal(gesture.fromSlot, _toLocal);
            if (progress < 0.5) {
                setHeldItem(null);
                sampleArmArc(_restLocal, _toLocal, progress / 0.5, DEFAULT_ARC_HEIGHT * 0.8, _targetLocal);
            } else {
                setHeldItem(gesture.item);
                sampleArmArc(_toLocal, _restLocal, (progress - 0.5) / 0.5, DEFAULT_ARC_HEIGHT * 0.6, _targetLocal);
            }
            return;
        }
        if (gesture.action === 'move') {
            worldSlotToLocal(gesture.fromSlot, _fromLocal);
            worldSlotToLocal(gesture.toSlot, _toLocal);
            if (progress < 0.3) {
                setHeldItem(null);
                sampleArmArc(_restLocal, _fromLocal, progress / 0.3, DEFAULT_ARC_HEIGHT * 0.7, _targetLocal);
            } else if (progress < 0.72) {
                setHeldItem(gesture.item);
                sampleArmArc(_fromLocal, _toLocal, (progress - 0.3) / 0.42, DEFAULT_ARC_HEIGHT, _targetLocal);
            } else {
                setHeldItem(null);
                sampleArmArc(_toLocal, _restLocal, (progress - 0.72) / 0.28, DEFAULT_ARC_HEIGHT * 0.5, _targetLocal);
            }
            return;
        }
        if (gesture.action === 'swap') {
            worldSlotToLocal(gesture.toSlot, _toLocal);
            if (progress < 0.5) {
                setHeldItem(null);
                sampleArmArc(_restLocal, _toLocal, progress / 0.5, DEFAULT_ARC_HEIGHT * 0.65, _targetLocal);
            } else {
                setHeldItem(gesture.item);
                sampleArmArc(_toLocal, _restLocal, (progress - 0.5) / 0.5, DEFAULT_ARC_HEIGHT * 0.55, _targetLocal);
            }
            return;
        }
        // craft: varredura rápida até o centro da mesa (slot 4) recolhendo o resultado.
        worldSlotToLocal(gesture.fromSlot ?? 0, _fromLocal);
        worldSlotToLocal(4, _midLocal);
        if (progress < 0.45) {
            setHeldItem(null);
            sampleArmArc(_restLocal, _fromLocal, progress / 0.45, DEFAULT_ARC_HEIGHT * 0.5, _targetLocal);
        } else if (progress < 0.68) {
            setHeldItem(gesture.result);
            sampleArmArc(_fromLocal, _midLocal, (progress - 0.45) / 0.23, DEFAULT_ARC_HEIGHT * 0.35, _targetLocal);
        } else {
            setHeldItem(gesture.result);
            sampleArmArc(_midLocal, _restLocal, (progress - 0.68) / 0.32, DEFAULT_ARC_HEIGHT * 0.6, _targetLocal);
        }
    }

    function update(dt, context = {}) {
        if (disposed) return api;
        const thirdViewActive = Boolean(context?.thirdViewActive);
        if (!currentGesture && queue.length > 0) startNextGesture();
        if (!currentGesture) {
            if (overrideActive) endOverride(thirdViewActive);
            return api;
        }

        if (!overrideActive) beginOverride(thirdViewActive);
        else overrideInThirdPerson = thirdViewActive;

        if (!thirdViewActive) {
            applyFirstPersonVisibility(context?.showFirstPersonBody);
            // Evita escala vertical não-uniforme (agachamento) ao girar o braço real em 1ª pessoa.
            root.scale.set(1, 1, 1);
        } else if (resolvedHeldAnchor) {
            resolvedHeldAnchor.visible = false;
        }

        // Atualiza a matriz inversa de `root` para converter alvos de mundo → espaço rígido local.
        root.updateMatrixWorld(true);
        _invRoot.copy(root.matrixWorld).invert();

        const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
        currentGesture.elapsed += step;
        const progress = clamp(currentGesture.elapsed / Math.max(1e-4, currentGesture.duration), 0, 1);

        sampleGestureLocal(currentGesture, progress);

        // Inclina o tronco suavemente para frente (até MAX_TORSO_LEAN) se o alvo
        // estiver além de `maxReach`, deslocando o ombro de forma rígida sem esticar o braço.
        const rawDist = Math.hypot(
            _targetLocal.x - restRightArmPos.x,
            _targetLocal.y - restRightArmPos.y,
            _targetLocal.z - restRightArmPos.z,
        );
        const lean = rawDist > maxReach
            ? clamp((rawDist - maxReach) / 0.85, 0, 1) * MAX_TORSO_LEAN
            : 0;
        if (torso) torso.rotation.x = lean;
        rightArm.position.set(
            restRightArmPos.x,
            waistY + shoulderFromWaist * Math.cos(lean),
            restRightArmPos.z + shoulderFromWaist * Math.sin(lean),
        );
        writeVec(_shoulderLocal, rightArm.position.x, rightArm.position.y, rightArm.position.z);

        // Resolve IK estritamente rígido nos comprimentos reais medidos.
        solveTwoBoneArmIK({
            shoulder: _shoulderLocal,
            target: _targetLocal,
            upperLen,
            lowerLen,
            poleHint: _poleLocal,
        }, _ik);

        _upperDir.set(_ik.elbow.x - _shoulderLocal.x, _ik.elbow.y - _shoulderLocal.y, _ik.elbow.z - _shoulderLocal.z);
        _lowerDir.set(_ik.hand.x - _ik.elbow.x, _ik.hand.y - _ik.elbow.y, _ik.hand.z - _ik.elbow.z);

        setBoneDirection(_upperQuat, _upperDir, _refRight, _yAxis, _xAxis, _zAxis, _basis);
        rightArm.quaternion.copy(_upperQuat);
        rightArm.scale.set(1, 1, 1);

        _upperQuatInv.copy(_upperQuat).invert();
        _lowerDir.applyQuaternion(_upperQuatInv);
        setBoneDirection(_elbowQuat, _lowerDir, _refRight, _yAxis, _xAxis, _zAxis, _basis);
        elbow.quaternion.copy(_elbowQuat);
        elbow.scale.set(1, 1, 1);
        handTipAnchor.scale.set(1, 1, 1);

        playerArmor?.sync?.();
        root.updateMatrixWorld(true);

        if (progress >= 1) startNextGesture();
        return api;
    }

    function isActive() {
        return !disposed && (Boolean(currentGesture) || queue.length > 0);
    }

    function isAnimating() {
        return !disposed && Boolean(currentGesture);
    }

    function clear(currentThirdView = overrideInThirdPerson) {
        if (disposed) return api;
        queue.length = 0;
        currentGesture = null;
        endOverride(currentThirdView);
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
        if (handTipAnchor.parent === elbow) elbow.remove(handTipAnchor);
    }

    const api = {
        root,
        rightArm,
        elbow,
        handTipAnchor,
        upperLen,
        lowerLen,
        maxReach,
        enqueueChange,
        update,
        isActive,
        isAnimating,
        clear,
        dispose,
    };

    return api;
}
