import { WARM_LIGHT_GLSL } from '../../world-lighting-effects.js';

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
const MAX_QUEUE = 3;
const NORMAL_DURATION = 0.36;
const CRAFT_DURATION = 0.28;
const FAST_DURATION = 0.22;
const BURST_DURATION = 0.16;
const HAND_LIFT_Y = 0.08;
const HAND_APPROACH_LIFT_Y = 0.045;
const HAND_PRESS_OFFSET_Y = -0.015;
const HAND_MIN_CLEARANCE_Y = 0.055;
const HAND_HOVER_LIFT_Y = 0.14;
const DEFAULT_ARC_HEIGHT = 0.14;
const LEAN_SMOOTH_RATE = 18;
const TARGET_SMOOTH_RATE = 24;
const POSE_SMOOTH_RATE = 28;
const TILT_SMOOTH_RATE = 18;
const SUN_CHROMA_MIX = 0.40;
const ARM_UNIFIED_LIGHT_KEY = 'crafting-table-arm-unified-light-v1';

/**
 * Offsets e rotações anatômicos da miniatura na ponta da mão por categoria
 * (`block`, `tool`, `plant`, `flat`). Nunca altera a escala do braço.
 */
const ARM_PREVIEW_TRANSFORMS = Object.freeze({
    block: Object.freeze({ position: Object.freeze([0, -0.055, 0.055]), rotation: Object.freeze([Math.PI * 0.5, 0.28, 0]) }),
    tool: Object.freeze({ position: Object.freeze([0, -0.028, 0.128]), rotation: Object.freeze([Math.PI * 0.58, 0.35, Math.PI * 0.25]) }),
    plant: Object.freeze({ position: Object.freeze([0, -0.025, 0.112]), rotation: Object.freeze([Math.PI * 0.5, 0.35, 0]) }),
    flat: Object.freeze({ position: Object.freeze([0, -0.025, 0.128]), rotation: Object.freeze([Math.PI * 0.48, 0.36, 0]) }),
});

export function computeArmPreviewTransform(category = 'flat') {
    const preset = ARM_PREVIEW_TRANSFORMS[category] ?? ARM_PREVIEW_TRANSFORMS.flat;
    return {
        category: ARM_PREVIEW_TRANSFORMS[category] ? category : 'flat',
        position: [...preset.position],
        rotation: [...preset.rotation],
    };
}

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

/**
 * Cria os uniforms compartilhados da iluminação unificada do braço e da
 * miniatura durante a animação na bancada (zero alocação por quadro).
 */
export function createUnifiedArmLightingUniforms(THREE) {
    return {
        uArmHemiSky: { value: new THREE.Color(1, 1, 1) },
        uArmHemiGround: { value: new THREE.Color(0.25, 0.25, 0.25) },
        uArmSunColor: { value: new THREE.Color(1, 1, 1) },
        uArmSunIntensity: { value: 0 },
        uArmSunDir: { value: new THREE.Vector3(0.3, 0.9, 0.3).normalize() },
        uArmLight: { value: new THREE.Vector2(1, 0) },
        uArmHue: { value: new THREE.Vector4(1, 1, 1, 0) },
    };
}

/**
 * Atualiza os uniforms in-place usando a luz unificada do voxel e as luzes
 * reais da cena (`hemiLight` / `sunLight`), amortecendo a saturação quente
 * rasante do pôr do sol para evitar faces alaranjadas e salto com `handScene`.
 */
export function updateUnifiedArmLightingUniforms(uniforms, light = {}) {
    if (!uniforms) return uniforms;
    const skyLevel = clamp(safeNum(light.sky, 1), 0, 1);
    const blockLevel = clamp(safeNum(light.block, 0), 0, 1);
    uniforms.uArmLight.value.set(skyLevel, blockLevel);

    const hue = light.hue;
    const hueStrength = clamp(safeNum(light.hueStrength, 0), 0, 1);
    uniforms.uArmHue.value.set(
        safeNum(hue?.[0], 1),
        safeNum(hue?.[1], 1),
        safeNum(hue?.[2], 1),
        hueStrength,
    );

    const hemiI = Math.max(0, safeNum(light.hemiIntensity, 1));
    const hs = light.hemiSky;
    const hg = light.hemiGround ?? hs;
    uniforms.uArmHemiSky.value.setRGB(
        Math.max(0, safeNum(hs?.r, 1)) * hemiI,
        Math.max(0, safeNum(hs?.g, 1)) * hemiI,
        Math.max(0, safeNum(hs?.b, 1)) * hemiI,
    );
    uniforms.uArmHemiGround.value.setRGB(
        Math.max(0, safeNum(hg?.r, 0.25)) * hemiI,
        Math.max(0, safeNum(hg?.g, 0.25)) * hemiI,
        Math.max(0, safeNum(hg?.b, 0.25)) * hemiI,
    );

    const sc = light.sunColor;
    const sr = Math.max(0, safeNum(sc?.r, 1));
    const sg = Math.max(0, safeNum(sc?.g, 1));
    const sb = Math.max(0, safeNum(sc?.b, 1));
    const luma = 0.2126 * sr + 0.7152 * sg + 0.0722 * sb;
    uniforms.uArmSunColor.value.setRGB(
        luma + (sr - luma) * SUN_CHROMA_MIX,
        luma + (sg - luma) * SUN_CHROMA_MIX,
        luma + (sb - luma) * SUN_CHROMA_MIX,
    );
    uniforms.uArmSunIntensity.value = Math.max(0, safeNum(light.sunIntensity, 0));

    const sd = light.sunDir;
    const dx = safeNum(sd?.x, 0.3);
    const dy = safeNum(sd?.y, 0.9);
    const dz = safeNum(sd?.z, 0.3);
    const len = Math.hypot(dx, dy, dz) || 1;
    uniforms.uArmSunDir.value.set(dx / len, dy / len, dz / len);
    return uniforms;
}

/**
 * Configura um `MeshBasicMaterial` para receber exatamente a mesma equação
 * `BRDF_Lambert` (`RECIPROCAL_PI`) + piso `0.18 + 0.82 * skyVoxel` + emissivo
 * quente/colorido do terreno (`WARM_LIGHT_GLSL`), sem sofrer dupla iluminação
 * nem o laranja rasante da `sunLight` na `scene`.
 */
export function configureUnifiedArmLighting(material, uniforms) {
    material.onBeforeCompile = function (shader) {
        shader.uniforms.uArmHemiSky = uniforms.uArmHemiSky;
        shader.uniforms.uArmHemiGround = uniforms.uArmHemiGround;
        shader.uniforms.uArmSunColor = uniforms.uArmSunColor;
        shader.uniforms.uArmSunIntensity = uniforms.uArmSunIntensity;
        shader.uniforms.uArmSunDir = uniforms.uArmSunDir;
        shader.uniforms.uArmLight = uniforms.uArmLight;
        shader.uniforms.uArmHue = uniforms.uArmHue;
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vArmWorldNormal;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvArmWorldNormal = normalize(mat3(modelMatrix) * normal);');
        const warmLight = shader.fragmentShader.includes('vec3 voxelWarmLight(float level)') ? '' : WARM_LIGHT_GLSL;
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>
uniform vec3 uArmHemiSky;
uniform vec3 uArmHemiGround;
uniform vec3 uArmSunColor;
uniform float uArmSunIntensity;
uniform vec3 uArmSunDir;
uniform vec2 uArmLight;
uniform vec4 uArmHue;
varying vec3 vArmWorldNormal;
${warmLight}`)
            .replace('#include <color_fragment>', '#include <color_fragment>\nvec3 voxelObjectAlbedo = diffuseColor.rgb;')
            .replace('#include <opaque_fragment>', `
vec3 armN = dot(vArmWorldNormal, vArmWorldNormal) > 0.0001 ? normalize(vArmWorldNormal) : vec3(0.0, 1.0, 0.0);
float armUp = 0.5 + 0.5 * armN.y;
vec3 armHemi = mix(uArmHemiGround, uArmHemiSky, armUp);
float armSunWrap = max(0.0, 0.35 + 0.65 * dot(armN, uArmSunDir));
vec3 armSceneRad = (armHemi + uArmSunColor * (uArmSunIntensity * armSunWrap)) * RECIPROCAL_PI;
vec3 armWarm = voxelWarmLight(uArmLight.y);
float armPeak = max(max(armWarm.r, armWarm.g), armWarm.b);
vec3 armColored = mix(armWarm, armPeak * uArmHue.rgb, uArmHue.a);
outgoingLight = voxelObjectAlbedo * (0.18 + 0.82 * uArmLight.x) * armSceneRad + voxelObjectAlbedo * (0.86 * armColored);
#include <opaque_fragment>`);
    };
    material.customProgramCacheKey = () => ARM_UNIFIED_LIGHT_KEY;
    return material;
}
const smoothstep = (t) => {
    const u = clamp(Number.isFinite(t) ? t : 0, 0, 1);
    return u * u * u * (u * (u * 6 - 15) + 10);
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
        return { action: 'fill', fromSlot: null, toSlot: targetSlot, item: payloadItem ?? slotItem(targetSlot), result: null, duration: NORMAL_DURATION, elapsed: 0, contactFired: false, pickupFired: false };
    }
    if (action === 'empty') {
        const sourceSlot = fromSlot ?? toSlot;
        if (sourceSlot == null) return null;
        return { action: 'empty', fromSlot: sourceSlot, toSlot: null, item: payloadItem ?? slotItem(sourceSlot), result: null, duration: NORMAL_DURATION, elapsed: 0, contactFired: false, pickupFired: false };
    }
    if (action === 'move') {
        const sourceSlot = fromSlot ?? toSlot;
        const targetSlot = toSlot ?? fromSlot;
        if (sourceSlot == null || targetSlot == null) return null;
        return { action: 'move', fromSlot: sourceSlot, toSlot: targetSlot, item: payloadItem ?? slotItem(targetSlot) ?? slotItem(sourceSlot), result: null, duration: NORMAL_DURATION + 0.06, elapsed: 0, contactFired: false, pickupFired: false };
    }
    if (action === 'swap') {
        const targetSlot = toSlot ?? fromSlot ?? 4;
        return { action: 'swap', fromSlot: fromSlot ?? targetSlot, toSlot: targetSlot, item: payloadItem ?? slotItem(targetSlot), result: null, duration: 0.32, elapsed: 0, contactFired: false, pickupFired: false };
    }
    if (action === 'craft') {
        return { action: 'craft', fromSlot: fromSlot ?? toSlot ?? 4, toSlot: 4, item: payloadItem, result: resultItem ?? payloadItem, duration: CRAFT_DURATION, elapsed: 0, contactFired: false, pickupFired: false };
    }
    if (action === 'update') {
        const targetSlot = toSlot ?? fromSlot;
        if (targetSlot == null) return null;
        return { action: 'fill', fromSlot: null, toSlot: targetSlot, item: payloadItem ?? slotItem(targetSlot), result: null, duration: 0.30, elapsed: 0, contactFired: false, pickupFired: false };
    }
    return null;
}

function sameGestureTarget(a, b) {
    return a && b && a.action === b.action && a.fromSlot === b.fromSlot && a.toSlot === b.toSlot;
}

function areCancellingGestures(a, b) {
    if (!a || !b) return false;
    // Colocar e retirar do mesmo slot enquanto ainda pendentes na fila se anula.
    if (a.action === 'fill' && b.action === 'empty' && a.toSlot === b.fromSlot) return true;
    if (a.action === 'move' && b.action === 'move' && a.fromSlot === b.toSlot && a.toSlot === b.fromSlot) return true;
    return false;
}

function durationForQueueDepth(gesture, pendingCount) {
    if (pendingCount >= 2) return BURST_DURATION;
    if (pendingCount === 1) return Math.min(gesture.duration, gesture.action === 'craft' ? 0.17 : FAST_DURATION);
    return gesture.duration;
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
    onContact = null,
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

    // Cache de materiais unificados do braço (trocados só durante o gesto e
    // restaurados ao encerrar — nunca muta materiais originais do jogador).
    const armLightUniforms = createUnifiedArmLightingUniforms(THREE);
    const armMaterialCache = new Map();
    const armCopySet = new WeakSet();
    const savedMaterials = new Map();

    function getUnifiedArmMaterial(source) {
        if (!source || armCopySet.has(source)) return source;
        let copy = armMaterialCache.get(source);
        if (!copy) {
            const params = {
                vertexColors: Boolean(source.vertexColors),
                fog: source.fog !== false,
            };
            if (source.map != null) params.map = source.map;
            if (source.alphaTest > 0) params.alphaTest = source.alphaTest;
            if (source.transparent) params.transparent = true;
            if (Number.isFinite(source.opacity)) params.opacity = source.opacity;
            if (typeof source.depthWrite === 'boolean') params.depthWrite = source.depthWrite;
            if (source.side != null) params.side = source.side;
            copy = new THREE.MeshBasicMaterial(params);
            if (source.color && typeof copy.color?.copy === 'function') copy.color.copy(source.color);
            configureUnifiedArmLighting(copy, armLightUniforms);
            copy.needsUpdate = true;
            armMaterialCache.set(source, copy);
            armCopySet.add(copy);
        }
        return copy;
    }

    function isInsideHeldAnchor(part) {
        if (!resolvedHeldAnchor) return false;
        for (let node = part; node && node !== elbow; node = node.parent) {
            if (node === resolvedHeldAnchor) return true;
        }
        return false;
    }

    function applyUnifiedArmLightingToRoot(branch) {
        if (!branch) return;
        branch.traverse((part) => {
            if (!part.isMesh || !part.material) return;
            if (isInsideHeldAnchor(part)) return;
            const current = part.material;
            if (Array.isArray(current)) {
                let changed = false;
                const next = current.map((m) => {
                    const unified = getUnifiedArmMaterial(m);
                    if (unified !== m) changed = true;
                    return unified;
                });
                if (changed) {
                    if (!savedMaterials.has(part)) savedMaterials.set(part, current);
                    part.material = next;
                }
            } else if (!armCopySet.has(current)) {
                if (!savedMaterials.has(part)) savedMaterials.set(part, current);
                part.material = getUnifiedArmMaterial(current);
            }
        });
    }

    function applyUnifiedArmLighting(light) {
        if (!light) return;
        updateUnifiedArmLightingUniforms(armLightUniforms, light);
        applyUnifiedArmLightingToRoot(rightArm);
        for (const pivot of chestRightPivots) {
            if (pivot.parent?.visible) applyUnifiedArmLightingToRoot(pivot);
        }
    }

    function restoreArmMaterials() {
        for (const [part, original] of savedMaterials) part.material = original;
        savedMaterials.clear();
    }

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
    let currentLean = 0;
    let hasLastHand = false;
    let hasSmoothedTarget = false;
    let hasSmoothedPose = false;
    let smoothedTiltX = 0;
    let smoothedTiltZ = 0;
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
    const _smoothedUpperQuat = new THREE.Quaternion();
    const _smoothedElbowQuat = new THREE.Quaternion();
    const _targetWorld = new THREE.Vector3();
    const _slotScratch = { x: 0, y: 0, z: 0 };
    const _shoulderLocal = { x: 0, y: 0, z: 0 };
    const _restLocal = { x: 0, y: 0, z: 0 };
    const _handStartLocal = { x: 0, y: 0, z: 0 };
    const _lastHandLocal = { x: 0, y: 0, z: 0 };
    const _smoothedTargetLocal = { x: 0, y: 0, z: 0 };
    const _fromLocal = { x: 0, y: 0, z: 0 };
    const _toLocal = { x: 0, y: 0, z: 0 };
    const _midLocal = { x: 0, y: 0, z: 0 };
    const _touchLocal = { x: 0, y: 0, z: 0 };
    const _hoverLocal = { x: 0, y: 0, z: 0 };
    const _targetLocal = { x: 0, y: 0, z: 0 };
    const _poleLocal = { x: 0.62, y: -0.92, z: -0.10 };
    const _poleDynamic = { x: 0.62, y: -0.92, z: -0.10 };
    const _tableTopWorld = new THREE.Vector3();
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
        currentLean = 0;
        hasLastHand = false;
        hasSmoothedTarget = false;
        hasSmoothedPose = false;
        smoothedTiltX = 0;
        smoothedTiltZ = 0;
        if (resolvedHeldAnchor) {
            savedHeldVisible = resolvedHeldAnchor.visible;
            resolvedHeldAnchor.visible = false;
        }
    }

    function endOverride(currentThirdView = overrideInThirdPerson) {
        if (!overrideActive) return;
        const restoreVis = !startedInThirdPerson && !currentThirdView;
        overrideActive = false;
        currentLean = 0;
        hasLastHand = false;
        hasSmoothedTarget = false;
        hasSmoothedPose = false;
        smoothedTiltX = 0;
        smoothedTiltZ = 0;
        setHeldItem(null);
        handTipAnchor.rotation.set(0, 0, 0);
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
        restoreArmMaterials();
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

    function clampReachLocal(point, maxDist) {
        const dx = point.x - restRightArmPos.x;
        const dy = point.y - restRightArmPos.y;
        const dz = point.z - restRightArmPos.z;
        const dist = Math.hypot(dx, dy, dz);
        if (dist <= maxDist || dist < 1e-6) return point;
        const k = maxDist / dist;
        point.x = restRightArmPos.x + dx * k;
        point.y = restRightArmPos.y + dy * k;
        point.z = restRightArmPos.z + dz * k;
        return point;
    }

    function computeRestLocal(out) {
        // Repouso coerente com o canto inferior direito em 1ª pessoa (`handScene`),
        // evitando que o braço "brote" do quadril no primeiro/último quadro.
        return writeVec(
            out,
            restRightArmPos.x + 0.05,
            restRightArmPos.y - 0.52,
            restRightArmPos.z + 0.26,
        );
    }

    function startNextGesture() {
        const hadPrevious = Boolean(currentGesture);
        currentGesture = queue.shift() || null;
        if (currentGesture) {
            if (hadPrevious && hasLastHand) {
                writeVec(_handStartLocal, _lastHandLocal.x, _lastHandLocal.y, _lastHandLocal.z);
            } else {
                computeRestLocal(_handStartLocal);
            }
            const nextDuration = durationForQueueDepth(currentGesture, queue.length);
            currentGesture.duration = Math.min(currentGesture.duration, nextDuration);
        } else {
            endOverride(overrideInThirdPerson);
        }
    }

    function emitContact(type, slot, item) {
        if (typeof onContact !== 'function') return;
        try { onContact({ type, slot, item }); } catch { /* feedback nunca derruba a animação */ }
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

        // 1) Compactação de pares opostos pendentes (ex.: fill + empty no mesmo slot).
        let cancelled = false;
        for (let i = queue.length - 1; i >= 0; i--) {
            const pending = queue[i];
            if (areCancellingGestures(pending, gesture)) {
                queue.splice(i, 1);
                cancelled = true;
                break;
            }
        }
        if (!cancelled) {
            // 2) Substituição in-place de atualizações no mesmo alvo pendente.
            let replaced = false;
            for (let i = queue.length - 1; i >= 0; i--) {
                const pending = queue[i];
                if (sameGestureTarget(pending, gesture)) {
                    pending.item = gesture.item ?? pending.item;
                    pending.result = gesture.result ?? pending.result;
                    pending.duration = Math.min(pending.duration, FAST_DURATION);
                    replaced = true;
                    break;
                }
                // Último `fill` no mesmo slot sempre prevalece quando já há fila.
                if (gesture.action === 'fill' && pending.action === 'fill' && pending.toSlot === gesture.toSlot) {
                    pending.item = gesture.item ?? pending.item;
                    pending.duration = Math.min(pending.duration, FAST_DURATION);
                    replaced = true;
                    break;
                }
            }
            if (!replaced) {
                // Em `craft`, limpa gestos pendentes redundantes de arranjo para responder já.
                if (gesture.action === 'craft' && queue.length > 0) {
                    queue.length = 0;
                }
                while (queue.length >= MAX_QUEUE) queue.shift();
                queue.push(gesture);
            }
        }

        // 3) Aceleração progressiva do gesto ativo em rajadas.
        if (currentGesture) {
            const targetDur = durationForQueueDepth(currentGesture, queue.length);
            if (currentGesture.duration > targetDur) {
                const progress = clamp(currentGesture.elapsed / Math.max(1e-4, currentGesture.duration), 0, 1);
                currentGesture.duration = targetDur;
                currentGesture.elapsed = progress * targetDur;
            }
        } else if (queue.length > 0) {
            startNextGesture();
        }
        return true;
    }

    function sampleExitTarget(slotPos, out) {
        // Quando há próximo gesto na fila, mantém a mão pairando sobre a mesa
        // em vez de recolher até o peito (movimento fluido em cliques rápidos).
        if (queue.length > 0) {
            return writeVec(out, slotPos.x, slotPos.y + HAND_HOVER_LIFT_Y, slotPos.z);
        }
        return writeVec(out, _restLocal.x, _restLocal.y, _restLocal.z);
    }

    function sampleTouchDescent(slotPos, localT, down, out) {
        const s = smoothstep(localT);
        // Desce do approach acima do slot até o toque firme no tampo e volta.
        const dip = Math.sin(s * Math.PI);
        return writeVec(
            out,
            slotPos.x,
            slotPos.y + HAND_APPROACH_LIFT_Y * (1 - dip) + down * dip,
            slotPos.z,
        );
    }

    const _slotRawLocal = { x: 0, y: 0, z: 0 };

    function sampleGestureLocal(gesture, progress, step = 0) {
        computeRestLocal(_restLocal);
        const start = hasLastHand ? _handStartLocal : _restLocal;
        // Limita a distância dos pontos-guia à esfera útil do braço (além do
        // alcance físico rígido), evitando que o arco gaste quase todo o tempo
        // fora de `maxReach` e chicoteie no retorno para o corpo.
        const guideReach = maxReach + 0.16;
        let carryTilt = 0;

        if (gesture.action === 'fill') {
            worldSlotToLocal(gesture.toSlot, _slotRawLocal);
            writeVec(_toLocal, _slotRawLocal.x, _slotRawLocal.y, _slotRawLocal.z);
            clampReachLocal(_toLocal, guideReach);
            writeVec(_touchLocal, _toLocal.x, _toLocal.y + HAND_APPROACH_LIFT_Y, _toLocal.z);
            sampleExitTarget(_toLocal, _hoverLocal);
            if (progress >= 0.526 && !gesture.contactFired) {
                gesture.contactFired = true;
                emitContact('place', gesture.toSlot, gesture.item);
            }
            if (progress < 0.46) {
                const u = progress / 0.46;
                setHeldItem(gesture.item);
                carryTilt = Math.sin(smoothstep(u) * Math.PI);
                sampleArmArc(start, _touchLocal, u, DEFAULT_ARC_HEIGHT, _targetLocal);
            } else if (progress < 0.58) {
                const u = (progress - 0.46) / 0.12;
                setHeldItem(u < 0.55 ? gesture.item : null);
                sampleTouchDescent(_toLocal, u, HAND_PRESS_OFFSET_Y, _targetLocal);
            } else {
                const u = (progress - 0.58) / 0.42;
                setHeldItem(null);
                sampleArmArc(_touchLocal, _hoverLocal, u, queue.length > 0 ? DEFAULT_ARC_HEIGHT * 0.4 : DEFAULT_ARC_HEIGHT * 0.6, _targetLocal);
            }
        } else if (gesture.action === 'empty') {
            worldSlotToLocal(gesture.fromSlot, _slotRawLocal);
            writeVec(_toLocal, _slotRawLocal.x, _slotRawLocal.y, _slotRawLocal.z);
            clampReachLocal(_toLocal, guideReach);
            writeVec(_touchLocal, _toLocal.x, _toLocal.y + HAND_APPROACH_LIFT_Y, _toLocal.z);
            sampleExitTarget(_toLocal, _hoverLocal);
            if (progress >= 0.478 && !gesture.contactFired) {
                gesture.contactFired = true;
                emitContact('pickup', gesture.fromSlot, gesture.item);
            }
            if (progress < 0.42) {
                setHeldItem(null);
                sampleArmArc(start, _touchLocal, progress / 0.42, DEFAULT_ARC_HEIGHT * 0.8, _targetLocal);
            } else if (progress < 0.54) {
                const u = (progress - 0.42) / 0.12;
                setHeldItem(u >= 0.48 ? gesture.item : null);
                sampleTouchDescent(_toLocal, u, HAND_PRESS_OFFSET_Y, _targetLocal);
            } else {
                const u = (progress - 0.54) / 0.46;
                setHeldItem(gesture.item);
                carryTilt = Math.sin(smoothstep(u) * Math.PI);
                sampleArmArc(_touchLocal, _hoverLocal, u, queue.length > 0 ? DEFAULT_ARC_HEIGHT * 0.45 : DEFAULT_ARC_HEIGHT * 0.65, _targetLocal);
            }
        } else if (gesture.action === 'move') {
            worldSlotToLocal(gesture.fromSlot, _fromLocal);
            worldSlotToLocal(gesture.toSlot, _slotRawLocal);
            writeVec(_toLocal, _slotRawLocal.x, _slotRawLocal.y, _slotRawLocal.z);
            clampReachLocal(_fromLocal, guideReach);
            clampReachLocal(_toLocal, guideReach);
            writeVec(_touchLocal, _fromLocal.x, _fromLocal.y + HAND_APPROACH_LIFT_Y, _fromLocal.z);
            writeVec(_midLocal, _toLocal.x, _toLocal.y + HAND_APPROACH_LIFT_Y, _toLocal.z);
            sampleExitTarget(_toLocal, _hoverLocal);
            if (progress >= 0.302 && !gesture.pickupFired) {
                gesture.pickupFired = true;
                emitContact('pickup', gesture.fromSlot, gesture.item);
            }
            if (progress >= 0.72 && !gesture.contactFired) {
                gesture.contactFired = true;
                emitContact('place', gesture.toSlot, gesture.item);
            }
            if (progress < 0.27) {
                setHeldItem(null);
                sampleArmArc(start, _touchLocal, progress / 0.27, DEFAULT_ARC_HEIGHT * 0.7, _targetLocal);
            } else if (progress < 0.34) {
                const u = (progress - 0.27) / 0.07;
                setHeldItem(u >= 0.45 ? gesture.item : null);
                sampleTouchDescent(_fromLocal, u, HAND_PRESS_OFFSET_Y, _targetLocal);
            } else if (progress < 0.68) {
                const u = (progress - 0.34) / 0.34;
                setHeldItem(gesture.item);
                carryTilt = Math.sin(smoothstep(u) * Math.PI);
                sampleArmArc(_touchLocal, _midLocal, u, DEFAULT_ARC_HEIGHT, _targetLocal);
            } else if (progress < 0.76) {
                const u = (progress - 0.68) / 0.08;
                setHeldItem(u < 0.5 ? gesture.item : null);
                sampleTouchDescent(_toLocal, u, HAND_PRESS_OFFSET_Y, _targetLocal);
            } else {
                setHeldItem(null);
                sampleArmArc(_midLocal, _hoverLocal, (progress - 0.76) / 0.24, queue.length > 0 ? DEFAULT_ARC_HEIGHT * 0.35 : DEFAULT_ARC_HEIGHT * 0.5, _targetLocal);
            }
        } else if (gesture.action === 'swap') {
            worldSlotToLocal(gesture.toSlot, _slotRawLocal);
            writeVec(_toLocal, _slotRawLocal.x, _slotRawLocal.y, _slotRawLocal.z);
            clampReachLocal(_toLocal, guideReach);
            writeVec(_touchLocal, _toLocal.x, _toLocal.y + HAND_APPROACH_LIFT_Y, _toLocal.z);
            sampleExitTarget(_toLocal, _hoverLocal);
            if (progress >= 0.49 && !gesture.contactFired) {
                gesture.contactFired = true;
                emitContact('place', gesture.toSlot, gesture.item);
            }
            if (progress < 0.42) {
                setHeldItem(null);
                sampleArmArc(start, _touchLocal, progress / 0.42, DEFAULT_ARC_HEIGHT * 0.65, _targetLocal);
            } else if (progress < 0.56) {
                const u = (progress - 0.42) / 0.14;
                setHeldItem(u >= 0.5 ? gesture.item : null);
                sampleTouchDescent(_toLocal, u, HAND_PRESS_OFFSET_Y, _targetLocal);
            } else {
                const u = (progress - 0.56) / 0.44;
                setHeldItem(gesture.item);
                carryTilt = Math.sin(smoothstep(u) * Math.PI) * 0.85;
                sampleArmArc(_touchLocal, _hoverLocal, u, queue.length > 0 ? DEFAULT_ARC_HEIGHT * 0.4 : DEFAULT_ARC_HEIGHT * 0.55, _targetLocal);
            }
        } else {
            // craft: alcança o ingrediente, varre até o centro com toque firme de
            // forja e recolhe exibindo o item recém-fabricado.
            worldSlotToLocal(gesture.fromSlot ?? 0, _fromLocal);
            worldSlotToLocal(4, _slotRawLocal);
            writeVec(_midLocal, _slotRawLocal.x, _slotRawLocal.y, _slotRawLocal.z);
            clampReachLocal(_fromLocal, guideReach);
            clampReachLocal(_midLocal, guideReach);
            writeVec(_touchLocal, _midLocal.x, _midLocal.y + HAND_APPROACH_LIFT_Y, _midLocal.z);
            sampleExitTarget(_midLocal, _hoverLocal);
            if (progress >= 0.588 && !gesture.contactFired) {
                gesture.contactFired = true;
                emitContact('craft', 4, gesture.result);
            }
            if (progress < 0.32) {
                setHeldItem(null);
                sampleArmArc(start, _fromLocal, progress / 0.32, DEFAULT_ARC_HEIGHT * 0.55, _targetLocal);
            } else if (progress < 0.54) {
                setHeldItem(null);
                sampleArmArc(_fromLocal, _touchLocal, (progress - 0.32) / 0.22, DEFAULT_ARC_HEIGHT * 0.32, _targetLocal);
            } else if (progress < 0.66) {
                const u = (progress - 0.54) / 0.12;
                setHeldItem(u >= 0.4 ? gesture.result : null);
                sampleTouchDescent(_midLocal, u, HAND_PRESS_OFFSET_Y * 1.15, _targetLocal);
            } else {
                const u = (progress - 0.66) / 0.34;
                setHeldItem(gesture.result);
                carryTilt = Math.sin(smoothstep(u) * Math.PI) * 0.9;
                sampleArmArc(_touchLocal, _hoverLocal, u, queue.length > 0 ? DEFAULT_ARC_HEIGHT * 0.4 : DEFAULT_ARC_HEIGHT * 0.65, _targetLocal);
            }
        }

        // Anti-clipping vertical e suavização exponencial contínua do alvo:
        // elimina quinas entre aproximação, toque, espera e troca de gesto.
        const inFinalReturn = queue.length === 0 && (
            (gesture.action === 'fill' && progress >= 0.58)
            || (gesture.action === 'empty' && progress >= 0.54)
            || (gesture.action === 'move' && progress >= 0.76)
            || (gesture.action === 'swap' && progress >= 0.56)
            || (gesture.action === 'craft' && progress >= 0.66)
        );
        if (!hasSmoothedTarget || step <= 0) {
            writeVec(_smoothedTargetLocal, _targetLocal.x, _targetLocal.y, _targetLocal.z);
            hasSmoothedTarget = true;
        } else {
            const targetAlpha = 1 - Math.exp(-step * TARGET_SMOOTH_RATE);
            _smoothedTargetLocal.x += (_targetLocal.x - _smoothedTargetLocal.x) * targetAlpha;
            _smoothedTargetLocal.y += (_targetLocal.y - _smoothedTargetLocal.y) * targetAlpha;
            _smoothedTargetLocal.z += (_targetLocal.z - _smoothedTargetLocal.z) * targetAlpha;
        }
        writeVec(_targetLocal, _smoothedTargetLocal.x, _smoothedTargetLocal.y, _smoothedTargetLocal.z);
        if (!inFinalReturn) {
            _tableTopWorld.set(_slotScratch.x, _slotScratch.y + HAND_MIN_CLEARANCE_Y, _slotScratch.z);
            _tableTopWorld.applyMatrix4(_invRoot);
            if (_targetLocal.y < _tableTopWorld.y) {
                _targetLocal.y = _tableTopWorld.y;
                _smoothedTargetLocal.y = _tableTopWorld.y;
            }
        }

        // Inclinação suave de transporte na miniatura (zero escala dinâmica!).
        const tiltAlpha = step > 0 ? 1 - Math.exp(-step * TILT_SMOOTH_RATE) : 1;
        smoothedTiltX += (carryTilt * 0.16 - smoothedTiltX) * tiltAlpha;
        smoothedTiltZ += (-carryTilt * 0.10 - smoothedTiltZ) * tiltAlpha;
        handTipAnchor.rotation.set(smoothedTiltX, 0, smoothedTiltZ);
        writeVec(_lastHandLocal, _targetLocal.x, _targetLocal.y, _targetLocal.z);
        hasLastHand = true;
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

        sampleGestureLocal(currentGesture, progress, step);

        // Inclina o tronco suavemente para frente (até MAX_TORSO_LEAN) se o slot
        // real estiver além de `maxReach`, deslocando o ombro rigidamente sem esticar.
        const rawDist = Math.hypot(
            _slotRawLocal.x - restRightArmPos.x,
            _slotRawLocal.y - restRightArmPos.y,
            _slotRawLocal.z - restRightArmPos.z,
        );
        const targetLean = rawDist > maxReach
            ? clamp((rawDist - maxReach) / 0.85, 0, 1) * MAX_TORSO_LEAN
            : 0;
        const leanAlpha = step > 0 ? 1 - Math.exp(-step * LEAN_SMOOTH_RATE) : 1;
        currentLean = clamp(currentLean + (targetLean - currentLean) * leanAlpha, 0, MAX_TORSO_LEAN);
        if (torso) torso.rotation.x = currentLean;
        rightArm.position.set(
            restRightArmPos.x,
            waistY + shoulderFromWaist * Math.cos(currentLean),
            restRightArmPos.z + shoulderFromWaist * Math.sin(currentLean),
        );
        writeVec(_shoulderLocal, rightArm.position.x, rightArm.position.y, rightArm.position.z);

        // Cotovelo anatômico adaptativo: nos quadrantes da coluna esquerda puxa
        // levemente para fora/baixo sem inversão brusca.
        const reachSide = clamp((_targetLocal.x - restRightArmPos.x) * 0.6, -0.25, 0.25);
        writeVec(_poleDynamic, _poleLocal.x + Math.max(0, -reachSide) * 0.5, _poleLocal.y - 0.04 * Math.abs(reachSide), _poleLocal.z);

        // Resolve IK estritamente rígido nos comprimentos reais medidos.
        solveTwoBoneArmIK({
            shoulder: _shoulderLocal,
            target: _targetLocal,
            upperLen,
            lowerLen,
            poleHint: _poleDynamic,
        }, _ik);

        _upperDir.set(_ik.elbow.x - _shoulderLocal.x, _ik.elbow.y - _shoulderLocal.y, _ik.elbow.z - _shoulderLocal.z);
        _lowerDir.set(_ik.hand.x - _ik.elbow.x, _ik.hand.y - _ik.elbow.y, _ik.hand.z - _ik.elbow.z);

        setBoneDirection(_upperQuat, _upperDir, _refRight, _yAxis, _xAxis, _zAxis, _basis);
        _upperQuatInv.copy(_upperQuat).invert();
        _lowerDir.applyQuaternion(_upperQuatInv);
        setBoneDirection(_elbowQuat, _lowerDir, _refRight, _yAxis, _xAxis, _zAxis, _basis);

        // Slerp exponencial nos ossos (preserva comprimentos rígidos 100% intactos):
        // elimina micro-tremores quando o polo do cotovelo ou o alvo mudam de lado.
        if (!hasSmoothedPose || step <= 0) {
            _smoothedUpperQuat.copy(_upperQuat);
            _smoothedElbowQuat.copy(_elbowQuat);
            hasSmoothedPose = true;
        } else {
            const poseAlpha = 1 - Math.exp(-step * POSE_SMOOTH_RATE);
            _smoothedUpperQuat.slerp(_upperQuat, poseAlpha);
            _smoothedElbowQuat.slerp(_elbowQuat, poseAlpha);
        }

        rightArm.quaternion.copy(_smoothedUpperQuat);
        rightArm.scale.set(1, 1, 1);
        elbow.quaternion.copy(_smoothedElbowQuat);
        elbow.scale.set(1, 1, 1);
        handTipAnchor.scale.set(1, 1, 1);

        playerArmor?.sync?.();
        if (context?.light) applyUnifiedArmLighting(context.light);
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
        for (const copy of armMaterialCache.values()) copy.dispose?.();
        armMaterialCache.clear();
        if (handTipAnchor.parent === elbow) elbow.remove(handTipAnchor);
    }

    const api = {
        root,
        rightArm,
        elbow,
        handTipAnchor,
        lightingUniforms: armLightUniforms,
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
