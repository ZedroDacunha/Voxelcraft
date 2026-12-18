import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import {
    ATLAS_ROWS, BLOCKS, ID, TILE, TILE_PX, atlasUV,
} from '../world-catalog.js';
import { createTilePixelSource, createTextureTools } from '../world-textures.js';
import {
    COBBLE_ATLAS_ASSET, COBBLE_ATLAS_FACE_CELLS, COBBLE_ATLAS_SIZE, COBBLE_ATLAS_SOURCE_SIZE,
    cobbleAtlasAssetUrl, cobbleAtlasPixel, cobbleFacePixel,
} from '../world-cobble-textures.js';
import { cobbleTileForFace, variantTile } from '../src/world/world-geometry.js';
import { tileForBlockFace } from '../world-block-orientation.js';
import { extractChunkMeshSnapshot, buildChunkMeshBuffers } from '../src/world/world-mesher.js';
import { ASSET_VERSIONS } from '../asset-versions.js';
import { chipPaletteFor } from '../world-break-particles.js';
import { CHUNK_SIZE, WORLD_HEIGHT } from '../world-save-settings.js';

function decodeRgbPng(buffer) {
    assert.deepEqual([...buffer.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], 'assinatura PNG');
    let width = 0, height = 0, bitDepth = 0, colorType = 0;
    const compressed = [];
    for (let offset = 8; offset < buffer.length;) {
        const size = buffer.readUInt32BE(offset);
        const type = buffer.toString('ascii', offset + 4, offset + 8);
        const data = buffer.subarray(offset + 8, offset + 8 + size);
        if (type === 'IHDR') {
            width = data.readUInt32BE(0); height = data.readUInt32BE(4);
            bitDepth = data[8]; colorType = data[9];
        } else if (type === 'IDAT') compressed.push(data);
        offset += size + 12;
    }
    assert.equal(bitDepth, 8, '8 bits por canal');
    assert.equal(colorType, 2, 'PNG RGB sem retoque, perfil 8-bit');
    const stride = width * 3;
    const filtered = inflateSync(Buffer.concat(compressed));
    const rgb = Buffer.alloc(stride * height);
    const paeth = (a, b, c) => {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
    };
    for (let y = 0; y < height; y++) {
        const input = y * (stride + 1), filter = filtered[input];
        assert.ok(filter <= 4, `filtro PNG ${filter}`);
        for (let i = 0; i < stride; i++) {
            const raw = filtered[input + 1 + i];
            const left = i >= 3 ? rgb[y * stride + i - 3] : 0;
            const up = y ? rgb[(y - 1) * stride + i] : 0;
            const upperLeft = y && i >= 3 ? rgb[(y - 1) * stride + i - 3] : 0;
            const predictor = filter === 0 ? 0 : filter === 1 ? left : filter === 2 ? up
                : filter === 3 ? Math.floor((left + up) / 2) : paeth(left, up, upperLeft);
            rgb[y * stride + i] = (raw + predictor) & 255;
        }
    }
    return { width, height, rgb };
}

test('catálogo do Pedregulho roteia seis direções sem sair do atlas', () => {
    assert.equal(TILE_PX, 32);
    assert.equal(ATLAS_ROWS, 11);
    assert.deepEqual(BLOCKS[ID.COBBLE].tiles, {
        top: TILE.COBBLE_TOP,
        side: TILE.COBBLE,
        iconRight: TILE.COBBLE_SIDE_X_POS,
        bottom: TILE.COBBLE_BOTTOM,
        directional: {
            '+Z': TILE.COBBLE, '+X': TILE.COBBLE_SIDE_X_POS, '+Y': TILE.COBBLE_TOP,
            '-Z': TILE.COBBLE_SIDE_Z_NEG, '-X': TILE.COBBLE_SIDE_X_NEG, '-Y': TILE.COBBLE_BOTTOM,
        },
    });
    assert.equal(new Set(COBBLE_ATLAS_FACE_CELLS.map(cell => cell.tile)).size, 6);
    assert.ok(Math.max(...Object.values(TILE)) < ATLAS_ROWS * 16);
});

test('PNG original do Pedregulho é preservado e cada amostra 32×32 bate com a fonte', () => {
    assert.deepEqual(COBBLE_ATLAS_SIZE, { width: 96, height: 64, columns: 3, rows: 2, cell: TILE_PX });
    assert.deepEqual(COBBLE_ATLAS_SOURCE_SIZE, {
        width: 1248, height: 832, columns: 3, rows: 2, cell: 416, scale: 13, sampleOffset: 6,
    });
    const png = readFileSync(new URL(`../${COBBLE_ATLAS_ASSET.replace(/^\.\//, '')}`, import.meta.url));
    assert.equal(createHash('sha256').update(png).digest('hex'),
        '090c09c6e363b0d6b7fcdbef0c81d6d6f4da7e2ded55af2c59c44fc1998e729e',
        'arquivo anexado mantido byte a byte; só o tile derivado é reduzido');
    const source = decodeRgbPng(png);
    assert.equal(source.width, COBBLE_ATLAS_SOURCE_SIZE.width);
    assert.equal(source.height, COBBLE_ATLAS_SOURCE_SIZE.height);

    const pixel = createTilePixelSource();
    for (const cell of COBBLE_ATLAS_FACE_CELLS) {
        assert.ok(cell.x + TILE_PX <= COBBLE_ATLAS_SIZE.width);
        assert.ok(cell.y + TILE_PX <= COBBLE_ATLAS_SIZE.height);
        assert.ok(cell.sourceX + cell.sourceCell <= source.width);
        assert.ok(cell.sourceY + cell.sourceCell <= source.height);
        for (let y = 0; y < TILE_PX; y++) for (let x = 0; x < TILE_PX; x++) {
            const sx = cell.sourceX + x * COBBLE_ATLAS_SOURCE_SIZE.scale + COBBLE_ATLAS_SOURCE_SIZE.sampleOffset;
            const sy = cell.sourceY + y * COBBLE_ATLAS_SOURCE_SIZE.scale + COBBLE_ATLAS_SOURCE_SIZE.sampleOffset;
            const offset = (sy * source.width + sx) * 3;
            const expected = [...source.rgb.subarray(offset, offset + 3)];
            assert.deepEqual(cobbleFacePixel(cell.face, x, y), expected, `${cell.face} fonte em (${x},${y})`);
            assert.deepEqual(pixel(cell.tile, x, y).slice(0, 3), expected, `${cell.face} fallback em (${x},${y})`);
            assert.deepEqual(cobbleAtlasPixel(cell.x + x, cell.y + y), expected);
        }
        for (let i = 0; i < TILE_PX; i++) {
            assert.deepEqual(cobbleFacePixel(cell.face, -TILE_PX, i), cobbleFacePixel(cell.face, 0, i));
            assert.deepEqual(cobbleFacePixel(cell.face, i, TILE_PX), cobbleFacePixel(cell.face, i, 0));
        }
    }
});

test('as seis regiões quadradas da fonte são mapeadas sem distorcer o PNG original', () => {
    assert.deepEqual(COBBLE_ATLAS_FACE_CELLS.map(({ face, tile, column, row, x, y, sourceX, sourceY, sourceCell }) =>
        ({ face, tile, column, row, x, y, sourceX, sourceY, sourceCell })), [
        { face: '+Z', tile: TILE.COBBLE, column: 0, row: 0, x: 0, y: 0, sourceX: 0, sourceY: 0, sourceCell: 416 },
        { face: '+X', tile: TILE.COBBLE_SIDE_X_POS, column: 1, row: 0, x: 32, y: 0, sourceX: 416, sourceY: 0, sourceCell: 416 },
        { face: '+Y', tile: TILE.COBBLE_TOP, column: 2, row: 0, x: 64, y: 0, sourceX: 832, sourceY: 0, sourceCell: 416 },
        { face: '-Z', tile: TILE.COBBLE_SIDE_Z_NEG, column: 0, row: 1, x: 0, y: 32, sourceX: 0, sourceY: 416, sourceCell: 416 },
        { face: '-X', tile: TILE.COBBLE_SIDE_X_NEG, column: 1, row: 1, x: 32, y: 32, sourceX: 416, sourceY: 416, sourceCell: 416 },
        { face: '-Y', tile: TILE.COBBLE_BOTTOM, column: 2, row: 1, x: 64, y: 32, sourceX: 832, sourceY: 416, sourceCell: 416 },
    ]);
});

test('bloco, mesher e ícone 3D usam as seis faces e variações determinísticas', () => {
    const expected = [
        [[0, 1, 0], TILE.COBBLE_TOP], [[0, -1, 0], TILE.COBBLE_BOTTOM],
        [[0, 0, 1], TILE.COBBLE], [[1, 0, 0], TILE.COBBLE_SIDE_X_POS],
        [[0, 0, -1], TILE.COBBLE_SIDE_Z_NEG], [[-1, 0, 0], TILE.COBBLE_SIDE_X_NEG],
    ];
    for (const [direction, tile] of expected) {
        assert.equal(cobbleTileForFace(direction), tile);
        const faceKind = direction[1] > 0 ? 'top' : direction[1] < 0 ? 'bottom' : 'side';
        assert.equal(tileForBlockFace(BLOCKS[ID.COBBLE].tiles, faceKind, direction), tile,
            `roteamento compartilhado da face ${direction.join(',')}`);
    }
    assert.equal(cobbleTileForFace([1, 0.1, 0.2]), TILE.COBBLE_SIDE_X_POS, 'normal inclinada');

    const baseFaces = expected.map(([, tile]) => tile);
    const permutedFaces = baseFaces.map(tile => variantTile(tile, 2, 2, 2));
    assert.equal(new Set(permutedFaces).size, 6, 'um deslocamento comum mantém seis recortes distintos por bloco');
    const variants = new Set();
    for (let x = 0; x < 48; x++) variants.add(variantTile(TILE.COBBLE, x, 2, x * 3));
    assert.equal(variants.size, 6, 'as paredes usam os seis recortes em posições determinísticas');
    assert.equal(variantTile(TILE.COBBLE, -17, 7, 31), variantTile(TILE.COBBLE, -17, 7, 31));

    const chunk = {
        cx: 0, cz: 0, maxY: 4, revision: 0,
        data: new Uint8Array(CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT),
    };
    chunk.data[2 + 2 * CHUNK_SIZE + 2 * CHUNK_SIZE * CHUNK_SIZE] = ID.COBBLE;
    const mesh = buildChunkMeshBuffers(extractChunkMeshSnapshot(chunk, () => null, { scratch: null }), {}, false);
    assert.equal(mesh.vertexCount, 24, 'bloco isolado tem seis faces');
    const faces = new Set();
    for (let first = 0; first < mesh.vertexCount; first += 4) {
        const normal = [mesh.normals[first * 3], mesh.normals[first * 3 + 1], mesh.normals[first * 3 + 2]];
        const tile = variantTile(cobbleTileForFace(normal), 2, 2, 2);
        faces.add(tile);
        const uv = atlasUV(tile, 0.5);
        for (let vertex = first; vertex < first + 4; vertex++) {
            const u = mesh.uvs[vertex * 2], v = mesh.uvs[vertex * 2 + 1];
            assert.ok(u >= uv.u0 - 1e-6 && u <= uv.u0 + uv.uWidth + 1e-6, `U fora do tile ${tile}`);
            assert.ok(v >= uv.v0 - 1e-6 && v <= uv.v0 + uv.vHeight + 1e-6, `V fora do tile ${tile}`);
        }
    }
    assert.deepEqual([...faces].sort((a, b) => a - b), baseFaces.map(tile => variantTile(tile, 2, 2, 2)).sort((a, b) => a - b));

    const icon = createTextureTools({}).spritePixels('block', String(ID.COBBLE));
    assert.equal(icon.length, TILE_PX);
    assert.ok(icon[4][16] && icon[22][6] && icon[22][TILE_PX - 7], 'ícone mostra topo e as duas laterais');
    assert.notDeepEqual(icon[22][6], icon[22][TILE_PX - 7], 'laterais do ícone usam recortes distintos');
    assert.ok(new Set(icon.flat().filter(Boolean).map(color => color.join(','))).size > 12);
});

test('paleta das lascas acompanha o recorte COBBLE da direção atingida', () => {
    const pixel = createTilePixelSource();
    const directions = [
        [[1, 0, 0], 'side'], [[-1, 0, 0], 'side'], [[0, 0, 1], 'side'], [[0, 0, -1], 'side'],
        [[0, 1, 0], 'top'], [[0, -1, 0], 'bottom'],
    ];
    for (const [direction, kind] of directions) {
        const tile = cobbleTileForFace(direction);
        const palette = chipPaletteFor(ID.COBBLE, kind, direction);
        assert.ok(palette.length > 0, `paleta do tile ${tile}`);
        const rgb = pixel(tile, 16, 16).slice(0, 3);
        assert.ok(palette.some(color => color.every((value, i) => Math.abs(value - rgb[i]) < 40)),
            `lascas não combinam com tile ${tile}`);
    }
});

test('URL do PNG COBBLE leva a versão calculada do conteúdo', () => {
    const url = new URL(cobbleAtlasAssetUrl());
    assert.ok(url.pathname.endsWith('/assets/cobble-atlas-v1.png'));
    assert.equal(url.searchParams.get('v'), ASSET_VERSIONS['assets/cobble-atlas-v1.png']);
    assert.ok(url.searchParams.get('v'), 'rode npm run stamp para gerar a versão da imagem');
});
