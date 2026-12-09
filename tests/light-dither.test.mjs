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

// A MELHORIA-20261127-antibandas-de-luz pede um dither de **posição** para
// mascarar o degrau entre os 16 níveis de luz. O pin anterior proibia
// `gl_FragCoord`; a bandeira é que a iluminação não pode depender da posição
// **do objeto** (o que quebraria o smooth lighting e a estabilidade ao andar) —
// um hash da posição da tela, por pixel, é justamente o que a melhoria descreve.
test('o degrau de 16 níveis é mascarado por um dither de posição da tela', () => {
    const shader = patchedMaterial().fragmentShader;
    // Hash da posição do pixel — não do vértice nem da geometria.
    assert.match(shader, /fract\(sin\(dot\(fragCoord, vec2\(12\.9898, 78\.233\)\)\) \* 43758\.5453\)/,
        'sem hash da posição da tela');
    assert.match(shader, /voxelLightDither\(gl_FragCoord\.xy\)/, 'o dither não usa a posição do pixel');
    // Meio nível de luz (1/16 ÷ 2 = 0,03125): mascara o degrau sem inventar ruído.
    assert.match(shader, /\* 0\.0625/, 'a amplitude não é metade de um nível');
    // Media do hash medida: sem correção, o caminho quente ganharia viés.
    assert.match(shader, /n - 0\.4995/, 'o dither não é centrado na média do hash');
    // A bioluminescência é estável por definição: o dither não pode chegar nela.
    assert.match(shader, /\* \(1\.0 - caveHue\)/, 'o dither não está restrito ao canal quente');
    // E modula só a intensidade: a matiz não pode ser reescrita pelo ruído.
    assert.match(shader, /caveTint \*= 1\.0 \+ voxelLightDither/, 'o dither não é só de intensidade');
});

test('a iluminação não depende da posição do objeto no mundo', () => {
    const shader = patchedMaterial().fragmentShader;
    // Nada de world position, normal ou coordenada de textura no ruído: o mesmo
    // bloco tem de ter o mesmo brilho médio em qualquer lugar.
    assert.doesNotMatch(shader, /voxelLightDither\([^)]*(worldPosition|vMapUv|vUv|normal)/);
});

test('a luz da tocha e a chama da fornalha ainda modulam a cor do bloco', () => {
    const shader = patchedMaterial();
    assert.match(shader.fragmentShader, /vTorchInfluence \* torchFlicker/);
    assert.doesNotMatch(shader.fragmentShader, /diffuseColor\.rgb \*= torchFlicker/);
    assert.match(shader.fragmentShader, /vFurnaceFlame \* fireMask \* firePulse/);
    assert.match(shader.fragmentShader, /diffuseColor\.rgb \*= 1\.0 \+ vFurnaceFlame \* fireMask \* \(firePulse - 1\.0\)/);
});
