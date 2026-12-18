// Regras puras do bioma de deserto: oásis determinísticos, flora e contato com
// cactos. Sem DOM, Three.js ou estado global; o terreno e o Worker compartilham
// as mesmas decisões por coordenada absoluta.
import { hash2 } from '../../world-math.js';

export const DESERT_OASIS_CELL_SIZE = 64;
export const DESERT_OASIS_CHANCE = 0.24;
export const DESERT_CACTUS_CHANCE = 0.0065;
export const DESERT_DRY_BUSH_CHANCE = 0.022;
export const DESERT_CACTUS_TOUCH_INTERVAL = 0.9;
export const DESERT_CACTUS_TOUCH_DAMAGE = 1;

/** Centro e dimensões de um oásis candidato numa célula determinística. */
export function desertOasisCandidate(cellX, cellZ, terrain, waterLevel, desertBiome) {
    if (!terrain || hash2(cellX, cellZ, terrain.seed + 113017) >= DESERT_OASIS_CHANCE) return null;
    const x = cellX * DESERT_OASIS_CELL_SIZE + 11
        + hash2(cellX + 31, cellZ - 7, terrain.seed + 113019) * (DESERT_OASIS_CELL_SIZE - 22);
    const z = cellZ * DESERT_OASIS_CELL_SIZE + 11
        + hash2(cellX - 13, cellZ + 29, terrain.seed + 113023) * (DESERT_OASIS_CELL_SIZE - 22);
    const sampleX = Math.floor(x), sampleZ = Math.floor(z);
    if (terrain.biomeAt(sampleX, sampleZ) !== desertBiome) return null;
    const surface = Number(terrain.baseHeightAt(sampleX, sampleZ));
    if (!Number.isFinite(surface) || surface <= waterLevel + 5) return null;
    return {
        x,
        z,
        radius: 8.5 + hash2(cellX + 41, cellZ - 37, terrain.seed + 113027) * 3,
        waterRadius: 2.5 + hash2(cellX - 43, cellZ + 17, terrain.seed + 113029) * 1.4,
        depth: 3.8 + hash2(cellX + 19, cellZ + 47, terrain.seed + 113031) * 1.7,
        waterTop: Math.max(waterLevel + 1, Math.floor(surface) - 2),
    };
}

/** Oásis que contém a coluna, ou null; consulta só as nove células vizinhas. */
export function desertOasisAt(wx, wz, terrain, waterLevel, desertBiome) {
    if (!terrain || typeof terrain.biomeAt !== 'function' || typeof terrain.baseHeightAt !== 'function') return null;
    const gx = Math.floor(wx / DESERT_OASIS_CELL_SIZE);
    const gz = Math.floor(wz / DESERT_OASIS_CELL_SIZE);
    let closest = null;
    for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
            const candidate = desertOasisCandidate(gx + dx, gz + dz, terrain, waterLevel, desertBiome);
            if (!candidate) continue;
            const distance = Math.hypot(wx + 0.5 - candidate.x, wz + 0.5 - candidate.z);
            if (distance > candidate.radius || (closest && distance >= closest.distance)) continue;
            closest = { ...candidate, distance };
        }
    }
    return closest;
}

/** Altura deprimida do leito do oásis; a transição mistura-se à duna. */
export function desertOasisHeight(baseHeight, oasis) {
    const natural = Math.floor(Number(baseHeight));
    if (!oasis || !Number.isFinite(natural)) return natural;
    const inner = oasis.waterRadius + 1;
    const t = Math.max(0, Math.min(1, (oasis.radius - oasis.distance) / Math.max(0.01, oasis.radius - inner)));
    const bowl = t * t * (3 - 2 * t);
    return Math.max(3, natural - Math.floor(oasis.depth * bowl));
}

/** Coluna aquática central; a faixa ao redor recebe areia, depois grama/dirt. */
export function desertOasisHasWater(oasis) {
    return Boolean(oasis && oasis.distance <= oasis.waterRadius);
}

export function desertOasisIsGreen(oasis) {
    return Boolean(oasis && oasis.distance > oasis.waterRadius + 1.05
        && oasis.distance < oasis.radius - 0.8);
}

/** Altura do cacto nessa coluna (0 quando não há candidato). */
export function desertCactusHeightAt(wx, wz, seed) {
    if (hash2(wx, wz, seed + 27193) >= DESERT_CACTUS_CHANCE) return 0;
    return 2 + Math.floor(hash2(wx + 17, wz - 29, seed + 27199) * 3);
}

/** Arbusto seco esparso, determinístico e sem sobreposição com o cacto. */
export function desertDryBushAt(wx, wz, seed) {
    return hash2(wx, wz, seed + 27211) < DESERT_DRY_BUSH_CHANCE;
}

/** Materiais aceitos como apoio de cacto; permite empilhar segmentos. */
export function supportsCactus(type, ID) {
    return type === ID.SAND || type === ID.SANDSTONE || type === ID.CACTUS;
}

/** Sombra de contato só existe sobre chão real, sólido e diferente do cacto. */
export function supportsCactusContactShadow(type, BLOCKS, ID) {
    return type !== 0 && type !== ID.CACTUS && Boolean(BLOCKS[type]) && BLOCKS[type].solid !== false;
}

/** IDs de flora instanciada do bioma, usada para contabilizar e reconstruir lotes. */
export function isDesertFeatureBlock(type, ID) {
    return type === ID.CACTUS || type === ID.DRY_BUSH;
}

/** AABB de contato levemente expandida, para registrar o toque nas espinhas. */
export function cactusContactAt(world, position, height, cactusId, radius = 0.3, buffer = 0.06) {
    if (!world?.getBlock || !position || ![position.x, position.y, position.z, height].every(Number.isFinite)) return false;
    const half = Math.max(0, radius) + Math.max(0, buffer);
    const x0 = Math.floor(position.x - half), x1 = Math.floor(position.x + half);
    const y0 = Math.floor(position.y), y1 = Math.floor(position.y + Math.max(0, height) - 1e-4);
    const z0 = Math.floor(position.z - half), z1 = Math.floor(position.z + half);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) {
        if (world.getBlock(x, y, z) !== cactusId) continue;
        if (position.x + half <= x || position.x - half >= x + 1
            || position.y + height <= y || position.y >= y + 1
            || position.z + half <= z || position.z - half >= z + 1) continue;
        return true;
    }
    return false;
}

/** Um ponto de dano no primeiro toque e mais um por intervalo enquanto encostado. */
export function advanceCactusContact(state, world, position, height, dt, {
    cactusId,
    radius = 0.3,
    buffer = 0.06,
    interval = DESERT_CACTUS_TOUCH_INTERVAL,
    leaveGrace = 0.18,
} = {}) {
    if (!state || !Number.isFinite(dt) || dt < 0) return 0;
    const touching = cactusContactAt(world, position, height, cactusId, radius, buffer);
    if (!touching) {
        state.separation = (state.separation || 0) + dt;
        if (state.separation >= leaveGrace) {
            state.remaining = 0;
            state.touching = false;
        }
        return 0;
    }
    state.separation = 0;
    state.touching = true;
    state.remaining = Math.max(0, (Number(state.remaining) || 0) - dt);
    if (state.remaining > 0) return 0;
    state.remaining = Math.max(0.1, Number(interval) || DESERT_CACTUS_TOUCH_INTERVAL);
    return DESERT_CACTUS_TOUCH_DAMAGE;
}
