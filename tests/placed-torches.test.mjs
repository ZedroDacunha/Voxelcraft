import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.js';
import { ID } from '../world-catalog.js';
import { createPlacedTorches } from '../src/world/world-placed-torches.js';
import { createHeldTorch, updateHeldTorch } from '../world-held-torch.js';
import { mulberry32 } from '../world-math.js';

test('chão e quatro paredes usam as peças da mão e a mesma animação, com apoio no cabo', t => {
    const ctx = { createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() {} };
    new THREE.Sprite(); // inicializa o quad compartilhado do Three antes de fixar a semente
    t.mock.method(Math, 'random', mulberry32(71));
    const doc = globalThis.document;
    globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
    t.after(() => { if (doc) globalThis.document = doc; else delete globalThis.document; });
    const held = createHeldTorch(THREE);
    updateHeldTorch(held, 900, 0);
    const scene = new THREE.Scene(), manager = createPlacedTorches(THREE, scene);
    const chunk = { cx: -1, cz: 2 };
    const types = [ID.TORCH, ID.TORCH_WALL_XP, ID.TORCH_WALL_XN, ID.TORCH_WALL_ZP, ID.TORCH_WALL_ZN];
    const cells = types.map((type, x) => [x, 4, 3, type]);
    Math.random.mock.mockImplementation(mulberry32(71));
    manager.sync(chunk, cells);
    manager.update(900);
    const objects = [...scene.children];
    const directions = [[0,0], [1,0], [-1,0], [0,1], [0,-1]];
    for (const [i, pivot] of objects.entries()) {
        const body = pivot.children[0], [dx, dz] = directions[i];
        const solids = o => {
            const parts = [];
            o.traverse(p => { if (p.isMesh && !p.geometry.isInstancedBufferGeometry) parts.push(p); });
            return parts;
        };
        const expected = solids(held.group), actual = solids(body);
        assert.equal(actual.length, expected.length);
        for (const [index, part] of actual.entries()) {
            assert.deepEqual(part.geometry.attributes.position.array, expected[index].geometry.attributes.position.array);
            assert.deepEqual(part.position.toArray(), expected[index].position.toArray());
            assert.equal(part.material.type, expected[index].material.type);
        }
        const stick = actual[0];
        const foot = stick.localToWorld(new THREE.Vector3(0, -0.30, 0));
        const head = stick.localToWorld(new THREE.Vector3(0, 0.30, 0));
        assert.ok(foot.distanceTo(new THREE.Vector3(-16 + i + 0.5 - dx * 0.48, 4 + (i ? 0.02 : 0), 35.5 - dz * 0.48)) < 1e-6);
        if (i) assert.ok((head.x - foot.x) * dx + (head.z - foot.z) * dz > 0);
        else assert.ok(Math.hypot(head.x - foot.x, head.z - foot.z) < 1e-6);
        const batches = body.children.filter(obj => obj.geometry?.isInstancedBufferGeometry);
        for (const [j, particles] of [held.fire, held.embers, held.glows].entries()) {
            const g = batches[j].geometry;
            assert.equal(g.instanceCount, particles.length);
            particles.forEach(({ sprite }, k) => {
                assert.equal(g.attributes.torchShape.getY(k), Math.fround(sprite.scale.y));
                assert.equal(g.attributes.color.getW(k), Math.fround(sprite.material.opacity));
                assert.equal(g.attributes.torchOffset.getX(k), Math.fround(sprite.position.x));
            });
        }
        assert.equal(body.children.filter(obj => obj.isSprite).length, held.smoke.length);
    }
    manager.sync(chunk, cells.slice(1));
    assert.deepEqual(scene.children, objects.slice(1));
    manager.remove(chunk);
    assert.equal(scene.children.length, 0);
    manager.sync(chunk, cells.slice(0, 1));
    manager.update(1000);
    manager.sync(chunk, []);
    assert.equal(scene.children.length, 0);
});
