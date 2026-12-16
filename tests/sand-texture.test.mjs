import test from 'node:test';
import assert from 'node:assert/strict';
import { ID, TILE, TILE_PX } from '../world-catalog.js';
import { createTilePixelSource, sandPixel } from '../src/textures/block-textures.js';
import { createTextureTools } from '../src/textures/texture-atlas.js';

test('a areia repete a rampa e os grãos do atlas nos dois eixos', () => {
    const tile = createTilePixelSource();
    const colors = new Set();
    for (let y = 0; y < TILE_PX; y++) for (let x = 0; x < TILE_PX; x++) {
        const rgb = tile(TILE.SAND, x, y);
        assert.deepEqual(rgb, sandPixel(x - TILE_PX, y + TILE_PX));
        assert.deepEqual(rgb, sandPixel(x + TILE_PX, y));
        assert.deepEqual(rgb, sandPixel(x, y - TILE_PX));
        assert.ok(rgb[0] > rgb[1] && rgb[1] > rgb[2] && rgb[0] < 240);
        colors.add(rgb.join(','));
    }
    assert.equal(colors.size, 4);
});

test('o contraste entre tiles de areia fica próximo do contraste interno', () => {
    for (const [dx, dy] of [[1, 0], [0, 1]]) {
        let edge = 0, interior = 0;
        for (let y = 0; y < TILE_PX; y++) for (let x = 0; x < TILE_PX; x++) {
            const delta = Math.abs(sandPixel(x, y)[1] - sandPixel(x + dx, y + dy)[1]);
            if (x + dx === TILE_PX || y + dy === TILE_PX) edge += delta;
            else interior += delta;
        }
        assert.ok(Math.abs(edge / TILE_PX - interior / (TILE_PX * (TILE_PX - 1))) < 3);
    }
});

test('o ícone de areia da hotbar separa topo, lado claro e lado escuro', () => {
    const icon = createTextureTools().spritePixels('block', ID.SAND);
    assert.equal(icon.length, TILE_PX);
    assert.ok(icon[7][15][1] > icon[20][8][1] + 30);
    assert.ok(icon[20][8][1] > icon[20][23][1] + 20);
});
