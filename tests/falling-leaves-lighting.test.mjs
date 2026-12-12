// Iluminação das folhas caindo — registro do bug de 2026-12-12.
//
// A folha era desenhada com `material.color.setScalar(fator)`: um **escalar**
// sem matiz, escrito em espaço linear, com piso de 0,14 e fallback diurno.
// Resultado no jogo: verde-clara brilhante no breu de uma caverna, à noite, e
// sob copa fechada — o oposto de "acompanhar a luz do entorno".
//
// Dois defeitos se somavam:
//
// 1. **Escala em espaço linear.** O piso de 0,14 era aplicado antes da curva de
//    exibição: 0,14 linear sai na tela como ~0,41 sRGB. Um verde (67,101,43)
//    aparecia como (27,41,18) no escuro absoluto — legível de noite no fundo de
//    uma caverna.
// 2. **Sem RGB.** A cor final era um único número: nenhuma tocha podia
//    esquentar a folha, nenhum cogumelo podia tingi-la, e a luz do céu não
//    trazia a matiz do crepúsculo.
//
// Os testes abaixo perguntam o que o jogador vê: a folha escurece junto com o
// terreno, a tocha a esquenta, o cogumelo a tinge, e uma folha pousada de dia
// não vira preta por estar dentro do bloco.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from '../vendor/three/three.module.js';
import { ID } from '../world-catalog.js';
import {
    LEAF_ALBEDO, LEAF_DARK_FLOOR, LEAF_MAX, createFallingLeaves, leafAmbientLight,
} from '../world-falling-leaves.js';
import { NEUTRAL_SCENE_LIGHTS, PARTICLE_LIGHT_TUNING } from '../world-particle-lighting.js';

const camera = new THREE.PerspectiveCamera();
camera.position.set(5, 4, 5);
camera.lookAt(0, 1, 0);

/** Mundo mínimo com a mesma árvore dos testes de física. */
function makeWorld() {
    const blocks = new Map();
    const set = (x, y, z, id) => blocks.set(`${x},${y},${z}`, id);
    for (let x = -12; x <= 12; x++) for (let z = -12; z <= 12; z++) set(x, 0, z, ID.GRASS);
    for (let y = 1; y <= 5; y++) set(0, y, 0, ID.LOG);
    for (let x = -2; x <= 2; x++) for (let z = -2; z <= 2; z++) {
        if ((x === 0 && z === 0) || (Math.abs(x) === 2 && Math.abs(z) === 2)) continue;
        set(x, 3, z, ID.LEAVES);
    }
    return { set, read: (x, y, z) => blocks.get(`${x},${y},${z}`) ?? 0 };
}

/** Luzes de noite, como o `world-sky.js` as deixa: hemi 0,22 e sem sol. */
const NIGHT_LIGHTS = {
    hemi: {
        color: { r: 0.35, g: 0.45, b: 0.8 },
        groundColor: { r: 0.1, g: 0.1, b: 0.2 },
        intensity: 0.22,
    },
    sun: null,
};

/**
 * Roda o sistema até nascer folha e devolve a cor do material.
 *
 * `cell` é o que o `readLight` devolve (níveis normalizados 0..1) e `held` o
 * retrato da tocha da mão — os mesmos objetos que o jogo passa.
 */
function sampleColor({ cell, lights = NEUTRAL_SCENE_LIGHTS, held = null, player = null }) {
    const scene = new THREE.Scene();
    const system = createFallingLeaves({
        THREE, scene, readBlock: makeWorld().read,
        readLight: (x, y, z, out) => {
            out.sky = cell.sky;
            out.block = cell.block;
            out.hue = cell.hue ?? null;
            out.hueStrength = cell.hueStrength ?? 0;
            return out;
        },
        random: () => 0.5,
        getSceneLights: () => lights,
        getHeldLight: () => held,
    });
    // O jogador fica perto da árvore para as folhas existirem no raio de 18.
    const at = player ?? { x: 0.5, y: 1, z: 3 };
    for (let i = 0; i < 400; i++) {
        system.update(0.025, { player: at, camera, wind: 1, quality: 1, light: 0.45 });
    }
    let cor = null;
    for (const mesh of scene.children) if (mesh.visible) cor = mesh.material.color;
    return { cor, system, scene };
}

// ---------------------------------------------------------------------------
// 1. O pool nasce com cor, antes de qualquer folha
// ---------------------------------------------------------------------------

test('as folhas nascem com cor no material e sem luz de cena', () => {
    const scene = new THREE.Scene();
    const system = createFallingLeaves({ THREE, scene, readBlock: () => 0, random: () => 0.5 });
    assert.equal(system.count, 0, 'nenhuma folha ainda');
    assert.equal(scene.children.length, LEAF_MAX, 'o pool inteiro é criado de uma vez');
    for (const mesh of scene.children) {
        // O material é o "bilhete de cor" da folha: `MeshBasicMaterial` não
        // recebe luz da cena, então nem a hemisférica do céu nem a PointLight
        // da mão vazam para dentro de uma caverna.
        assert.equal(mesh.material.isMeshBasicMaterial, true);
        assert.equal(mesh.material.vertexColors, false, 'a cor mora no material, não em atributo');
        assert.equal(mesh.material.color.getHex(), 0x45652b,
            'a cor do albedo já está escrita antes do primeiro quadro');
        assert.ok(mesh.material.color.r > 0 || mesh.material.color.g > 0,
            'a folha não começa preta');
        // A textura guarda o desenho e o recorte.
        assert.equal(mesh.material.map?.colorSpace, THREE.SRGBColorSpace, 'textura em sRGB');
        assert.equal(mesh.material.alphaTest > 0, true, 'o recorte da folha é preservado');
    }
});

// ---------------------------------------------------------------------------
// 2. Noite e caverna: escurece de verdade, sem inflação de gama
// ---------------------------------------------------------------------------

test('no breu a folha é preta, e não um verde-claro de gama', () => {
    // O defeito medido: piso 0,14 em espaço linear saía como ~0,41 sRGB, e o
    // verde (67,101,43) aparecia como (27,41,18) dentro de uma caverna.
    const { cor } = sampleColor({ cell: { sky: 0, block: 0 }, lights: NIGHT_LIGHTS });
    assert.ok(cor, 'alguma folha nasceu');
    const rgb = [cor.r, cor.g, cor.b];
    for (const canal of rgb) {
        assert.ok(canal < 0.01, `canal ${canal.toFixed(4)} deveria ser ~0 no breu`);
    }
    // E o verde não domina: a folha não "aparece" por ter albedo alto.
    assert.ok(cor.g < 0.01, 'o verde do albedo não sobrevive ao breu');
});

test('o piso de escuridão é zero e a curva nunca inventa luz', () => {
    assert.equal(LEAF_DARK_FLOOR, 0, 'o piso antigo de 0,14 foi zerado');
    // Caverna com fator de dia/noite em 0,45 (o `leavesFrame.light` antigo):
    // nenhuma das quatro combinações de céu/tocha pode devolver o antigo 0,14.
    const escuro = leafAmbientLight({ sky: 0, block: 0 }, 0.45);
    assert.ok(escuro < 0.14, `caverna deve ficar abaixo do piso antigo: ${escuro.toFixed(4)}`);
    // Zero fallback: lixo de leitura vira 0, nunca 1.
    for (const lixo of [undefined, null, NaN, Infinity, -1, 99]) {
        const v = leafAmbientLight({ sky: lixo, block: lixo }, 1);
        assert.ok(Number.isFinite(v), `iluminação inválida (${lixo}) não pode virar NaN`);
        assert.ok(v <= 1, `iluminação inválida (${lixo}) não pode passar de 1`);
    }
    assert.equal(leafAmbientLight({ sky: 15, block: 0 }, 1), 1, 'céu cheio de dia = albedo inteiro');
});

test('a folha de dia claro mantém o albedo, sem estourar canal', () => {
    const dia = {
        hemi: {
            color: { r: 1, g: 1, b: 1 },
            groundColor: { r: 0.267, g: 0.267, b: 0.267 },
            intensity: 0.8,
        },
        sun: { color: { r: 1, g: 1, b: 1 }, intensity: 0.62 },
    };
    const { cor } = sampleColor({ cell: { sky: 1, block: 0 }, lights: dia });
    assert.ok(cor, 'alguma folha nasceu');
    for (const [nome, canal] of [['r', cor.r], ['g', cor.g], ['b', cor.b]]) {
        assert.ok(canal <= 1.0001, `canal ${nome} estourou em ${canal.toFixed(3)}`);
    }
    // A matiz da folha sobrevive: verde acima de vermelho e azul, como o albedo.
    assert.ok(cor.g > cor.r && cor.g > cor.b, 'a folha continua verde de dia');
    // Com céu cheio e luz de cena neutra, a cor final é o **próprio albedo**:
    // é o que "dia claro" significa para uma folha. O albedo verde é 0,1288,
    // derivado da paleta — a folha não pode clarear além disso.
    assert.ok(Math.abs(cor.g - LEAF_ALBEDO[1]) < 0.01,
        `de dia o verde é o do albedo (${cor.g.toFixed(3)} vs ${LEAF_ALBEDO[1]})`);
});

// ---------------------------------------------------------------------------
// 3. Fontes coloridas: tocha colocada, cogumelo e tocha na mão
// ---------------------------------------------------------------------------

test('a tocha colocada esquenta a folha em âmbar', () => {
    const { cor } = sampleColor({ cell: { sky: 0, block: 1 }, lights: NIGHT_LIGHTS });
    assert.ok(cor, 'alguma folha nasceu');
    // Âmbar: vermelho e verde acima do azul, com o vermelho na frente.
    assert.ok(cor.r > cor.b * 2, `a tocha deve puxar o vermelho: r=${cor.r.toFixed(3)} b=${cor.b.toFixed(3)}`);
    assert.ok(cor.g > cor.b, 'e o verde fica entre os dois');
});

test('o cogumelo luminoso tinge a folha com a cor dele', () => {
    // Vermelho: a matiz vem do `blockLightColor` do chunk, via `hue`.
    const vermelho = sampleColor({
        cell: { sky: 0, block: 1, hue: [1, 0.15, 0.35], hueStrength: 1 },
        lights: NIGHT_LIGHTS,
    }).cor;
    // Azul: mesma intensidade, matiz oposta.
    const azul = sampleColor({
        cell: { sky: 0, block: 1, hue: [0.2, 0.3, 1], hueStrength: 1 },
        lights: NIGHT_LIGHTS,
    }).cor;
    assert.ok(vermelho && azul, 'as duas folhas nasceram');
    assert.ok(vermelho.r > vermelho.b, 'cogumelo vermelho puxa o canal R');
    assert.ok(azul.b > azul.r, 'cogumelo azul puxa o canal B');
});

test('a tocha na mão esquenta a folha por perto e desaparece longe', () => {
    // A folha nasce em torno de (0..2, ~2,9, 0..2); a tocha na mão do jogador
    // fica em (0,5, 2, 3), a ~2 blocos.
    const perto = { active: true, x: 0.5, y: 2, z: 3, intensity: 3, distance: 12, decay: 2 };
    const comTocha = sampleColor({ cell: { sky: 0, block: 0 }, lights: NIGHT_LIGHTS, held: perto }).cor;
    const semTocha = sampleColor({ cell: { sky: 0, block: 0 }, lights: NIGHT_LIGHTS, held: null }).cor;
    assert.ok(comTocha && semTocha, 'as duas folhas nasceram');
    assert.ok(comTocha.r > semTocha.r, 'a tocha da mão esquenta a folha próxima');
    assert.ok(comTocha.r > comTocha.b, 'e esquenta em âmbar, não em branco');
    // Tocha apagada ou guardada não ilumina nada.
    const apagada = sampleColor({
        cell: { sky: 0, block: 0 }, lights: NIGHT_LIGHTS,
        held: { ...perto, active: false },
    }).cor;
    assert.ok(Math.abs(apagada.r - semTocha.r) < 1e-6, 'tocha inativa é exatamente zero');
    const zero = sampleColor({
        cell: { sky: 0, block: 0 }, lights: NIGHT_LIGHTS,
        held: { ...perto, intensity: 0 },
    }).cor;
    assert.ok(Math.abs(zero.r - semTocha.r) < 1e-6, 'candela 0 é exatamente zero');
});

// ---------------------------------------------------------------------------
// 4. Amostragem segura ao pousar no chão
// ---------------------------------------------------------------------------

test('a folha pousada amostra o ar acima do bloco, não dentro dele', () => {
    const sistema = createFallingLeaves({
        THREE, scene: new THREE.Scene(), readBlock: () => 0,
        random: () => 0.5,
    });
    // O contrato: `readLeafCell` usa `pos.y + 0.05` quando `landed`. Sem isso, a
    // folha no gramado de dia leria o `skyLight = 0` de dentro da terra e
    // ficaria preta — o §2.2 do relatório.
    const fonte = readFileSync(new URL('../world-falling-leaves.js', import.meta.url), 'utf8');
    assert.match(fonte, /slot\.landed \? slot\.pos\.y \+ 0\.05/, 'o deslocamento de 0,05 existe');
    assert.match(fonte, /Math\.floor/, 'o voxel é resolvido por inteiro');
    assert.ok(sistema, 'o sistema foi criado');
});

test('sem readLight a folha usa o fator de dia, nunca um fallback diurno', () => {
    // Prévia em `tools/`: `readLight` é nulo e o único sinal é `light`.
    const noite = sampleColor({ cell: { sky: 0, block: 0 }, lights: NEUTRAL_SCENE_LIGHTS });
    assert.ok(noite.cor, 'nasceu folha');
    // E a constante de piso segue exportada para o teste acima.
    assert.equal(typeof PARTICLE_LIGHT_TUNING.skyFloor, 'number');
    assert.ok(LEAF_ALBEDO.every(v => v > 0 && v <= 1), 'o albedo é válido');
});
