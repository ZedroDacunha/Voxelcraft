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

// Cascalho: diagrama de Voronoi de seixos arredondados com micro-grãos,
// alinhado ao GUIA-DE-ARTE (realismo tátil voxel) e no mesmo nível da areia
// e da grama.
//
// Resolução nativa igual à da areia e da grama: 32 × 32 texels (TILE_PX).
// Construção em 4 camadas reais de cascalho natural (margem de rio):
//  1. **Argamassa/saibro de fundo** — base úmida de terra arenosa e lodo fino,
//     tons quentes com variação suave de baixa frequência, preenchendo as
//     frestas entre as pedras.
//  2. **Mosaico denso de seixos** — pontos-semente determinísticos em grade
//     perturbada (Voronoi jittered / Worley) com *wrapping* toroidal nas bordas,
//     formando dezenas de pedrinhas individuais encaixadas (seixos maiores,
//     médios e pequenos), cada célula com sua cor mineral própria.
//  3. **Volume 3D e chanfro** — escurecimento da borda de contato entre células
//     vizinhas (fenda/oclusão) e gradiente de luz topo-esquerda → base-direita
//     dentro de cada seixo, dando volume de pedra arredondada.
//  4. **Granulado fino e pontos de quartzo** — a mesma técnica de micro-grãos
//     e pontos minerais claros da areia, unificando cascalho, grama e areia.
//
// Toda a geração é determinística (`hash2`, sem `Math.random`) e a malha é
// envolvente (`% N` / `% TILE_PX`): o mosaico 6×6 fecha sem emendas.

// Camada 1 — argamassa/saibro de fundo (tons quentes, variação de baixa frequência).
const GRAVEL_MORTAR = [
    [0x6e, 0x62, 0x56], // #6e6256 — terra arenosa úmida
    [0x5c, 0x52, 0x48], // #5c5248 — lodo fino
    [0x7b, 0x6e, 0x60], // #7b6e60 — saibro quente
];

// Camada 2 — paleta mineral dos seixos.
const GRAVEL_PEBBLE = [
    [0x7d, 0x80, 0x85], // #7d8085 — cinza-ardósia
    [0x6b, 0x6e, 0x73], // #6b6e73 — cinza-ardósia (escuro)
    [0x8c, 0x7d, 0x70], // #8c7d70 — pedra-rio marrom-quente / taupe
    [0x78, 0x69, 0x5c], // #78695c — taupe escuro
    [0x9e, 0x91, 0x81], // #9e9181 — bege-calcário
    [0xab, 0xa0, 0x90], // #aba090 — areia compactada
    [0x55, 0x57, 0x5c], // #55575c — ardósia escura
];

// Camada 4 — ponto mineral claro (o mesmo acabamento da areia).
const QUARTZ = [0xbd, 0xb4, 0xa6]; // #bdb4a6

// Seleção ponderada da cor do seixo: os tons quentes (pedra-rio/taupe/calcário)
// predominam no agregado de margem de rio; a ardósia fria aparece como acento
// minoritário — o que mantém a distinção clara da pedra (STONE), mais fria e
// monolítica.
const PEBBLE_WARM = [2, 3, 4, 5]; // índices quentes em GRAVEL_PEBBLE
const PEBBLE_COOL = [0, 1, 6];     // índices de ardósia fria
function pebbleColorFor(wx, wy, seed) {
    const warm = hash2(wx, wy, seed + 51) < 0.90;
    const pool = warm ? PEBBLE_WARM : PEBBLE_COOL;
    const idx = pool[Math.floor(hash2(wx, wy, warm ? seed + 61 : seed + 71) * pool.length)];
    return GRAVEL_PEBBLE[idx];
}

/**
 * Textura do cascalho, pixel a pixel, **seamless** (ladrilho perfeito).
 *
 * Um diagrama de Voronoi de seixos arredondados: pontos-semente em uma grade
 * jittered (Worley) com *wrapping* toroidal definem dezenas de pedrinhas
 * encaixadas, cada uma com sua cor mineral, volume (gradiente de luz) e
 * chanfro (oclusão de contato nas fendas). Os vãos entre seixos são preenchidos
 * pela argamassa de fundo; sobre o todo, granulado fino e pontos de quartzo
 * completam o acabamento.
 *
 * A malha é **envolvente** (`% N`): a emenda superior/inferior e esquerda/direita
 * conecta perfeitamente, sem linhas de grade quando vários blocos de cascalho
 * estão lado a lado.
 */
export function gravelPixel(x, y) {
    const u = ((x % TILE_PX) + TILE_PX) % TILE_PX;
    const v = ((y % TILE_PX) + TILE_PX) % TILE_PX;
    const N = 5; // 5 × 5 = 25 seixos (dezenas), encaixados em mosaico
    const cell = TILE_PX / N;
    const cellX = Math.floor(u / cell), cellY = Math.floor(v / cell);

    // Camada 2: semente mais próxima (F1) e segunda (F2), com wrapping toroidal.
    let f1 = Infinity, f2 = Infinity, site = null;
    for (let gy = cellY - 1; gy <= cellY + 1; gy++) for (let gx = cellX - 1; gx <= cellX + 1; gx++) {
        const wx = ((gx % N) + N) % N, wy = ((gy % N) + N) % N;
        const seed = 5201 + wx * 71 + wy * 151;
        const jx = (hash2(wx, wy, seed) - 0.5) * cell * 0.7;
        const jy = (hash2(wy, wx, seed + 1) - 0.5) * cell * 0.7;
        const sx = gx * cell + cell / 2 + jx;
        const sy = gy * cell + cell / 2 + jy;
        const d2 = (u - sx) ** 2 + (v - sy) ** 2;
        if (d2 < f1) {
            f2 = f1; f1 = d2;
            site = { sx, sy, wx, wy, seed };
        } else if (d2 < f2) f2 = d2;
    }
    const { sx, sy, wx, wy, seed } = site;
    const d1 = Math.sqrt(f1);
    const dx = u - sx, dy = v - sy;

    // Camada 2: tamanho e forma do seixo (arredondado/orgânico, variado).
    const sizeRoll = hash2(wx, wy, seed + 21);
    const pebbleR = cell * (0.44 + sizeRoll * 0.12); // 44%..56% da célula
    const ang = Math.atan2(dy, dx);
    const wobble = 1
        + 0.13 * Math.sin(3 * ang + hash2(wx, wy, seed + 31) * 6.2832)
        + 0.08 * Math.sin(5 * ang + hash2(wy, wx, seed + 41) * 6.2832);
    const r = pebbleR * wobble;
    const pebbleColor = pebbleColorFor(wx, wy, seed);

    // Camada 1: argamassa/saibro de fundo — variação de baixa frequência.
    const mortarTone = GRAVEL_MORTAR[Math.floor(hash2(Math.floor(u / 8), Math.floor(v / 8), 6701) * GRAVEL_MORTAR.length)];
    const mortarShade = (hash2(Math.floor(u / 4), Math.floor(v / 4), 6707) - 0.5) * 0.14;

    const clamp = (n) => Math.max(0, Math.min(255, n));
    const inside = d1 <= r;
    let cor;
    if (inside) {
        // Camada 3: gradiente de luz topo-esquerda (claro) → base-direita (escuro).
        const t = d1 / r;                    // 0 no centro, 1 na borda
        const height = Math.max(0, 1 - t);   // relevo radial
        const light = Math.max(0, -(dx + dy) / (r * 1.4142)); // 0 base-direita .. 1 topo-esquerda
        const shade = 1.12 + 0.34 * light - 0.05 * (1 - height);
        const grain = (hash2(u, v, 8123) - 0.5) * 0.10;
        cor = pebbleColor.map(c => clamp(Math.round(c * (shade + grain))));
    } else {
        // Fenda/argamassa: oclusão de contato escura na borda imediata do seixo,
        // e fenda escura (Worley F2−F1) onde seixos vizinhos se aproximam.
        const occlusion = Math.max(0, 1 - (d1 - r) / (cell * 0.22));
        const worley = Math.max(0, 1 - (Math.sqrt(f2) - d1) / (cell * 0.5));
        const shade = 1.10 + mortarShade - 0.58 * occlusion - 0.16 * worley;
        cor = mortarTone.map(c => clamp(Math.round(c * shade)));
    }

    // Camada 4: granulado fino e pontos de quartzo (acabamento igual à areia).
    const g = hash2(u, v, 9101);
    if (g > 0.972) {
        // Ponto mineral claro (#bdb4a6), atenuado nos vãos.
        cor = QUARTZ.map(c => clamp(Math.round(c * (inside ? 0.92 : 0.8))));
    } else {
        const grain = (g - 0.5) * 0.08;
        cor = cor.map(c => clamp(Math.round(c * (1 + grain))));
    }
    return cor;
}
