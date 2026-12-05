import test from 'node:test';
import assert from 'node:assert/strict';

import { ID } from '../world-catalog.js';
import * as THREE from '../vendor/three/three.module.js';
import { HELD_LIGHTS, heldLightFor, heldLightIntensity, createHeldPointLight, updateHeldPointLight } from '../world-point-lights.js';

// ---------------------------------------------- luz do item na mão

test('tocha e lanterna iluminam; o resto não', () => {
    assert.ok(heldLightFor(ID.TORCH), 'a tocha ilumina');
    assert.ok(heldLightFor(ID.MOFIM_LANTERN), 'a lanterna ilumina');
    for (const other of [undefined, null, 0, ID.STONE, ID.PLANKS, ID.MOFIM_DUST, ID.COBBLE]) {
        assert.equal(heldLightFor(other), null, `${other} não ilumina`);
    }
});

test('a lanterna é mais firme e alcança mais que a tocha', () => {
    const torch = heldLightFor(ID.TORCH);
    const lantern = heldLightFor(ID.MOFIM_LANTERN);
    assert.ok(lantern.distance > torch.distance, 'a lanterna joga a luz mais longe');
    assert.ok(lantern.flicker < torch.flicker, 'e tremula menos (pó, não chama)');
    assert.notEqual(lantern.color, torch.color, 'tonalidades diferentes');
    for (const spec of HELD_LIGHTS.values()) {
        const { x, y, z } = spec.offset;
        assert.ok(z < 0, 'a luz fica à frente da câmera');
        assert.ok(y < 0, 'e um pouco abaixo do olho, na altura do objeto');
        assert.ok(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z));
    }
});

test('a intensidade da mão respira em volta da base', () => {
    const torch = heldLightFor(ID.TORCH);
    let min = Infinity, max = -Infinity;
    for (let i = 0; i < 400; i++) {
        const value = heldLightIntensity(torch, i * 0.013);
        min = Math.min(min, value);
        max = Math.max(max, value);
    }
    assert.ok(min > 0.6, `nunca apaga (min ${min.toFixed(2)})`);
    assert.ok(max < torch.base + torch.flicker * 1.5, 'nem estoura');
    assert.ok(max - min > 0.05, 'e tremula de verdade');

    // A lanterna varia bem menos que a tocha no mesmo intervalo.
    const lantern = heldLightFor(ID.MOFIM_LANTERN);
    const ranges = spec => {
        let lo = Infinity, hi = -Infinity;
        for (let i = 0; i < 400; i++) {
            const v = heldLightIntensity(spec, i * 0.013);
            lo = Math.min(lo, v); hi = Math.max(hi, v);
        }
        return hi - lo;
    };
    assert.ok(ranges(lantern) < ranges(torch));
    assert.equal(heldLightIntensity(null, 1), 0, 'sem item, sem luz');
});


test('a luz da mão permanece única e estável ao guardar, equipar e mergulhar', () => {
    const scene=new THREE.Scene(), camera=new THREE.PerspectiveCamera();
    const light=createHeldPointLight(THREE,scene);
    for(const [id,underwater,active] of [[ID.TORCH,false,true],[ID.STONE,false,false],[ID.MOFIM_LANTERN,false,true],[ID.TORCH,true,false]]){
        updateHeldPointLight(light,camera,id,underwater,1);
        assert.equal(light.intensity>0,active);
        assert.deepEqual(scene.children,[light]);
    }
});
