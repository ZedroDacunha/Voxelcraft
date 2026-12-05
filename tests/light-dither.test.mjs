import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.js';
import { configureTorchFlicker } from '../world-lighting-effects.js';

function patchedMaterial() {
    const material = new THREE.MeshLambertMaterial();
    configureTorchFlicker(material);
    // Simula o ciclo de compilação do three: o onBeforeCompile ganha o shader.
    material.onBeforeCompile({
        vertexShader: '#include <common>\n#include <color_vertex>',
        fragmentShader: '#include <common>\n#include <color_fragment>\n#include <emissivemap_fragment>',
        uniforms: {},
    });
    return material.userData.torchFlickerShader;
}

test('a iluminação dos blocos independe da posição do pixel na tela', () => {
    assert.doesNotMatch(patchedMaterial().fragmentShader, /gl_FragCoord/);
});

test('a luz da tocha e a chama da fornalha ainda modulam a cor do bloco', () => {
    const shader = patchedMaterial();
    assert.match(shader.fragmentShader, /vTorchInfluence \* torchFlicker/);
    assert.doesNotMatch(shader.fragmentShader, /diffuseColor\.rgb \*= torchFlicker/);
    assert.match(shader.fragmentShader, /vFurnaceFlame \* fireMask \* firePulse/);
    assert.match(shader.fragmentShader, /diffuseColor\.rgb \*= 1\.0 \+ vFurnaceFlame \* fireMask \* \(firePulse - 1\.0\)/);
});
