import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.js';
import { createHeldTorch, updateHeldTorch } from '../world-held-torch.js';

test('as duas faixas envolvem o carvão e a chama continua presa ao topo', t => {
    // Apenas o canvas das texturas é substituído. Malhas, materiais e sprites são do jogo.
    const ctx = {
        createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        putImageData() {},
    };
    const previousDocument = globalThis.document;
    globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
    t.after(() => {
        if (previousDocument === undefined) delete globalThis.document;
        else globalThis.document = previousDocument;
    });

    const torch = createHeldTorch(THREE);
    const coal = torch.coal;
    coal.geometry.computeBoundingBox();
    const bounds = coal.geometry.boundingBox;
    const bands = coal.children.filter(mesh => mesh.material === torch.bandMat);
    assert.equal(bands.length, 2);
    const boxes = bands.map(mesh => {
        mesh.geometry.computeBoundingBox();
        mesh.updateMatrix();
        return mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrix);
    }).sort((a, b) => a.min.y - b.min.y);
    for (const box of boxes) {
        assert.ok(box.min.y > bounds.min.y && box.max.y < bounds.max.y);
        for (const axis of ['x', 'z']) {
            const low = bounds.min[axis] - box.min[axis];
            const high = box.max[axis] - bounds.max[axis];
            assert.ok(low > 0 && low < 0.01 && high > 0 && high < 0.01);
        }
    }
    assert.ok(boxes[0].max.y < boxes[1].min.y);
    const coalTop = coal.position.y + bounds.max.y;
    for (const ms of [0, 120, 500]) {
        updateHeldTorch(torch, ms, 0.016);
        for (const { sprite } of torch.fire) {
            assert.equal(sprite.center.y, 0);
            assert.ok(sprite.position.y > coal.position.y + boxes[1].max.y);
            assert.ok(sprite.position.y <= coalTop);
        }
    }
    updateHeldTorch(torch, 520, 0.016, false);
    assert.ok(torch.fire.every(f => f.sprite.material.opacity === 0));
    updateHeldTorch(torch, 540, 0.016, true);
    assert.ok(torch.fire.every(f => f.sprite.material.opacity > 0));
});
