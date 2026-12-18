import test from 'node:test';
import assert from 'node:assert/strict';
import { ATLAS_ROWS, BLOCKS, ID, TILE, TILE_PX } from '../world-catalog.js';
import { createTilePixelSource, stonePixel } from '../world-textures.js';
import { STONE_PALETTE, stoneBottomPixel, stoneTopPixel } from '../world-stone-textures.js';

test('atlas mantém 10 linhas e conecta topo, laterais e base da pedra', () => {
    assert.equal(TILE_PX, 32);
    assert.equal(ATLAS_ROWS, 10);
    assert.deepEqual(BLOCKS[ID.STONE].tiles, {
        top: TILE.STONE_TOP,
        side: TILE.STONE,
        bottom: TILE.STONE_BOTTOM,
    });

    const pixel = createTilePixelSource();
    const allowed = new Set(Object.values(STONE_PALETTE).map(c => c.join(',')));
    for (const [tile, fn] of [
        [TILE.STONE, (x, y) => stonePixel(x, y, 0)],
        [TILE.STONE_ALT, (x, y) => stonePixel(x, y, 1)],
        [TILE.STONE_TOP, stoneTopPixel],
        [TILE.STONE_BOTTOM, stoneBottomPixel],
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
    assert.ok(Math.abs(mean - 124) < 12, `média fora da faixa da pedra: ${mean.toFixed(1)}`);
    assert.ok(std > 4, `desvio baixo demais: ${std.toFixed(1)}`);
    assert.ok(stonePixel(0, 0, 0)[0] > 100);
    assert.ok(sideDiff > 100 && topVsSide > 100 && topVsBot > 100);
});
