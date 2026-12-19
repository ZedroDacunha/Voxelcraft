import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import {
    ATLAS_UV_PAD_PX, BLOCKS, ID, TILE, TILE_PX, atlasUV,
} from '../world-catalog.js';
import { createTilePixelSource, createTextureTools } from '../world-textures.js';
import {
    CACTUS_ATLAS_ASSET, CACTUS_ATLAS_FACE_CELLS, CACTUS_ATLAS_SIZE, CACTUS_ATLAS_SOURCE_SIZE,
    CACTUS_TILE_TO_FACE, cactusAtlasAssetUrl, cactusAtlasPixel, cactusBottomPixel,
    cactusFacePixel, cactusPixel, cactusTopPixel,
} from '../world-cactus-textures.js';
import { tileForBlockFace } from '../world-block-orientation.js';
import { buildCaveBoxesGeometry } from '../src/world/world-cave-features-render.js';
import { createDesertFeatureGeometry } from '../src/world/world-desert-render.js';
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
    assert.equal(colorType, 2, 'PNG RGB sem retoque da fonte, perfil 8-bit');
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

class FakeAttribute {
    constructor(values, itemSize) {
        this.array = Float32Array.from(values);
        this.itemSize = itemSize;
        this.count = this.array.length / itemSize;
    }
}
class FakeGeometry {
    attributes = {};
    userData = {};
    setAttribute(name, value) { this.attributes[name] = value; }
    getAttribute(name) { return this.attributes[name]; }
    setIndex(values) { this.index = { array: Uint32Array.from(values), count: values.length }; }
    getIndex() { return this.index; }
    computeBoundingBox() {}
    computeBoundingSphere() {}
}
const THREE = Object.freeze({ BufferGeometry: FakeGeometry, Float32BufferAttribute: FakeAttribute });

function assertDirectionalUvs(geometry, expectedTiles) {
    const normals = geometry.attributes.normal.array;
    const uvs = geometry.attributes.uv.array;
    const seen = new Set();
    const bodyVertexCount = geometry.userData?.cactusSpineStats?.firstVertex ?? normals.length / 3;
    for (let first = 0; first < bodyVertexCount; first += 4) {
        const direction = [normals[first * 3], normals[first * 3 + 1], normals[first * 3 + 2]];
        const kind = direction[1] > 0 ? 'top' : direction[1] < 0 ? 'bottom' : 'side';
        const tile = tileForBlockFace(BLOCKS[ID.CACTUS].tiles, kind, direction);
        seen.add(tile);
        const rect = atlasUV(tile, ATLAS_UV_PAD_PX);
        for (let vertex = first; vertex < first + 4; vertex++) {
            const u = uvs[vertex * 2], v = uvs[vertex * 2 + 1];
            assert.ok(u >= rect.u0 - 1e-6 && u <= rect.u0 + rect.uWidth + 1e-6, `U fora do tile ${tile}`);
            assert.ok(v >= rect.v0 - 1e-6 && v <= rect.v0 + rect.vHeight + 1e-6, `V fora do tile ${tile}`);
        }
    }
    assert.deepEqual([...seen].sort((a, b) => a - b), [...expectedTiles].sort((a, b) => a - b));
}

test('catálogo e modelo roteiam as seis faces do atlas CACTUS', () => {
    assert.deepEqual(BLOCKS[ID.CACTUS].tiles, {
        top: TILE.CACTUS_TOP,
        side: TILE.CACTUS,
        iconRight: TILE.CACTUS_SIDE_X_POS,
        bottom: TILE.CACTUS_BOTTOM,
        directional: {
            '+Z': TILE.CACTUS, '+X': TILE.CACTUS_SIDE_X_POS, '+Y': TILE.CACTUS_TOP,
            '-Z': TILE.CACTUS_SIDE_Z_NEG, '-X': TILE.CACTUS_SIDE_X_NEG, '-Y': TILE.CACTUS_BOTTOM,
        },
    });
    assert.deepEqual(CACTUS_TILE_TO_FACE, Object.fromEntries(
        CACTUS_ATLAS_FACE_CELLS.map(cell => [cell.tile, cell.face]),
    ));
    assert.equal(new Set(CACTUS_ATLAS_FACE_CELLS.map(cell => cell.tile)).size, 6);

    const faceTiles = CACTUS_ATLAS_FACE_CELLS.map(cell => cell.tile);
    const cube = buildCaveBoxesGeometry(THREE, [{ min: [0, 1, 0], max: [1, 2, 1], tiles: BLOCKS[ID.CACTUS].tiles }]);
    assertDirectionalUvs(cube, faceTiles);

    // O tronco do modelo instanciado mostra quatro laterais e o topo; a base
    // encosta na areia, então o modelo omite corretamente essa face escondida.
    const cactus = createDesertFeatureGeometry({ THREE, feature: 'cactus', height: 1 });
    assertDirectionalUvs(cactus, faceTiles.filter(tile => tile !== TILE.CACTUS_BOTTOM));

    const icon = createTextureTools({}).spritePixels('block', String(ID.CACTUS));
    assert.ok(icon[4][16] && icon[22][6] && icon[22][TILE_PX - 7], 'ícone exibe topo e laterais');
    assert.notDeepEqual(icon[22][6], icon[22][TILE_PX - 7], 'as duas laterais do ícone usam faces distintas');
});

test('PNG fonte preservado e fallback de seis faces confere pixel a pixel com a imagem', () => {
    assert.deepEqual(CACTUS_ATLAS_SIZE, { width: 96, height: 64, columns: 3, rows: 2, cell: TILE_PX });
    assert.deepEqual(CACTUS_ATLAS_SOURCE_SIZE, {
        width: 1248, height: 832, columns: 3, rows: 2, cell: 416, scale: 13, sampleOffset: 6,
    });
    const png = readFileSync(new URL(`../${CACTUS_ATLAS_ASSET.replace(/^\.\//, '')}`, import.meta.url));
    assert.equal(createHash('sha256').update(png).digest('hex'),
        '80919c18c4f66168c99bc2a8ca8d72e5d66bfdec8c5dcd9030da8387814f2f88',
        'o atlas enviado permanece byte a byte, sem retoques nem recompactação');
    const source = decodeRgbPng(png);
    assert.equal(source.width, CACTUS_ATLAS_SOURCE_SIZE.width);
    assert.equal(source.height, CACTUS_ATLAS_SOURCE_SIZE.height);

    const pixel = createTilePixelSource();
    for (const cell of CACTUS_ATLAS_FACE_CELLS) {
        assert.ok(cell.x + TILE_PX <= CACTUS_ATLAS_SIZE.width);
        assert.ok(cell.y + TILE_PX <= CACTUS_ATLAS_SIZE.height);
        assert.ok(cell.sourceX + cell.sourceCell <= source.width);
        assert.ok(cell.sourceY + cell.sourceCell <= source.height);
        for (let y = 0; y < TILE_PX; y++) for (let x = 0; x < TILE_PX; x++) {
            const sx = cell.sourceX + x * CACTUS_ATLAS_SOURCE_SIZE.scale + CACTUS_ATLAS_SOURCE_SIZE.sampleOffset;
            const sy = cell.sourceY + y * CACTUS_ATLAS_SOURCE_SIZE.scale + CACTUS_ATLAS_SOURCE_SIZE.sampleOffset;
            const offset = (sy * source.width + sx) * 3;
            const expected = [...source.rgb.subarray(offset, offset + 3)];
            assert.deepEqual(cactusFacePixel(cell.face, x, y), expected, `${cell.face} da fonte (${x},${y})`);
            assert.deepEqual(pixel(cell.tile, x, y).slice(0, 3), expected, `${cell.face} no fallback (${x},${y})`);
            assert.deepEqual(cactusAtlasPixel(cell.x + x, cell.y + y), expected);
        }
        for (let i = 0; i < TILE_PX; i++) {
            assert.deepEqual(cactusFacePixel(cell.face, -TILE_PX, i), cactusFacePixel(cell.face, 0, i));
            assert.deepEqual(cactusFacePixel(cell.face, i, TILE_PX), cactusFacePixel(cell.face, i, 0));
        }
    }
    assert.deepEqual(cactusPixel(7, 12), cactusFacePixel('+Z', 7, 12));
    assert.deepEqual(cactusTopPixel(7, 12), cactusFacePixel('+Y', 7, 12));
    assert.deepEqual(cactusBottomPixel(7, 12), cactusFacePixel('-Y', 7, 12));
});

test('lasquinhas acompanham a célula da face do cacto atingida', () => {
    const pixel = createTilePixelSource();
    const directions = Object.freeze({
        '+Z': [0, 0, 1], '+X': [1, 0, 0], '+Y': [0, 1, 0],
        '-Z': [0, 0, -1], '-X': [-1, 0, 0], '-Y': [0, -1, 0],
    });
    for (const cell of CACTUS_ATLAS_FACE_CELLS) {
        const vector = directions[cell.face];
        const kind = vector[1] > 0 ? 'top' : vector[1] < 0 ? 'bottom' : 'side';
        assert.equal(tileForBlockFace(BLOCKS[ID.CACTUS].tiles, kind, vector), cell.tile, cell.face);
        const palette = chipPaletteFor(ID.CACTUS, kind, vector);
        const expectedPalette = [];
        for (const [qx, qy] of [[0, 0], [16, 0], [0, 16], [16, 16]]) {
            let r = 0, g = 0, b = 0, n = 0;
            for (let y = qy; y < qy + 16; y += 4) for (let x = qx; x < qx + 16; x += 4) {
                const color = pixel(cell.tile, x, y);
                r += color[0]; g += color[1]; b += color[2]; n++;
            }
            const average = [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
            if (!expectedPalette.some(color => color.every((value, i) => value === average[i]))) {
                expectedPalette.push(average);
            }
        }
        assert.deepEqual(palette, expectedPalette, `lascas da face ${cell.face} usam o tile ${cell.tile}`);
    }
});

test('a URL do atlas CACTUS leva a versão gerada pelo hash do asset', () => {
    const url = new URL(cactusAtlasAssetUrl());
    assert.ok(url.pathname.endsWith('/assets/cactus-atlas-v1.png'));
    assert.equal(url.searchParams.get('v'), ASSET_VERSIONS['assets/cactus-atlas-v1.png']);
    assert.ok(url.searchParams.get('v'), 'rode npm run stamp para gerar a versão da imagem');
});
