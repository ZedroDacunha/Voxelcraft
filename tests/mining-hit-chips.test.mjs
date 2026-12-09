// Lascas de cada batida de mineração: o farelo miúdo que salta da face atingida
// no instante discreto do golpe — antes de o bloco cair. Estes testes travam o
// contrato: emissão só no marco de fase do braço (o mesmo do som e do pulso da
// rachadura), origem no contato do raycast deslocada na normal, tamanho/contagem
// menores que a quebra, paleta fiel à face, luz do voxel vizinho, opção
// Partículas respeitada e pool sem alocação por lasca.
//
// Os números vêm de `HIT_CHIP_TUNING`/`planHitChips` — nada decorado aqui.

import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.js';

import {
    HIT_CHIP_TUNING, chipPaletteFor, createBreakParticleSystem, planHitChips,
} from '../world-break-particles.js';
import { NEUTRAL_SCENE_LIGHTS } from '../world-particle-lighting.js';
import { advanceHandAnimation, countStrikes, createHandAnimation } from '../world-hand-animation.js';
import { ID } from '../world-catalog.js';

function setup(enabled = () => true) {
    const scene = new THREE.Scene();
    const particles = createBreakParticleSystem({
        THREE,
        getScene: () => scene,
        getBlockColor: () => 0x745238,
        getImmersionAt: () => 0,
        isSolidAt: () => false,
        enabled,
        // As lascas desenham sem luzes da cena (`MeshBasicMaterial`), então a
        // irradiância vem daqui. Neutra de propósito: este arquivo trata de
        // cadência, origem, paleta e pool — quem testa a hora do dia e o breu da
        // caverna é `tests/break-particles-lighting.test.mjs`.
        getSceneLights: () => NEUTRAL_SCENE_LIGHTS,
    });
    return { scene, particles };
}
const PONTO = { x: 4.31, y: 7.0, z: 8.62 };

// ---------------------------------------------------------- cadência do golpe
test('lascas só no instante discreto da batida — nunca a cada quadro', () => {
    const hand = createHandAnimation();
    const emissoes = [];
    let faseAntes = hand.phase;
    for (let frame = 0; frame < 600; frame++) {
        advanceHandAnimation(hand, 1 / 60, { mining: true });
        const strikes = countStrikes(faseAntes, hand.phase);
        faseAntes = hand.phase;
        // Segurar o botão sem marco de golpe não emite nada: o plano só é
        // consultado quando `countStrikes` devolve o instante do impacto.
        if (strikes > 0) emissoes.push({ frame, plan: planHitChips({ strikes, toolMatch: false }) });
    }
    // Cadência do braço (π/9 s): jamais dois quadros seguidos emitindo.
    assert.ok(emissoes.length >= 25 && emissoes.length <= 32, `batidas em 10 s: ${emissoes.length}`);
    for (let i = 1; i < emissoes.length; i++) {
        assert.ok(emissoes[i].frame - emissoes[i - 1].frame >= 15,
            `emissão nos quadros ${emissoes[i - 1].frame} e ${emissoes[i].frame} seria por quadro`);
    }
    for (const { plan } of emissoes) {
        assert.ok(plan.count >= HIT_CHIP_TUNING.countMin && plan.count <= HIT_CHIP_TUNING.countMax,
            `plano fora de 3–6: ${plan.count}`);
    }
    // Ferramenta adequada morde mais: mais lascas e mais vivas.
    const certa = planHitChips({ strikes: 1, toolMatch: true });
    const limpa = planHitChips({ strikes: 1, toolMatch: false });
    assert.ok(certa.count > limpa.count, 'picareta na pedra lasca mais que a mão');
    assert.ok(certa.energy > limpa.energy);
    assert.ok(planHitChips({ strikes: 2, toolMatch: true }).count <= HIT_CHIP_TUNING.countMax - 1);
});

// ---------------------------------------------------- origem, tamanho e cone
test('lascas miúdas nascem no contato do raycast, deslocadas na normal', () => {
    const { scene, particles } = setup();
    const n = particles.spawnHitChips({ point: PONTO, nx: 0, ny: 1, nz: 0, type: ID.STONE, light: { sky: 1, block: 0 } });
    assert.ok(n >= HIT_CHIP_TUNING.countMin && n <= HIT_CHIP_TUNING.countMax, `nasceram ${n}`);
    assert.equal(scene.children.length, n);
    let maiorLasca = 0;
    for (const mesh of scene.children) {
        const escala = mesh.scale.x;
        maiorLasca = Math.max(maiorLasca, escala);
        assert.ok(escala >= HIT_CHIP_TUNING.scaleMin - 1e-9 && escala <= HIT_CHIP_TUNING.scaleMax + 1e-9,
            `escala ${escala} fora de 35–55%`);
        const dy = mesh.position.y - PONTO.y;
        assert.ok(dy >= HIT_CHIP_TUNING.offsetMin - 1e-9 && dy <= HIT_CHIP_TUNING.offsetMax + 1e-9,
            `offset na normal ${dy}: nunca presa dentro do voxel`);
        assert.ok(Math.hypot(mesh.position.x - PONTO.x, mesh.position.z - PONTO.z) <= 0.11,
            'o jitter é tangencial à face');
    }
    // A quebra completa solta estilhaços maiores que qualquer lasca de batida.
    particles.clear();
    particles.spawn(4, 7, 8, ID.STONE);
    let menorQuebra = Infinity;
    for (const mesh of scene.children) menorQuebra = Math.min(menorQuebra, mesh.scale.x);
    assert.ok(maiorLasca < menorQuebra, `lasca ${maiorLasca.toFixed(2)} < quebra ${menorQuebra.toFixed(2)}`);
});

test('cone curto para fora da normal, com gravidade e vida de 180–320 ms', () => {
    const { scene, particles } = setup();
    particles.spawnHitChips({ point: PONTO, nx: 1, ny: 0, nz: 0, type: ID.STONE, light: { sky: 1, block: 0 } });
    const antes = scene.children.map(m => m.position.x);
    particles.update(1 / 60);
    scene.children.forEach((mesh, i) => {
        assert.ok(mesh.position.x > antes[i], 'o primeiro passo sai pela normal +X');
    });
    for (let frame = 0; frame < Math.ceil(0.34 * 60); frame++) particles.update(1 / 60);
    assert.equal(particles.count, 0, 'nada sobra depois de 340 ms');
    assert.equal(scene.children.length, 0);
});

// ------------------------------------------------------------ configuração
test('opção Partículas desligada bloqueia as lascas imediatamente', () => {
    let on = true;
    const { scene, particles } = setup(() => on);
    assert.ok(particles.spawnHitChips({ point: PONTO, ny: 1, type: ID.STONE }) >= HIT_CHIP_TUNING.countMin);
    particles.clear();
    on = false;
    assert.equal(particles.spawnHitChips({ point: PONTO, ny: 1, type: ID.STONE }), 0);
    assert.equal(scene.children.length, 0, 'nada de lasca nova com Efeitos → Partículas off');
    on = true;
    assert.ok(particles.spawnHitChips({ point: PONTO, ny: 1, type: ID.STONE }) >= HIT_CHIP_TUNING.countMin);
});

// ------------------------------------------------------------------- luz/pool
test('cor acompanha skyLight+blockLight e o pool não aloca material por lasca', () => {
    const { scene, particles } = setup();
    const sol = { sky: 1, block: 0 };
    const luminancia = m => (m.color.r + m.color.g + m.color.b) / 3;

    particles.spawnHitChips({ point: PONTO, ny: 1, type: ID.STONE, light: sol });
    const clara = luminancia(scene.children[0].material);
    particles.clear();
    particles.spawnHitChips({ point: PONTO, ny: 1, type: ID.STONE, light: { sky: 0, block: 0 } });
    const escura = luminancia(scene.children[0].material);
    assert.ok(escura < clara * 0.35, `breu ${escura.toFixed(3)} vs sol ${clara.toFixed(3)}`);
    assert.ok(escura > 0, 'no breu a lasca existe, só acompanha a sombra');
    particles.clear();
    particles.spawnHitChips({ point: PONTO, ny: 1, type: ID.STONE, light: { sky: 0.05, block: 0.8 } });
    const tocha = scene.children[0].material.color;
    assert.ok(tocha.r > tocha.g && tocha.g > tocha.b, 'tocha esquenta a lasca');

    // Pool de fragmentos: cada lasca tem material próprio (a luz agora é por
    // fragmento, não por lote), mas o teto é o de uma batida e a morte devolve
    // malha, material e vetor ao reuso — em regime, nada é alocado.
    const fresco = setup();
    const vistos = new Set();
    // Satura o pool: uma batida sorteia 3 ou 4 lascas, então trinta batidas já
    // criaram todos os materiais que existirão (a prova não depende do sorteio).
    for (let rodada = 0; rodada < 30; rodada++) {
        fresco.particles.clear();
        fresco.particles.spawnHitChips({ point: PONTO, ny: 1, type: ID.STONE, light: sol });
        for (const mesh of fresco.scene.children) vistos.add(mesh.material);
    }
    const estavel = fresco.particles.materialCount;
    assert.ok(estavel <= HIT_CHIP_TUNING.countMax,
        `materiais além do teto de uma batida: ${estavel}`);
    assert.equal(vistos.size, estavel, 'o pool reusa os materiais que criou, um por fragmento');
    // A lasca morta devolve malha, material e vetor: o pool fica inteiro livre.
    fresco.particles.clear();
    assert.equal(fresco.particles.freeSlotCount, estavel, 'a morte devolve o fragmento ao pool');
    assert.equal(fresco.scene.children.length, 0);
    // Luz diferente não cria material: a cor é reescrita no que já existe.
    fresco.particles.spawnHitChips({ point: PONTO, ny: 1, type: ID.STONE, light: { sky: 0.05, block: 0.8 } });
    assert.equal(fresco.particles.materialCount, estavel, 'luz nova, nenhum material novo');
    for (const mesh of fresco.scene.children) {
        assert.ok(vistos.has(mesh.material), 'fragmento reciclado do pool, não recém-criado');
    }
    const geometria = fresco.scene.children[0].geometry;
    for (let frame = 0; frame < 12; frame++) fresco.particles.update(1 / 60);
    assert.equal(fresco.particles.materialCount, estavel, 'o update não aloca material');
    for (const mesh of fresco.scene.children) assert.equal(mesh.geometry, geometria, 'geometria única do pool');
});

// ------------------------------------------------------------------- paleta
test('paleta fiel à face atingida: topo da grama verde, minério com o tom do veio', () => {
    const topo = chipPaletteFor(ID.GRASS, 'top');
    const lado = chipPaletteFor(ID.GRASS, 'side');
    const terra = chipPaletteFor(ID.DIRT, 'top');
    assert.ok(topo.every(([r, g, b]) => g > r && g > b), 'o topo da grama lasca verde');
    assert.ok(!lado.every(([r, g, b]) => g > r && g > b), 'a lateral da grama não é só capim');
    assert.notDeepEqual(topo, terra, 'topo da grama difere da terra');

    const { scene, particles } = setup();
    let ciano = false;
    for (let rodada = 0; rodada < 6 && !ciano; rodada++) {
        particles.clear();
        particles.spawnHitChips({ point: PONTO, ny: 1, type: ID.DIAMOND_ORE, light: { sky: 1, block: 0 } });
        ciano = scene.children.some(m => m.material.color.b - m.material.color.r > 0.06);
    }
    assert.ok(ciano, 'a lasca do minério de diamante carrega o ciano do veio');
});
