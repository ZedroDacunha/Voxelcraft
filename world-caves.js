// Escavação procedural 3D. Sem DOM, Three.js ou estado global mutável.
import { hash2, hash3, Noise3D } from './world-math.js';

export const CHAMBER_CELL_XZ = 24;
export const CHAMBER_CELL_Y = 16;

/** Campos de ruído 3D avaliados em coordenadas absolutas do mundo. */
export class CaveGenerator {
    constructor(seed, config) {
        this.seed = Number(seed) | 0;
        this.config = config;
        this.tunnelA = new Noise3D(this.seed + 5021);
        this.tunnelB = new Noise3D(this.seed + 6073);
    }
    isTunnel(wx, y, wz, entrance = false, surfaceDepth = 0) {
        const frequency = 0.052;
        const vertical = y * 0.044;
        const a = this.tunnelA.noise((wx + y * 0.61) * frequency, vertical, (wz - y * 0.34) * frequency);
        const b = this.tunnelB.noise((wx - y * 0.27 + 23) * frequency, (y + 11) * 0.044, (wz + y * 0.69 - 17) * frequency);
        const threshold = 0.115
            + 0.035 * (0.5 + 0.5 * Math.sin((y + this.seed * 0.0001) * 0.15))
            + (entrance && surfaceDepth <= 10 ? 0.045 : 0);
        return Math.abs(a) < threshold && Math.abs(b) < threshold;
    }
    isChamber(wx, y, wz) {
        if (y < 6 || y > 26) return false;
        const gx = Math.floor(wx / CHAMBER_CELL_XZ);
        const gy = Math.floor(y / CHAMBER_CELL_Y);
        const gz = Math.floor(wz / CHAMBER_CELL_XZ);
        const seed = this.seed + 128201;
        if (hash3(gx, gy, gz, seed) > 0.46) return false;
        const cx = gx * CHAMBER_CELL_XZ + 12 + (hash3(gx + 11, gy, gz, seed + 1) - 0.5) * 5;
        const cy = gy * CHAMBER_CELL_Y + 8 + (hash3(gx, gy + 17, gz, seed + 2) - 0.5) * 3;
        const cz = gz * CHAMBER_CELL_XZ + 12 + (hash3(gx, gy, gz + 23, seed + 3) - 0.5) * 5;
        const rx = 5.2 + hash3(gx + 31, gy, gz, seed + 4) * 2.8;
        const ry = 2.5 + hash3(gx, gy + 37, gz, seed + 5) * 1.6;
        const rz = 5.2 + hash3(gx, gy, gz + 41, seed + 6) * 2.8;
        const dx = (wx + 0.5 - cx) / rx;
        const dy = (y + 0.5 - cy) / ry;
        const dz = (wz + 0.5 - cz) / rz;
        const roughness = this.tunnelA.noise(wx * 0.11, y * 0.13, wz * 0.11) * 0.045;
        return dx * dx + dy * dy + dz * dz <= 1 + roughness;
    }
    shouldCarve(wx, y, wz, entrance = false, surfaceDepth = 0) {
        return this.isChamber(wx, y, wz) || this.isTunnel(wx, y, wz, entrance, surfaceDepth);
    }
}

/** Escava depois do terreno/minérios e antes da vegetação. */
export function carveCavesForChunk(chunk, terrain, heights = null, waterTops = null) {
    const { CHUNK_SIZE, WORLD_HEIGHT, WATER_LEVEL, ID } = terrain.config;
    const caves = terrain.caves;
    const ox = chunk.cx * CHUNK_SIZE;
    const oz = chunk.cz * CHUNK_SIZE;
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        for (let lz = 0; lz < CHUNK_SIZE; lz++) {
            const wx = ox + lx;
            const wz = oz + lz;
            const column = lx + lz * CHUNK_SIZE;
            const surface = heights ? heights[column] : terrain.heightAt(wx, wz);
            const waterTop = waterTops ? waterTops[column] : WATER_LEVEL;
            const river = terrain.riverStrengthAt(wx, wz);
            const west = terrain.heightAt(wx - 1, wz);
            const east = terrain.heightAt(wx + 1, wz);
            const north = terrain.heightAt(wx, wz - 1);
            const south = terrain.heightAt(wx, wz + 1);
            const surfaceDrop = Math.max(surface - west, surface - east, surface - north, surface - south);
            // A entrada fica em encosta seca, nunca no leito de rios ou lagos.
            const entrance = surface > WATER_LEVEL + 1 && waterTop <= surface
                && river < 0.42 && surfaceDrop >= 4
                && hash2(Math.floor(wx / 12), Math.floor(wz / 12), caves.seed + 19001) < 0.18;
            const maxY = Math.min(WORLD_HEIGHT - 1, surface - (entrance ? 1 : 4));
            for (let y = 3; y <= maxY; y++) {
                const i = lx + lz * CHUNK_SIZE + y * CHUNK_SIZE * CHUNK_SIZE;
                if (chunk.data[i] !== ID.STONE) continue;
                const above = y + 1 < WORLD_HEIGHT
                    ? chunk.data[i + CHUNK_SIZE * CHUNK_SIZE] : 0;
                // Uma camada de pedra permanece imediatamente sob areia/cascalho.
                if (above === ID.SAND || above === ID.GRAVEL) continue;
                const depth = surface - y;
                const nearMouth = entrance && depth <= surfaceDrop + 2;
                if (caves.shouldCarve(wx, y, wz, nearMouth, depth)) chunk.data[i] = 0;
            }
        }
    }
    pruneUnsupportedCaveOres(chunk, terrain.config);
}

/** Remove minério sem apoio junto ao vazio, mantendo minério exposto apoiado. */
export function pruneUnsupportedCaveOres(chunk, config) {
    const { CHUNK_SIZE, WORLD_HEIGHT, ID } = config;
    const plane = CHUNK_SIZE * CHUNK_SIZE;
    const data = chunk.data;
    for (let y = 3; y < WORLD_HEIGHT - 1; y++) {
        for (let z = 0; z < CHUNK_SIZE; z++) {
            for (let x = 0; x < CHUNK_SIZE; x++) {
                const i = x + z * CHUNK_SIZE + y * plane;
                const ore = data[i];
                if (ore !== ID.COAL_ORE && ore !== ID.COPPER_ORE && ore !== ID.IRON_ORE
                    && ore !== ID.GOLD_ORE && ore !== ID.DIAMOND_ORE) continue;
                let solid = 0;
                let air = 0;
                const count = type => {
                    if (type === 0) air++;
                    else if (type !== ID.WATER) solid++;
                };
                // Vizinhos externos são ar por segurança: o apoio não pode depender
                // de um chunk que ainda não foi gerado.
                if (x === 0) air++; else count(data[i - 1]);
                if (x === CHUNK_SIZE - 1) air++; else count(data[i + 1]);
                if (z === 0) air++; else count(data[i - CHUNK_SIZE]);
                if (z === CHUNK_SIZE - 1) air++; else count(data[i + CHUNK_SIZE]);
                count(data[i - plane]);
                count(data[i + plane]);
                if (air > 0 && solid < 2) data[i] = ID.STONE;
            }
        }
    }
}
