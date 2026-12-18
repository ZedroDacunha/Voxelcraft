import { BLOCKS, ID } from '../world-catalog.js';
import { CHUNK_SIZE as S, WORLD_HEIGHT as H } from '../world-save-settings.js';
import { idx } from '../world-grid.js';
import { rebuildLocalBlockLight } from '../world-light-region.js';
import { isLightTransparentDecoration, syncChunkRgbLighting } from '../src/world/world-lighting.js';

const volume = S * S * H;
export const cactusPositions = Object.freeze([
    Object.freeze({ x: 5, z: 5, height: 4 }),
    Object.freeze({ x: 10, z: 5, height: 1 }),
    Object.freeze({ x: 8, z: 10, height: 1 }),
]);
export const torchPosition = Object.freeze({ x: 6, y: 6, z: 5 });
export const cardinal = Object.freeze([[1, 0], [-1, 0], [0, 1], [0, -1]]);

export function groundFixture() {
    const chunk = {
        cx: 0, cz: 0, maxY: 9, revision: 1, meshVersion: 1,
        data: new Uint8Array(volume),
        skyLight: new Uint8Array(volume),
        blockLight: new Uint8Array(volume),
        blockLightColor: new Uint8Array(volume * 3),
        blockLightRgb: new Uint16Array(volume),
    };

    // Low, deterministic sky light across the whole local volume. The cactus
    // columns below are intentionally left at direct sky level: the production
    // column pass lets sky light pass through non-opaque instanced decorations.
    for (let y = 0; y < H; y++) {
        for (let z = 0; z < S; z++) {
            for (let x = 0; x < S; x++) chunk.skyLight[idx(x, y, z)] = 2 + ((x + 2 * z) % 3);
        }
    }
    for (let z = 1; z < S - 1; z++) {
        for (let x = 1; x < S - 1; x++) chunk.data[idx(x, 5, z)] = ID.SAND;
    }
    for (const cactus of cactusPositions) {
        for (let dy = 0; dy < cactus.height; dy++) {
            const cell = idx(cactus.x, 6 + dy, cactus.z);
            chunk.data[cell] = ID.CACTUS;
            chunk.skyLight[cell] = 15;
        }
    }
    chunk.data[idx(torchPosition.x, torchPosition.y, torchPosition.z)] = ID.TORCH;

    // This is the same scalar-light propagation kernel and attenuation policy
    // used by World.rebuildLocalLight (the fixture contains no leaves or water).
    const read = (x, y, z) => {
        if (x < 0 || x >= S || z < 0 || z >= S || y < 0 || y >= H) return null;
        const cell = idx(x, y, z);
        return { type: chunk.data[cell], light: chunk.blockLight[cell] };
    };
    rebuildLocalBlockLight({
        x: torchPosition.x, y: torchPosition.y, z: torchPosition.z,
        read,
        emission: type => BLOCKS[type]?.light ?? 0,
        attenuation: type => type === ID.LEAVES ? 2
            : type === 0 || BLOCKS[type]?.solid === false || isLightTransparentDecoration(BLOCKS[type]) ? 1 : 0,
        write: (x, y, z, value) => { chunk.blockLight[idx(x, y, z)] = value; },
        scratch: {},
    });
    syncChunkRgbLighting(chunk);
    return chunk;
}

export function topSandFaces(mesh) {
    const faces = new Map();
    for (let first = 0; first < mesh.vertexCount; first += 4) {
        const offset = first * 3;
        if (mesh.normals[offset] !== 0 || mesh.normals[offset + 1] !== 1 || mesh.normals[offset + 2] !== 0) continue;
        const xs = [], ys = [], zs = [];
        for (let corner = 0; corner < 4; corner++) {
            const p = (first + corner) * 3;
            xs.push(mesh.positions[p]);
            ys.push(mesh.positions[p + 1]);
            zs.push(mesh.positions[p + 2]);
        }
        if (ys.some(y => y !== 6)) continue;
        const x = Math.min(...xs), z = Math.min(...zs);
        faces.set(`${x},${z}`, { first, x, z });
    }
    return faces;
}

export function faceSamples(mesh, face) {
    const colors = [], torch = [], hue = [];
    for (let corner = 0; corner < 4; corner++) {
        const vertex = face.first + corner, colorOffset = vertex * 3, torchOffset = vertex * 2;
        colors.push([...mesh.colors.slice(colorOffset, colorOffset + 3)]);
        torch.push([...mesh.torchInfluence.slice(torchOffset, torchOffset + 2)]);
        hue.push([...mesh.lightHue.slice(colorOffset, colorOffset + 3)]);
    }
    return { colors, torch, hue };
}

export function mean(values) {
    return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function faceMean(mesh, face, getValue) {
    const samples = faceSamples(mesh, face);
    return mean(samples.colors.map((color, i) => getValue(color, samples.torch[i], samples.hue[i])));
}
