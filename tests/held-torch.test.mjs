import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.js';
import { createHeldTorch, updateHeldTorch } from '../world-held-torch.js';

test('as duas faixas originais com nó e fogo ficam na altura do carvão', t => {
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
    const bands = [];
    torch.group.traverse(node => {
        if (node.isGroup && node.children.some(child => child.material === torch.bandMat)) {
            bands.push(node);
        }
    });
    assert.equal(bands.length, 2);
    for (const band of bands) {
        assert.equal(band.children.filter(mesh => mesh.material === torch.bandMat).length, 2);
        assert.equal(band.position.x, coal.position.x);
        assert.equal(band.position.z, coal.position.z);
        band.updateMatrix();
        const point = new THREE.Vector3();
        for (const mesh of band.children) {
            mesh.updateMatrix();
            const vertices = mesh.geometry.attributes.position;
            for (let i = 0; i < vertices.count; i++) {
                point.fromBufferAttribute(vertices, i).applyMatrix4(mesh.matrix).applyMatrix4(band.matrix);
                assert.ok(point.y >= coal.position.y + bounds.min.y);
                assert.ok(point.y <= coal.position.y + bounds.max.y);
            }
        }
        assert.ok(torch.fire.some(f => Math.abs(f.baseY - band.position.y) < 0.03));
    }
    updateHeldTorch(torch, 520, 0.016, false);
    assert.ok(torch.fire.every(f => f.sprite.material.opacity === 0));
    updateHeldTorch(torch, 540, 0.016, true);
    assert.ok(torch.fire.every(f => f.sprite.material.opacity > 0));
});
