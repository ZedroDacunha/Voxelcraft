// O baú de carvalho usa o atlas enviado, sem geração procedural de moldura,
// painéis, ferragens ou cavidade.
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
    OAK_CHEST_ATLAS_ASSET, OAK_CHEST_ATLAS_CELLS, OAK_CHEST_ATLAS_FACE_CELLS,
    OAK_CHEST_ATLAS_SIZE, OAK_CHEST_ATLAS_SOURCE_SIZE, OAK_CHEST_COLOR_GRADE,
    OAK_CHEST_FRONT_OPEN_ATLAS_CELL, OAK_CHEST_TILE_TO_FACE,
    OAK_PLANKS_ATLAS_ASSET, OAK_PLANKS_ATLAS_FACE_CELLS, OAK_PLANKS_COLOR_GRADE,
    harmonizeOakWoodColor, oakChestAtlasAssetUrl, oakChestAtlasPixel, oakChestFacePixel,
    oakChestTilePixel,
} from '../world-oak-wood-textures.js';

const pixel = createTilePixelSource();
const directions = {
    '+Z': [0, 0, 1], '+X': [1, 0, 0], '+Y': [0, 1, 0],
    '-Z': [0, 0, -1], '-X': [-1, 0, 0], '-Y': [0, -1, 0],
};

function sourceSample(source, cell, x, y) {
    const sx = cell.sourceX + x * OAK_CHEST_ATLAS_SOURCE_SIZE.scale
        + OAK_CHEST_ATLAS_SOURCE_SIZE.sampleOffset;
    const sy = cell.sourceY + y * OAK_CHEST_ATLAS_SOURCE_SIZE.scale
        + OAK_CHEST_ATLAS_SOURCE_SIZE.sampleOffset;
    const offset = (sy * source.width + sx) * 3;
    return [...source.rgb.subarray(offset, offset + 3)];
}

function isWarmWood([r, g, b]) {
    return r > 70 && r < 180 && g > 35 && g < 125 && b > 12 && b < 80
        && r > g * 1.12 && g > b * 1.2;
}

function woodMean(source, cells, grade) {
    const sum = [0, 0, 0];
    let count = 0;
    for (const cell of cells) for (let y = 0; y < TILE_PX; y++) for (let x = 0; x < TILE_PX; x++) {
        const raw = sourceSample(source, cell, x, y);
        if (!isWarmWood(raw)) continue;
        const color = harmonizeOakWoodColor(raw, grade);
        for (let channel = 0; channel < 3; channel++) sum[channel] += color[channel];
        count++;
    }
    return sum.map(channel => channel / count);
}

function craftingTableWoodMean() {
    const sum = [0, 0, 0];
    let count = 0;
    for (const tile of [TILE.CRAFT_TOP, TILE.CRAFT_SIDE, TILE.CRAFT_FRONT, TILE.CRAFT_BOTTOM]) {
        for (let y = 0; y < TILE_PX; y++) for (let x = 0; x < TILE_PX; x++) {
            const color = pixel(tile, x, y);
            if (!isWarmWood(color)) continue;
            for (let channel = 0; channel < 3; channel++) sum[channel] += color[channel];
            count++;
        }
    }
    return sum.map(channel => channel / count);
}

test('o atlas do baú enviado é preservado e só recebe uma correção de cor', () => {
    assert.deepEqual(OAK_CHEST_ATLAS_SIZE, { width: 96, height: 64, columns: 3, rows: 2, cell: TILE_PX });
    assert.deepEqual(OAK_CHEST_ATLAS_SOURCE_SIZE, {
        width: 1248, height: 832, columns: 3, rows: 2, cell: 416, scale: 13, sampleOffset: 6,
    });
    assert.deepEqual(OAK_CHEST_COLOR_GRADE, [0.99, 1.07, 1.08]);

    const png = readFileSync(new URL(`../${OAK_CHEST_ATLAS_ASSET.replace(/^\.\//, '')}`, import.meta.url));
    assert.equal(createHash('sha256').update(png).digest('hex'),
        'a887a227d73cd57bdd117f22b329d1268e52d382e8483159642006c8b945f28f',
        'o PNG recebido permanece byte a byte, sem retoque ou recompactação');
    const source = decodeRgbPng(png);
    assert.equal(source.width, OAK_CHEST_ATLAS_SOURCE_SIZE.width);
    assert.equal(source.height, OAK_CHEST_ATLAS_SOURCE_SIZE.height);
    assert.deepEqual(OAK_CHEST_ATLAS_FACE_CELLS.map(({ face, tile, column, row, x, y, sourceX, sourceY, sourceCell }) =>
        ({ face, tile, column, row, x, y, sourceX, sourceY, sourceCell })), [
        { face: '+Z', tile: TILE.CHEST_FRONT, column: 0, row: 0, x: 0, y: 0, sourceX: 0, sourceY: 0, sourceCell: 416 },
        { face: '+X', tile: TILE.CHEST_SIDE, column: 1, row: 0, x: 32, y: 0, sourceX: 416, sourceY: 0, sourceCell: 416 },
        { face: '+Y', tile: TILE.CHEST_TOP, column: 2, row: 0, x: 64, y: 0, sourceX: 832, sourceY: 0, sourceCell: 416 },
        { face: '-Z', tile: TILE.CHEST_BACK, column: 0, row: 1, x: 0, y: 32, sourceX: 0, sourceY: 416, sourceCell: 416 },
        { face: '-X', tile: TILE.CHEST_SIDE_X_NEG, column: 1, row: 1, x: 32, y: 32, sourceX: 416, sourceY: 416, sourceCell: 416 },
        { face: '-Y', tile: TILE.CHEST_BOTTOM, column: 2, row: 1, x: 64, y: 32, sourceX: 832, sourceY: 416, sourceCell: 416 },
    ]);
    assert.deepEqual(OAK_CHEST_TILE_TO_FACE, Object.fromEntries(
        OAK_CHEST_ATLAS_FACE_CELLS.map(cell => [cell.tile, cell.face]),
    ));
    assert.equal(OAK_CHEST_ATLAS_CELLS.length, 7, 'seis faces e um estado aberto reaproveitado do atlas');
    assert.deepEqual(OAK_CHEST_FRONT_OPEN_ATLAS_CELL, {
        ...OAK_CHEST_ATLAS_FACE_CELLS.find(cell => cell.face === '-Z'),
        face: 'open', tile: TILE.CHEST_FRONT_OPEN,
    });

    const uniqueColors = new Set();
    for (const cell of OAK_CHEST_ATLAS_FACE_CELLS) {
        const rect = atlasTileRect(cell.tile);
        assert.ok(rect.x + rect.size <= ATLAS_COLUMNS * TILE_PX);
        assert.ok(rect.y + rect.size <= ATLAS_ROWS * TILE_PX);
        for (let y = 0; y < TILE_PX; y++) for (let x = 0; x < TILE_PX; x++) {
            const expected = harmonizeOakWoodColor(sourceSample(source, cell, x, y), OAK_CHEST_COLOR_GRADE);
            assert.deepEqual(oakChestFacePixel(cell.face, x, y), expected, `${cell.face} fallback em (${x},${y})`);
            assert.deepEqual(oakChestTilePixel(cell.tile, x, y), expected, `${cell.face} tile em (${x},${y})`);
            assert.deepEqual(oakChestAtlasPixel(cell.x + x, cell.y + y), expected);
            assert.deepEqual(pixel(cell.tile, x, y).slice(0, 3), expected, `${cell.face} no atlas do jogo (${x},${y})`);
            uniqueColors.add(expected.join(','));
        }
        for (let i = 0; i < TILE_PX; i++) {
            assert.deepEqual(oakChestFacePixel(cell.face, -TILE_PX, i), oakChestFacePixel(cell.face, 0, i));
            assert.deepEqual(oakChestFacePixel(cell.face, i, TILE_PX), oakChestFacePixel(cell.face, i, 0));
        }
    }
    for (let y = 0; y < TILE_PX; y++) for (let x = 0; x < TILE_PX; x++) {
        assert.deepEqual(oakChestTilePixel(TILE.CHEST_FRONT_OPEN, x, y), oakChestTilePixel(TILE.CHEST_BACK, x, y),
            `a frente aberta reutiliza apenas a célula traseira em (${x},${y})`);
        assert.deepEqual(pixel(TILE.CHEST_FRONT_OPEN, x, y).slice(0, 3),
            pixel(TILE.CHEST_BACK, x, y).slice(0, 3));
    }
    assert.ok(uniqueColors.size > 300, `os painéis e detalhes originais permanecem variados (${uniqueColors.size} cores)`);
});

test('tábuas e baú convergem para o tom de madeira da bancada de trabalho', () => {
    const planksPng = readFileSync(new URL(`../${OAK_PLANKS_ATLAS_ASSET.replace(/^\.\//, '')}`, import.meta.url));
    const planksSource = decodeRgbPng(planksPng);
    const planksMean = woodMean(planksSource, OAK_PLANKS_ATLAS_FACE_CELLS, OAK_PLANKS_COLOR_GRADE);
    const chestMean = woodMean(
        decodeRgbPng(readFileSync(new URL(`../${OAK_CHEST_ATLAS_ASSET.replace(/^\.\//, '')}`, import.meta.url))),
        OAK_CHEST_ATLAS_FACE_CELLS, OAK_CHEST_COLOR_GRADE,
    );
    const craftingMean = craftingTableWoodMean();
    for (let channel = 0; channel < 3; channel++) {
        assert.ok(Math.abs(planksMean[channel] - chestMean[channel]) < 1.5,
            `canal RGB ${channel}: tábuas ${planksMean[channel].toFixed(2)} vs baú ${chestMean[channel].toFixed(2)}`);
        assert.ok(Math.abs(planksMean[channel] - craftingMean[channel]) < 2.0,
            `canal RGB ${channel}: madeira ${planksMean[channel].toFixed(2)} vs bancada ${craftingMean[channel].toFixed(2)}`);
    }
});

test('mesher, ícone e baú aberto usam as células direcionais do atlas', () => {
    assert.equal(ID.CHEST, 10);
    assert.deepEqual(BLOCKS[ID.CHEST].tiles, {
        top: TILE.CHEST_TOP,
        side: TILE.CHEST_SIDE,
        front: TILE.CHEST_FRONT,
        bottom: TILE.CHEST_BOTTOM,
        iconRight: TILE.CHEST_FRONT,
        directional: {
            '+Z': TILE.CHEST_FRONT, '+X': TILE.CHEST_SIDE, '+Y': TILE.CHEST_TOP,
            '-Z': TILE.CHEST_BACK, '-X': TILE.CHEST_SIDE_X_NEG, '-Y': TILE.CHEST_BOTTOM,
        },
    });
    for (const cell of OAK_CHEST_ATLAS_FACE_CELLS) {
        const direction = directions[cell.face];
        const kind = cell.face === '+Y' ? 'top' : cell.face === '-Y' ? 'bottom' : 'side';
        assert.equal(tileForBlockFace(BLOCKS[ID.CHEST].tiles, kind, direction), cell.tile, cell.face);
    }

    const chunk = {
        cx: 0, cz: 0, maxY: 4, revision: 0,
        data: new Uint8Array(CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT),
    };
    chunk.data[2 + 2 * CHUNK_SIZE + 2 * CHUNK_SIZE * CHUNK_SIZE] = ID.CHEST;
    const closed = buildChunkMeshBuffers(extractChunkMeshSnapshot(chunk, () => null, { scratch: null }), {}, false);
    assert.equal(closed.vertexCount, 24, 'um baú fechado isolado tem seis faces');
    const expectedClosedTiles = new Set();
    for (let first = 0; first < closed.vertexCount; first += 4) {
        const normal = [closed.normals[first * 3], closed.normals[first * 3 + 1], closed.normals[first * 3 + 2]];
        const face = normal[1] > 0 ? '+Y' : normal[1] < 0 ? '-Y'
            : normal[0] > 0 ? '+X' : normal[0] < 0 ? '-X' : normal[2] > 0 ? '+Z' : '-Z';
        const cell = OAK_CHEST_ATLAS_FACE_CELLS.find(candidate => candidate.face === face);
        const tile = tileForBlockFace(BLOCKS[ID.CHEST].tiles,
            face === '+Y' ? 'top' : face === '-Y' ? 'bottom' : 'side', normal);
        assert.equal(tile, cell.tile, `${face} seleciona a célula correta`);
        expectedClosedTiles.add(tile);
        const uv = atlasUV(tile, 0.5);
        for (let vertex = first; vertex < first + 4; vertex++) {
            const u = closed.uvs[vertex * 2], v = closed.uvs[vertex * 2 + 1];
            assert.ok(u >= uv.u0 - 1e-6 && u <= uv.u0 + uv.uWidth + 1e-6, `U fora do tile ${tile}`);
            assert.ok(v >= uv.v0 - 1e-6 && v <= uv.v0 + uv.vHeight + 1e-6, `V fora do tile ${tile}`);
        }
    }
    assert.deepEqual([...expectedClosedTiles].sort((a, b) => a - b),
        OAK_CHEST_ATLAS_FACE_CELLS.map(cell => cell.tile).sort((a, b) => a - b));

    const opened = buildChunkMeshBuffers(extractChunkMeshSnapshot(chunk, () => null, {
        scratch: null, isChestOpen: (x, y, z) => x === 2 && y === 2 && z === 2,
    }), {}, false);
    let frontTileFound = false;
    for (let first = 0; first < opened.vertexCount; first += 4) {
        const normal = [opened.normals[first * 3], opened.normals[first * 3 + 1], opened.normals[first * 3 + 2]];
        if (normal[0] !== 0 || normal[1] !== 0 || normal[2] !== 1) continue;
        const uv = atlasUV(TILE.CHEST_FRONT_OPEN, 0.5);
        for (let vertex = first; vertex < first + 4; vertex++) {
            const u = opened.uvs[vertex * 2], v = opened.uvs[vertex * 2 + 1];
            assert.ok(u >= uv.u0 - 1e-6 && u <= uv.u0 + uv.uWidth + 1e-6);
            assert.ok(v >= uv.v0 - 1e-6 && v <= uv.v0 + uv.vHeight + 1e-6);
        }
        frontTileFound = true;
    }
    assert.ok(frontTileFound, 'o estado aberto troca apenas a textura da frente pela variação do atlas');

    const icon = createTextureTools({}).spritePixels('block', String(ID.CHEST));
    assert.ok(icon[4][16] && icon[22][6] && icon[22][TILE_PX - 7], 'ícone mostra topo e duas faces do baú');
    assert.notDeepEqual(icon[22][6], icon[22][TILE_PX - 7], 'frente e lateral usam células distintas');
    assert.ok(new Set(icon.flat().filter(Boolean).map(color => color.join(','))).size > 100);
    assert.equal(new URL(oakChestAtlasAssetUrl()).searchParams.get('v'),
        ASSET_VERSIONS['assets/oak-chest-atlas-v1.png']);
});
