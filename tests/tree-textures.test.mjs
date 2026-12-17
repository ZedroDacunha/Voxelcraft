import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { TILE, TILE_PX } from '../world-catalog.js';
import { createTilePixelSource } from '../world-textures.js';
import { BALANCED_TREE_TEXTURES } from '../world-tree-textures.js';
import { TREE_TEXTURE_EXAMPLES, createCurrentTreeTextures } from '../tools/proposta-texturas-arvore.js';
import { LEAF_OPENING_EXAMPLES } from '../tools/proposta-aberturas-folhas.js';
import { WOOD_PALETTE, trunkBarkPixel, trunkEndPixel } from '../world-trunk-textures.js';

const trunkTiles = [
    [TILE.WOOD, (x, y) => trunkBarkPixel(x, y), '66b75289797b072e50123ed62412404a0933e88ea0b9424a73797a7a4f913dc0'],
    [TILE.WOOD_END, (x, y) => trunkEndPixel(x, y), 'c935877e6e0a9d9ec26a70a09bfaf8c3a35d69ec1677a4a3b62f87b612693a41'],
];

const leafTiles = [
    [TILE.LEAVES, (tree, x, y) => tree.leaves(x, y, 0), 'b54004cb41eb45f01465bd5629e329348658aee1b23b8a059dd131fa2ab4244b'],
    [TILE.LEAVES_ALT, (tree, x, y) => tree.leaves(x, y, 1), '617c4293146ed69d17b0dbde56865c82167f0108ee2b57d7ff2e41c43724cfc5'],
];

test('o atlas usa o novo tronco de carvalho 32×32 e as folhas arejadas aprovadas', () => {
    assert.equal(TILE_PX, 32);
    const pixel = createTilePixelSource();
    const current = createCurrentTreeTextures();
    const chosen = LEAF_OPENING_EXAMPLES[2];
    const allowedWood = new Set(Object.values(WOOD_PALETTE).map(c => c.join(',')));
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
            assert.deepEqual(actual, sample(current, x, y));
            assert.deepEqual(actual, sample(chosen, x, y));
            assert.equal(actual.length, 4);
            assert.ok(actual.every(channel => Number.isInteger(channel) && channel >= 0 && channel <= 255));
            assert.ok(actual[3] === 0 || actual[3] === 255);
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

test('as duas variantes de folhas mantêm recortes e padrões distintos', () => {
    const pixel = createTilePixelSource();
    let holes = 0, altHoles = 0, differences = 0;
    for (let y = 0; y < TILE_PX; y++) for (let x = 0; x < TILE_PX; x++) {
        const a = pixel(TILE.LEAVES, x, y), b = pixel(TILE.LEAVES_ALT, x, y);
        if (a[3] === 0) holes++;
        if (b[3] === 0) altHoles++;
        if (a.some((v, i) => v !== b[i])) differences++;
    }
    assert.ok(holes > 0 && altHoles > 0);
    assert.ok(differences > 0);
});
