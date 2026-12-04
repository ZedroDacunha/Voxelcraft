// Texturas procedurais de blocos sólidos, terreno, grama, árvores/troncos e
// portas. A areia e o cascalho são desenhados aqui; os outros materiais vêm das fontes abaixo.
//
// Re-exporta:
//  - `world-textures.js`: `createTilePixelSource` (fonte de pixels por tile —
//    grama, solo, pedra, cobble, madeira, folhas, portas, etc.) e
//    `stonePixel` (pedra base).
//  - `world-trunk-textures.js`: `trunkBarkPixel`, `trunkEndPixel` (tronco/árvore).
//  - `world-tree-textures.js`: `BALANCED_TREE_TEXTURES`.

export { createTilePixelSource, stonePixel } from '../../world-textures.js';
export { trunkBarkPixel, trunkEndPixel } from '../../world-trunk-textures.js';
export { BALANCED_TREE_TEXTURES } from '../../world-tree-textures.js';

import { TILE_PX } from '../../world-catalog.js';
import { hash2, smoothstep } from '../../world-math.js';

// Ocre, areia seca, creme e quartzo. A luz do mundo e do ícone vem depois.
const SAND_PALETTE = [
    [201, 179, 139], [212, 191, 152], [222, 202, 164], [232, 215, 182],
];

export function sandPixel(x, y) {
    const u = ((x % TILE_PX) + TILE_PX) % TILE_PX;
    const v = ((y % TILE_PX) + TILE_PX) % TILE_PX;
    const angle = 2 * Math.PI / TILE_PX;
    // Dois períodos inteiros atravessam o tile. A fase varia ao longo de X
    // para desfazer as cristas retas, mas volta ao mesmo ponto na emenda.
    const ripple = Math.sin(2 * v * angle + 1.4 * Math.sin(u * angle)
        + 0.45 * Math.sin((2 * u + v) * angle));
    const bed = hash2(u >> 1, v >> 1, 3581) - 0.5;
    const grain = hash2(u, v, 7907);
    const relief = 0.28 * ripple + 0.46 * bed + (grain - 0.5);
    if (grain > 0.963) return SAND_PALETTE[3];
    if (relief < -0.39) return SAND_PALETTE[0];
    if (relief > 0.16) return SAND_PALETTE[2];
    return SAND_PALETTE[1];
}

// Terra arenosa úmida, lodo e saibro. A mistura varia continuamente no toro.
const SEDIMENT = [[110, 98, 86], [92, 82, 72], [123, 110, 96]];
const MINERALS = [
    [125, 128, 133], [107, 110, 115], [85, 87, 92], // ardósia
    [140, 125, 112], [120, 105, 92], [158, 145, 129], [171, 160, 144], // taupe e calcário
];
const QUARTZ = [189, 180, 166];

function torusDelta(distance) {
    return distance - TILE_PX * Math.round(distance / TILE_PX);
}

function gravelSites() {
    const sites = [];
    const pitch = TILE_PX / 5;
    for (let row = 0; row < 5; row++) for (let col = 0; col < 5; col++) {
        const x = pitch * (col + 0.1 + 0.8 * hash2(col, row, 43));
        const y = pitch * (row + 0.1 + 0.8 * hash2(col, row, 79));
        // Alguns pares mais próximos dão seixos estreitos entre pedras maiores.
        const pair = hash2(col, row, 67) < 0.23;
        const angle = hash2(col, row, 91) * 2 * Math.PI;
        for (let i = 0; i < (pair ? 2 : 1); i++) {
            const offset = pair ? (i - 0.5) * 2.8 : 0;
            const tone = hash2(col, row, 47 + i);
            const mineral = tone < 0.22 ? Math.floor(3 * tone / 0.22)
                : 3 + Math.floor(4 * (tone - 0.22) / 0.78);
            sites.push({ x: x + offset * Math.cos(angle), y: y + offset * Math.sin(angle),
                color: MINERALS[mineral] });
        }
    }
    // Em coordenadas locais cada bissetriz é um plano. As imagens periódicas
    // mais próximas incluem os vizinhos que estão do outro lado da emenda.
    for (const site of sites) {
        site.planes = sites.filter(other => other !== site).map(other => {
            const dx = torusDelta(other.x - site.x), dy = torusDelta(other.y - site.y);
            const length = Math.hypot(dx, dy);
            return { nx: dx / length, ny: dy / length, half: length / 2 };
        });
    }
    return sites;
}

function bakeGravel() {
    const sites = gravelSites();
    const tile = new Uint8Array(TILE_PX * TILE_PX * 3);
    const angle = 2 * Math.PI / TILE_PX;
    for (let y = 0; y < TILE_PX; y++) for (let x = 0; x < TILE_PX; x++) {
        const u = x + 0.5 + 0.68 * Math.sin(angle * (x + y));
        const v = y + 0.5 + 0.58 * Math.sin(angle * (2 * x - y));
        let owner, dx, dy, nearest = Infinity;
        for (const site of sites) {
            const sx = torusDelta(u - site.x), sy = torusDelta(v - site.y);
            const distance = sx * sx + sy * sy;
            if (distance < nearest) {
                nearest = distance;
                owner = site;
                dx = sx;
                dy = sy;
            }
        }
        let edge = Infinity, nextEdge = Infinity;
        for (const plane of owner.planes) {
            const gap = plane.half - dx * plane.nx - dy * plane.ny;
            if (gap < edge) { nextEdge = edge; edge = gap; }
            else if (gap < nextEdge) nextEdge = gap;
        }
        // Mínimo suavizado entre os dois contatos arredonda os cantos triplos.
        edge -= 0.6 * Math.max(0, 1 - (nextEdge - edge) / 2.4) ** 2;
        const cover = smoothstep(0.17, 0.72, edge);
        const radius = Math.sqrt(nearest);
        const dome = radius + Math.max(0, edge);
        const light = -(0.60 * dx + 0.80 * dy) / Math.max(0.01, dome);
        const bevel = smoothstep(0.25, 1.5, edge);
        const shade = 0.925 + 0.23 * bevel + 0.32 * light;
        const silt = Math.sin(angle * (x - 2 * y)) * 0.55 + Math.cos(angle * (x + y)) * 0.45;
        const earth = SEDIMENT[silt < 0 ? 1 : 2];
        const bed = 0.68 + 0.13 * smoothstep(-0.65, 0.35, edge);
        const grain = hash2(x, y, 7907);
        const dust = 6 * (hash2(x >> 1, y >> 1, 3581) - 0.5) + 4 * (grain - 0.5);
        const quartz = edge > 1.1 && grain > 0.966;
        for (let c = 0; c < 3; c++) {
            const mortar = (SEDIMENT[0][c] + Math.abs(silt) * (earth[c] - SEDIMENT[0][c])) * bed;
            const stone = quartz ? QUARTZ[c] : owner.color[c] * shade;
            tile[(y * TILE_PX + x) * 3 + c] = Math.round(mortar + cover * (stone - mortar) + dust);
        }
    }
    return tile;
}

let gravelTile;
export function gravelPixel(x, y) {
    gravelTile ??= bakeGravel();
    const u = ((x % TILE_PX) + TILE_PX) % TILE_PX;
    const v = ((y % TILE_PX) + TILE_PX) % TILE_PX;
    const i = (v * TILE_PX + u) * 3;
    return [gravelTile[i], gravelTile[i + 1], gravelTile[i + 2]];
}
