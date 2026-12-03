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
