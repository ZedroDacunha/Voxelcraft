import test from 'node:test';
import assert from 'node:assert/strict';

import {
    ATLAS_COLUMNS, ATLAS_ROWS, TILE_PX, TILE, ITEMS, atlasTileRect,
} from '../world-catalog.js';
import { STONE_ATLAS_FACE_CELLS, STONE_ATLAS_SOURCE_SIZE } from '../world-stone-textures.js';
import { COBBLE_ATLAS_FACE_CELLS, COBBLE_ATLAS_SOURCE_SIZE } from '../world-cobble-textures.js';
import { SANDSTONE_ATLAS_FACE_CELLS, SANDSTONE_ATLAS_SOURCE_SIZE } from '../world-sandstone-textures.js';
import { CACTUS_ATLAS_FACE_CELLS, CACTUS_ATLAS_SOURCE_SIZE } from '../world-cactus-textures.js';
import {
    OAK_PLANKS_ATLAS_ASSET, OAK_PLANKS_ATLAS_FACE_CELLS, OAK_PLANKS_ATLAS_SOURCE_SIZE,
    OAK_CHEST_ATLAS_ASSET, OAK_CHEST_ATLAS_CELLS, OAK_CHEST_ATLAS_FACE_CELLS, OAK_CHEST_ATLAS_SOURCE_SIZE,
} from '../world-oak-wood-textures.js';

// O atlas é desenhado em um canvas; aqui trocamos o canvas por um gravador de
// fillRect para conferir, sem navegador, que cada tile cai na célula certa.
const draws = [];
const imageDraws = [];
const imageSmoothingStates = [];
const gradedImageData = [];
const canvases = [];

function createFakeContext() {
    return {
        imageSmoothingEnabled: true,
        fillStyle: '#000',
        fillRect(x, y, w, h) { draws.push({ x, y, w, h, fill: this.fillStyle }); },
        drawImage(...args) { imageDraws.push(args); imageSmoothingStates.push(this.imageSmoothingEnabled); },
        getImageData(x, y, width, height) {
            const data = new Uint8ClampedArray(width * height * 4);
            for (let offset = 0; offset < data.length; offset += 4) {
                data[offset] = 120; data[offset + 1] = 80; data[offset + 2] = 40; data[offset + 3] = 255;
            }
            return { width, height, data };
        },
        putImageData(image, x, y) {
            gradedImageData.push({ x, y, width: image.width, height: image.height,
                firstPixel: [...image.data.subarray(0, 4)] });
        },
    };
}

globalThis.document = {
    createElement(tag) {
        assert.equal(tag, 'canvas');
        const canvas = { width: 0, height: 0, getContext: () => createFakeContext() };
        canvases.push(canvas);
        return canvas;
    },
};

globalThis.Image = class FakeAtlasImage {
    naturalWidth = STONE_ATLAS_SOURCE_SIZE.width;
    naturalHeight = STONE_ATLAS_SOURCE_SIZE.height;
    set src(value) {
        this.url = value;
        queueMicrotask(() => this.onload?.());
    }
};

const THREE = {
    CanvasTexture: class { constructor(image) { this.image = image; } },
    NearestFilter: 1006,
    ClampToEdgeWrapping: 1001,
    SRGBColorSpace: 'srgb',
};

const { createTextureTools } = await import('../world-textures.js');
const tools = createTextureTools(THREE);

test('createAtlasTexture usa a grade e não desenha fora do canvas', async () => {
    const texture = tools.createAtlasTexture();
    const canvas = texture.image;
    await new Promise(resolve => setImmediate(resolve));

    assert.equal(canvas.width, ATLAS_COLUMNS * TILE_PX);
    assert.equal(canvas.height, ATLAS_ROWS * TILE_PX);
    assert.deepEqual(OAK_PLANKS_ATLAS_SOURCE_SIZE, {
        width: 1248, height: 832, columns: 3, rows: 2, cell: 416, scale: 13, sampleOffset: 6,
    });
    assert.deepEqual(OAK_CHEST_ATLAS_SOURCE_SIZE, OAK_PLANKS_ATLAS_SOURCE_SIZE);

    for (const d of draws) {
        assert.ok(d.x >= 0 && d.x + d.w <= canvas.width, `pixel desenhado fora da largura: ${JSON.stringify(d)}`);
        assert.ok(d.y >= 0 && d.y + d.h <= canvas.height, `pixel desenhado fora da altura: ${JSON.stringify(d)}`);
    }
    const existingSourceDraws = STONE_ATLAS_FACE_CELLS.length + COBBLE_ATLAS_FACE_CELLS.length
        + SANDSTONE_ATLAS_FACE_CELLS.length + CACTUS_ATLAS_FACE_CELLS.length;
    const oakSourceDraws = OAK_PLANKS_ATLAS_FACE_CELLS.length + OAK_CHEST_ATLAS_FACE_CELLS.length;
    const oakTileCopies = OAK_PLANKS_ATLAS_FACE_CELLS.length + OAK_CHEST_ATLAS_CELLS.length;
    assert.equal(imageDraws.length, existingSourceDraws + oakSourceDraws + oakTileCopies,
        'os quatro atlas minerais assam seis células; os dois de carvalho amostram e colam todas as faces');
    for (const [asset, cells, sourceSize] of [
        ['stone-atlas-v1.png', STONE_ATLAS_FACE_CELLS, STONE_ATLAS_SOURCE_SIZE],
        ['cobble-atlas-v1.png', COBBLE_ATLAS_FACE_CELLS, COBBLE_ATLAS_SOURCE_SIZE],
        ['sandstone-atlas-v1.png', SANDSTONE_ATLAS_FACE_CELLS, SANDSTONE_ATLAS_SOURCE_SIZE],
        ['cactus-atlas-v1.png', CACTUS_ATLAS_FACE_CELLS, CACTUS_ATLAS_SOURCE_SIZE],
    ]) {
        const drawsForAsset = imageDraws.filter(args => args[0]?.url
            && new URL(args[0].url).pathname.endsWith(`/${asset}`));
        assert.equal(drawsForAsset.length, cells.length, `${asset} assa seis regiões`);
        assert.deepEqual(drawsForAsset.map(args => args.slice(1)), cells.map(cell => {
            const rect = atlasTileRect(cell.tile);
            return [cell.sourceX, cell.sourceY, sourceSize.cell, sourceSize.cell,
                rect.x, rect.y, TILE_PX, TILE_PX];
        }));
    }
    for (const [asset, cells] of [
        [OAK_PLANKS_ATLAS_ASSET, OAK_PLANKS_ATLAS_FACE_CELLS],
        [OAK_CHEST_ATLAS_ASSET, OAK_CHEST_ATLAS_FACE_CELLS],
    ]) {
        const name = asset.split('/').at(-1);
        const drawsForAsset = imageDraws.filter(args => args[0]?.url
            && new URL(args[0].url).pathname.endsWith(`/${name}`));
        assert.equal(drawsForAsset.length, cells.length, `${name}: amostra cada célula-fonte uma vez`);
        assert.deepEqual(drawsForAsset.map(args => args.slice(1)), cells.map(cell => [
            cell.sourceX, cell.sourceY, cell.sourceCell, cell.sourceCell,
            cell.x, cell.y, TILE_PX, TILE_PX,
        ]));
    }
    const copiedWoodCells = imageDraws.filter(args => !args[0]?.url && args.length === 9);
    assert.equal(copiedWoodCells.length, oakTileCopies, 'as amostras coloridas entram nos slots do atlas do jogo');
    for (const [cells, tileCells] of [
        [OAK_PLANKS_ATLAS_FACE_CELLS, OAK_PLANKS_ATLAS_FACE_CELLS],
        [OAK_CHEST_ATLAS_FACE_CELLS, OAK_CHEST_ATLAS_CELLS],
    ]) {
        const expected = tileCells.map(cell => {
            const rect = atlasTileRect(cell.tile);
            return [cell.x, cell.y, TILE_PX, TILE_PX, rect.x, rect.y, TILE_PX, TILE_PX];
        });
        const actual = copiedWoodCells.slice(0, expected.length).map(args => args.slice(1));
        assert.deepEqual(actual, expected);
        copiedWoodCells.splice(0, expected.length);
    }
    assert.deepEqual(new Set(gradedImageData.map(({ width, height, firstPixel }) =>
        `${width}x${height}:${firstPixel.join(',')}`)), new Set([
        `96x64:${[120, 81, 41, 255].join(',')}`,
        `96x64:${[110, 74, 35, 255].join(',')}`,
    ]), 'as duas folhas recebem seus ajustes RGB sem alterar alpha');
    assert.deepEqual(imageSmoothingStates, Array(imageDraws.length).fill(false),
        'as células 416×416 são reduzidas por nearest-neighbor sem blur');
    assert.equal(texture.needsUpdate, true, 'a textura Three recebe a atualização da imagem');
});

test('todo tile e todo ícone caem dentro da própria célula', () => {
    const inside = (rect, d) => d.x >= rect.x && d.x < rect.x + rect.size
        && d.y >= rect.y && d.y < rect.y + rect.size;

    for (const tile of Object.values(TILE)) {
        const rect = atlasTileRect(tile);
        assert.ok(draws.some(d => inside(rect, d)), `tile ${tile} não foi desenhado na célula ${JSON.stringify(rect)}`);
    }

    for (const item of Object.values(ITEMS)) {
        if (!item.sprite) continue;
        const rect = atlasTileRect(item.iconTile);
        // Ícone de 16 px entra dobrado (2×2); o de bloco já vem em 32 px e cai 1:1
        // na célula — o tamanho vem da arte, não de uma constante.
        const arte = tools.spritePixels(item.sprite.kind, item.sprite.mat);
        const escala = TILE_PX / arte.length;
        assert.ok(
            draws.some(d => d.w === escala && inside(rect, d)),
            `ícone de ${item.name} não foi desenhado na célula ${JSON.stringify(rect)} (escala ${escala})`,
        );
    }
});

test('nenhum tile cai no fallback magenta do atlas', () => {
    // pixel() devolve rgb(255,0,255) para tiles sem arte — foi assim que as
    // duas metades da porta ficaram sem textura até esta revisão.
    const fallback = draws.filter(d => d.fill === 'rgb(255,0,255)');
    assert.equal(fallback.length, 0, `${fallback.length} pixels de fallback magenta no atlas`);
});
