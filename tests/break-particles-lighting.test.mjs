// Luz dinâmica das partículas de quebra e das lascas de batida.
//
// Estes testes travam o contrato de [[world-particle-lighting.js]] +
// [[world-break-particles.js]] e a regressão de
// [[BUG-20261209-particulas-claras-caverna-fechada]]: o fragmento desenha com
// `MeshBasicMaterial` (nenhuma luz da cena chega nele), então **toda** a luz é
// calculada aqui — e ela tem de dar o mesmo número que a parede de onde o
// fragmento saiu.
//
// Três cuidados de método:
// - as luzes da cena vêm do **céu real do jogo** (`createWorldSkySystem`), não de
//   números inventados: meio-dia, crepúsculo e noite são os valores que o
//   terreno Lambert recebe naquele instante, com chuva e mergulho inclusive;
// - a referência da parede é recalculada no teste a partir da fórmula do
//   `world-mesher.js` (cujo piso/vão são lidos do fonte) e do `BRDF_Lambert` do
//   three r160 — se o pool divergir, aparece;
// - quando o assunto é a **tonalidade da luz**, o albedo é branco (a cor do
//   material passa a ser exatamente o vetor de luz); quando o assunto é a
//   paleta, compara-se com a cor base pura que o pool guarda.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from '../vendor/three/three.module.js';

import {
    chipPaletteFor, createBreakParticleSystem, HIT_CHIP_TUNING,
} from '../world-break-particles.js';
import {
    brightestExposedLight, heldTorchWarmthAt, NEUTRAL_SCENE_LIGHTS,
    PARTICLE_LIGHT_TUNING, particleLightInto, sceneAmbientInto,
} from '../world-particle-lighting.js';
import {
    TORCH_FLICKER, warmLightRGB, WARM_LIGHT_GLSL, WARM_LIGHT_WEIGHT,
} from '../world-lighting-effects.js';
import { createWorldSkySystem } from '../world-sky.js';
import { heldLightFor, heldLightIntensity } from '../world-point-lights.js';
import { sampleVoxelLight } from '../src/world/world-lighting.js';
import { clamp01, mulberry32, smoothstep } from '../world-math.js';
import { ID } from '../world-catalog.js';
import { readCoreSource } from './helpers/core-source.mjs';

const ler = arquivo => readFileSync(new URL(`../${arquivo}`, import.meta.url), 'utf8');
const luminancia = cor => 0.2126 * cor.r + 0.7152 * cor.g + 0.0722 * cor.b;
/** `BRDF_Lambert` do three r160: `RECIPROCAL_PI * diffuseColor`. */
const RECIPROCAL_PI = 1 / Math.PI;
const TEMPO = 12.5;
const PONTO = { x: 4.5, y: 7.0, z: 8.5 };
const SOL_ESPEC = heldLightFor(ID.TORCH);
/** Horas do dia do `world-clock.js`: 0,25 é o meio-dia, 0 o sol no horizonte. */
const HORA = Object.freeze({ MANHA: 0.03, MEIO_DIA: 0.25, POENTE: 0.5, NOITE: 0.75 });

// O piso e o vão do canal celeste não são deste arquivo: são os do mesher. Se
// alguém mexer lá, a partícula tem de acompanhar — e este teste cobra.
const [, PISO_MESHER, VAO_MESHER] = ler('src/world/world-mesher.js')
    .match(/ao \* \(([\d.]+) \+ sky \* ([\d.]+)\)/);

/** sRGB 0..1 → linear, pelo próprio three (nada de curva decorada aqui). */
function srgbParaLinear(value) {
    return new THREE.Color().setRGB(value, value, value, THREE.SRGBColorSpace).r;
}

/** 8 bits na tela: o que o jogador vê depois da codificação sRGB de saída. */
function naTela(cor) {
    return [cor.getHex() >> 16 & 255, cor.getHex() >> 8 & 255, cor.getHex() & 255];
}

/**
 * O céu real do jogo numa hora do dia: devolve as luzes que o terreno recebe
 * (`HemisphereLight` + `DirectionalLight`) e o estado do ciclo.
 */
function ceuReal(worldTime, { underwater = false, rainIntensity = 0 } = {}) {
    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0, 1, 100);
    scene.background = new THREE.Color();
    const sky = createWorldSkySystem({
        THREE, clamp01, smoothstep, mulberry32, skyColor: 0x87ceeb,
        renderDistance: 8, chunkSize: 16,
    });
    sky.create(scene);
    const hemi = new THREE.HemisphereLight();
    const sun = new THREE.DirectionalLight();
    sky.update({
        scene, camera: new THREE.PerspectiveCamera(), hemiLight: hemi, sunLight: sun,
        worldTime, underwater, rainIntensity,
    });
    return { lights: { hemi, sun }, hemi, sun, sky };
}

/**
 * Irradiância média que um cubo girando no ar recebe das luzes da cena, já no
 * espaço de um material sem luzes: hemisférica na média das seis orientações
 * (`0.5·dotNL + 0.5` → 0.5) e sol/lua com o peso do hemisfério visível, tudo
 * vezes o `1/π` do `BRDF_Lambert`.
 */
function irradianciaMedia(lights) {
    const { hemiMix, sunWeight } = PARTICLE_LIGHT_TUNING;
    const hemi = lights.hemi, sun = lights.sun;
    const meio = (a, b) => a + (b - a) * hemiMix;
    return {
        r: (meio(hemi.groundColor.r, hemi.color.r) * hemi.intensity + sun.color.r * sun.intensity * sunWeight) * RECIPROCAL_PI,
        g: (meio(hemi.groundColor.g, hemi.color.g) * hemi.intensity + sun.color.g * sun.intensity * sunWeight) * RECIPROCAL_PI,
        b: (meio(hemi.groundColor.b, hemi.color.b) * hemi.intensity + sun.color.b * sun.intensity * sunWeight) * RECIPROCAL_PI,
    };
}

/**
 * A parede de referência: `world-mesher.js` grava `vColor = ao * (piso + sky*vão)`
 * e o material é Lambert, então a face termina em `albedo × vColor × irradiância`.
 * Um fragmento solto não tem canto para ocluir (`ao = 1`) e gira no ar.
 */
function luzDaParede(albedoLinear, skyNormalizado, lights) {
    const { skyFloor, skySpan } = PARTICLE_LIGHT_TUNING;
    const shade = skyFloor + skySpan * skyNormalizado;
    const irr = irradianciaMedia(lights);
    return { r: albedoLinear.r * shade * irr.r, g: albedoLinear.g * shade * irr.g, b: albedoLinear.b * shade * irr.b };
}

/**
 * Sistema de partículas sobre um mundo de luz de brinquedo.
 *
 * `skyAt`/`blockAt` devolvem o nível 0..15 do voxel (a escala dos chunks) e
 * `solidAt` diz se a face está selada. `clock`, `held` e `lights` são objetos
 * vivos: o mundo muda entre quadros sem recriar o sistema.
 */
function makeSystem({
    skyAt = () => 15,
    blockAt = () => 0,
    solidAt = () => false,
    lights = null,
    blockColor = 0xffffff,
    enabled = () => true,
    three = THREE,
} = {}) {
    const scene = new THREE.Scene();
    const cell = { sky: 0, block: 0 };
    const clock = { value: TEMPO };
    const held = { active: false, x: 0, y: 0, z: 0, intensity: 0, distance: SOL_ESPEC.distance, decay: SOL_ESPEC.decay };
    const chamadas = { luzes: 0 };
    const readLight = (x, y, z, out) => sampleVoxelLight(x, y, z, (vx, vy, vz) => {
        cell.sky = skyAt(vx, vy, vz);
        cell.block = blockAt(vx, vy, vz);
        return cell;
    }, out);
    const particles = createBreakParticleSystem({
        THREE: three,
        getScene: () => scene,
        getBlockColor: () => blockColor,
        getImmersionAt: () => 0,
        isSolidAt: solidAt,
        enabled,
        readLight,
        getSceneLights: () => { chamadas.luzes += 1; return lights; },
        getHeldLight: () => held,
        getTime: () => clock.value,
    });
    /** Acende a tocha da mão a `distancia` blocos de `(x, y, z)`. */
    function tochaNaMao(x, y, z, distancia = 1, time = clock.value) {
        held.active = true;
        held.x = x + distancia; held.y = y; held.z = z;
        held.intensity = heldLightIntensity(SOL_ESPEC, time);
        return held;
    }
    function apagarTocha() { held.active = false; held.intensity = 0; }
    return { scene, particles, clock, held, lights, readLight, chamadas, tochaNaMao, apagarTocha };
}

/** A malha de um fragmento: a cena pode ganhar luzes de teste no caminho. */
function malhas(mundo) {
    return mundo.scene.children.filter(filho => filho.material?.color);
}

/** Quebra um bloco de albedo branco: a cor do material é o próprio vetor de luz. */
function luzDe(mundo, x = 4, y = 7, z = 8) {
    mundo.particles.spawn(x, y, z, ID.STONE);
    return malhas(mundo)[0].material.color;
}

// ------------------------------------------------- paridade com a parede (bug)
test('a partícula é a parede: mesma curva do mesher, mesma irradiância da cena', () => {
    assert.equal(PARTICLE_LIGHT_TUNING.skyFloor, Number(PISO_MESHER),
        `o piso celeste tem de ser o do world-mesher.js (${PISO_MESHER})`);
    assert.equal(PARTICLE_LIGHT_TUNING.skySpan, Number(VAO_MESHER),
        `o vão celeste tem de ser o do world-mesher.js (${VAO_MESHER})`);

    const branco = { r: 1, g: 1, b: 1 };
    for (const [hora, worldTime] of Object.entries(HORA)) {
        const { lights } = ceuReal(worldTime);
        for (const [cenario, nivel] of [['caverna fechada', 0], ['superfície', 15]]) {
            const mundo = makeSystem({ lights, skyAt: () => nivel });
            const cor = luzDe(mundo).clone();
            const parede = luzDaParede(branco, nivel / 15, lights);
            for (const canal of ['r', 'g', 'b']) {
                assert.ok(Math.abs(cor[canal] - parede[canal]) < 1e-6,
                    `${hora} ${cenario}: ${canal} ${cor[canal].toFixed(5)} ≠ parede ${parede[canal].toFixed(5)}`);
            }
        }
    }
});

test('caverna fechada sem tocha não é clara em nenhuma hora do dia', () => {
    // A regressão: com um piso fixo de 0.20 e a paleta em sRGB cru, o farelo
    // saía 2,5× mais claro que a parede ao meio-dia e ~14× à noite.
    const noite = ceuReal(HORA.NOITE);
    const mundo = makeSystem({ lights: noite.lights, skyAt: () => 0, blockAt: () => 0 });
    const cor = luzDe(mundo).clone();
    assert.ok(luminancia(cor) < 0.003, `breu da noite: ${luminancia(cor).toFixed(5)} ainda é claro`);
    // À noite a parede é quase preta; ao meio-dia ela recebe o sol indireto.
    const dia = ceuReal(HORA.MEIO_DIA);
    const mundoDia = makeSystem({ lights: dia.lights, skyAt: () => 0, blockAt: () => 0 });
    const corDia = luzDe(mundoDia).clone();
    assert.ok(luminancia(corDia) < 0.05, `breu do meio-dia: ${luminancia(corDia).toFixed(5)}`);
    assert.ok(luminancia(corDia) > luminancia(cor) * 4, 'a caverna acompanha a hora do dia');
    // E continua sendo o breu da pedra, não preto de bug: a lua e o céu difuso
    // existem, então há um resto azulado — exatamente o da parede.
    assert.ok(cor.b > cor.r, 'o resto de luz na caverna é frio, como a parede');
    const parede = luzDaParede({ r: 1, g: 1, b: 1 }, 0, noite.lights);
    assert.ok(Math.abs(luminancia(cor) - luminancia(parede)) < 1e-6, 'é o número da parede, não um piso próprio');

    // As lascas do mesmo cenário: a paleta em linear, não em sRGB cru.
    mundo.particles.clear();
    mundo.particles.spawnHitChips({ point: PONTO, ny: 1, type: ID.STONE, strikes: 1, toolMatch: true });
    assert.ok(mundo.scene.children.length >= HIT_CHIP_TUNING.countMin, 'as lascas nasceram');
    for (const mesh of malhas(mundo)) {
        assert.ok(luminancia(mesh.material.color) < 0.0025,
            `lasca clara no breu: ${naTela(mesh.material.color)}`);
    }
});

test('nenhuma luz da cena vaza para o fragmento: material básico, sem vertexColors', () => {
    const { lights } = ceuReal(HORA.NOITE);
    const mundo = makeSystem({ lights, skyAt: () => 0 });
    const semVazamento = luzDe(mundo).clone();
    const material = malhas(mundo)[0].material;
    assert.ok(material.isMeshBasicMaterial,
        'só MeshBasicMaterial: a hemisférica/direcional e a PointLight da mão não chegam');
    assert.equal(material.vertexColors, false, 'a cor vem do material, não de atributo');
    assert.equal(material.emissive, undefined, 'material básico não tem emissivo próprio');
    assert.equal(material.map, null, 'e não há textura para trazer luz de outro lugar');
    mundo.particles.clear();

    // Luzes fortes jogadas na cena (mas fora do retrato que o pool lê): se o
    // material recebesse luz da cena, a caverna fechada acenderia.
    mundo.scene.add(new THREE.HemisphereLight(0xffffff, 0xffffff, 5));
    mundo.scene.add(new THREE.DirectionalLight(0xffffff, 8));
    mundo.scene.add(new THREE.AmbientLight(0xffffff, 3));
    mundo.scene.add(new THREE.PointLight(0xffcf87, 40, 30, 1));
    const comLuzesNaCena = luzDe(mundo).clone();
    for (const canal of ['r', 'g', 'b']) {
        assert.ok(Math.abs(comLuzesNaCena[canal] - semVazamento[canal]) < 1e-9,
            `a cena vazou luz pelo canal ${canal}`);
    }
});

test('sem as luzes da cena o canal celeste é escuro — nunca um fallback diurno', () => {
    assert.deepEqual(sceneAmbientInto(null, { r: 0, g: 0, b: 0 }), { r: 0, g: 0, b: 0 });
    assert.deepEqual(sceneAmbientInto({ hemi: null, sun: null }, { r: 0, g: 0, b: 0 }), { r: 0, g: 0, b: 0 });
    // `skyLight` 15 no voxel (superfície) sem luzes na cena: o fragmento não
    // inventa sol. Antes do ajuste, o piso fixo devolvia 0.20 aqui.
    const mundo = makeSystem({ lights: null, skyAt: () => 15 });
    const cor = luzDe(mundo).clone();
    assert.equal(luminancia(cor), 0, `fallback diurno: ${luminancia(cor)}`);
    // As luzes neutras dos testes valem exatamente 1: o canal celeste fica sendo
    // só a curva do mesher, sem hora do dia.
    assert.deepEqual(sceneAmbientInto(NEUTRAL_SCENE_LIGHTS, { r: 0, g: 0, b: 0 }), { r: 1, g: 1, b: 1 });
});

test('leitura de luz fora dos limites, ausente ou não propagada vira 0', () => {
    const { lights } = ceuReal(HORA.MEIO_DIA);
    const parede = luzDaParede({ r: 1, g: 1, b: 1 }, 0, lights);
    const lixo = [NaN, Infinity, -Infinity, undefined, null, -3, 7, '15', {}];
    for (const valor of lixo) {
        const scene = new THREE.Scene();
        // Um `readLight` quebrado: escreve lixo (ou nada) no `out`. O pool não
        // pode confiar nele — célula ausente, luz ainda não propagada ou chunk
        // descarregado não podem virar sol do meio-dia.
        const particles = createBreakParticleSystem({
            THREE, getScene: () => scene, getBlockColor: () => 0xffffff,
            getImmersionAt: () => 0, isSolidAt: () => false,
            readLight: (x, y, z, out) => { out.sky = valor; out.block = valor; return out; },
            getSceneLights: () => lights, getTime: () => TEMPO,
        });
        particles.spawn(4, 7, 8, ID.STONE);
        const cor = scene.children.find(filho => filho.material).material.color;
        for (const canal of ['r', 'g', 'b']) {
            assert.ok(Number.isFinite(cor[canal]) && Math.abs(cor[canal] - parede[canal]) < 1e-6,
                `leitura ${String(valor)} virou ${canal} ${cor[canal]} (parede ${parede[canal].toFixed(5)})`);
        }
        // O mesmo vale para a lasca, que amostra no ponto de nascimento.
        particles.spawnHitChips({ point: PONTO, ny: 1, type: ID.STONE, strikes: 1, toolMatch: true });
        for (const mesh of scene.children.filter(filho => filho.material)) {
            assert.ok(Number.isFinite(luminancia(mesh.material.color)), 'lasca com cor não numérica');
            assert.ok(luminancia(mesh.material.color) <= luminancia(parede) + 1e-6,
                `lasca acima do breu com leitura ${String(valor)}`);
        }
    }
    // Um `readLight` que não escreve nada: a leitura anterior não sobrevive.
    const scene = new THREE.Scene();
    const mudo = createBreakParticleSystem({
        THREE, getScene: () => scene, getBlockColor: () => 0xffffff,
        getImmersionAt: () => 0, isSolidAt: () => false,
        readLight: () => {},
        getSceneLights: () => lights, getTime: () => TEMPO,
    });
    mudo.spawn(4, 7, 8, ID.STONE);
    const corMuda = scene.children.find(filho => filho.material).material.color;
    assert.ok(Math.abs(luminancia(corMuda) - luminancia(parede)) < 1e-6, 'leitura ausente herdou luz');
    // Sem leitor nenhum, a amostragem de nascimento devolve escuridão — nunca um
    // nível diurno.
    const semLeitor = brightestExposedLight(null, null, 4, 7, 8, { sky: 1, block: 1 }, { sky: 1, block: 1 });
    assert.deepEqual(semLeitor, { sky: 0, block: 0 }, 'sem leitor, nada de nível diurno');
});

test('a cor é escrita antes de o fragmento entrar na cena, e o material novo nasce preto', () => {
    const { lights } = ceuReal(HORA.NOITE);
    const mundo = makeSystem({ lights, skyAt: () => 0 });
    // Antes de qualquer spawn, o pré-aquecimento já deixa materiais prontos na
    // GPU: nenhum deles pode ser o branco padrão do three.
    for (const material of mundo.particles.warmupMaterials()) {
        assert.deepEqual([material.color.r, material.color.g, material.color.b], [0, 0, 0],
            'material do pré-aquecimento nasceu branco');
    }
    const aoEntrar = [];
    const addOriginal = mundo.scene.add.bind(mundo.scene);
    mundo.scene.add = (...objetos) => {
        for (const objeto of objetos) {
            if (objeto.material?.color) aoEntrar.push(objeto.material.color.clone());
        }
        return addOriginal(...objetos);
    };
    mundo.particles.spawn(4, 7, 8, ID.STONE);
    mundo.particles.spawnHitChips({ point: PONTO, ny: 1, type: ID.STONE, strikes: 1, toolMatch: true });
    assert.ok(aoEntrar.length >= 13, `fragmentos entraram na cena: ${aoEntrar.length}`);
    for (const [i, cor] of aoEntrar.entries()) {
        assert.ok(!(cor.r === 1 && cor.g === 1 && cor.b === 1), `o fragmento ${i} entrou branco na cena`);
        const final = malhas(mundo)[i].material.color;
        assert.deepEqual([cor.r, cor.g, cor.b], [final.r, final.g, final.b],
            `o fragmento ${i} foi pintado depois de entrar na cena`);
    }
});

test('a paleta das lascas entra em linear: sem a inflação sRGB do ColorManagement', () => {
    const mundo = makeSystem({ lights: NEUTRAL_SCENE_LIGHTS, skyAt: () => 15 });
    mundo.readLight = null;
    // Sem `readLight` injetado o pool não reilumina; com luz neutra 1 e
    // `sky = 1` o vetor de luz é exatamente (1,1,1), então a cor do material é o
    // albedo da lasca — dá para comparar com a paleta sem ruído.
    const sistema = createBreakParticleSystem({
        THREE, getScene: () => mundo.scene, getBlockColor: () => 0x6aa84f,
        getImmersionAt: () => 0, isSolidAt: () => false,
        getSceneLights: () => NEUTRAL_SCENE_LIGHTS, getTime: () => TEMPO,
    });
    const paleta = chipPaletteFor(ID.GRASS, 'top');
    const vistas = new Set();
    for (let rodada = 0; rodada < 40; rodada++) {
        sistema.clear();
        sistema.spawnHitChips({ point: PONTO, ny: 1, type: ID.GRASS, strikes: 1, toolMatch: true, light: { sky: 1, block: 0 } });
        for (const mesh of mundo.scene.children) {
            const { r, g, b } = mesh.material.color;
            const achou = paleta.find(([pr, pg, pb]) => Math.abs(r - srgbParaLinear(pr / 255)) < 1e-6
                && Math.abs(g - srgbParaLinear(pg / 255)) < 1e-6
                && Math.abs(b - srgbParaLinear(pb / 255)) < 1e-6);
            assert.ok(achou, `cor ${naTela(mesh.material.color)} não é nenhum texel da paleta em linear`);
            // O valor cru (sRGB tratado como linear) é o que o ColorManagement
            // elevava na tela: 0,04 virava ~0,23. Tem de estar ausente.
            const inflada = paleta.some(([pr, pg, pb]) => Math.abs(r - pr / 255) < 1e-6
                && Math.abs(g - pg / 255) < 1e-6 && Math.abs(b - pb / 255) < 1e-6);
            const jaELinear = paleta.some(([pr]) => Math.abs(pr / 255 - srgbParaLinear(pr / 255)) < 1e-6);
            assert.ok(!inflada || jaELinear, 'a lasca gravou sRGB cru no espaço linear');
            vistas.add(achou.join(','));
        }
    }
    assert.ok(vistas.size >= 2, `só ${vistas.size} cores de paleta apareceram`);
    // O mesmo vale para o hex do catálogo: `setHex` já converte de sRGB.
    sistema.clear();
    sistema.spawn(4, 7, 8, ID.STONE);
    const base = sistema.baseColorAt(0);
    assert.ok(Math.abs(base.r - srgbParaLinear(0x6a / 255)) < 1e-6, `albedo do bloco em linear: ${base.r}`);
    assert.ok(base.r < 0x6a / 255, 'e não o valor sRGB cru, que é maior');
});

// ------------------------------------------------------- os três canais de luz
test('céu, luz artificial quente e tocha da mão têm tonalidade e intensidade próprias', () => {
    const dia = ceuReal(HORA.MEIO_DIA);
    // Superfície ao meio-dia: a luz é a irradiância da cena, neutra.
    const sol = luzDe(makeSystem({ lights: dia.lights, skyAt: () => 15 })).clone();
    assert.ok(luminancia(sol) > 0.2, `ao meio-dia a luz é forte: ${luminancia(sol).toFixed(3)}`);
    const irr = irradianciaMedia(dia.lights);
    assert.ok(Math.abs(sol.r - irr.r) < 1e-6 && Math.abs(sol.b - irr.b) < 1e-6, 'é a irradiância da cena');

    // Noite a céu aberto: muito menos luz, e fria (a hemisférica e a lua são azuis).
    const noite = ceuReal(HORA.NOITE);
    const luar = luzDe(makeSystem({ lights: noite.lights, skyAt: () => 15 })).clone();
    assert.ok(luminancia(luar) < luminancia(sol) * 0.25, 'a noite escurece de verdade');
    assert.ok(luar.b > luar.r && luar.b > luar.g, 'a noite é azul-fria');
    assert.ok(luminancia(luar) > 0, 'e não é preta: o céu difuso continua lá');

    // Caverna fechada: mais escura que a noite aberta.
    const breu = luzDe(makeSystem({ lights: noite.lights, skyAt: () => 0 })).clone();
    assert.ok(luminancia(breu) < luminancia(luar), 'a caverna é mais escura que a noite aberta');

    // Tocha colocada na parede: o âmbar do projeto domina e levanta o breu.
    const tocha = luzDe(makeSystem({ lights: noite.lights, skyAt: () => 0, blockAt: () => 14 })).clone();
    assert.ok(tocha.r > tocha.g && tocha.g > tocha.b, 'a tocha colocada é quente');
    assert.ok(luminancia(tocha) > luminancia(breu) * 2.5, 'e muito mais clara que o breu');

    // Tocha segurada no mesmo breu: ilumina o que voa à frente do jogador.
    const mundo = makeSystem({ lights: noite.lights, skyAt: () => 0 });
    const semMao = luzDe(mundo).clone();
    assert.ok(Math.abs(luminancia(semMao) - luminancia(breu)) < 1e-9, 'sem tocha, o breu é o mesmo');
    mundo.particles.clear();
    mundo.tochaNaMao(4.5, 7.5, 8.5, 1);
    const comMao = luzDe(mundo).clone();
    assert.ok(comMao.r > comMao.g && comMao.g > comMao.b, 'a tocha da mão também é quente');
    assert.ok(luminancia(comMao) > luminancia(semMao) * 2, 'a mão ilumina o que está perto dela');
    // Longe do corte da chama, a mão deixa de contribuir.
    mundo.particles.clear();
    mundo.tochaNaMao(4.5, 7.5, 8.5, SOL_ESPEC.distance + 2);
    const longe = luzDe(mundo).clone();
    assert.ok(Math.abs(luminancia(longe) - luminancia(semMao)) < 1e-9, 'a 20 blocos a mão não alcança');
});

test('a guarda da tocha da mão é estrita: só tocha acesa e ativa ilumina', () => {
    const calor = d => heldTorchWarmthAt(
        { active: true, x: 0, y: 0, z: 0, intensity: heldLightIntensity(SOL_ESPEC, TEMPO),
            distance: SOL_ESPEC.distance, decay: SOL_ESPEC.decay },
        d, 0, 0,
    );
    assert.ok(calor(0.5) > calor(2), 'perto da chama é mais quente');
    assert.ok(calor(2) > calor(6), 'o halo cai devagar, sem buraco');
    assert.ok(calor(6) > calor(12), 'e continua caindo até o corte');
    assert.equal(calor(SOL_ESPEC.distance + 1), 0, 'além do corte, nada');
    // O teto é o do avatar: a mão nunca encosta em 1 nem apaga de vez.
    assert.ok(calor(0.5) <= 0.72 && calor(0.5) > 0.4, `calor ${calor(0.5).toFixed(3)} no teto do avatar`);
    assert.ok(calor(12) > 0, 'a 12 blocos ainda há um resto de calor');

    // Guarda estrita: item que não é tocha (`intensity` 0), tocha guardada
    // (`active` falso), mergulhada ou retrato ausente não iluminam nada — mesmo
    // com candela alta registrada no objeto.
    for (const held of [
        { active: false, x: 0, y: 0, z: 0, intensity: 2, distance: 13.5, decay: 0.82 },
        { active: true, x: 0, y: 0, z: 0, intensity: 0, distance: 13.5, decay: 0.82 },
        { active: undefined, x: 0, y: 0, z: 0, intensity: 2, distance: 13.5, decay: 0.82 },
        { active: 1, x: 0, y: 0, z: 0, intensity: 2, distance: 13.5, decay: 0.82 },
        null, undefined,
    ]) {
        assert.equal(heldTorchWarmthAt(held, 1, 0, 0), 0, `guarda falhou para ${JSON.stringify(held)}`);
    }
});

test('a temperatura quente em JS é a do shader, termo a termo', () => {
    const out = { r: 0, g: 0, b: 0 };
    // O núcleo da curva é o #ffcf87 do GLSL; em 0 não há calor nenhum.
    assert.deepEqual(warmLightRGB(1, out), { r: 1, g: 0.624, b: 0.242 });
    assert.deepEqual(warmLightRGB(0, out), { r: 0, g: 0, b: 0 }, 'sem luz artificial, sem calor');
    let anterior = -1;
    for (let nivel = 0.05; nivel <= 1.0001; nivel += 0.05) {
        warmLightRGB(nivel, out);
        assert.ok(out.r > out.g && out.g > out.b, `âmbar em ${nivel.toFixed(2)}`);
        assert.ok(luminancia(out) >= anterior - 1e-9, 'a curva quente é monotônica');
        anterior = luminancia(out);
    }
    assert.equal(PARTICLE_LIGHT_TUNING.warmWeight, WARM_LIGHT_WEIGHT, 'o peso vem do shader');
    assert.equal(WARM_LIGHT_WEIGHT, 0.86, 'o 0.86 do emissivo de objetos e do terreno');
    // Os dois lados amarrados: marcos, ganho e peso existem no GLSL, e os
    // coeficientes do tremor são os do shader do terreno.
    for (const trecho of ['0.392, 0.091, 0.014', '0.888, 0.319, 0.068', '1.0, 0.624, 0.242', 't * (0.72 + 0.28 * t)']) {
        assert.ok(WARM_LIGHT_GLSL.includes(trecho), `o GLSL perdeu ${trecho}`);
    }
    for (const trecho of ['0.035 * sin(uTorchTime * 8.7)', '0.02 * sin(uTorchTime * 13.1 + 1.2)']) {
        assert.ok(ler('world-lighting-effects.js').includes(trecho), `o shader do terreno perdeu ${trecho}`);
    }
    assert.equal(TORCH_FLICKER.a, 0.035);
    assert.equal(TORCH_FLICKER.wa, 8.7);
    assert.equal(TORCH_FLICKER.b, 0.02);
    assert.equal(TORCH_FLICKER.wb, 13.1);
    assert.equal(TORCH_FLICKER.phase, 1.2);
    // Envelope sutil: ±5%, e a variação total num segundo não passa de 0,12.
    let menor = Infinity, maior = -Infinity;
    for (let t = 0; t < 10; t += 0.01) {
        const valor = 1 + TORCH_FLICKER.a * Math.sin(t * TORCH_FLICKER.wa) + TORCH_FLICKER.b * Math.sin(t * TORCH_FLICKER.wb + TORCH_FLICKER.phase);
        menor = Math.min(menor, valor); maior = Math.max(maior, valor);
    }
    assert.ok(menor > 0.94 && maior < 1.06, `tremor ${menor.toFixed(4)}..${maior.toFixed(4)}`);
    assert.ok(maior - menor < 0.12, 'o tremor é sutil');
});

test('a luz composta tem piso do mesher e teto que guarda a matiz', () => {
    const out = { r: 0, g: 0, b: 0 };
    const neutro = { r: 1, g: 1, b: 1 };
    // Sem luz artificial, o canal celeste é só a curva do mesher vezes a
    // irradiância: no breu, o piso.
    particleLightInto({ sky: 0, block: 0, ambient: neutro, time: 0, held: null }, out);
    assert.deepEqual(out, { r: PARTICLE_LIGHT_TUNING.skyFloor, g: PARTICLE_LIGHT_TUNING.skyFloor, b: PARTICLE_LIGHT_TUNING.skyFloor });
    assert.equal(PARTICLE_LIGHT_TUNING.skyFloor + PARTICLE_LIGHT_TUNING.skySpan, 1, 'a curva vai do piso a 1');
    particleLightInto({ sky: 1, block: 0, ambient: neutro, time: 0, held: null }, out);
    assert.deepEqual(out, { r: 1, g: 1, b: 1 }, 'no sol a curva fecha em 1');
    // Só luz artificial: o emissivo quente, sem o céu.
    particleLightInto({ sky: 0, block: 1, ambient: { r: 0, g: 0, b: 0 }, time: 0, held: null }, out);
    const quente = { ...out };
    assert.ok(quente.r > quente.g && quente.g > quente.b, 'a tocha é âmbar');
    assert.ok(Math.abs(quente.r - WARM_LIGHT_WEIGHT) < 1e-6, 'o teto do emissivo é o peso 0.86');
    // Céu + parede + mão juntos estourariam o teto: os três canais escalam
    // juntos e a matiz quente sobrevive em vez de virar branco.
    const mundo = makeSystem({ lights: ceuReal(HORA.MEIO_DIA).lights, skyAt: () => 15, blockAt: () => 15 });
    mundo.tochaNaMao(4.5, 7.5, 8.5, 0.5);
    const estourado = luzDe(mundo).clone();
    const pico = Math.max(estourado.r, estourado.g, estourado.b);
    assert.ok(pico <= PARTICLE_LIGHT_TUNING.ceiling + 1e-6, `pico ${pico}`);
    assert.ok(estourado.r > estourado.g && estourado.g > estourado.b, 'o teto guarda a matiz quente');
});

// ------------------------------------------------------- reiluminação em voo
test('o estilhaço escurece em voo ao cair da entrada iluminada para o poço', () => {
    const { lights } = ceuReal(HORA.MEIO_DIA);
    const mundo = makeSystem({
        lights,
        skyAt: (x, y, z) => (y >= 8 ? 15 : 0),
        solidAt: (x, y, z) => y < 0,
    });
    mundo.particles.spawn(4, 12, 8, ID.STONE);
    const mesh = mundo.scene.children[0];       // i = 0 é remanescente: vida longa
    const material = mesh.material;
    const base = mundo.particles.baseColorAt(0);
    const trilha = [];
    for (let frame = 0; frame < 150; frame++) {
        mundo.particles.update(1 / 60);
        trilha.push(luminancia(material.color));
    }
    assert.ok(mesh.material === material, 'a cor é reescrita no mesmo material, não trocada');
    assert.ok(trilha[0] > luminancia(base) * 0.2, 'nasce iluminado na entrada da caverna');
    const minima = Math.min(...trilha);
    assert.ok(minima < trilha[0] * 0.45, `escurece no poço: ${trilha[0].toFixed(4)} → ${minima.toFixed(4)}`);
    // A transição passa por valores intermediários: não é um salto de um quadro.
    const distintos = new Set(trilha.map(valor => valor.toFixed(5)));
    assert.ok(distintos.size >= 3, `a luz muda em tempo real (${distintos.size} valores)`);
    // No poço a partícula é o breu da parede daquele lugar — não preto de bug,
    // nem o piso antigo.
    const paredePoco = luzDaParede(base, 0, lights);
    assert.ok(Math.abs(minima - luminancia(paredePoco)) < 1e-3,
        `no poço: ${minima.toFixed(5)} vs parede ${luminancia(paredePoco).toFixed(5)}`);
});

test('a luz do mundo que muda sem a partícula se mover entra no intervalo de reamostragem', () => {
    let nivel = 0;
    const mundo = makeSystem({
        lights: ceuReal(HORA.NOITE).lights,
        skyAt: () => 0,
        blockAt: () => nivel,
        solidAt: (x, y, z) => y < 6,            // o estilhaço para no chão já no primeiro quadro
    });
    mundo.particles.spawn(4, 6, 8, ID.STONE);
    const mesh = mundo.scene.children[0];
    const semLuz = luminancia(mesh.material.color);
    const quadros = Math.ceil(PARTICLE_LIGHT_TUNING.resampleInterval * 60) + 4;
    // Acende uma tocha na parede: a partícula não sai do voxel, mas a cor sobe.
    nivel = 14;
    for (let frame = 0; frame < quadros; frame++) mundo.particles.update(1 / 60);
    const acesa = luminancia(mesh.material.color);
    assert.ok(acesa > semLuz * 1.6, `a tocha nova chega: ${semLuz.toFixed(4)} → ${acesa.toFixed(4)}`);
    assert.ok(acesa <= 1, 'e não estoura');
    // Apaga: volta ao breu pelo mesmo caminho.
    nivel = 0;
    for (let frame = 0; frame < quadros; frame++) mundo.particles.update(1 / 60);
    assert.ok(Math.abs(luminancia(mesh.material.color) - semLuz) < 1e-6, 'apagou, voltou ao breu');
});

test('a tocha da mão reilumina a cada quadro, pela posição — não pelo voxel', () => {
    const mundo = makeSystem({ lights: ceuReal(HORA.NOITE).lights, skyAt: () => 0, solidAt: (x, y, z) => y < 6 });
    mundo.particles.spawn(4, 6, 8, ID.STONE);
    const mesh = mundo.scene.children[0];
    const breu = luminancia(mesh.material.color);
    mundo.tochaNaMao(4.5, 6.5, 8.5, 10);
    const trilha = [];
    // A chama caminha até a partícula sem que ela saia do voxel: a cada quadro a
    // distância muda, então a cor tem de mudar junto — não só no intervalo de
    // reamostragem do voxel.
    for (let passo = 0; passo < 9; passo++) {
        mundo.held.x = 4.5 + 10 - passo;
        mundo.particles.update(1 / 60);
        trilha.push(luminancia(mesh.material.color));
    }
    for (let i = 1; i < trilha.length; i++) {
        assert.ok(trilha[i] >= trilha[i - 1] - 1e-6, `a chama se aproximando não escurece (${i})`);
    }
    assert.ok(trilha[trilha.length - 1] > trilha[0] * 1.5, 'perto da chama clareia de verdade');
    assert.ok(new Set(trilha.map(v => v.toFixed(5))).size >= 5, 'a cor acompanha a posição a cada quadro');
    // O tremor da chama respira na cor, com o relógio andando no mesmo lugar.
    mundo.held.x = 5.5;
    const respiro = new Set();
    for (let frame = 0; frame < 40; frame++) {
        mundo.clock.value += 1 / 60;
        mundo.particles.update(1 / 60);
        respiro.add(luminancia(mesh.material.color).toFixed(6));
    }
    assert.ok(respiro.size > 5, `a chama respira na partícula (${respiro.size} valores)`);
    // Apagar a tocha devolve exatamente o breu da parede.
    mundo.apagarTocha();
    mundo.particles.update(1 / 60);
    assert.ok(Math.abs(luminancia(mesh.material.color) - breu) < 1e-6, 'apagou, voltou ao breu');
});

test('a quebra não nasce escura demais: o voxel recém-liberado herda as faces expostas', () => {
    // Só os vizinhos de cima e de lado estão no sol; o voxel quebrado (4,7,8)
    // ainda tem luz 0 porque a propagação regional não rodou neste quadro.
    const { lights } = ceuReal(HORA.MEIO_DIA);
    const mundo = makeSystem({
        lights,
        skyAt: (vx, vy, vz) => (vx === 4 && vy === 7 && vz === 8 ? 0 : 15),
    });
    mundo.particles.spawn(4, 7, 8, ID.STONE);
    assert.equal(mundo.particles.count, 12, 'a quebra solta o punhado cheio');
    for (const mesh of mundo.scene.children) {
        assert.ok(luminancia(mesh.material.color) > 0.1, `estilhaço escuro no sol: ${naTela(mesh.material.color)}`);
    }
    // A função pura: herda o vizinho exposto, respeita a face selada e não
    // inventa luz quando tudo está fechado.
    const out = { sky: 0, block: 0 }, scratch = { sky: 0, block: 0 };
    // O contrato de `readLight` é o nível **normalizado** 0..1 (é o que
    // `sampleVoxelLight` devolve); nível cru de chunk sai da escala e vira 0.
    const read = (x, y, z, alvo) => {
        alvo.sky = y > 7.5 ? 1 : 0;
        alvo.block = 0;
        return alvo;
    };
    brightestExposedLight(read, () => false, 4, 7, 8, out, scratch);
    assert.equal(out.sky, 1, 'herda o céu do vizinho de cima');
    brightestExposedLight(read, (x, y, z) => y > 7, 4, 7, 8, out, scratch);
    assert.equal(out.sky, 0, 'face selada não empresta luz');
    const fechado = { sky: 0, block: 0 };
    brightestExposedLight((x, y, z, alvo) => { alvo.sky = 0; alvo.block = 0; return alvo; },
        () => false, 4, 7, 8, fechado, scratch);
    assert.deepEqual(fechado, { sky: 0, block: 0 }, 'caverna selada continua escura: nada de luz inventada');
});

test('em regime o pool não aloca: malhas, materiais, vetores e cores são reutilizados', () => {
    const contagem = {};
    const embrulho = Base => class extends Base {
        constructor(...args) {
            super(...args);
            contagem[Base.name] = (contagem[Base.name] ?? 0) + 1;
        }
    };
    const threeContado = {
        ...THREE,
        Vector3: embrulho(THREE.Vector3),
        Mesh: embrulho(THREE.Mesh),
        MeshBasicMaterial: embrulho(THREE.MeshBasicMaterial),
        Color: embrulho(THREE.Color),
    };
    const { lights } = ceuReal(HORA.NOITE);
    const mundo = makeSystem({ three: threeContado, lights, skyAt: () => 0 });
    mundo.tochaNaMao(4.5, 12.5, 8.5, 2);
    const malhas = new Set(), materiais = new Set();
    // Satura o pool de propósito: com o teto de fragmentos vivos, todas as malhas
    // e materiais que existirão já foram criados — o regime não pode alocar nada,
    // e a prova não depende de sorteio de vida/contagem.
    while (mundo.particles.count < 150) mundo.particles.spawn(4, 12, 8, ID.STONE);
    for (const mesh of mundo.scene.children) { malhas.add(mesh); materiais.add(mesh.material); }
    assert.equal(mundo.particles.count, 150, 'o pool enche até o teto');
    mundo.particles.clear();
    assert.equal(mundo.particles.freeSlotCount, 150, 'e a limpeza devolve todos os fragmentos');
    function rodada() {
        mundo.particles.spawn(4, 12, 8, ID.STONE);
        mundo.particles.spawn(2.3, 10, 5.5, null, { color: 0x884422, count: 5, spread: 0.3, speed: 0.6 });
        mundo.particles.spawnHitChips({ point: PONTO, ny: 1, type: ID.GRASS, strikes: 1, toolMatch: true });
        for (const mesh of mundo.scene.children) { malhas.add(mesh); materiais.add(mesh.material); }
        mundo.clock.value += 40 / 60;
        for (let frame = 0; frame < 40; frame++) mundo.particles.update(1 / 60);
    }
    for (let i = 0; i < 40; i++) rodada();
    const teto = { ...contagem };
    const luzesAntes = mundo.chamadas.luzes;
    for (let i = 0; i < 60; i++) rodada();
    for (const [classe, antes] of Object.entries(teto)) {
        assert.equal(contagem[classe], antes, `${classe} foi alocado em regime`);
    }
    assert.ok(mundo.particles.materialCount <= 150, `materiais: ${mundo.particles.materialCount}`);
    assert.equal(materiais.size, mundo.particles.materialCount, 'todo material criado já foi visto vivo');
    assert.ok(malhas.size <= 150, `malhas: ${malhas.size}`);
    for (const material of materiais) {
        assert.ok(material.isMeshBasicMaterial, 'um programa só: a luz vem do pool, não das luzes da cena');
        assert.notEqual(material.toneMapped, false, 'o Brilho (gama do renderer) continua valendo');
    }
    assert.ok(mundo.particles.freeSlotCount > 0, 'a morte devolve o fragmento ao pool');
    // A irradiância da cena é lida uma vez por quadro, não uma vez por partícula.
    const quadros = 60 * 40;
    const leituras = mundo.chamadas.luzes - luzesAntes;
    assert.ok(leituras <= quadros + 180, `getSceneLights chamado ${leituras} vezes em ${quadros} quadros`);
});

test('a luz das lascas é amostrada do lado de fora da face atingida', () => {
    // Só o voxel (5,7,8) está no sol; o bloco mirado (4,7,8) e o resto do mundo
    // estão no breu. A lasca nasce fora da face +X, então herda o sol.
    const { lights } = ceuReal(HORA.NOITE);
    const dia = ceuReal(HORA.MEIO_DIA).lights;
    const FACE_SOL = { x: 4.97, y: 7.5, z: 8.5 };   // contato quase na divisa com o voxel 5
    const ensolarado = makeSystem({ lights: dia, skyAt: vx => (vx === 5 ? 15 : 0) });
    ensolarado.particles.spawnHitChips({ point: FACE_SOL, nx: 1, ny: 0, nz: 0, type: ID.STONE, strikes: 1, toolMatch: true });
    assert.ok(ensolarado.scene.children.length >= HIT_CHIP_TUNING.countMin, 'as lascas nasceram');
    const clara = malhas(ensolarado).map(m => luminancia(m.material.color));
    assert.ok(clara.every(v => v > 0.02), `a lasca do lado do sol é clara: ${clara.map(v => v.toFixed(4))}`);

    // A mesma face, o mesmo bloco e a mesma paleta, agora com o sol do outro
    // lado: a lasca herda o breu.
    const sombra = makeSystem({ lights: dia, skyAt: () => 0 });
    sombra.particles.spawnHitChips({ point: FACE_SOL, nx: 1, ny: 0, nz: 0, type: ID.STONE, strikes: 1, toolMatch: true });
    const escura = malhas(sombra).map(m => luminancia(m.material.color));
    // A contagem de lascas é sorteada (3–6) e a paleta tem mais de um tom, então
    // a comparação é entre os extremos dos dois lados, não índice a índice.
    assert.ok(Math.max(...escura) < Math.min(...clara) * 0.6,
        `sombra ${Math.max(...escura).toFixed(4)} vs sol ${Math.min(...clara).toFixed(4)}`);
    assert.ok(Math.min(...clara) > Math.max(...escura) * 1.8, 'o lado do sol é bem mais claro');
    // O offset na normal está no tuning: nunca nascem presas no voxel.
    assert.ok(HIT_CHIP_TUNING.offsetMin > 0 && HIT_CHIP_TUNING.offsetMax > HIT_CHIP_TUNING.offsetMin);
});

test('o ciclo do dia inteiro muda a luz: manhã, meio-dia, poente e noite', () => {
    const cores = {};
    for (const [hora, worldTime] of Object.entries(HORA)) {
        const { lights } = ceuReal(worldTime);
        const mundo = makeSystem({ lights, skyAt: () => 15 });
        cores[hora] = luzDe(mundo).clone();
    }
    const { MANHA, MEIO_DIA, POENTE, NOITE } = cores;
    assert.ok(luminancia(NOITE) < luminancia(POENTE), 'a noite é mais escura que o poente');
    assert.ok(luminancia(POENTE) < luminancia(MANHA), 'o poente é mais escuro que a manhã');
    assert.ok(luminancia(MANHA) < luminancia(MEIO_DIA), 'a manhã é mais escura que o meio-dia');
    assert.ok(luminancia(NOITE) < luminancia(MEIO_DIA) * 0.25, 'a noite é muito mais escura');
    // Tonalidade: o poente é quente, a noite é fria, o meio-dia é neutro.
    assert.ok(POENTE.r > POENTE.b, 'o poente é dourado');
    assert.ok(NOITE.b > NOITE.r, 'a noite é azul-fria');
    assert.ok(Math.abs(MEIO_DIA.r - MEIO_DIA.b) < 0.02, 'o meio-dia é neutro');
    assert.ok(MANHA.r > MANHA.b, 'a manhã de sol baixo já é quente');
    // As quatro horas são distinguíveis na tela, não só nos decimais.
    const tela = Object.values(cores).map(naTela);
    for (let i = 1; i < tela.length; i++) {
        assert.notDeepEqual(tela[i], tela[i - 1], 'cada hora tem a sua cor');
    }
});

test('o clima entra na luz das partículas: chuva e mergulho usam as luzes reais', () => {
    const limpo = ceuReal(HORA.MEIO_DIA);
    const chuva = ceuReal(HORA.MEIO_DIA, { rainIntensity: 1 });
    const mergulho = ceuReal(HORA.MEIO_DIA, { underwater: true });
    const luz = lights => luminancia(luzDe(makeSystem({ lights, skyAt: () => 15 })).clone());
    assert.ok(luz(chuva.lights) < luz(limpo.lights) * 0.8, 'a tempestade escurece o farelo');
    assert.ok(luz(mergulho.lights) !== luz(limpo.lights), 'o mergulho muda a tinta');
    const corMergulho = luzDe(makeSystem({ lights: mergulho.lights, skyAt: () => 15 })).clone();
    assert.ok(corMergulho.b > corMergulho.r, 'debaixo d’água a luz é azul');
});

// ------------------------------------------------------------- opções e contrato
test('partículas desligadas não nascem nem gastam luz', () => {
    let on = false;
    const { lights } = ceuReal(HORA.MEIO_DIA);
    const mundo = makeSystem({ lights, enabled: () => on });
    mundo.particles.spawn(4, 7, 8, ID.STONE);
    mundo.particles.spawnHitChips({ point: PONTO, ny: 1, type: ID.STONE, strikes: 1, toolMatch: true });
    assert.equal(mundo.scene.children.length, 0, 'Efeitos → Partículas off não emite nada');
    assert.equal(mundo.chamadas.luzes, 0, 'e não gasta leitura de luz');
    on = true;
    mundo.particles.spawn(4, 7, 8, ID.STONE);
    assert.equal(mundo.scene.children.length, 12, 'religou, voltou');
    assert.ok(mundo.chamadas.luzes > 0, 'com partículas ligadas a luz é lida');
});

test('sem `readLight` o pool pinta a cor base pura — o contrato das ferramentas', () => {
    const scene = new THREE.Scene();
    const particles = createBreakParticleSystem({
        THREE, getScene: () => scene, getImmersionAt: () => 0, isSolidAt: () => false,
        getBlockColor: type => (type === ID.STONE ? 0x884422 : 0x00ff00),
    });
    particles.spawn(4, 7, 8, ID.STONE);
    assert.equal(scene.children[0].material.color.getHex(), 0x884422, 'a cor do catálogo, sem luz aplicada');
    particles.clear();
    particles.spawn(2, 7, 8, null, { color: 0x00ff00, count: 3 });
    assert.equal(scene.children[0].material.color.getHex(), 0x00ff00, 'a cor do bicho, sem luz aplicada');
    assert.ok(particles.materialCount <= 150, `materiais: ${particles.materialCount}`);
});

test('módulo no importmap, na casca offline e os quatro canais no jogo', () => {
    const index = ler('index.html');
    const sw = ler('service-worker.js');
    const jogo = readCoreSource();
    for (const modulo of ['./world-particle-lighting.js', './world-break-particles.js']) {
        assert.ok(index.includes(`"${modulo}": "${modulo}?v=`), `importmap sem ${modulo}`);
        assert.ok(sw.includes(`'${modulo}'`), `casca offline sem ${modulo}`);
    }
    assert.match(sw, /CACHE_VERSION = 'v\d+'/);
    // O jogo injeta os canais de luz: voxel, luzes da cena reais, tocha da mão e
    // relógio. Sem `getSceneLights` o farelo voltaria a ser preto — e sem ele o
    // ajuste antigo voltava a ser claro demais: os dois extremos são bug.
    assert.match(jogo, /readLight: \(x, y, z, out\) => sampleVoxelLight\(x, y, z, readObjectLight, out\)/);
    assert.match(jogo, /getSceneLights: \(\) => particleSceneLights/);
    assert.match(jogo, /getHeldLight: readParticleHeldLight/);
    assert.match(jogo, /getTime: \(\) => performance\.now\(\) \* 0\.001/);
    assert.match(jogo, /particleSceneLights\.hemi = hemiLight;/);
    assert.match(jogo, /particleSceneLights\.sun = sunLight;/);
    // A guarda estrita da tocha: sem candela, o retrato vai inativo.
    assert.match(jogo, /if \(!light \|\| !\(light\.intensity > 0\)\) \{\s*particleHeldLight\.active = false;/);
    assert.ok(!jogo.includes('getSkyState'), 'o estado do céu saiu: quem manda é a luz da cena');
});

test('a matiz RGB local tinge estilhaços para vermelho/azul e não acende o breu', () => {
    const common = { sky: 0, block: 0.5, ambient: { r: 0, g: 0, b: 0 }, time: 0, held: null };
    const red = particleLightInto({ ...common, hue: [1, 0.2, 0.18], hueStrength: 0.82 }, {});
    const blue = particleLightInto({ ...common, hue: [0.2, 0.4, 1], hueStrength: 0.8 }, {});
    assert.ok(red.r > red.b && red.r > red.g);
    assert.ok(blue.b > blue.r && blue.b > blue.g);
    const dark = particleLightInto({ ...common, block: 0, hue: null, hueStrength: 0 }, {});
    assert.deepEqual(dark, { r: 0, g: 0, b: 0 });
});
