import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import {
    ATLAS_ROWS, BLOCKS, ID, TILE, TILE_PX, atlasUV,
} from '../world-catalog.js';
import { createTilePixelSource, stonePixel } from '../world-textures.js';
import { createTextureTools } from '../world-textures.js';
import {
    STONE_ATLAS_ASSET, STONE_ATLAS_FACE_CELLS, STONE_ATLAS_SIZE, STONE_ATLAS_SOURCE_SIZE,
    STONE_PALETTE, stoneAtlasAssetUrl, stoneAtlasPixel, stoneBottomPixel, stoneFacePixel,
    stoneSideNegativeZPixel, stoneSideXPixel, stoneTopPixel,
} from '../world-stone-textures.js';
import { stoneTileForFace } from '../src/world/world-geometry.js';
import { extractChunkMeshSnapshot, buildChunkMeshBuffers } from '../src/world/world-mesher.js';
import { ASSET_VERSIONS } from '../asset-versions.js';
import { chipPaletteFor } from '../world-break-particles.js';
import { CHUNK_SIZE, WORLD_HEIGHT } from '../world-save-settings.js';

function decodeOpaquePng(buffer) {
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
    assert.ok(colorType === 2 || colorType === 6, `PNG RGB/RGBA opaco (color type ${colorType})`);
    const channels = colorType === 6 ? 4 : 3;
    const stride = width * channels;
    const filtered = inflateSync(Buffer.concat(compressed));
    const rows = Buffer.alloc(stride * height);
    const paeth = (a, b, c) => {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
    };
    for (let y = 0; y < height; y++) {
        const input = y * (stride + 1), filter = filtered[input];
        assert.ok(filter <= 4, `filtro PNG ${filter}`);
        for (let i = 0; i < stride; i++) {
            const raw = filtered[input + 1 + i];
            const left = i >= channels ? rows[y * stride + i - channels] : 0;
            const up = y ? rows[(y - 1) * stride + i] : 0;
            const upperLeft = y && i >= channels ? rows[(y - 1) * stride + i - channels] : 0;
            const predictor = filter === 0 ? 0 : filter === 1 ? left : filter === 2 ? up
                : filter === 3 ? Math.floor((left + up) / 2) : paeth(left, up, upperLeft);
            rows[y * stride + i] = (raw + predictor) & 255;
        }
    }
    const rgba = Buffer.alloc(width * height * 4);
    for (let i = 0; i < width * height; i++) {
        rgba[i * 4] = rows[i * channels];
        rgba[i * 4 + 1] = rows[i * channels + 1];
        rgba[i * 4 + 2] = rows[i * channels + 2];
        rgba[i * 4 + 3] = channels === 4 ? rows[i * channels + 3] : 255;
    }
    return { width, height, rgba };
}

test('atlas mantém 10 linhas e conecta topo, laterais e base da pedra', () => {
    assert.equal(TILE_PX, 32);
    assert.equal(ATLAS_ROWS, 10);
    assert.deepEqual(BLOCKS[ID.STONE].tiles, {
        top: TILE.STONE_TOP,
        side: TILE.STONE,
        iconRight: TILE.STONE_SIDE_X_POS,
        bottom: TILE.STONE_BOTTOM,
    });

    const pixel = createTilePixelSource();
    const allowed = new Set(Object.values(STONE_PALETTE).map(c => c.join(',')));
    for (const [tile, fn] of [
        [TILE.STONE, (x, y) => stonePixel(x, y, 0)],
        [TILE.STONE_ALT, (x, y) => stonePixel(x, y, 1)],
        [TILE.STONE_TOP, stoneTopPixel],
        [TILE.STONE_BOTTOM, stoneBottomPixel],
        [TILE.STONE_SIDE_X_POS, stoneSideXPixel],
        [TILE.STONE_SIDE_Z_NEG, stoneSideNegativeZPixel],
    ]) {
        for (let y = 0; y < TILE_PX; y++) for (let x = 0; x < TILE_PX; x++) {
            const actual = pixel(tile, x, y);
            assert.deepEqual(actual, fn(x, y));
            assert.ok(allowed.has(actual.slice(0, 3).join(',')), `cor fora da paleta em (${x},${y})`);
        }
    }
});

test('pedra mantém repetição 32×32, variação estratificada e compatibilidade com minérios', () => {
    const rValues = [];
    let sideDiff = 0, topVsSide = 0, topVsBot = 0;
    for (let y = 0; y < TILE_PX; y++) for (let x = 0; x < TILE_PX; x++) {
        const s0 = stonePixel(x, y, 0);
        const s1 = stonePixel(x, y, 1);
        const top = stoneTopPixel(x, y);
        const bot = stoneBottomPixel(x, y);
        assert.deepEqual(stonePixel(x + 32, y, 0), s0);
        assert.deepEqual(stonePixel(x, y + 32, 0), s0);
        assert.deepEqual(stoneTopPixel(x - 32, y + 32), top);
        assert.deepEqual(stoneBottomPixel(x + 32, y - 32), bot);
        rValues.push(s0[0]);
        if (s0.some((v, i) => v !== s1[i])) sideDiff++;
        if (s0.some((v, i) => v !== top[i])) topVsSide++;
        if (top.some((v, i) => v !== bot[i])) topVsBot++;
    }
    const mean = rValues.reduce((a, b) => a + b, 0) / rValues.length;
    const std = Math.sqrt(rValues.reduce((a, b) => a + (b - mean) ** 2, 0) / rValues.length);
    assert.ok(mean >= 125 && mean <= 150, `média fora da faixa da pedra anexada: ${mean.toFixed(1)}`);
    assert.ok(std > 4, `desvio baixo demais: ${std.toFixed(1)}`);
    assert.ok(stonePixel(0, 0, 0)[0] > 100);
    assert.ok(sideDiff > 100 && topVsSide > 100 && topVsBot > 100);
});

test('folha STONE preserva o PNG recebido e amostra o atlas 3×2 em 32×32', () => {
    assert.deepEqual(STONE_ATLAS_SIZE, { width: 96, height: 64, columns: 3, rows: 2, cell: TILE_PX });
    assert.deepEqual(STONE_ATLAS_SOURCE_SIZE, {
        width: 1248, height: 832, columns: 3, rows: 2, cell: 416, scale: 13, sampleOffset: 6,
    });
    const png = readFileSync(new URL(`../${STONE_ATLAS_ASSET.replace(/^\.\//, '')}`, import.meta.url));
    assert.equal(createHash('sha256').update(png).digest('hex'),
        '37fc2c57c6aa667b885c1dec68b235b57fd59a9129dbf7abb5b0a5a2d0db4cbd',
        'PNG fonte copiado byte a byte, sem recompactação ou retoque');
    const decoded = decodeOpaquePng(png);
    assert.equal(decoded.width, STONE_ATLAS_SOURCE_SIZE.width);
    assert.equal(decoded.height, STONE_ATLAS_SOURCE_SIZE.height);
    const palette = new Set(Object.values(STONE_PALETTE).map(color => color.join(',')));
    const sampleOffset = STONE_ATLAS_SOURCE_SIZE.sampleOffset;
    const scale = STONE_ATLAS_SOURCE_SIZE.scale;
    let min = 255, max = 0;
    for (let y = 0; y < STONE_ATLAS_SIZE.height; y++) for (let x = 0; x < STONE_ATLAS_SIZE.width; x++) {
        const sourceX = x * scale + sampleOffset;
        const sourceY = y * scale + sampleOffset;
        const at = (sourceY * decoded.width + sourceX) * 4;
        const color = [...decoded.rgba.subarray(at, at + 3)];
        assert.equal(decoded.rgba[at + 3], 255, `alpha em (${sourceX},${sourceY})`);
        assert.notDeepEqual(color, [0, 0, 0], `preto puro em (${sourceX},${sourceY})`);
        assert.notDeepEqual(color, [255, 255, 255], `branco puro em (${sourceX},${sourceY})`);
        assert.ok(palette.has(color.join(',')), `cor fora da paleta em (${x},${y})`);
        assert.deepEqual(color, stoneAtlasPixel(x, y), `fallback difere da fonte em (${x},${y})`);
        for (const channel of color) { min = Math.min(min, channel); max = Math.max(max, channel); }
    }
    assert.ok(min >= 70 && max <= 190, `faixa da textura recebida (${min}–${max})`);
});

test('a paleta mantém tons minerais neutros-frios, sem ultrapassar 24 níveis de cromaticidade', () => {
    for (const [code, color] of Object.entries(STONE_PALETTE)) {
        const chroma = Math.max(...color) - Math.min(...color);
        assert.ok(chroma <= 24, `tom ${code} muito saturado: ${color.join('/')} (cromia ${chroma})`);
    }
});

test('as seis células do PNG apontam para recortes de 416×416 e tiles lógicos próprios', () => {
    assert.deepEqual(STONE_ATLAS_FACE_CELLS.map(({ face, tile, column, row, x, y, sourceX, sourceY, sourceCell }) =>
        ({ face, tile, column, row, x, y, sourceX, sourceY, sourceCell })), [
        { face: '+Z', tile: TILE.STONE, column: 0, row: 0, x: 0, y: 0, sourceX: 0, sourceY: 0, sourceCell: 416 },
        { face: '+X', tile: TILE.STONE_SIDE_X_POS, column: 1, row: 0, x: 32, y: 0, sourceX: 416, sourceY: 0, sourceCell: 416 },
        { face: '+Y', tile: TILE.STONE_TOP, column: 2, row: 0, x: 64, y: 0, sourceX: 832, sourceY: 0, sourceCell: 416 },
        { face: '-Z', tile: TILE.STONE_SIDE_Z_NEG, column: 0, row: 1, x: 0, y: 32, sourceX: 0, sourceY: 416, sourceCell: 416 },
        { face: '-X', tile: TILE.STONE_ALT, column: 1, row: 1, x: 32, y: 32, sourceX: 416, sourceY: 416, sourceCell: 416 },
        { face: '-Y', tile: TILE.STONE_BOTTOM, column: 2, row: 1, x: 64, y: 32, sourceX: 832, sourceY: 416, sourceCell: 416 },
    ]);
    assert.equal(new Set(STONE_ATLAS_FACE_CELLS.map(cell => cell.tile)).size, 6);
    const pixel = createTilePixelSource();
    for (const cell of STONE_ATLAS_FACE_CELLS) {
        assert.equal(cell.x + TILE_PX <= STONE_ATLAS_SIZE.width, true);
        assert.equal(cell.y + TILE_PX <= STONE_ATLAS_SIZE.height, true);
        assert.equal(cell.sourceX + cell.sourceCell <= STONE_ATLAS_SOURCE_SIZE.width, true);
        assert.equal(cell.sourceY + cell.sourceCell <= STONE_ATLAS_SOURCE_SIZE.height, true);
        for (let y = 0; y < TILE_PX; y++) for (let x = 0; x < TILE_PX; x++) {
            assert.deepEqual(pixel(cell.tile, x, y).slice(0, 3), stoneAtlasPixel(cell.x + x, cell.y + y));
        }
        for (let i = 0; i < TILE_PX; i++) {
            assert.deepEqual(stoneFacePixel(cell.face, -TILE_PX, i), stoneFacePixel(cell.face, 0, i));
            assert.deepEqual(stoneFacePixel(cell.face, i, TILE_PX), stoneFacePixel(cell.face, i, 0));
        }
        assert.deepEqual(stoneFacePixel(cell.face, -TILE_PX, TILE_PX * 2 + 3), stoneFacePixel(cell.face, 0, 3));
    }
});

test('direções, UVs do mesher, ícone 3D e lascas usam os tiles certos da folha', () => {
    const expected = [
        [[0, 1, 0], TILE.STONE_TOP], [[0, -1, 0], TILE.STONE_BOTTOM],
        [[0, 0, 1], TILE.STONE], [[1, 0, 0], TILE.STONE_SIDE_X_POS],
        [[0, 0, -1], TILE.STONE_SIDE_Z_NEG], [[-1, 0, 0], TILE.STONE_ALT],
    ];
    for (const [direction, tile] of expected) assert.equal(stoneTileForFace(direction), tile);
    assert.equal(stoneTileForFace([1, 0.1, 0.2]), TILE.STONE_SIDE_X_POS, 'normal ligeiramente inclinada');

    const chunk = {
        cx: 0, cz: 0, maxY: 4, revision: 0,
        data: new Uint8Array(CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT),
    };
    chunk.data[2 + 2 * CHUNK_SIZE + 2 * CHUNK_SIZE * CHUNK_SIZE] = ID.STONE;
    const mesh = buildChunkMeshBuffers(extractChunkMeshSnapshot(chunk, () => null, { scratch: null }), {}, false);
    assert.equal(mesh.vertexCount, 24, 'bloco isolado tem seis faces');
    const faces = new Set();
    for (let first = 0; first < mesh.vertexCount; first += 4) {
        const normal = [mesh.normals[first * 3], mesh.normals[first * 3 + 1], mesh.normals[first * 3 + 2]];
        const tile = stoneTileForFace(normal);
        faces.add(tile);
        const uv = atlasUV(tile, 0.5);
        for (let vertex = first; vertex < first + 4; vertex++) {
            const u = mesh.uvs[vertex * 2], v = mesh.uvs[vertex * 2 + 1];
            assert.ok(u >= uv.u0 - 1e-6 && u <= uv.u0 + uv.uWidth + 1e-6, `U fora do tile ${tile}`);
            assert.ok(v >= uv.v0 - 1e-6 && v <= uv.v0 + uv.vHeight + 1e-6, `V fora do tile ${tile}`);
        }
    }
    assert.deepEqual([...faces].sort((a, b) => a - b), expected.map(([, tile]) => tile).sort((a, b) => a - b));

    const pixels = createTextureTools({}).spritePixels('block', String(ID.STONE));
    assert.equal(pixels.length, TILE_PX);
    const iconTop = pixels[4][16], iconLeft = pixels[22][6], iconRight = pixels[22][TILE_PX - 7];
    assert.ok(iconTop && iconLeft && iconRight, 'ícone 3D tem topo e duas laterais');
    assert.notDeepEqual(iconLeft, iconRight, 'a vista de quina mostra duas faces diferentes');
    assert.ok(new Set(pixels.flat().filter(Boolean).map(color => color.join(','))).size > 12);

    const directions = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0], [0, -1, 0]];
    for (const direction of directions) {
        const tile = stoneTileForFace(direction);
        const palette = chipPaletteFor(ID.STONE, direction[1] > 0 ? 'top' : direction[1] < 0 ? 'bottom' : 'side', direction);
        assert.ok(palette.length > 0, `paleta de lascas no tile ${tile}`);
        assert.ok(palette.every(color => color.length === 3 && color.every(Number.isFinite)));
        const rgb = createTilePixelSource()(tile, 16, 16).slice(0, 3);
        assert.ok(palette.some(color => color.every((value, i) => Math.abs(value - rgb[i]) < 40)), `lascas não combinam com tile ${tile}`);
    }
});

test('URL da folha STONE usa o ?v= do hash de asset-versions', () => {
    const url = new URL(stoneAtlasAssetUrl());
    assert.ok(url.pathname.endsWith('/assets/stone-atlas-v1.png'));
    assert.equal(url.searchParams.get('v'), ASSET_VERSIONS['assets/stone-atlas-v1.png']);
    assert.ok(url.searchParams.get('v'), 'rode npm run stamp para gerar a versão da imagem');
});
