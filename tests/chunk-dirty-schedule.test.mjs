import test from 'node:test';
import assert from 'node:assert/strict';
import { worldFixture } from './helpers/world-fixture.mjs';
import { chunkKey } from '../world-grid.js';

test('a borda aguarda movimento e o último vizinho, sem revarrer quadros ociosos', () => {
    const world = worldFixture({ ID: { TALL_GRASS: 200 }, FRAME_BUDGET_MS: 7, updateWorldLightingEffects() {} });
    const meshed = [];
    Object.assign(world, {
        genQueue: [], pendingChunkKeys: new Set(), lastPcx: 0, lastPcz: 0,
        updateFallingSand() {}, rebuildGenQueue() {}, rebuildSkyLight() {},
        meshChunk(c) { this.dirty.delete(c); meshed.push(c); },
    });
    let lookups = 0;
    const hasAll = world.hasAllNeighbors.bind(world);
    world.hasAllNeighbors = c => { lookups++; return hasAll(c); };
    const edge = { cx: 3, cz: 0 };
    for (const c of [edge, { cx: 4, cz: 0 }, { cx: 2, cz: 0 }, { cx: 3, cz: -1 }]) {
        world.chunks.set(chunkKey(c.cx, c.cz), c);
    }
    world.dirty.add(edge);
    const frame = x => world.update(x, 0, { gen: Infinity });
    frame(0);
    assert.equal(lookups, 0);
    frame(16);
    assert.equal(lookups, 1);
    frame(16);
    assert.equal(lookups, 1);
    assert.deepEqual(meshed, []);
    world.finishGeneratedChunk({ cx: 3, cz: 1, data: new Uint8Array(0) });
    frame(16);
    assert.deepEqual(meshed, [edge]);
});

test('uma edição acorda a fila bloqueada sem deslocamento nem geração', () => {
    const world = worldFixture({ ID: { TALL_GRASS: 200 }, FRAME_BUDGET_MS: 7, updateWorldLightingEffects() {} });
    const center = { cx: 0, cz: 0 };
    Object.assign(world, {
        genQueue: [], lastPcx: 0, lastPcz: 0, updateFallingSand() {},
        hasAllNeighbors: c => c === center, meshChunk(c) { this.dirty.delete(c); },
    });
    world.dirty.add({ cx: 1, cz: 1 });
    world.update(0, 0, { gen: Infinity });
    world.dirty.add(center);
    world.update(0, 0, { gen: Infinity });
    assert.equal(world.frameMesh, 1);
    assert.ok(!world.dirty.has(center));
});
