// Texturas procedurais de blocos sólidos, terreno, grama, árvores/troncos e
// portas. A areia é desenhada aqui; os outros materiais vêm das fontes abaixo.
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
import { hash2 } from '../../world-math.js';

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

// Cascalho: granulado mineral. A paleta mistura seixos e grãos em tons de
// cinza-ardósia médio, cinza-quente amarronzado (taupe), bege-pedregulho e
// pontos claros de quartzo/calcário — rica e coerente, sem ficar cinza chapado
// e com contraste equilibrado entre a pedra (STONE) e a terra (DIRT).
const GRAVEL_PALETTE = [
    [104, 100, 95],   // 0: sombra de seixo (ardósia escura)
    [132, 127, 119],  // 1: ardósia médio
    [156, 143, 126],  // 2: taupe quente (cinza-amarronzado)
    [180, 166, 144],  // 3: bege pedregulho
    [208, 204, 194],  // 4: quartzo claro (ponto de luz)
];

/**
 * Textura do cascalho, pixel a pixel, **seamless** (ladrilho perfeito).
 *
 * Um mosaico de seixos em uma malha 4×4 de 8 px, com centros ligeiramente
 * deslocados por PRNG determinístico (`hash2`, sem `Math.random`). Cada seixo
 * escolhe a sua cor de base na paleta mineral e recebe um sombreamento inferior
 * e um brilho superior sutil (relefo tátil); entre os seixos, a lacuna fica
 * mais escura e granulada. Sobre o todo, um grão fino e pontos esparsos de
 * quartzo completam a leitura mineral.
 *
 * A malha é **envolvente** (`% 4`): a emenda superior/inferior e esquerda/direita
 * conecta perfeitamente, sem linhas de grade quando vários blocos de cascalho
 * estão lado a lado.
 */
export function gravelPixel(x, y) {
    const u = ((x % TILE_PX) + TILE_PX) % TILE_PX;
    const v = ((y % TILE_PX) + TILE_PX) % TILE_PX;
    const CELL = 8; // 4 × 4 seixos por tile (32 px)
    const cellX = Math.floor(u / CELL), cellY = Math.floor(v / CELL);

    // Seixo mais próximo (e o segundo), em malha envolvente para emenda perfeita.
    let closest = Infinity, second = Infinity, site = null;
    for (let gy = cellY - 1; gy <= cellY + 1; gy++) for (let gx = cellX - 1; gx <= cellX + 1; gx++) {
        const wx = ((gx % 4) + 4) % 4, wy = ((gy % 4) + 4) % 4;
        const seed = 4801 + wx * 67 + wy * 131;
        const siteX = gx * CELL + CELL / 2 + (hash2(wx, wy, seed) - 0.5) * 3.2;
        const siteY = gy * CELL + CELL / 2 + (hash2(wy, wx, seed + 1) - 0.5) * 3.2;
        const distance = (u - siteX) ** 2 + (v - siteY) ** 2;
        if (distance < closest) {
            second = closest;
            closest = distance;
            site = { x: siteX, y: siteY, seed, wx, wy };
        } else if (distance < second) second = distance;
    }
    const { x: siteX, y: siteY, seed, wx, wy } = site;

    // Lacuna entre seixos: sombra escura e granulada (é onde o relevo reforça).
    const edgeNoise = hash2(Math.floor((u - siteX + 12) / 2), Math.floor((v - siteY + 12) / 2), seed + 3);
    if (Math.sqrt(second) - Math.sqrt(closest) < 0.7 + edgeNoise * 1.7) {
        const seam = 96 + hash2(Math.floor(u / 2), Math.floor(v / 2), seed + 5) * 24;
        return [seam, seam + 1, seam + 2];
    }

    // Corpo do seixo: cor de base própria + relevo radial (sombra embaixo,
    // brilho em cima) + grão fino.
    const base = GRAVEL_PALETTE[Math.floor(hash2(wx, wy, seed + 13) * 4)];
    const dx = u - siteX, dy = v - siteY;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const height = Math.max(0, 1 - dist / (CELL * 0.6));
    const grain = hash2(u, v, 8123);
    if (hash2(u, v, 9101) > 0.972) {
        // Ponto claro de quartzo/calcário, com o brilho do relevo.
        const q = GRAVEL_PALETTE[4];
        return q.map(channel => Math.round(channel * (0.9 + height * 0.2)));
    }
    const light = -0.10 + height * 0.20 + (grain - 0.5) * 0.08;
    return base.map(channel => Math.max(0, Math.min(255, Math.round(channel * (1 + light)))));
}
