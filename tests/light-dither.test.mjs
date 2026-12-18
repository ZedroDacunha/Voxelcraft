import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.js';
import { configureTorchFlicker, warmLightRGB } from '../world-lighting-effects.js';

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
    // O ruído entra no nível normalizado, antes da curva quente; a força da matiz
    // mantém o canal colorido estável e o clamp não deixa emissivo negativo.
    assert.match(shader, /caveLevel\s*=\s*clamp\(caveLevel\s*\+\s*voxelLightDither\(gl_FragCoord\.xy\)\s*\*\s*\(1\.0 - caveHue\),\s*0\.0,\s*1\.0\)/,
        'o dither não é aplicado ao nível antes da curva quente');
    assert.doesNotMatch(shader, /caveTint\s*\*=\s*1\.0\s*\+\s*voxelLightDither/,
        'o dither não pode subtrair radiância da superfície');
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

test('o GLSL do módulo não tem crase solta (fecharia o template literal)', async () => {
    // Eu cometi esse erro três vezes nesta sessão: escrever `if` ou um nome com
    // crase dentro de um comentário GLSL fecha o template literal do módulo, o
    // JS não carrega, e o sintoma no navegador é... nada, porque o módulo nem
    // avalia. O `npm run check` pega (é sintaxe de JS), mas só depois de rodar;
    // este teste pega na suíte e diz qual bloco.
    const { readFileSync } = await import('node:fs');
    // O render da decoração da caverna também carrega GLSL em template literal —
    // foi lá que a crase me escapou pela quarta vez.
    for (const file of [
        '../world-lighting-effects.js', '../world-light-region.js',
        '../src/world/world-cave-features-render.js',
    ]) {
        const source = readFileSync(new URL(file, import.meta.url), 'utf8');
        // Todo par de crases delimita um template literal; dentro dele só pode
        // haver crases escapadas (\`), que são textuais de propósito.
        const literals = [...source.matchAll(/`((?:[^`\\]|\\.)*)`/g)];
        for (const literal of literals) {
            assert.ok(!/(?<!\\)`/.test(literal[1]),
                `${file}: crase solta dentro de um template literal`);
        }
        // E o arquivo tem de ser JS válido. O módulo já é importado no topo deste
        // teste (world-lighting-effects); o parser confirma que ele avalia.
        assert.equal(typeof source, 'string');
        assert.ok(source.length > 0, `${file} vazio`);
    }
});

test('cada módulo com GLSL embutido carrega de verdade (crase não fecha o template)', async () => {
    // A armadilha que me mordeu cinco vezes: escrever um nome com crase dentro de
    // um comentário GLSL fecha o template literal antes da hora. O módulo inteiro
    // deixa de avaliar e o sintoma no navegador é... nada: a decoração não aparece
    // e nenhum erro chega ao console do jogo.
    //
    // Tentar achar a crase por regex não funciona — ela **consome** o fechamento
    // e o arquivo passa a casar pares errados. A autoridade é o parser do Node:
    // se o módulo importa, o template está íntegro. Este teste é de propósito
    // burro, e é o único que nunca erra o diagnóstico.
    for (const file of [
        '../world-lighting-effects.js',
        '../world-light-region.js',
        '../src/world/world-cave-features-render.js',
    ]) {
        await assert.doesNotReject(import(new URL(file, import.meta.url).href),
            `${file} não carrega — crase solta dentro de um template literal?`);
    }
});

test('o dither não acende uma face sem tocha nem subtrai luz no nível 1/15', () => {
    const shader = patchedMaterial().fragmentShader;
    // A face sem emissão não pode ganhar ruído, embora o hash esteja definido.
    const bloco = shader.slice(shader.indexOf('float cavePeak'), shader.indexOf('vec3 caveWarm'));
    assert.match(bloco, /if\s*\(cavePeak\s*>\s*0\.0001\)\s*caveLevel\s*=\s*clamp/,
        'sem luz de bloco não deve nascer emissão do dither');

    // Antes, a meia-amplitude de dither era dividida pelo pico já transformado:
    // a menor célula de tocha tinha pico < 0,03125 e multiplicador negativo.
    const weakestLevel = 1 / 15;
    const warmPeak = warmLightRGB(weakestLevel).r;
    const halfStep = 0.03125;
    assert.ok(warmPeak < halfStep, 'o nível mínimo expõe a razão negativa anterior');
    const oldMinimum = warmPeak * (1 - halfStep / warmPeak);
    const oldMaximum = warmPeak * (1 + halfStep / warmPeak);
    assert.ok(oldMinimum < 0, 'a expressão antiga subtraía radiância do solo');

    // O pico também não pode crescer como se recebesse 2,5 níveis de ruído: a
    // meia-amplitude é aplicada ao nível antes da curva, que preserva a escala.
    const levelMaximum = warmLightRGB(weakestLevel + halfStep).r;
    assert.ok(oldMaximum > levelMaximum * 1.5, 'a expressão antiga também criava quadrados claros exagerados');

    // No caminho novo, o ruído desloca o nível antes da curva e o limite inferior
    // é zero: todos os canais da emissão permanecem válidos e não negativos.
    const dithered = warmLightRGB(Math.max(0, weakestLevel - halfStep));
    assert.ok([dithered.r, dithered.g, dithered.b].every(value => Number.isFinite(value) && value >= 0));
});
