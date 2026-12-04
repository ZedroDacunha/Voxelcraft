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

// Cascalho: agregado mineral realista e tátil, alinhado ao GUIA-DE-ARTE
// (realismo tátil voxel).
//
// Hierarquia multi-escala:
//  - **Camada 1 — fundo de sedimento:** areia escura, saibro amarronzado e
//    pó de rocha, em blocos grossos, preenchendo os vãos entre os seixos sem
//    deixar frestas lisas.
//  - **Camada 2 — seixos principais:** arredondados/sub-angulares, de tamanhos
//    variados (alguns maiores bem definidos, médios e pequenos) e formatos
//    orgânicos irregulares (oscilação angular determinística).
//  - **Camada 3 — micro-grãos e fragmentos:** quartzo/sílex e grãos finos sobre
//    e entre os seixos, no mesmo nível de acabamento da areia e da grama.
//
// Relevo: oclusão de contato escura na base/sul, variação interna no corpo e
// realce especular mineral sutil no topo/norte — sem branco estourado.
//
// Toda a geração é determinística (`hash2`, sem `Math.random`) e a malha é
// envolvente (`% 4` / `% TILE_PX`): o mosaico 6×6 fecha sem emendas.
const GRAVEL_PALETTE = [
    [96, 92, 86],    // 0: ardósia escura (sombra)
    [124, 118, 110], // 1: ardósia médio
    [150, 138, 122], // 2: taupe quente (cinza-amarronzado)
    [176, 160, 138], // 3: bege pedregulho
    [188, 148, 104], // 4: ocre terroso discreto
    [214, 210, 200], // 5: quartzo claro (realce / ponto de luz)
];

// Fundo de sedimento (camada 1): os tons preenchem os vãos entre os seixos.
const SEDIMENT = [
    [104, 98, 88],  // areia escura
    [122, 108, 92], // saibro amarronzado
    [110, 104, 98], // pó de rocha frio
];

/**
 * Textura do cascalho, pixel a pixel, **seamless** (ladrilho perfeito).
 *
 * Um mosaico de seixos em uma malha 4×4 de 8 px, com centros ligeiramente
 * deslocados por PRNG determinístico (`hash2`, sem `Math.random`). Cada seixo
 * tem um tamanho próprio (grande, médio ou pequeno) e uma forma orgânica
 * irregular; recebe oclusão de contato na base, variação interna e realce
 * especular sutil no topo. Os vãos entre seixos são preenchidos por um fundo
 * de sedimento granulado; sobre o todo, grãos finos e pontos esparsos de
 * quartzo completam a leitura mineral.
 *
 * A malha é **envolvente** (`% 4`): a emenda superior/inferior e esquerda/direita
 * conecta perfeitamente, sem linhas de grade quando vários blocos de cascalho
 * estão lado a lado.
 */
export function gravelPixel(x, y) {
    const u = ((x % TILE_PX) + TILE_PX) % TILE_PX;
    const v = ((y % TILE_PX) + TILE_PX) % TILE_PX;
    const CELL = 8; // 4 × 4 seixos principais por tile (32 px)
    const cellX = Math.floor(u / CELL), cellY = Math.floor(v / CELL);

    // Camada 2: seixo mais próximo (e o segundo), em malha envolvente.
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

    // Tamanho do seixo (grande/médio/pequeno) e forma orgânica (oscilação angular).
    const sizeRoll = hash2(wx, wy, seed + 21);
    const pebbleR = sizeRoll > 0.72 ? 4.6 : sizeRoll > 0.4 ? 3.4 : 2.2;
    const phase = hash2(wx, wy, seed + 31) * Math.PI * 2;
    const phase2 = hash2(wy, wx, seed + 41) * Math.PI * 2;
    const dx = u - siteX, dy = v - siteY;
    const ang = Math.atan2(dy, dx);
    const wobble = 1 + 0.16 * Math.sin(3 * ang + phase) + 0.10 * Math.sin(5 * ang + phase2);
    const r = pebbleR * wobble;
    const dist = Math.sqrt(dx * dx + dy * dy);

    // Camada 1: fundo de sedimento — blocos grossos (4 px) misturam os tons.
    const bx = Math.floor(u / 4), by = Math.floor(v / 4);
    const blockTone = SEDIMENT[Math.floor(hash2(bx, by, 6601) * SEDIMENT.length)];
    const blockShade = (hash2(bx, by, 6607) - 0.5) * 0.16;

    const inside = dist <= r;
    let cor;
    if (inside) {
        // Camada 2: corpo do seixo com relevo direcional.
        // Luz de cima e da esquerda; oclusão de contato na base/sul; realce
        // especular mineral sutil no topo/norte (sem branco estourado).
        const base = GRAVEL_PALETTE[Math.floor(hash2(wx, wy, seed + 51) * 5)];
        const t = dist / r;                    // 0 no centro, 1 na borda
        const height = Math.max(0, 1 - t);     // relevo radial
        const dirTop = -dy / (r || 1);         // 1 no topo, −1 na base
        const specular = Math.max(0, dirTop) * Math.pow(height, 1.4) * 0.30;
        const contact = Math.max(0, -dirTop) * (1 - height) * 0.34;
        const bodyGrain = (hash2(u, v, 8123) - 0.5) * 0.12;
        const shade = 0.90 + specular - contact + bodyGrain;
        cor = base.map(channel => Math.max(0, Math.min(255, Math.round(channel * shade))));
    } else {
        // Vão entre seixos: sedimento + oclusão de contato lateral suave.
        const edge = Math.max(0, 1 - (Math.sqrt(second) - Math.sqrt(closest)) / (CELL * 0.9));
        const shade = 1.02 + blockShade - edge * 0.20;
        cor = blockTone.map(channel => Math.max(0, Math.min(255, Math.round(channel * shade))));
    }

    // Camada 3: micro-grãos e fragmentos de quartzo sobre tudo.
    const grain = hash2(u, v, 9101);
    if (grain > 0.972) {
        // Ponto claro de quartzo/sílex, com o relevo do local (topo mais vivo).
        const q = GRAVEL_PALETTE[5];
        const rel = inside ? 0.7 + 0.3 * Math.max(0, -dy / (r || 1)) : 0.92;
        cor = q.map(channel => Math.max(0, Math.min(255, Math.round(channel * rel))));
    } else {
        // Grão fino sobre o todo: microvariação de pixel a pixel.
        const g = (grain - 0.5) * 0.10;
        cor = cor.map(channel => Math.max(0, Math.min(255, Math.round(channel * (1 + g)))));
    }
    return cor;
}
