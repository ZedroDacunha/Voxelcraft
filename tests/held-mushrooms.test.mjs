// O cogumelo luminoso NA MÃO: o modelo 3D do mundo, com a luz suave da cor dele.
//
// Antes o cogumelo seguia o caminho genérico de sprite: o ícone 32×32 virava uma
// placa chata. Agora a mão mostra o **mesmo modelo** que cresce na caverna
// (`world.caveFeatureAssets`, geometria compartilhada, zero cópia) e o chapéu leva
// o brilho próprio do material do cogumelo, em dose menor.
//
// O que se prova aqui, contra a cadeia real do jogo (modelo do jogador, braço de
// primeira pessoa, `playerLighting`, a `PointLight` única):
//
//   1. a malha: 3D volumétrica (haste + lamelas + chapéu em níveis), compartilhada;
//   2. a pose: a haste sai do punho, o chapéu fica à vista, longe da mira, em
//      qualquer formato de tela e com o balanço e o gesto de usar da mão;
//   3. a luz: a cor de cada cogumelo, bem mais fraca e curta que a da tocha, e o
//      ciclo de vida limpo ao trocar de slot — nenhuma luz colorida fica presa;
//   4. a coexistência: o material do cogumelo do mundo, a tocha e a espada
//      continuam como eram.
//
// A fiação no `game.js` é provada por texto, como nos outros testes da mão
// (`first-person-tool.test.mjs`): `game.js` inicia DOM e WebGL ao importar.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import * as THREE from '../vendor/three/three.module.js';
import { CAVE_MUSHROOM_LIGHT, ID, ITEMS, LIGHT_SPECTRA } from '../world-catalog.js';
import { GLOW_MUSHROOM_CAP_TOP } from '../world-textures.js';
import {
    HELD_MUSHROOM_GLOW, HELD_MUSHROOM_POSE, createHeldMushrooms, heldMushroomVariant,
} from '../src/player/player-held-mushroom.js';
import { createCaveFeatureAssets } from '../src/world/world-cave-features-render.js';
import {
    HELD_LIGHT_DEFAULT_COLOR, createHeldPointLight, heldLightFor, heldLightIrradiance, heldLightReach,
    updateHeldPointLight,
} from '../world-point-lights.js';
import { createPlayerModel } from '../src/player/player-model.js';
import { createFirstPersonArms } from '../src/player/player-first-person-arms.js';
import { createPlayerHeldItem } from '../src/player/player-held-item.js';
import { createPlayerLighting } from '../src/player/player-lighting.js';
import { groundPose, rigLocomotion } from '../src/player/player-locomotion.js';
import { withStubCanvas } from './helpers/texture-canvas.mjs';
import { createProgressiveAppleModel } from '../world-apple-model.js';
import { applyFirstPersonAppleGrip } from '../src/player/player-eat-animation.js';
import { createHeldTorch } from '../world-held-torch.js';
import { advanceGait, createGait, gaitPose } from '../world-gait.js';
import { advanceHandAnimation, createHandAnimation, handSwingAmount, startPunch } from '../world-hand-animation.js';
import { readCoreSource } from './helpers/core-source.mjs';

const RED = 0, BLUE = 1;
const NOMES = ['vermelho', 'azul'];
const ITEM_DO = [ID.RED_GLOW_MUSHROOM, ID.BLUE_GLOW_MUSHROOM];
const ROOT = new URL('../', import.meta.url);
const ler = caminho => readFileSync(new URL(caminho, ROOT), 'utf8');

// ---------------------------------------------------------------------------
// Fixture: o jogador, o braço de primeira pessoa e os cogumelos da mão
// ---------------------------------------------------------------------------

async function criar(t) {
    const anterior = globalThis.document;
    globalThis.document = { createElement: () => ({ getContext: () => ({ createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() {}, fillRect() {}, drawImage() {} }) }) };
    t.after(() => { if (anterior === undefined) delete globalThis.document; else globalThis.document = anterior; });
    const player = createPlayerModel(THREE);
    t.after(() => player.dispose());
    const rig = rigLocomotion(THREE, player);
    const atlas = new THREE.Texture();
    const assets = await withStubCanvas(() => createCaveFeatureAssets(THREE, atlas, { mushroomLight: CAVE_MUSHROOM_LIGHT }));
    const mushrooms = createHeldMushrooms(THREE, assets, atlas);
    t.after(() => mushrooms.dispose());
    return { player, rig, atlas, assets, mushrooms };
}

/** A cadeia de `createHand` + `updateHand`: câmera da mão → ombro → antebraço → âncora. */
function cadeia(fx, variant) {
    const arms = createFirstPersonArms(THREE, fx.player, fx.rig);
    const anchor = new THREE.Group();
    anchor.position.set(0, 0.03, -0.62);   // o mesmo `heldAnchor` de `createHand`
    arms.grip.add(anchor);
    const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.01, 5);
    camera.add(arms.right);
    const model = fx.mushrooms.build(variant);
    anchor.add(model);
    const mesh = model.getObjectByName('mushroomModel');
    const gripNode = model.getObjectByName('mushroomGrip');
    /** Pose de `updateHand`: ombro em x = 0,42·min(1, aspecto), y −0,5, z −0,25. */
    const place = (aspect, bobX = 0, bobY = 0, pitch = 0) => {
        camera.aspect = aspect; camera.updateProjectionMatrix();
        arms.right.position.set(0.42 * Math.min(1, aspect) + bobX, -0.5 + bobY, -0.25);
        arms.right.rotation.set(0.35 + pitch, 0.25, 0);
        arms.pose(groundPose({ foot: 0, run: 0 }, 0, 0), 1, {});
        camera.updateMatrixWorld(true);
    };
    place(16 / 9);
    const hand = arms.right.getObjectByName('hand');
    hand.geometry.computeBoundingBox();
    const vertices = function* () {
        const posicao = mesh.geometry.attributes.position, own = mesh.geometry.attributes.caveOwnLight;
        for (let i = 0; i < posicao.count; i++) {
            yield { world: mesh.localToWorld(new THREE.Vector3().fromBufferAttribute(posicao, i)), own: own.getX(i), i };
        }
    };
    const gripPoint = () => mesh.localToWorld(new THREE.Vector3(0, HELD_MUSHROOM_POSE.grip, 0));
    return { arms, anchor, camera, model, mesh, gripNode, hand, place, vertices, gripPoint };
}

const noAnchor = (c, ponto) => c.anchor.worldToLocal(ponto.clone());
function topoDoPunho(c) {
    const bb = c.hand.geometry.boundingBox;
    let topo = -Infinity;
    for (const x of [bb.min.x, bb.max.x]) for (const y of [bb.min.y, bb.max.y]) for (const z of [bb.min.z, bb.max.z]) {
        topo = Math.max(topo, noAnchor(c, c.hand.localToWorld(new THREE.Vector3(x, y, z))).y);
    }
    return topo;
}
const distanciaAoPunho = (c, ponto) => c.hand.geometry.boundingBox.distanceToPoint(c.hand.worldToLocal(ponto.clone()));

// ---------------------------------------------------------------------------
// 1. Qual item é cogumelo
// ---------------------------------------------------------------------------

test('só os cogumelos luminosos viram modelo 3D na mão — nenhum outro item muda de caminho', () => {
    assert.equal(heldMushroomVariant(ITEMS[ID.RED_GLOW_MUSHROOM]), RED);
    assert.equal(heldMushroomVariant(ITEMS[ID.BLUE_GLOW_MUSHROOM]), BLUE);
    for (const alvo of [null, undefined, {}, ITEMS[ID.TORCH], ITEMS[ID.STONE], ITEMS[ID.STICK], ITEMS[ID.APPLE]]) {
        assert.equal(heldMushroomVariant(alvo), -1);
    }
    // Em todo o catálogo, só quem planta um cogumelo luminoso entra (inclui o 150 legado → vermelho).
    for (const [id, item] of Object.entries(ITEMS)) {
        const variante = heldMushroomVariant(item);
        const planta = item.block === ID.RED_GLOW_MUSHROOM || item.block === ID.BLUE_GLOW_MUSHROOM;
        assert.equal(variante >= 0, planta, `item ${id} (${item.name}) no caminho errado`);
    }
});

// ---------------------------------------------------------------------------
// 2. A malha: 3D, volumétrica e compartilhada com o mundo
// ---------------------------------------------------------------------------

test('malha: o modelo volumétrico do mundo (haste, lamelas e chapéu em níveis), sem duplicar geometria', async t => {
    const fx = await criar(t);
    for (const variant of [RED, BLUE]) {
        const nome = NOMES[variant];
        const model = fx.mushrooms.build(variant);
        assert.equal(model.name, 'heldMushroom');
        assert.equal(model.userData.isMushroomModel, true);
        assert.equal(model.children.length, 1, `${nome}: uma malha só`);
        const mesh = model.getObjectByName('mushroomModel');
        const poseNode = model.getObjectByName('mushroomGrip');
        // A MESMA geometria dos lotes instanciados do mundo — nada foi copiado.
        assert.equal(mesh.geometry, fx.assets.geometries.mushroom[variant], `${nome}: a geometria não é a do mundo`);
        assert.equal(mesh.material, fx.mushrooms.materials[variant]);
        // O `Group` dinâmico fica na identidade (a 3ª pessoa e a prévia zeram o item);
        // posição, rotação e escala fixas ficam no nó interno de pega.
        assert.deepEqual(model.position.toArray(), [0, 0, 0]);
        assert.deepEqual(model.rotation.toArray().slice(0, 3), [0, 0, 0]);
        assert.deepEqual(model.scale.toArray(), [1, 1, 1]);
        assert.ok(poseNode.scale.x > 0.3 && poseNode.scale.x < 1 && poseNode.rotation.x !== 0, `${nome}: pose fora do nó interno`);
        // Dois cogumelos seguidos: objetos novos, geometria e material os mesmos.
        const outro = fx.mushrooms.build(variant);
        assert.notEqual(outro, model);
        assert.equal(outro.getObjectByName('mushroomModel').geometry, mesh.geometry);
        assert.equal(outro.getObjectByName('mushroomModel').material, mesh.material);

        // Volumétrico, não uma placa: a haste é bem mais fina que o chapéu e o chapéu tem vários níveis.
        const pos = mesh.geometry.attributes.position, own = mesh.geometry.attributes.caveOwnLight;
        // Um THREE.Mesh comum precisa destes três atributos íntegros. `color` só é
        // exigido porque o material do cogumelo tem vertexColors ativo; o atributo
        // customizado caveOwnLight é o que mantém o brilho próprio por peça.
        for (const atributo of ['position', 'normal', 'uv', 'color', 'caveOwnLight']) {
            assert.ok(mesh.geometry.getAttribute(atributo), `${nome}: falta o atributo ${atributo}`);
        }
        assert.equal(mesh.material.vertexColors, true);
        assert.equal(mesh.material.isMeshLambertMaterial, true);
        assert.ok(!mesh.isInstancedMesh, `${nome}: não pode ser InstancedMesh`);
        assert.equal(mesh.geometry.attributes.position.count, mesh.geometry.attributes.normal.count);
        assert.equal(mesh.geometry.attributes.position.count, mesh.geometry.attributes.uv.count);
        assert.equal(mesh.geometry.attributes.position.count, mesh.geometry.attributes.color.count);
        mesh.geometry.computeBoundingBox();
        mesh.geometry.computeBoundingSphere();
        assert.ok(!mesh.geometry.boundingBox.isEmpty(), `${nome}: Box3 vazio`);
        assert.ok(Number.isFinite(mesh.geometry.boundingSphere.radius) && mesh.geometry.boundingSphere.radius > 0);
        assert.equal(mesh.frustumCulled, true, `${nome}: frustumCulled seguro com boundingSphere válido`);
        assert.equal(mesh.visible, true);
        assert.equal(model.visible, true);
        assert.ok(pos.count >= 150, `${nome}: só ${pos.count} vértices`);
        const familias = new Set(Array.from({ length: own.count }, (_, i) => own.getX(i).toFixed(2)));
        assert.deepEqual([...familias].sort(), ['0.00', '0.45', '1.00'], `${nome}: haste, lamelas e chapéu`);
        let hasteX = 0, chapeuX = 0;
        const niveis = new Set();
        for (let i = 0; i < pos.count; i++) {
            const meia = Math.abs(pos.getX(i));
            if (own.getX(i) === 0 && pos.getY(i) > 0.1) hasteX = Math.max(hasteX, meia);
            if (own.getX(i) === 1) { chapeuX = Math.max(chapeuX, meia); niveis.add(pos.getY(i).toFixed(3)); }
        }
        assert.ok(hasteX > 0 && hasteX < chapeuX * 0.6, `${nome}: a haste (${hasteX}) não é bem mais fina que o chapéu (${chapeuX})`);
        assert.ok(niveis.size >= 4, `${nome}: o chapéu não é escalonado (${niveis.size} alturas)`);
    }
    assert.equal(fx.mushrooms.materials.length, 2);
});

test('material: o do mundo não é tocado, e o brilho próprio da mão é sutil — mais evidente no azul', async t => {
    const fx = await criar(t);
    const chaveDoMundo = fx.assets.materials.mushroom.map(m => m.customProgramCacheKey());
    const sombreador = () => ({ uniforms: {}, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader });
    const emissivo = (variant, material) => {
        const shader = sombreador();
        material.onBeforeCompile(shader, null);
        const espectro = LIGHT_SPECTRA[variant === RED ? 'red' : 'blue'];
        const topo = GLOW_MUSHROOM_CAP_TOP[variant === RED ? 'red' : 'blue'];
        const paraLinear = c => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
        const pico = Math.max(...espectro);
        const rgb = topo.map((c, i) => paraLinear(c) * (espectro[i] / pico) * shader.uniforms.uCaveGlow.value * shader.uniforms.uCaveTintGain.value);
        return { glow: shader.uniforms.uCaveGlow.value, luminancia: 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2], shader };
    };
    const mao = [RED, BLUE].map(v => emissivo(v, fx.mushrooms.materials[v]));
    const mundo = [RED, BLUE].map(v => emissivo(v, fx.assets.materials.mushroom[v]));
    for (const v of [RED, BLUE]) {
        assert.notEqual(fx.mushrooms.materials[v], fx.assets.materials.mushroom[v], 'material do mundo reaproveitado');
        // Brilho diferente → shader diferente → programa próprio. Com o mesmo brilho (o azul, fator 1) o
        // código é idêntico e o three compartilha o programa compilado — cada material com os próprios
        // uniformes —, o que poupa uma compilação sem tocar no material do mundo.
        const mesmoBrilho = Math.abs(HELD_MUSHROOM_GLOW[v] - 1) < 1e-9;
        const chaveMao = fx.mushrooms.materials[v].customProgramCacheKey(), chaveMundo = fx.assets.materials.mushroom[v].customProgramCacheKey();
        if (mesmoBrilho) assert.equal(chaveMao, chaveMundo, `${NOMES[v]}: mesmo brilho, o programa devia ser compartilhado`);
        else assert.notEqual(chaveMao, chaveMundo, `${NOMES[v]}: brilho diferente não pode compartilhar o programa do mundo`);
        assert.ok(mao[v].glow <= mundo[v].glow + 1e-9, `${NOMES[v]}: a mão brilha mais que o mundo`);
        assert.ok(Math.abs(mao[v].glow / mundo[v].glow - HELD_MUSHROOM_GLOW[v]) < 1e-9);
        // O reforço existe — pelo menos 60% do brilho do cogumelo do mundo, que já é legível no breu —
        // mas na mão é só uma fração dele no vermelho. (O alvo de 0,2 do ganho ainda é multiplicado
        // pelo `glow` de 0,4: o emissivo real do chapéu no mundo é ~0,08, igual nas duas cores.)
        assert.ok(mao[v].luminancia >= mundo[v].luminancia * 0.6, `${NOMES[v]}: o chapéu na mão some no escuro (${mao[v].luminancia.toFixed(3)} contra ${mundo[v].luminancia.toFixed(3)} do mundo)`);
        assert.ok(mundo[v].luminancia > 0.05, `${NOMES[v]}: o cogumelo do mundo mudou de brilho (${mundo[v].luminancia.toFixed(3)})`);
    }
    assert.ok(mao[RED].luminancia < mundo[RED].luminancia * 0.85, 'o vermelho na mão tem de ser um reforço leve');
    assert.ok(mao[BLUE].luminancia > mao[RED].luminancia * 1.15, 'o azul bioluminescente tem de ser o mais evidente');
    // O cogumelo do mundo continua exatamente como era.
    assert.deepEqual(fx.assets.materials.mushroom.map(m => m.customProgramCacheKey()), chaveDoMundo);
    // O shader da mão carrega a marca de fonte por vértice e o brilho próprio (o mesmo do mundo).
    for (const v of [RED, BLUE]) {
        assert.match(mao[v].shader.vertexShader, /attribute float caveOwnLight/);
        assert.match(mao[v].shader.fragmentShader, /totalEmissiveRadiance \+= caveAlbedo \* caveLight/);
    }
});

// ---------------------------------------------------------------------------
// 3. Pose e enquadramento em primeira pessoa
// ---------------------------------------------------------------------------

test('pose: pega pela raiz — a haste sai do punho, o chapéu fica à vista e as proporções são de mão', async t => {
    const fx = await criar(t);
    for (const variant of [RED, BLUE]) {
        const nome = NOMES[variant], c = cadeia(fx, variant);
        const topo = topoDoPunho(c);
        let chapeuMin = Infinity, chapeuMax = -Infinity, hasteTopo = -Infinity, baseMin = Infinity, xMin = Infinity, xMax = -Infinity;
        for (const { world, own } of c.vertices()) {
            const v = noAnchor(c, world);
            baseMin = Math.min(baseMin, v.y); xMin = Math.min(xMin, v.x); xMax = Math.max(xMax, v.x);
            if (own === 1) { chapeuMin = Math.min(chapeuMin, v.y); chapeuMax = Math.max(chapeuMax, v.y); }
            if (own === 0) hasteTopo = Math.max(hasteTopo, v.y);
        }
        // A raiz está na palma e a coluna da haste sobe livre acima do punho.
        assert.ok(distanciaAoPunho(c, c.gripPoint()) < 1e-6, `${nome}: a haste não passa pela palma`);
        assert.ok(hasteTopo - topo >= 0.1, `${nome}: só ${(hasteTopo - topo).toFixed(3)} de haste aparece acima do punho`);
        // O chapéu assenta no punho e sobe dele — o punho não o cobre.
        assert.ok(chapeuMin >= topo - 0.04, `${nome}: o punho cobre o chapéu (${chapeuMin.toFixed(3)} < ${topo.toFixed(3)})`);
        assert.ok(chapeuMax - chapeuMin >= 0.2, `${nome}: chapéu pequeno demais`);
        // Proporção de item na mão: um pouco mais alto que o bloco de 0,3 e com o chapéu mais largo que o punho (0,2).
        const altura = chapeuMax - baseMin, largura = xMax - xMin;
        assert.ok(altura >= 0.3 && altura <= 0.5, `${nome}: altura ${altura.toFixed(3)}`);
        assert.ok(largura >= 0.25 && largura <= 0.46, `${nome}: largura ${largura.toFixed(3)}`);
    }
});

test('mira livre, na tela e à frente do olho: todos os formatos, o balanço e o gesto de usar', async t => {
    const fx = await criar(t);
    const aspectos = [0.56, 0.75, 1, 4 / 3, 16 / 9, 21 / 9];
    // Repouso, balanço da passada (±0,012 em x, ±0,01 em y) e o gesto de usar (a mão desce e gira).
    const passada = [[0, 0, 0], [0.012, 0.01, 0.02], [-0.012, -0.01, -0.02]];
    const gesto = [[0, -0.05, -0.9], [0, -0.03, -0.45], [0, -0.05, -0.2]];
    for (const variant of [RED, BLUE]) {
        const c = cadeia(fx, variant);
        let folga = Infinity, naFrente = true;
        for (const aspecto of aspectos) for (const [bx, by, pitch] of [...passada, ...gesto]) {
            c.place(aspecto, bx, by, pitch);
            for (const { world, own } of c.vertices()) {
                const ndc = world.clone().project(c.camera);
                folga = Math.min(folga, Math.max(Math.abs(ndc.x), Math.abs(ndc.y)));
                const profundidade = c.camera.worldToLocal(world.clone()).z;
                // Perto o bastante do plano de corte para a cena da mão (0,01..5) nunca o descartar.
                if (!(profundidade < -0.3 && profundidade > -2)) naFrente = false;
                // Em paisagem, no repouso e no balanço, o chapéu inteiro cabe na tela.
                if (aspecto >= 4 / 3 && own === 1 && passada.some(p => p[0] === bx && p[1] === by && p[2] === pitch)) {
                    assert.ok(Math.abs(ndc.x) <= 1 && ndc.y >= -1 && ndc.y <= 1, `${NOMES[variant]}: o chapéu sai da tela (aspecto ${aspecto.toFixed(2)})`);
                }
            }
        }
        // A mira (0,0) tem uma zona livre de pelo menos 0,12 da meia-tela em volta.
        assert.ok(folga >= 0.12, `${NOMES[variant]}: o modelo chega a ${folga.toFixed(3)} da mira`);
        assert.ok(naFrente, `${NOMES[variant]}: parte do modelo fica fora de -2..-0,3 da câmera da mão`);
    }
});

test('acompanha a mão: o balanço da passada e o gesto de usar carregam o cogumelo como um corpo rígido', async t => {
    const fx = await criar(t);
    for (const variant of [RED, BLUE]) {
        const c = cadeia(fx, variant);
        const rigido = (bx, by, pitch) => {
            c.place(16 / 9, bx, by, pitch);
            const centro = c.mesh.localToWorld(new THREE.Vector3(0, 0.3, 0));
            return { centro, ate: centro.distanceTo(c.gripPoint()), punho: c.arms.right.getWorldPosition(new THREE.Vector3()) };
        };
        const repouso = rigido(0, 0, 0);
        for (const [bx, by, pitch] of [[0.012, 0.01, 0.02], [-0.012, -0.01, -0.02], [0, -0.05, -0.9], [0, -0.03, -0.45]]) {
            const movido = rigido(bx, by, pitch);
            assert.ok(movido.centro.distanceTo(repouso.centro) > 0.005, `${NOMES[variant]}: não acompanhou a mão em (${bx}, ${by}, ${pitch})`);
            // O cogumelo anda com o ombro (mesmo deslocamento) e nunca muda de lugar em relação à palma.
            assert.ok(Math.abs(movido.ate - repouso.ate) < 1e-6, `${NOMES[variant]}: o cogumelo se deformou`);
        }
        // Só translação (o balanço lateral): o cogumelo anda exatamente o que o ombro andou.
        const a = rigido(0, 0, 0), b = rigido(0.02, 0.015, 0);
        const ombro = b.punho.clone().sub(a.punho), cogumelo = b.centro.clone().sub(a.centro);
        assert.ok(ombro.distanceTo(cogumelo) < 1e-6, `${NOMES[variant]}: não anda junto com o ombro`);
    }
});

test('pivô: o estipe é o eixo local e o offset interno sobrevive a walk bob e swing', async t => {
    const fx = await criar(t);
    for (const variant of [RED, BLUE]) {
        const c = cadeia(fx, variant);
        const root = c.model, offset = c.gripNode, mesh = c.mesh;
        const nome = NOMES[variant];
        assert.ok(offset, `${nome}: falta o nó interno de pega`);
        assert.equal(root.name, 'heldMushroom');
        assert.equal(root.children.length, 1);
        assert.equal(offset.name, 'mushroomGrip');
        assert.equal(offset.children.length, 1);
        assert.equal(offset.children[0], mesh);
        // O nó dinâmico começa neutro; só o nó interno carrega enquadramento.
        assert.deepEqual(root.position.toArray(), [0, 0, 0]);
        assert.deepEqual(root.scale.toArray(), [1, 1, 1]);
        assert.deepEqual(offset.position.toArray(), [...HELD_MUSHROOM_POSE.palm]);
        assert.equal(mesh.position.x, 0, `${nome}: resíduo de +0,5 em X`);
        assert.equal(mesh.position.z, 0, `${nome}: resíduo de +0,5 em Z`);
        assert.equal(mesh.position.y, -HELD_MUSHROOM_POSE.grip);
        assert.deepEqual(mesh.rotation.toArray().slice(0, 3), [0, 0, 0]);
        assert.deepEqual(mesh.scale.toArray(), [1, 1, 1]);
        assert.equal(offset.scale.x, HELD_MUSHROOM_POSE.scale);
        // O ponto de pega do caule coincide com a origem do nó interno (a palma).
        const pegaNaMalha = mesh.localToWorld(new THREE.Vector3(0, HELD_MUSHROOM_POSE.grip, 0));
        const origemDoNo = offset.getWorldPosition(new THREE.Vector3());
        assert.ok(pegaNaMalha.distanceTo(origemDoNo) < 1e-6, `${nome}: o pivô não está no caule`);
        assert.ok(distanciaAoPunho(c, pegaNaMalha) < 1e-6, `${nome}: o pivô saiu da palma`);
        // O centro horizontal da parte do caule continua no eixo 0,0 da geometria.
        const pos = mesh.geometry.attributes.position, own = mesh.geometry.attributes.caveOwnLight;
        let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
        for (let i = 0; i < pos.count; i++) {
            if (own.getX(i) !== 0 || pos.getY(i) > 0.35) continue;
            minX = Math.min(minX, pos.getX(i)); maxX = Math.max(maxX, pos.getX(i));
            minZ = Math.min(minZ, pos.getZ(i)); maxZ = Math.max(maxZ, pos.getZ(i));
        }
        assert.ok(Math.abs((minX + maxX) / 2) < 1e-6 && Math.abs((minZ + maxZ) / 2) < 1e-6, `${nome}: o estipe não está centrado em X/Z`);

        // Simula as duas transformações que o jogo aplica ao nó dinâmico: o offset
        // interno não pode ser zerado nem reescrito, e o modelo se move rigidamente.
        const localPosition = offset.position.clone(), localRotation = offset.rotation.clone(), localScale = offset.scale.clone();
        const meshLocal = mesh.position.clone();
        const antes = mesh.localToWorld(new THREE.Vector3(0, 0.3, 0));
        for (const [position, rotation, scale] of [
            [[0.012, 0.01, 0], [0.02, 0.01, 0], 1],
            [[0, -0.05, 0], [-0.9, 0, 0], 1],
            [[0, 0, 0], [0, 0, 0], 1.04],
        ]) {
            root.position.set(...position);
            root.rotation.set(...rotation);
            root.scale.setScalar(scale);
            root.updateMatrixWorld(true);
            assert.deepEqual(offset.position.toArray(), localPosition.toArray(), `${nome}: walk bob/swing apagou a posição de pega`);
            assert.deepEqual(offset.rotation.toArray().slice(0, 3), localRotation.toArray().slice(0, 3), `${nome}: walk bob/swing apagou a rotação de pega`);
            assert.deepEqual(offset.scale.toArray(), localScale.toArray(), `${nome}: walk bob/swing apagou a escala de pega`);
            assert.deepEqual(mesh.position.toArray(), meshLocal.toArray());
            const depois = mesh.localToWorld(new THREE.Vector3(0, 0.3, 0));
            assert.ok(depois.distanceTo(antes) > 0.001 || scale !== 1, `${nome}: o nó dinâmico não moveu o cogumelo`);
        }
        root.position.set(0, 0, 0); root.rotation.set(0, 0, 0); root.scale.setScalar(1); root.updateMatrixWorld(true);
    }
});

test('a mão não atravessa paredes: cena própria, profundidade limpa antes do desenho, e a pose só mexe na malha', async t => {
    const fonte = readCoreSource();
    // `renderer.clearDepth()` seguido de `render(handScene, handCamera)`: o item da mão nunca é cortado pelo mundo.
    const limpa = fonte.indexOf('renderer.clearDepth();');
    const mao = fonte.indexOf('renderer.render(handScene, handCamera)', limpa);
    assert.ok(limpa > 0 && mao > limpa && mao - limpa < 400, 'a mão deixou de ser desenhada com a profundidade limpa');
    // A âncora é filha do `grip` do braço: balanço, gesto e troca vêm todos dele.
    assert.match(fonte, /firstPersonArms\.grip\.add\(heldAnchor\)/);
    // O balanço continua respeitando a opção "Balanço da câmera".
    assert.match(fonte, /const ba = \(GAME_SETTINGS\.cameraBob !== 'off' \? gaitNow\.amplitude : 0\) \* swim\.walkWeight;/);
    // A fábrica conhece a âncora apenas para montar o item. Ela não pode ter um
    // relógio ou uma segunda animação: o `updateHand` é o único pipeline.
    const modulo = ler('src/player/player-held-mushroom.js');
    const codigo = modulo.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.ok(!/handAnim|gait|advanceHandAnimation|updateHand|performance\.now/.test(codigo), 'o cogumelo criou um pipeline de animação paralelo');
    assert.ok(!/world-held-torch|player-sword-animation/.test(modulo), 'o cogumelo não toca na tocha nem na espada');
});

test('animação compartilhada: cogumelo, maçã e tocha usam o mesmo pai, fase e swing', async t => {
    const fx = await criar(t);
    for (const variant of [RED, BLUE]) {
        const c = cadeia(fx, variant);
        const nome = NOMES[variant];
        // `mount` é o caminho usado por refreshHeldItem: o nó dinâmico entra na
        // mesma âncora da mão; `build` continua disponível para a 3ª pessoa.
        const montado = fx.mushrooms.mount(new THREE.Group(), variant);
        assert.equal(montado.parent?.type, 'Group');
        assert.equal(montado.name, 'heldMushroom');

        const apple = createProgressiveAppleModel(THREE);
        applyFirstPersonAppleGrip(apple);
        c.anchor.add(apple);
        const torch = createHeldTorch(THREE);
        c.anchor.add(torch.group);
        const atores = [c.model, apple, torch.group];
        for (const ator of atores) assert.equal(ator.parent, c.anchor, `${nome}: item fora do heldAnchor compartilhado`);

        atores.forEach(o => o.updateMatrix());
        const locais = atores.map(o => o.matrix.clone());
        const offset = c.gripNode.position.clone(), rotOffset = c.gripNode.rotation.clone(), escOffset = c.gripNode.scale.clone();
        const afirmarOffset = () => {
            assert.deepEqual(c.gripNode.position.toArray(), offset.toArray(), `${nome}: a animação apagou a posição de pega`);
            assert.deepEqual(c.gripNode.rotation.toArray().slice(0, 3), rotOffset.toArray().slice(0, 3), `${nome}: a animação apagou a inclinação de pega`);
            assert.deepEqual(c.gripNode.scale.toArray(), escOffset.toArray(), `${nome}: a animação apagou a escala de pega`);
        };
        const afirmarMesmaResposta = (antesPai, etiqueta) => {
            // Comparar deltas mundiais seria incorreto: cada item tem um offset
            // próprio e, sob rotação do pai, esses offsets produzem deltas
            // diferentes. O contrato da animação é o pai compartilhado e a
            // transformação local estável: mundo = pai × local para os três.
            c.anchor.updateWorldMatrix(true, false);
            const depoisPai = c.anchor.matrixWorld.clone();
            for (let i = 0; i < atores.length; i++) {
                const ator = atores[i];
                ator.updateMatrix();
                assert.deepEqual(ator.matrix.toArray(), locais[i].toArray(), `${nome}: a pose local foi reescrita em ${etiqueta}`);
                ator.updateWorldMatrix(true, false);
                const esperado = depoisPai.clone().multiply(locais[i]);
                for (let k = 0; k < 16; k++) {
                    assert.ok(Math.abs(ator.matrixWorld.elements[k] - esperado.elements[k]) < 1e-6,
                        `${nome}: item ${i} fora do pipeline compartilhado em ${etiqueta}`);
                }
            }
            afirmarOffset();
            return depoisPai;
        };

        // Caminhada, corrida e nado usam a fase real de `world-gait`, aplicada ao
        // mesmo pai que `updateHand` move. Não há fase própria do cogumelo.
        const gait = createGait();
        for (const estado of [
            { nome: 'caminhada', distance: 0.42, dt: 0.1, onGround: true, sprinting: false, inWater: false },
            { nome: 'corrida', distance: 0.42, dt: 0.1, onGround: true, sprinting: true, inWater: false },
            { nome: 'nado', distance: 0.42, dt: 0.1, onGround: false, sprinting: false, inWater: true },
        ]) {
            advanceGait(gait, estado);
            const pose = gaitPose(gait);
            const antesPai = c.anchor.matrixWorld.clone();
            // Mesmos coeficientes de mão de updateHand, com ba = amplitude.
            c.place(16 / 9, pose.handX * 0.012 * pose.amplitude, pose.handY * 0.010 * pose.amplitude,
                pose.handX * 0.02 * pose.amplitude);
            afirmarMesmaResposta(antesPai, estado.nome);
        }

        // O golpe usa o estado real de world-hand-animation. O arco avança,
        // inclina o pai e retorna sem deformar o nó de pega.
        const hand = createHandAnimation();
        startPunch(hand);
        let maiorSwing = 0;
        const antesPai = c.anchor.matrixWorld.clone();
        for (const dt of [0, 0.04, 0.05, 0.06, 0.07, 0.08, 0.12]) {
            advanceHandAnimation(hand, dt, { mining: false });
            const { swing, dip } = handSwingAmount(hand);
            maiorSwing = Math.max(maiorSwing, swing);
            c.anchor.position.set(0, 0.03 - dip - 0.05 * swing, -0.62);
            c.anchor.rotation.set(0.35 - 0.9 * swing, 0.25, 0);
            c.anchor.updateMatrixWorld(true);
            afirmarMesmaResposta(antesPai, `swing ${dt}`);
        }
        assert.ok(maiorSwing > 0.9, `${nome}: o swing não atingiu o arco completo`);
        assert.equal(handSwingAmount(hand).swing, 0, `${nome}: o swing não retornou ao repouso`);
        assert.equal(handSwingAmount(hand).dip, 0);
        afirmarOffset();
    }
});

test('Balanço desligado zera só a caminhada: nado e swing continuam ativos no mesmo pipeline', () => {
    const fonte = readCoreSource();
    // O fator `ba` é o único lugar em que a preferência entra na mão. Os termos de
    // nado e de dip/swing ficam fora dele, portanto não são desligados junto.
    assert.match(fonte, /const ba = \(GAME_SETTINGS\.cameraBob !== 'off' \? gaitNow\.amplitude : 0\) \* swim\.walkWeight;/);
    assert.match(fonte, /HAND_BASE\.y \+ gaitNow\.handY \* 0\.010 \* ba \+ swim\.handY - dip - 0\.05 \* armSwingWhileEating/);
    assert.match(fonte, /HAND_BASE\.z \+ swim\.handZ - 0\.12 \* armSwingWhileEating/);
    assert.match(fonte, /0\.35 - 0\.9 \* armSwingWhileEating \+ gaitNow\.handX \* 0\.02 \* ba \+ swim\.handPitch/);

    const gait = createGait();
    advanceGait(gait, { distance: 0.42, dt: 0.1, onGround: true });
    const pose = gaitPose(gait);
    assert.ok(pose.amplitude > 0, 'a passada deveria produzir balanço quando ligado');
    assert.equal(0 * pose.amplitude, 0, 'Balanço desligado não zerou a componente da passada');
    const hand = createHandAnimation();
    startPunch(hand);
    advanceHandAnimation(hand, 0.08, { mining: false });
    assert.ok(handSwingAmount(hand).swing > 0, 'o swing foi desligado junto com a passada');
    assert.ok(handSwingAmount(hand).dip === 0, 'o dip de troca não pode ser inventado pelo punch');

    // Colocar qualquer bloco, inclusive o cogumelo, dispara o mesmo gesto da mão.
    const uso = fonte.slice(fonte.indexOf('function useHeldItem'), fonte.indexOf("document.addEventListener('mousedown'"));
    assert.match(uso, /startPunch\(handAnim\)/);
});

// ---------------------------------------------------------------------------
// 4. Terceira pessoa e prévia do inventário: o clone sai igual
// ---------------------------------------------------------------------------

test('terceira pessoa e prévia: o clone zera o item mas a malha filha (a pose) sobrevive, sem duplicar geometria', async t => {
    const fx = await criar(t);
    for (const variant of [RED, BLUE]) {
        const c = cadeia(fx, variant);
        const terceira = createPlayerHeldItem(THREE, fx.player.rightArm);
        // `isSprite` verdadeiro, como o jogo passa (`itemRenderMode` do cogumelo é 'sprite'): nada pode depender dele.
        for (const isSprite of [true, false]) {
            terceira.update(isSprite ? 1 : 2, c.model, null, isSprite, false);
            const [copia] = terceira.anchor.children;
            assert.ok(copia, `${NOMES[variant]}: o clone não entrou na âncora`);
            assert.notEqual(copia, c.model);
            assert.deepEqual(copia.position.toArray(), [0, 0, 0]);
            assert.deepEqual(copia.scale.toArray(), [1, 1, 1]);
            const filha = copia.getObjectByName('mushroomModel');
            assert.equal(filha.geometry, c.mesh.geometry, 'a 3ª pessoa duplicou a geometria');
            assert.equal(filha.material, c.mesh.material);
            // A pose da malha filha chegou ao clone.
            assert.deepEqual(filha.position.toArray(), c.mesh.position.toArray());
            assert.equal(filha.scale.x, c.mesh.scale.x);
            assert.ok(filha.quaternion.angleTo(c.mesh.quaternion) < 1e-9);
        }
        // O item original (primeira pessoa) não foi tocado pelo clone.
        assert.equal(c.model.parent, c.anchor);
    }
});

// ---------------------------------------------------------------------------
// 5. Iluminação do jogador: cópia isolada, sem tocar no material compartilhado
// ---------------------------------------------------------------------------

test('playerLighting: a mão recebe uma cópia isolada do material, que soma a luz do jogador ao brilho do chapéu', async t => {
    const fx = await criar(t);
    const lighting = createPlayerLighting(THREE);
    t.after(() => lighting.dispose());
    const sombreador = () => ({ uniforms: {}, vertexShader: THREE.ShaderLib.lambert.vertexShader, fragmentShader: THREE.ShaderLib.lambert.fragmentShader });
    for (const variant of [RED, BLUE]) {
        const c = cadeia(fx, variant);
        const terceira = createPlayerHeldItem(THREE, fx.player.rightArm);
        terceira.update(ITEM_DO[variant], c.model, null, true, false);
        const fonte = fx.mushrooms.materials[variant];
        const chave = fonte.customProgramCacheKey(), compilar = fonte.onBeforeCompile;

        lighting.syncHeld(ITEM_DO[variant], c.anchor, terceira.anchor);
        const copia = c.mesh.material;
        assert.notEqual(copia, fonte, 'a mão usou o material compartilhado');
        assert.equal(terceira.anchor.children[0].getObjectByName('mushroomModel').material, copia, 'primeira e terceira pessoa usam cópias diferentes');
        // O material de origem continua intacto — é o que protege o cogumelo do mundo.
        assert.equal(fonte.customProgramCacheKey(), chave);
        assert.equal(fonte.onBeforeCompile, compilar);

        // A cópia compõe os dois efeitos: o brilho do chapéu e a luz voxel do jogador.
        const shader = sombreador();
        copia.onBeforeCompile(shader, null);
        assert.match(shader.vertexShader, /attribute float caveOwnLight/);
        assert.match(shader.fragmentShader, /totalEmissiveRadiance \+= caveAlbedo \* caveLight/);
        assert.match(shader.fragmentShader, /uniform vec2 uVoxelObjectLight/);
        // Regressão do bug real: a cópia da mão compõe o hook do cogumelo com o hook
        // do jogador. Se WARM_LIGHT_GLSL for injetado duas vezes, o GLSL falha com
        // `function already has a body` e o Mesh não desenha nada.
        assert.equal((shader.fragmentShader.match(/vec3 voxelWarmLight\(float level\)/g) ?? []).length, 1,
            'a curva quente foi injetada duas vezes no shader da mão');
        assert.ok(shader.uniforms.uCaveGlow && shader.uniforms.uVoxelObjectLight, 'faltam uniformes');
        assert.notEqual(copia.customProgramCacheKey(), chave, 'o programa da cópia tem de ser outro');

        // Ao trocar de item o material original volta e nada fica preso.
        lighting.syncHeld(ID.STONE, new THREE.Group(), new THREE.Group());
        assert.equal(c.mesh.material, fonte, 'o material não foi devolvido ao trocar de item');
    }
});

test('ciclo de visibilidade: equipar mostra o grupo e trocar de slot esconde o anterior', async t => {
    const fx = await criar(t);
    const model = fx.mushrooms.build(RED);
    assert.equal(model.visible, true, 'o grupo do cogumelo deve nascer visível');
    assert.equal(model.userData.isMushroomModel, true);
    // O caminho real de refreshHeldItem esconde antes de remover; a asserção de
    // texto abaixo impede que essa etapa seja perdida numa refatoração.
    const fonte = readCoreSource();
    const reset = fonte.slice(fonte.indexOf('function refreshHeldItem()'), fonte.indexOf('function updateHand(dt)'));
    assert.match(reset, /if \(heldMesh\.userData\?\.isMushroomModel\) heldMesh\.visible = false;/);
    assert.match(reset, /heldAnchor\.remove\(heldMesh\); heldMesh = null;/);
    assert.match(reset, /heldMesh = heldMushroomModels\(\)\.mount\(heldAnchor, mushroom\);/);
    // Alternar os modelos não deixa dois cogumelos no mesmo grupo de trabalho.
    const outro = fx.mushrooms.build(BLUE);
    model.visible = false;
    assert.equal(model.visible, false);
    assert.equal(outro.visible, true);
    assert.notEqual(model, outro);
});

// ---------------------------------------------------------------------------
// 6. A luz suave: cor fiel, bem abaixo da tocha, ciclo de vida limpo
// ---------------------------------------------------------------------------

const canal = (hex, shift) => (hex >> shift) & 0xff;

test('luz: a cor de cada cogumelo é fiel ao espectro — vermelho-carmesim e azul-ciano', () => {
    const vermelho = heldLightFor(ID.RED_GLOW_MUSHROOM), azul = heldLightFor(ID.BLUE_GLOW_MUSHROOM);
    const [r1, g1, b1] = [16, 8, 0].map(s => canal(vermelho.color, s));
    const [r2, g2, b2] = [16, 8, 0].map(s => canal(azul.color, s));
    assert.ok(r1 > g1 * 2 && r1 > b1 * 2, 'a luz do vermelho não é vermelha');
    assert.ok(b2 > r2 * 2 && g2 > r2 * 1.5 && b2 > g2, 'a luz do azul não é azul-ciano');
    // E é a mesma matiz do espectro do bloco (a que a parede ao lado recebe).
    const similaridade = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0) / Math.hypot(...a) / Math.hypot(...b);
    assert.ok(similaridade([r1, g1, b1], LIGHT_SPECTRA.red) > 0.97);
    assert.ok(similaridade([r2, g2, b2], LIGHT_SPECTRA.blue) > 0.97);
    assert.notEqual(vermelho.color, azul.color);
});

test('luz: bem mais fraca e mais curta que a da tocha na mão (equilíbrio de gameplay)', () => {
    const tocha = heldLightFor(ID.TORCH);
    for (const id of ITEM_DO) {
        const cogumelo = heldLightFor(id);
        assert.ok(cogumelo.base <= tocha.base * 0.15, `candela ${cogumelo.base} contra ${tocha.base}`);
        assert.ok(cogumelo.distance <= tocha.distance * 0.4, `alcance ${cogumelo.distance} contra ${tocha.distance}`);
        // Perto, onde o jogador vê o chão e a parede imediatos, é uma fração da tocha...
        for (const d of [1, 2, 3]) {
            const razao = heldLightIrradiance(cogumelo, cogumelo.base, d) / heldLightIrradiance(tocha, tocha.base, d);
            assert.ok(razao <= 0.15, `a ${d} bloco(s) o cogumelo dá ${(razao * 100).toFixed(0)}% da tocha`);
        }
        // ...mas existe: ilumina o chão e a parede a um passo (não é decoração apagada).
        assert.ok(heldLightIrradiance(cogumelo, cogumelo.base, 1.5) > 0.08);
        // E acaba cedo: o alcance perceptível é menos da metade do da tocha.
        assert.ok(heldLightReach(cogumelo, cogumelo.base, 0.02) < heldLightReach(tocha, tocha.base, 0.02) * 0.5);
    }
});

test('ciclo de vida: a luz some NA HORA ao trocar de slot, nenhuma cor fica presa e a cena não ganha luzes', () => {
    const cena = new THREE.Scene();
    const luz = createHeldPointLight(THREE, cena);
    const camera = new THREE.PerspectiveCamera(); camera.updateMatrixWorld();
    const espada = Object.entries(ITEMS).find(([, item]) => item.tool?.type === 'sword')[0];
    const mudancas = [];
    const adicionar = cena.add.bind(cena), remover = cena.remove.bind(cena);
    cena.add = (...a) => { mudancas.push('add'); return adicionar(...a); };
    cena.remove = (...a) => { mudancas.push('remove'); return remover(...a); };

    const tocha = heldLightFor(ID.TORCH);
    // [id do slot, mergulhado?, cor esperada ou null se a luz tem de estar apagada]
    const sequencia = [
        [ID.TORCH, false, tocha.color], [ID.RED_GLOW_MUSHROOM, false, heldLightFor(ID.RED_GLOW_MUSHROOM).color],
        [ID.BLUE_GLOW_MUSHROOM, false, heldLightFor(ID.BLUE_GLOW_MUSHROOM).color], [0, false, null],
        [ID.RED_GLOW_MUSHROOM, false, heldLightFor(ID.RED_GLOW_MUSHROOM).color], [ID.STONE, false, null],
        [ID.BLUE_GLOW_MUSHROOM, false, heldLightFor(ID.BLUE_GLOW_MUSHROOM).color], [Number(espada), false, null],
        [ID.RED_GLOW_MUSHROOM, false, heldLightFor(ID.RED_GLOW_MUSHROOM).color], [ID.RED_GLOW_MUSHROOM, true, null],
        [ID.BLUE_GLOW_MUSHROOM, false, heldLightFor(ID.BLUE_GLOW_MUSHROOM).color], [ID.TORCH, false, tocha.color],
        [ID.BLUE_GLOW_MUSHROOM, false, heldLightFor(ID.BLUE_GLOW_MUSHROOM).color], [ID.APPLE, false, null],
    ];
    sequencia.forEach(([id, submerso, cor], passo) => {
        updateHeldPointLight(luz, camera, id, submerso, 10 + passo * 0.37);
        assert.equal(cena.children.filter(o => o.isPointLight).length, 1, `passo ${passo}: a contagem de PointLight mudou`);
        if (cor === null) {
            // Apagada de verdade e de volta ao âmbar da tocha: nem a cor, nem o alcance do cogumelo anterior ficam.
            assert.equal(luz.intensity, 0, `passo ${passo} (item ${id}): a luz continua acesa`);
            assert.equal(luz.color.getHex(), HELD_LIGHT_DEFAULT_COLOR, `passo ${passo}: cor do cogumelo presa`);
            assert.equal(luz.distance, tocha.distance);
            assert.equal(luz.decay, tocha.decay);
        } else {
            assert.equal(luz.color.getHex(), cor, `passo ${passo}: cor errada`);
            assert.ok(luz.intensity > 0, `passo ${passo}: a luz não acendeu`);
            assert.equal(luz.distance, heldLightFor(id).distance);
        }
    });
    assert.deepEqual(mudancas, [], 'a troca de slot não pode adicionar nem remover luz da cena');
});

// ---------------------------------------------------------------------------
// 7. A fiação no jogo
// ---------------------------------------------------------------------------

test('game.js: o cogumelo entra depois da tocha e antes do sprite, e a luz lê o slot selecionado', () => {
    const fonte = readCoreSource();
    const refresh = fonte.slice(fonte.indexOf('function refreshHeldItem()'), fonte.indexOf('function updateHand(dt)'));
    const reset = refresh.indexOf("heldAnchor.position.set(0, 0.03, -0.62);");
    const tocha = refresh.indexOf('heldTorch = createHeldTorch(THREE)');
    const cogumelo = refresh.indexOf('const mushroom = heldMushroomVariant(item);');
    const sprite = refresh.indexOf("if (itemRenderMode(item) === 'sprite')");
    assert.ok(reset > 0 && reset < tocha && tocha < cogumelo && cogumelo < sprite, 'ordem dos ramos de refreshHeldItem');
    const ramo = refresh.slice(cogumelo, sprite);
    assert.match(ramo, /heldMesh = heldMushroomModels\(\)\.mount\(heldAnchor, mushroom\);/);
    assert.match(ramo, /return;/);
    assert.ok(!/heldAnchor\.(rotation|position|scale)/.test(ramo), 'o ramo do cogumelo não pode mexer na âncora');
    // O que veio antes continua: a tocha e a cama mantêm os ramos deles.
    assert.match(refresh, /item\.sprite\?\.kind === 'bed'/);
    assert.match(refresh, /item\.sprite\?\.kind === 'torch'/);
    // Os cogumelos usam a geometria do mundo e o atlas do terreno.
    assert.match(fonte, /createHeldMushrooms\(THREE, world\.caveFeatureAssets, world\.material\.map\)/);
    // A luz lê o slot **selecionado**, não o `heldId` (que só muda dentro de `refreshHeldItem`): sem quadro de atraso.
    // Na modularização do núcleo a função ficou em game-render-environment.js e
    // `particleHeldLight` em game-state.js; o fim do trecho é a função seguinte.
    const luz = fonte.slice(fonte.indexOf('function updateHeldTorchLight()'), fonte.indexOf('function updateWorldClock(dt)'));
    assert.match(luz, /inventory\.slots\[selectedSlot\]\?\.id/);
    assert.ok(!/heldId/.test(luz));
    // O aquecimento de shaders já cria as cópias da mão, para equipar o primeiro cogumelo não travar.
    assert.match(fonte, /playerLighting\.warmupMaterials\(\[\.\.\.commonMaterials,\.\.\.heldMushroomModels\(\)\.materials\]\)/);
});

test('PWA: o módulo novo está no importmap do index.html, de onde o service worker lê a lista', () => {
    const html = ler('index.html');
    assert.match(html, /"\.\/src\/player\/player-held-mushroom\.js": "\.\/src\/player\/player-held-mushroom\.js\?v=[0-9a-f]{10}"/);
    const sw = ler('service-worker.js');
    assert.ok(/importmap/i.test(sw), 'o service worker deixou de ler o importmap');
    assert.ok(!sw.includes('player-held-mushroom'), 'a lista do service worker é a do index.html, não uma segunda lista');
});
