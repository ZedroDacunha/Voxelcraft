// As tábuas vêm do atlas enviado; o código não recria seus veios nem suas juntas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

import { ATLAS_COLUMNS, ATLAS_ROWS, BLOCKS, ID, TILE, TILE_PX, atlasTileRect, atlasUV } from '../world-catalog.js';
import { createTilePixelSource, createTextureTools } from '../world-textures.js';
import { decodeRgbPng } from './helpers/png-rgb.mjs';
import { tileForBlockFace } from '../world-block-orientation.js';
import { extractChunkMeshSnapshot, buildChunkMeshBuffers } from '../src/world/world-mesher.js';
import { CHUNK_SIZE, WORLD_HEIGHT } from '../world-save-settings.js';
import { ASSET_VERSIONS } from '../asset-versions.js';
import {
    OAK_PLANKS_ATLAS_ASSET, OAK_PLANKS_ATLAS_FACE_CELLS, OAK_PLANKS_ATLAS_SIZE,
    OAK_PLANKS_ATLAS_SOURCE_SIZE, OAK_PLANKS_COLOR_GRADE, OAK_PLANKS_TILE_TO_FACE,
    oakPlanksAtlasAssetUrl, oakPlanksAtlasPixel, oakPlanksFacePixel, oakPlanksTilePixel,
    harmonizeOakWoodColor,
} from '../world-oak-wood-textures.js';

const pixel = createTilePixelSource();
const directions = {
    '+Z': [0, 0, 1], '+X': [1, 0, 0], '+Y': [0, 1, 0],
    '-Z': [0, 0, -1], '-X': [-1, 0, 0], '-Y': [0, -1, 0],
};

function sourceSample(source, cell, x, y) {
    const sx = cell.sourceX + x * OAK_PLANKS_ATLAS_SOURCE_SIZE.scale
        + OAK_PLANKS_ATLAS_SOURCE_SIZE.sampleOffset;
    const sy = cell.sourceY + y * OAK_PLANKS_ATLAS_SOURCE_SIZE.scale
        + OAK_PLANKS_ATLAS_SOURCE_SIZE.sampleOffset;
    const offset = (sy * source.width + sx) * 3;
    return [...source.rgb.subarray(offset, offset + 3)];
}

test('o atlas de tábuas enviado é mantido intacto e reduzido sem redesenhar pixels', () => {
    assert.deepEqual(OAK_PLANKS_ATLAS_SIZE, { width: 96, height: 64, columns: 3, rows: 2, cell: TILE_PX });
    assert.deepEqual(OAK_PLANKS_ATLAS_SOURCE_SIZE, {
        width: 1248, height: 832, columns: 3, rows: 2, cell: 416, scale: 13, sampleOffset: 6,
    });
    assert.deepEqual(OAK_PLANKS_COLOR_GRADE, [1.07, 1.17, 1.24]);

    const png = readFileSync(new URL(`../${OAK_PLANKS_ATLAS_ASSET.replace(/^\.\//, '')}`, import.meta.url));
    assert.equal(createHash('sha256').update(png).digest('hex'),
        '6e268833358f9e92b3c6b3058716caf8e3da52d3e09bbd5e4a18cfc74bc7c3c8',
        'o PNG recebido permanece byte a byte, sem retoque ou recompactação');
    const source = decodeRgbPng(png);
    assert.equal(source.width, OAK_PLANKS_ATLAS_SOURCE_SIZE.width);
    assert.equal(source.height, OAK_PLANKS_ATLAS_SOURCE_SIZE.height);
    assert.deepEqual(OAK_PLANKS_ATLAS_FACE_CELLS.map(({ face, tile, column, row, x, y, sourceX, sourceY, sourceCell }) =>
        ({ face, tile, column, row, x, y, sourceX, sourceY, sourceCell })), [
        { face: '+Z', tile: TILE.PLANKS, column: 0, row: 0, x: 0, y: 0, sourceX: 0, sourceY: 0, sourceCell: 416 },
        { face: '+X', tile: TILE.PLANKS_SIDE_X_POS, column: 1, row: 0, x: 32, y: 0, sourceX: 416, sourceY: 0, sourceCell: 416 },
        { face: '+Y', tile: TILE.PLANKS_TOP, column: 2, row: 0, x: 64, y: 0, sourceX: 832, sourceY: 0, sourceCell: 416 },
        { face: '-Z', tile: TILE.PLANKS_SIDE_Z_NEG, column: 0, row: 1, x: 0, y: 32, sourceX: 0, sourceY: 416, sourceCell: 416 },
        { face: '-X', tile: TILE.PLANKS_SIDE_X_NEG, column: 1, row: 1, x: 32, y: 32, sourceX: 416, sourceY: 416, sourceCell: 416 },
        { face: '-Y', tile: TILE.PLANKS_BOTTOM, column: 2, row: 1, x: 64, y: 32, sourceX: 832, sourceY: 416, sourceCell: 416 },
    ]);
    assert.deepEqual(OAK_PLANKS_TILE_TO_FACE, Object.fromEntries(
        OAK_PLANKS_ATLAS_FACE_CELLS.map(cell => [cell.tile, cell.face]),
    ));

    const colors = new Set();
    for (const cell of OAK_PLANKS_ATLAS_FACE_CELLS) {
        const rect = atlasTileRect(cell.tile);
        assert.ok(rect.x + rect.size <= ATLAS_COLUMNS * TILE_PX);
        assert.ok(rect.y + rect.size <= ATLAS_ROWS * TILE_PX);
        for (let y = 0; y < TILE_PX; y++) for (let x = 0; x < TILE_PX; x++) {
            const expected = harmonizeOakWoodColor(sourceSample(source, cell, x, y), OAK_PLANKS_COLOR_GRADE);
            assert.deepEqual(oakPlanksFacePixel(cell.face, x, y), expected, `${cell.face} fallback em (${x},${y})`);
            assert.deepEqual(oakPlanksTilePixel(cell.tile, x, y), expected, `${cell.face} tile em (${x},${y})`);
            assert.deepEqual(oakPlanksAtlasPixel(cell.x + x, cell.y + y), expected);
            assert.deepEqual(pixel(cell.tile, x, y).slice(0, 3), expected, `${cell.face} no atlas do jogo (${x},${y})`);
            colors.add(expected.join(','));
        }
        for (let i = 0; i < TILE_PX; i++) {
            assert.deepEqual(oakPlanksFacePixel(cell.face, -TILE_PX, i), oakPlanksFacePixel(cell.face, 0, i));
            assert.deepEqual(oakPlanksFacePixel(cell.face, i, TILE_PX), oakPlanksFacePixel(cell.face, i, 0));
        }
    }
    assert.ok(colors.size > 200, `a redução preserva a diversidade do atlas (${colors.size} cores)`);
});

test('bloco, mesher e ícone usam as seis faces direcionais do atlas', () => {
    assert.equal(ID.PLANKS, 6);
    assert.deepEqual(BLOCKS[ID.PLANKS].tiles, {
        top: TILE.PLANKS_TOP,
        side: TILE.PLANKS,
        bottom: TILE.PLANKS_BOTTOM,
        iconRight: TILE.PLANKS_SIDE_X_POS,
        directional: {
            '+Z': TILE.PLANKS, '+X': TILE.PLANKS_SIDE_X_POS, '+Y': TILE.PLANKS_TOP,
            '-Z': TILE.PLANKS_SIDE_Z_NEG, '-X': TILE.PLANKS_SIDE_X_NEG, '-Y': TILE.PLANKS_BOTTOM,
        },
    });
    for (const cell of OAK_PLANKS_ATLAS_FACE_CELLS) {
        const direction = directions[cell.face];
        const kind = cell.face === '+Y' ? 'top' : cell.face === '-Y' ? 'bottom' : 'side';
        assert.equal(tileForBlockFace(BLOCKS[ID.PLANKS].tiles, kind, direction), cell.tile, cell.face);
    }

    const chunk = {
        cx: 0, cz: 0, maxY: 4, revision: 0,
        data: new Uint8Array(CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT),
    };
    chunk.data[2 + 2 * CHUNK_SIZE + 2 * CHUNK_SIZE * CHUNK_SIZE] = ID.PLANKS;
    const mesh = buildChunkMeshBuffers(extractChunkMeshSnapshot(chunk, () => null, { scratch: null }), {}, false);
    assert.equal(mesh.vertexCount, 24, 'uma tábua isolada tem seis faces');
    const meshedTiles = new Set();
    for (let first = 0; first < mesh.vertexCount; first += 4) {
        const normal = [mesh.normals[first * 3], mesh.normals[first * 3 + 1], mesh.normals[first * 3 + 2]];
        const face = normal[1] > 0 ? '+Y' : normal[1] < 0 ? '-Y'
            : normal[0] > 0 ? '+X' : normal[0] < 0 ? '-X' : normal[2] > 0 ? '+Z' : '-Z';
        const cell = OAK_PLANKS_ATLAS_FACE_CELLS.find(candidate => candidate.face === face);
        const tile = tileForBlockFace(BLOCKS[ID.PLANKS].tiles,
            face === '+Y' ? 'top' : face === '-Y' ? 'bottom' : 'side', normal);
        assert.equal(tile, cell.tile, `${face} seleciona a célula correspondente`);
        meshedTiles.add(tile);
        const uv = atlasUV(tile, 0.5);
        for (let vertex = first; vertex < first + 4; vertex++) {
            const u = mesh.uvs[vertex * 2], v = mesh.uvs[vertex * 2 + 1];
            assert.ok(u >= uv.u0 - 1e-6 && u <= uv.u0 + uv.uWidth + 1e-6, `U fora do tile ${tile}`);
            assert.ok(v >= uv.v0 - 1e-6 && v <= uv.v0 + uv.vHeight + 1e-6, `V fora do tile ${tile}`);
        }
    }
    assert.deepEqual([...meshedTiles].sort((a, b) => a - b),
        OAK_PLANKS_ATLAS_FACE_CELLS.map(cell => cell.tile).sort((a, b) => a - b));

    const icon = createTextureTools({}).spritePixels('block', String(ID.PLANKS));
    assert.ok(icon[4][16] && icon[22][6] && icon[22][TILE_PX - 7], 'ícone 3D mostra topo e laterais');
    assert.notDeepEqual(icon[22][6], icon[22][TILE_PX - 7], 'as laterais do ícone vêm de células diferentes');
    assert.ok(new Set(icon.flat().filter(Boolean).map(color => color.join(','))).size > 80);
    assert.equal(new URL(oakPlanksAtlasAssetUrl()).searchParams.get('v'),
        ASSET_VERSIONS['assets/oak-planks-atlas-v1.png']);
});
