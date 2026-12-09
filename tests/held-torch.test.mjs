import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.js';
import { createHeldTorch, updateHeldTorch } from '../world-held-torch.js';
import { heldLightFor, heldLightIntensity } from '../world-point-lights.js';
import { ID } from '../world-catalog.js';

import { createPlayerModel } from '../src/player/player-model.js';
import { createFirstPersonArms } from '../src/player/player-first-person-arms.js';
import { createPlayerHeldItem } from '../src/player/player-held-item.js';
import { rigLocomotion, groundPose } from '../src/player/player-locomotion.js';

function stubCanvas(t) {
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
}

test('as duas faixas originais com nó e fogo ficam na altura do carvão', t => {
    stubCanvas(t);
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

test('a palma envolve o quarto inferior do cabo nas duas câmeras durante o movimento', t => {
    const player = createPlayerModel(THREE);
    t.after(() => player.dispose());
    const held = createPlayerHeldItem(THREE, player.rightArm);
    const rig = rigLocomotion(THREE, player);
    const arms = createFirstPersonArms(THREE, player, rig);
    const anchor = new THREE.Group();
    anchor.position.set(0, 0.03, -0.62);
    arms.grip.add(anchor);

    stubCanvas(t);
    const first = createHeldTorch(THREE), third = createHeldTorch(THREE);
    anchor.add(first.group);
    held.update(1, null, null, true, false, third);

    for (const swing of [0, 0.6, -0.4]) {
        const pose = groundPose({ foot: 1, run: 1 }, swing, 1);
        arms.pose(pose, 1);
        player.rightArm.rotation.x = swing;
        rig.elbows[1].rotation.x = -Math.abs(swing);
        for (const [arm, torch] of [[arms.right, first], [player.rightArm, third]]) {
            const hand = arm.getObjectByName('hand');
            const stick = torch.group.children.find(o => o.geometry?.parameters?.height === 0.60);
            const grip = stick.localToWorld(new THREE.Vector3(0, -0.15, 0));
            hand.geometry.computeBoundingBox();
            assert.ok(hand.geometry.boundingBox.containsPoint(hand.worldToLocal(grip)));
        }
    }
});

test('as pontas das labaredas oscilam e as bases continuam nos emissores', t => {
    stubCanvas(t);
    const torch = createHeldTorch(THREE);
    const flame = torch.fire[0];
    const angles = new Set(), heights = new Set();
    for (const ms of [0, 80, 160, 240, 320]) {
        updateHeldTorch(torch, ms, 0.08, true);
        for (const { sprite, baseX, baseY, baseZ } of torch.fire) {
            assert.equal(sprite.center.y, 0);
            assert.deepEqual(sprite.position.toArray(), [baseX, baseY, baseZ]);
        }
        angles.add(flame.sprite.material.rotation);
        heights.add(flame.sprite.scale.y);
    }
    assert.ok(angles.size > 1 && heights.size > 1);
});

test('a candela da PointLight respira junto com a brasa do carvão', t => {
    stubCanvas(t);
    const torch = createHeldTorch(THREE);
    const spec = heldLightFor(ID.TORCH);
    // A forma antiga usava as frequências do terreno (8,7 e 13,1 rad/s) e batia
    // contra o fogo: correlação 0,00 com a brasa de `updateHeldTorch`. Agora são
    // as mesmas senoides de `fireFlick` (8, 14 e 22 rad/s), só que em segundos.
    let n = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < 1200; i++) {
        const time = i * 0.01;                             // segundos
        updateHeldTorch(torch, time * 1000, 0.01, true);    // o modelo trabalha em ms
        const brasa = torch.coal.material.emissiveIntensity;
        const candela = heldLightIntensity(spec, time);
        sx += candela; sy += brasa;
        sxx += candela * candela; syy += brasa * brasa; sxy += candela * brasa;
        lo = Math.min(lo, candela); hi = Math.max(hi, candela);
        n++;
    }
    const r = (n * sxy - sx * sy) / Math.sqrt((n * sxx - sx * sx) * (n * syy - sy * sy));
    assert.ok(r > 0.6, `luz e brasa oscilam juntas (r = ${r.toFixed(2)})`);
    assert.ok(r < 0.999, 'sem virar uma cópia constante da brasa');
    assert.ok(lo > spec.base * 0.8 && hi < spec.base * 1.2,
        `o tremor é leve em volta da base (${lo.toFixed(2)}–${hi.toFixed(2)} de ${spec.base})`);
});
