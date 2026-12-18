import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { ATLAS_ROWS, BLOCKS, ID, TILE, TILE_PX } from '../world-catalog.js';
import { createTilePixelSource } from '../world-textures.js';
import { BALANCED_TREE_TEXTURES } from '../world-tree-textures.js';
import { TREE_TEXTURE_EXAMPLES } from '../tools/proposta-texturas-arvore.js';
import { LEAF_PALETTE, leafBottomPixel, leafPixel, leafTopPixel } from '../world-leaf-textures.js';
import { WOOD_PALETTE, trunkBarkPixel, trunkEndPixel } from '../world-trunk-textures.js';

const trunkTiles = [
    [TILE.WOOD, (x, y) => trunkBarkPixel(x, y), '66b75289797b072e50123ed62412404a0933e88ea0b9424a73797a7a4f913dc0'],
    [TILE.WOOD_END, (x, y) => trunkEndPixel(x, y), 'c935877e6e0a9d9ec26a70a09bfaf8c3a35d69ec1677a4a3b62f87b612693a41'],
];

const leafTiles = [
    [TILE.LEAVES, (x, y) => leafPixel(x, y, 0), 'f56858a4d9cca10df0d7eb7ea0ac3ab5c6876668110ff1b8e3da5fa6b9ab51ab'],
    [TILE.LEAVES_ALT, (x, y) => leafPixel(x, y, 1), 'c6042fd460718ef2a3608e9986d413f1545e2d062639a46e0a95f7f229746b39'],
    [TILE.LEAVES_TOP, (x, y) => leafTopPixel(x, y), 'bc4c506c67371a6e9825a7d92c4f10e04fb63f9cd978e143f4eadd9952773e9c'],
    [TILE.LEAVES_BOTTOM, (x, y) => leafBottomPixel(x, y), '7641466ba696c2fea9eba9b6aa9fc7f97f9352befe4303b38c90fa79f815aecd'],
];

test('o atlas usa o novo tronco de carvalho e as novas folhas 32×32', () => {
    assert.equal(TILE_PX, 32);
    assert.equal(ATLAS_ROWS, 11);
    assert.deepEqual(BLOCKS[ID.LEAVES].tiles, {
        top: TILE.LEAVES_TOP,
        side: TILE.LEAVES,
        bottom: TILE.LEAVES_BOTTOM,
    });
    const pixel = createTilePixelSource();
    const allowedWood = new Set(Object.values(WOOD_PALETTE).map(c => c.join(',')));
    const allowedLeaf = new Set(Object.values(LEAF_PALETTE).map(c => c.join(',')));
    assert.equal(TREE_TEXTURE_EXAMPLES[0], BALANCED_TREE_TEXTURES);

    for (const [tile, sample, expectedHash] of trunkTiles) {
        const bytes = [];
        for (let y = 0; y < TILE_PX; y++) for (let x = 0; x < TILE_PX; x++) {
            const actual = pixel(tile, x, y);
            assert.deepEqual(actual, sample(x, y));
            assert.equal(actual.length, 4);
            assert.ok(actual.every(channel => Number.isInteger(channel) && channel >= 0 && channel <= 255));
            assert.equal(actual[3], 255);
            assert.ok(allowedWood.has(actual.join(',')), `cor fora da paleta da madeira em (${x},${y})`);
            bytes.push(...actual);
        }
        assert.equal(createHash('sha256').update(Buffer.from(bytes)).digest('hex'), expectedHash);
    }

    for (const [tile, sample, expectedHash] of leafTiles) {
        const bytes = [];
        for (let y = 0; y < TILE_PX; y++) for (let x = 0; x < TILE_PX; x++) {
            const actual = pixel(tile, x, y);
            assert.deepEqual(actual, sample(x, y));
            assert.equal(actual.length, 4);
            assert.ok(actual.every(channel => Number.isInteger(channel) && channel >= 0 && channel <= 255));
            assert.ok(actual[3] === 0 || actual[3] === 255);
            assert.ok(allowedLeaf.has(actual.join(',')), `cor fora da paleta das folhas em (${x},${y})`);
            bytes.push(...actual);
        }
        assert.equal(createHash('sha256').update(Buffer.from(bytes)).digest('hex'), expectedHash);
    }
});

test('o topo do tronco tem borda escura de casca e anel interno claro', () => {
    const corner = trunkEndPixel(0, 0);
    const rim = trunkEndPixel(15, 3);
    const center = trunkEndPixel(15, 15);
    const lum = c => (c[0] + c[1] + c[2]) / 3;
    assert.ok(lum(corner) < 60, 'canto deve manter casca escura');
    assert.ok(lum(rim) > 135, 'câmbio externo deve ser claro');
    assert.ok(lum(center) < lum(rim) - 60, 'miolo deve ser mais escuro que o câmbio');
});

test('o tronco implementado repete a textura aprovada nos dois eixos', () => {
    for (const pixel of [trunkBarkPixel, trunkEndPixel]) {
        for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
            assert.deepEqual(pixel(x + 32, y), pixel(x, y));
            assert.deepEqual(pixel(x, y + 32), pixel(x, y));
            assert.deepEqual(pixel(x - 32, y - 32), pixel(x, y));
        }
    }
});

test('as duas variantes de folhas mantêm recortes e padrões distintos; topo é mais claro e base traz galhos', () => {
    const pixel = createTilePixelSource();
    let holes = 0, altHoles = 0, differences = 0, topLum = 0, bottomLum = 0, bottomTwigs = 0;
    for (let y = 0; y < TILE_PX; y++) for (let x = 0; x < TILE_PX; x++) {
        const a = pixel(TILE.LEAVES, x, y), b = pixel(TILE.LEAVES_ALT, x, y);
        const top = pixel(TILE.LEAVES_TOP, x, y), bot = pixel(TILE.LEAVES_BOTTOM, x, y);
        if (a[3] === 0) holes++;
        if (b[3] === 0) altHoles++;
        if (a.some((v, i) => v !== b[i])) differences++;
        assert.equal(top[3], 255);
        assert.equal(bot[3], 255);
        topLum += (top[0] + top[1] + top[2]) / 3;
        bottomLum += (bot[0] + bot[1] + bot[2]) / 3;
        if (bot[0] > bot[1] + 5) bottomTwigs++;
    }
    assert.ok(holes > 0 && altHoles > 0);
    assert.ok(differences > 0);
    assert.ok(topLum > bottomLum, 'topo em rosetas ao sol deve ser mais claro que a copa inferior');
    assert.ok(bottomTwigs >= 10, 'copa inferior deve exibir galhos marrons');
});
