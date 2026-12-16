import test from 'node:test';
import assert from 'node:assert/strict';
import { worldFixture } from './helpers/world-fixture.mjs';

test('getChunk reaproveita acertos, não guarda ausências e acompanha descarte e substituição', () => {
    const world = worldFixture({ ID: { TALL_GRASS: 200 } });
    let lookups = 0;
    world.chunks = new class extends Map {
        get(key) { lookups++; return super.get(key); }
    };
    const chunk = { cx: -8, cz: 3, data: new Uint8Array(0) };
    assert.equal(world.getChunk(-8, 3), undefined);
    assert.equal(world.getChunk(-8, 3), undefined);
    world.chunks.set('-8,3', chunk);
    assert.equal(world.getChunk(-8, 3), chunk);
    assert.equal(world.getChunk(-8, 3), chunk);
    assert.equal(lookups, 3);
    world.unloadFar(0, 0);
    assert.equal(world.sightRevision, 1);
    assert.equal(world.getChunk(-8, 3), undefined);
    const next = { ...chunk };
    world.finishGeneratedChunk(next);
    assert.equal(world.getChunk(-8, 3), next);
    const replacement = { ...next };
    world.finishGeneratedChunk(replacement);
    assert.equal(world.sightRevision, 3);
    assert.equal(world.getChunk(-8, 3), replacement);
});
