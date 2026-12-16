import test from 'node:test';
import assert from 'node:assert/strict';
import { worldFixture } from './helpers/world-fixture.mjs';
import { BLOCKS, ID } from '../world-catalog.js';
import { idx } from '../world-grid.js';
import { hash2 } from '../world-math.js';
import { isBedBlock } from '../world-bed.js';
import { BlockFacingStore } from '../world-block-orientation.js';

function setup() {
    const world = worldFixture({ BLOCKS, ID, hash2, isBedBlock, online: null });
    const active = new Map(), types = new Set(), bounds = [];
    let nextId = 0;
    Object.assign(world, {
        seed: 12, edits: new Map(), editCache: new Map(), blockFacings: new BlockFacingStore(),
        queuedSand: new Set(), sandQueue: [], decorationGeometries: [], decorationMaterials: [],
        decorations: {
            hasType: t => types.has(t), registerType: t => types.add(t),
            addInstance(type, pos, rot, scale, light) {
                active.set(++nextId, { type, pos, rot, scale, light });
                return nextId;
            },
            removeInstance(type, id) { assert.equal(active.get(id).type, type); active.delete(id); },
            computeBounds: t => bounds.push(t),
        },
    });
    const chunk = { cx: 0, cz: 0, data: new Uint8Array(16 * 16 * 64), maxY: 6,
        skyLight:new Uint8Array(16*16*64),blockLight:new Uint8Array(16*16*64) };
    return { world, chunk, active, bounds };
}

test('um chunk sem capim não consulta os voxels nem altera o índice de decorações', () => {
    const { world, chunk } = setup();
    chunk.data[idx(2, 2, 2)] = ID.TALL_GRASS;
    world.edits.set('0,0', new Map([[idx(2, 2, 2), ID.STONE]]));
    world.finishGeneratedChunk(chunk);
    assert.equal(chunk.tallGrassCount, 0);
    Object.defineProperty(chunk, 'data', { get() { throw Error('varredura de voxels'); } });
    world.refreshChunkDecorations(chunk);
    assert.equal(world.decorationsByChunk.size, 0);
});

test('geração, edição, correção de capim suspenso e remoção da última instância', () => {
    const { world, chunk, active, bounds } = setup();
    chunk.data[idx(3, 1, 2)] = ID.GRASS;
    chunk.data[idx(3, 4, 2)] = ID.TALL_GRASS;
    chunk.data[idx(8, 6, 2)] = ID.TALL_GRASS; // sem apoio em até três blocos
    world.finishGeneratedChunk(chunk);
    assert.equal(chunk.tallGrassCount, 2);
    world.refreshChunkDecorations(chunk);
    assert.equal(world.getBlock(3, 2, 2), ID.TALL_GRASS);
    assert.equal(chunk.tallGrassCount, 1);
    assert.equal(active.size, 0); // a correção agenda a próxima remalha
    const revision = world.sightRevision;
    world.setBlock(3, 2, 2, ID.TALL_GRASS);
    assert.equal(world.sightRevision, revision);
    assert.equal(chunk.tallGrassCount, 1);
    chunk.skyLight[idx(3,2,2)]=15;chunk.blockLight[idx(3,2,2)]=9;
    world.refreshChunkDecorations(chunk);
    const type = `tall-grass-${Math.min(2, Math.floor(hash2(3, 2, 941) * 3))}@0,0`;
    assert.deepEqual([...active.values()], [{ type, pos: [3.5, 2, 2.5],
        rot: [0, hash2(2, 3, 919) * Math.PI * 2, 0], scale: 0.45 + hash2(3, 2, 931) * 0.85, light:[1,.6,1] }]);
    world.setBlock(3, 2, 2, 0);
    assert.equal(world.sightRevision, revision + 1);
    assert.equal(chunk.tallGrassCount, 0);
    world.refreshChunkDecorations(chunk);
    assert.equal(active.size, 0);
    assert.deepEqual(bounds, [type, type]);
    assert.deepEqual(world.decorationsByChunk.get('0,0'), []);
    world.setBlock(3, 2, 2, ID.TALL_GRASS);
    assert.equal(chunk.tallGrassCount, 1);
});
