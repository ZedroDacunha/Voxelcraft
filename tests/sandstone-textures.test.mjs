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
    SANDSTONE_ATLAS_ASSET, SANDSTONE_ATLAS_FACE_CELLS, SANDSTONE_ATLAS_SIZE,
    SANDSTONE_ATLAS_SOURCE_SIZE, SANDSTONE_TILE_TO_FACE, sandstoneAtlasAssetUrl,
    sandstoneAtlasPixel, sandstoneFacePixel, sandstonePixel,
} from '../world-sandstone-textures.js';
import { tileForBlockFace } from '../world-block-orientation.js';
import { extractChunkMeshSnapshot, buildChunkMeshBuffers } from '../src/world/world-mesher.js';
import { CHUNK_SIZE, WORLD_HEIGHT } from '../world-save-settings.js';
import { ASSET_VERSIONS } from '../asset-versions.js';
import { chipPaletteFor } from '../world-break-particles.js';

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
    assert.equal(colorType, 2, 'PNG RGB sem recompactação da fonte, perfil 8-bit');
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

test('o arenito roteia as seis faces do atlas original sem renumerar o bloco', () => {
    assert.equal(ID.SANDSTONE, 155);
    assert.equal(ATLAS_ROWS, 12);
    assert.deepEqual(BLOCKS[ID.SANDSTONE].tiles, {
        top: TILE.SANDSTONE_TOP,
        side: TILE.SANDSTONE,
        iconRight: TILE.SANDSTONE_SIDE_X_POS,
        bottom: TILE.SANDSTONE_BOTTOM,
        directional: {
            '+Z': TILE.SANDSTONE, '+X': TILE.SANDSTONE_SIDE_X_POS, '+Y': TILE.SANDSTONE_TOP,
            '-Z': TILE.SANDSTONE_SIDE_Z_NEG, '-X': TILE.SANDSTONE_SIDE_X_NEG, '-Y': TILE.SANDSTONE_BOTTOM,
        },
    });
    assert.deepEqual(SANDSTONE_TILE_TO_FACE, Object.fromEntries(
        SANDSTONE_ATLAS_FACE_CELLS.map(cell => [cell.tile, cell.face]),
    ));
    assert.equal(new Set(SANDSTONE_ATLAS_FACE_CELLS.map(cell => cell.tile)).size, 6);

    for (const [direction, tile] of [
        [[0, 0, 1], TILE.SANDSTONE], [[1, 0, 0], TILE.SANDSTONE_SIDE_X_POS],
        [[0, 1, 0], TILE.SANDSTONE_TOP], [[0, 0, -1], TILE.SANDSTONE_SIDE_Z_NEG],
        [[-1, 0, 0], TILE.SANDSTONE_SIDE_X_NEG], [[0, -1, 0], TILE.SANDSTONE_BOTTOM],
    ]) {
        const kind = direction[1] > 0 ? 'top' : direction[1] < 0 ? 'bottom' : 'side';
        assert.equal(tileForBlockFace(BLOCKS[ID.SANDSTONE].tiles, kind, direction), tile,
            `direção ${direction.join(',')}`);
    }
});

test('o PNG original fica intacto e cada fallback 32×32 corresponde ao texel central da fonte', () => {
    assert.deepEqual(SANDSTONE_ATLAS_SIZE, { width: 96, height: 64, columns: 3, rows: 2, cell: TILE_PX });
    assert.deepEqual(SANDSTONE_ATLAS_SOURCE_SIZE, {
        width: 1248, height: 832, columns: 3, rows: 2, cell: 416, scale: 13, sampleOffset: 6,
    });
    const png = readFileSync(new URL(`../${SANDSTONE_ATLAS_ASSET.replace(/^\.\//, '')}`, import.meta.url));
    assert.equal(createHash('sha256').update(png).digest('hex'),
        '2d46afdf09f638dd9996fc6dbaabe3938c07e81716cb0bf8f476ecdce380a930',
        'o PNG anexado permanece byte a byte, sem retoque nem recompactação');
    const source = decodeRgbPng(png);
    assert.equal(source.width, SANDSTONE_ATLAS_SOURCE_SIZE.width);
    assert.equal(source.height, SANDSTONE_ATLAS_SOURCE_SIZE.height);

    const pixel = createTilePixelSource();
    for (const cell of SANDSTONE_ATLAS_FACE_CELLS) {
        assert.ok(cell.x + TILE_PX <= SANDSTONE_ATLAS_SIZE.width);
        assert.ok(cell.y + TILE_PX <= SANDSTONE_ATLAS_SIZE.height);
        assert.ok(cell.sourceX + cell.sourceCell <= source.width);
        assert.ok(cell.sourceY + cell.sourceCell <= source.height);
        for (let y = 0; y < TILE_PX; y++) for (let x = 0; x < TILE_PX; x++) {
            const sx = cell.sourceX + x * SANDSTONE_ATLAS_SOURCE_SIZE.scale + SANDSTONE_ATLAS_SOURCE_SIZE.sampleOffset;
            const sy = cell.sourceY + y * SANDSTONE_ATLAS_SOURCE_SIZE.scale + SANDSTONE_ATLAS_SOURCE_SIZE.sampleOffset;
            const offset = (sy * source.width + sx) * 3;
            const expected = [...source.rgb.subarray(offset, offset + 3)];
            assert.deepEqual(sandstoneFacePixel(cell.face, x, y), expected, `${cell.face} da fonte (${x},${y})`);
            assert.deepEqual(pixel(cell.tile, x, y).slice(0, 3), expected, `${cell.face} no fallback (${x},${y})`);
            assert.deepEqual(sandstoneAtlasPixel(cell.x + x, cell.y + y), expected);
        }
        for (let i = 0; i < TILE_PX; i++) {
            assert.deepEqual(sandstoneFacePixel(cell.face, -TILE_PX, i), sandstoneFacePixel(cell.face, 0, i));
            assert.deepEqual(sandstoneFacePixel(cell.face, i, TILE_PX), sandstoneFacePixel(cell.face, i, 0));
        }
    }
    assert.deepEqual(sandstonePixel(11, 7), sandstoneFacePixel('+Z', 11, 7));
    assert.deepEqual(sandstonePixel(11, 7, true), sandstoneFacePixel('+Y', 11, 7));
});

test('malha, ícone e lascas do arenito usam o recorte da direção correta', () => {
    const chunk = {
        cx: 0, cz: 0, maxY: 4, revision: 0,
        data: new Uint8Array(CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT),
    };
    chunk.data[2 + 2 * CHUNK_SIZE + 2 * CHUNK_SIZE * CHUNK_SIZE] = ID.SANDSTONE;
    const mesh = buildChunkMeshBuffers(extractChunkMeshSnapshot(chunk, () => null, { scratch: null }), {}, false);
    assert.equal(mesh.vertexCount, 24, 'um arenito isolado tem seis faces');
    const tiles = new Set();
    const faces = new Set();
    for (let first = 0; first < mesh.vertexCount; first += 4) {
        const normal = [mesh.normals[first * 3], mesh.normals[first * 3 + 1], mesh.normals[first * 3 + 2]];
        const kind = normal[1] > 0 ? 'top' : normal[1] < 0 ? 'bottom' : 'side';
        const tile = tileForBlockFace(BLOCKS[ID.SANDSTONE].tiles, kind, normal);
        tiles.add(tile);
        const palette = chipPaletteFor(ID.SANDSTONE, kind, normal);
        const rgb = createTilePixelSource()(tile, 16, 16).slice(0, 3);
        assert.ok(palette.some(color => color.every((value, i) => Math.abs(value - rgb[i]) < 40)),
            `lascas acompanham o tile ${tile}`);
        const uv = atlasUV(tile, 0.5);
        for (let vertex = first; vertex < first + 4; vertex++) {
            const u = mesh.uvs[vertex * 2], v = mesh.uvs[vertex * 2 + 1];
            assert.ok(u >= uv.u0 - 1e-6 && u <= uv.u0 + uv.uWidth + 1e-6, `U fora do tile ${tile}`);
            assert.ok(v >= uv.v0 - 1e-6 && v <= uv.v0 + uv.vHeight + 1e-6, `V fora do tile ${tile}`);
        }
    }
    assert.deepEqual([...tiles].sort((a, b) => a - b),
        SANDSTONE_ATLAS_FACE_CELLS.map(cell => cell.tile).sort((a, b) => a - b));

    const icon = createTextureTools({}).spritePixels('block', String(ID.SANDSTONE));
    assert.ok(icon[4][16] && icon[22][6] && icon[22][TILE_PX - 7], 'ícone mostra topo e laterais');
    assert.notDeepEqual(icon[22][6], icon[22][TILE_PX - 7], 'as laterais do ícone usam células distintas');
});

test('a URL da folha SANDSTONE usa a versão calculada do asset', () => {
    const url = new URL(sandstoneAtlasAssetUrl());
    assert.ok(url.pathname.endsWith('/assets/sandstone-atlas-v1.png'));
    assert.equal(url.searchParams.get('v'), ASSET_VERSIONS['assets/sandstone-atlas-v1.png']);
    assert.ok(url.searchParams.get('v'), 'rode npm run stamp para gerar a versão da imagem');
});
