// Funções puras de geometria do mundo, extraídas de `src/core/game.js`.
//
// São funções que transformam dados de entrada (tiles, posições, blocos)
// em descrições de geometria ou valores derivados — sem depender de
// estado mutável do jogo ou de DOM/THREE. O `game.js` importa estas
// funções e mantém o comportamento idêntico.
import { BLOCKS, ID, TILE } from '../../world-catalog.js';
import { DEFAULT_BLOCK_FACING, tileForBlockFace } from '../../world-block-orientation.js';
import { woodDoorShape } from '../../world-door.js';
import { hash2 } from '../../world-math.js';

// ---- Tabelas de dados de geometria ----

// Partes da tocha presa na mão: voxel do cabo com texturas do wood end/wood.
export const TORCH_PARTS = [
    { min: [0.45, 0.02, 0.45], max: [0.55, 0.70, 0.55], tiles: { top: TILE.WOOD_END, side: TILE.WOOD, bottom: TILE.WOOD_END } },
];

// Blocos sem forma própria (folhas, vidro, etc.): um único null.
export const NO_SHAPES = Object.freeze([null]);

// Orientação padrão de blocos sem orientação variada.
export const NO_ORIENTATION = Object.freeze([0, 0]);

// Seis recortes da folha COBBLE. Um deslocamento cíclico por voxel reaproveita
// todos sem trocar a ordem relativa das faces do mesmo bloco.
const COBBLE_FACE_TILES = Object.freeze([
    TILE.COBBLE, TILE.COBBLE_SIDE_X_POS, TILE.COBBLE_TOP,
    TILE.COBBLE_SIDE_Z_NEG, TILE.COBBLE_SIDE_X_NEG, TILE.COBBLE_BOTTOM,
]);

// ---- Funções puras ----

/**
 * Gera a descrição de forma (min/max/tiles) para uma parte de porta de madeira.
 * A porta ocupa o voxel inteiro em altura, mas é fina no eixo perpendicular
 * à frente. O formato é gerado por world-door.js e reaproveita o caminho de
 * geometria não cúbica já usado pela tocha.
 */
export function doorPartShape(type, facing) {
    const block = BLOCKS[type];
    const { min, max } = woodDoorShape(facing, Boolean(block?.door?.open));
    const faceTile = block?.door?.tile ?? TILE.WOOD_DOOR_LOWER;
    return {
        min, max,
        tiles: { top: TILE.WOOD_END, bottom: TILE.WOOD_END, side: faceTile, front: faceTile },
    };
}

/**
 * Escolhe um tile variante para um pixel da textura de um bloco, variando
 * por coordenadas do mundo. As seis faces do COBBLE recebem um deslocamento
 * cíclico comum por voxel; os demais materiais mantêm a chance antiga de variante.
 */
export function variantTile(tile, wx, y, wz) {
    const cobbleIndex = COBBLE_FACE_TILES.indexOf(tile);
    if (cobbleIndex !== -1) {
        const offset = Math.floor(hash2(wx + y * 13, wz - y * 7, 6257) * COBBLE_FACE_TILES.length);
        return COBBLE_FACE_TILES[(cobbleIndex + offset) % COBBLE_FACE_TILES.length];
    }
    if (hash2(wx + y * 13, wz - y * 7, 404) > 0.16) return tile;
    if (tile === TILE.GRASS_TOP) return TILE.GRASS_TOP_ALT;
    if (tile === TILE.GRASS_SIDE) return TILE.GRASS_SIDE_ALT;
    if (tile === TILE.DIRT) return TILE.DIRT_ALT;
    if (tile === TILE.STONE) return TILE.STONE_ALT;
    if (tile === TILE.LEAVES) return TILE.LEAVES_ALT;
    return tile;
}

/** Tile da folha STONE 3×2 correspondente à normal visível da face. */
export function stoneTileForFace(direction) {
    const x = Number(direction?.[0]) || 0;
    const y = Number(direction?.[1]) || 0;
    const z = Number(direction?.[2]) || 0;
    // Raycast/mesher normals are cardinal, but selecting the dominant component
    // also makes the helper safe for slightly perturbed normals from tools.
    if (Math.abs(y) >= Math.abs(x) && Math.abs(y) >= Math.abs(z) && y !== 0) {
        return y > 0 ? TILE.STONE_TOP : TILE.STONE_BOTTOM;
    }
    if (Math.abs(x) >= Math.abs(z) && x !== 0) {
        return x > 0 ? TILE.STONE_SIDE_X_POS : TILE.STONE_ALT;
    }
    if (z !== 0) return z > 0 ? TILE.STONE : TILE.STONE_SIDE_Z_NEG;
    return TILE.STONE;
}

/** Tile da folha COBBLE 3×2 correspondente à normal visível da face. */
export function cobbleTileForFace(direction) {
    const x = Number(direction?.[0]) || 0;
    const y = Number(direction?.[1]) || 0;
    const z = Number(direction?.[2]) || 0;
    const vertical = Math.abs(y) >= Math.abs(x) && Math.abs(y) >= Math.abs(z) && y !== 0;
    const faceKind = vertical ? y > 0 ? 'top' : 'bottom' : 'side';
    return tileForBlockFace(BLOCKS[ID.COBBLE].tiles, faceKind, direction, DEFAULT_BLOCK_FACING);
}
