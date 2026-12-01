import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.js';
import { createZombieVisibility } from '../world-zombie-visibility.js';

test('cada zumbi reaproveita um raio estável por menos de 100 ms e reage imediatamente a edições', () => {
    let reads = 0, wall = false;
    const canSee = createZombieVisibility(THREE, {
        getBlock(x) { reads++; return wall && x === 2 ? 1 : 0; },
    });
    const z = { state: { x: 0, y: 0, z: 0 } }, other = { state: { ...z.state } };
    const target = new THREE.Vector3(4, 1.55, 0);
    assert.equal(canSee(z, target, 0, 1), true);
    const perRay = reads;
    assert.ok(perRay > 0);
    assert.equal(canSee(z, target, 99, 1), true);
    assert.equal(reads, perRay);
    canSee(z, target, 100, 1);
    canSee(other, target, 101, 1);
    assert.equal(reads, perRay * 3);
    wall = true;
    assert.equal(canSee(z, target, 102, 2), false);
    wall = false;
    assert.equal(canSee(z, target, 103, 3), true);
    target.x = 17;
    assert.equal(canSee(z, target, 104, 3), false);
});

test('pequenos movimentos do alvo ou do observador podem revelar uma quina no quadro seguinte', () => {
    const canSee = createZombieVisibility(THREE, { getBlock: (x, y, z) => x === 1 && z === 0 ? 1 : 0 });
    const z = { state: { x: 0.2, y: 0, z: 0.7 } };
    const target = new THREE.Vector3(2.2, 1.55, 1.6);
    assert.equal(canSee(z, target, 0, 0), true);
    target.z = 1.1;
    assert.equal(canSee(z, target, 1, 0), false);
    z.state.z = 0.99;
    assert.equal(canSee(z, target, 2, 0), true);
});
