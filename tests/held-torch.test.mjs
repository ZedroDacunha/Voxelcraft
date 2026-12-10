import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.js';
import { createHeldTorch, updateHeldTorch } from '../world-held-torch.js';
import {
    createHeldPointLight, heldLightFor, heldLightIntensity, HELD_LIGHT_DEFAULT_COLOR, resetHeldPointLight,
    updateHeldPointLight,
} from '../world-point-lights.js';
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


// ---------------------------------------------------------------------------
// A única PointLight da cena acompanha o item da mão — e volta ao âmbar
// ---------------------------------------------------------------------------

/** Ciclo completo na mesma luz: a contagem de luzes da cena nunca muda. */
function heldLightCiclo() {
    const scene = new THREE.Scene();
    const light = createHeldPointLight(THREE, scene);
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(0, 1.6, 0);
    const passo = (id, underwater = false) => {
        updateHeldPointLight(light, camera, id, underwater, 0);
        return { hex: light.color.getHex(), intensity: light.intensity, distance: light.distance, decay: light.decay };
    };
    return { scene, light, passo };
}

test('a luz da mão troca de cor entre os dois cogumelos e a tocha', () => {
    const { passo } = heldLightCiclo();
    const tocha = passo(ID.TORCH);
    const vermelho = passo(ID.RED_GLOW_MUSHROOM);
    const azul = passo(ID.BLUE_GLOW_MUSHROOM);

    assert.equal(tocha.hex, HELD_LIGHT_DEFAULT_COLOR, 'tocha não usa o âmbar padrão');
    assert.equal(vermelho.hex, 0xff4a52, 'vermelho fora do rubi da Etapa 2');
    assert.equal(azul.hex, 0x4aa8ff, 'azul fora do cobalto da Etapa 2');
    // As cores são inconfundíveis entre si e nenhuma é o âmbar.
    assert.notEqual(vermelho.hex, azul.hex);
    assert.notEqual(vermelho.hex, tocha.hex);
    assert.notEqual(azul.hex, tocha.hex);

    // O cogumelo é decoração, não fonte portátil: alcance e candela bem menores.
    for (const cogumelo of [vermelho, azul]) {
        assert.ok(cogumelo.distance < tocha.distance * 0.4, 'o cogumelo alcança longe demais');
        assert.ok(cogumelo.intensity < tocha.intensity * 0.2, 'o cogumelo compete com a tocha');
        assert.ok(cogumelo.intensity > 0.1, 'o cogumelo precisa iluminar a parede a um passo');
    }
    // E os dois cogumelos diferem só na cor.
    assert.equal(vermelho.distance, azul.distance);
    assert.equal(vermelho.decay, azul.decay);
});

test('voltar para a tocha restaura cor, alcance e decaimento por completo', () => {
    const { passo } = heldLightCiclo();
    const original = passo(ID.TORCH);
    for (const cor of [ID.RED_GLOW_MUSHROOM, ID.BLUE_GLOW_MUSHROOM]) {
        passo(cor);
        const volta = passo(ID.TORCH);
        assert.deepEqual(volta, original,
            `a tocha voltou diferente depois de segurar ${cor === ID.RED_GLOW_MUSHROOM ? 'o vermelho' : 'o azul'}`);
    }
});

test('guardar o cogumelo devolve a luz ao âmbar, não à cor do último cogumelo', () => {
    // O bug: o caminho de desligar zerava só a intensidade. A cor ficava a do
    // último item, e a tocha "nascia" vermelha ou azul na próxima vez.
    const { light, passo } = heldLightCiclo();
    passo(ID.RED_GLOW_MUSHROOM);
    const guardado = passo(null);
    assert.equal(guardado.intensity, 0, 'guardado ainda ilumina');
    assert.equal(guardado.hex, HELD_LIGHT_DEFAULT_COLOR, 'guardado ficou com a cor do cogumelo');
    assert.equal(guardado.distance, heldLightFor(ID.TORCH).distance, 'o alcance não voltou ao da tocha');
    assert.equal(light.color.getHexString(), HELD_LIGHT_DEFAULT_COLOR.toString(16).padStart(6, '0'));

    // Mergulhar passa pelo mesmo reset.
    passo(ID.BLUE_GLOW_MUSHROOM);
    const submerso = passo(ID.BLUE_GLOW_MUSHROOM, true);
    assert.equal(submerso.intensity, 0);
    assert.equal(submerso.hex, HELD_LIGHT_DEFAULT_COLOR, 'submerso ficou tingido');
});

test('o reset explícito não acende a luz nem cria uma segunda PointLight', () => {
    const scene = new THREE.Scene();
    const light = createHeldPointLight(THREE, scene);
    const antes = scene.children.filter(c => c.isPointLight).length;
    resetHeldPointLight(light);
    updateHeldPointLight(light, new THREE.PerspectiveCamera(), ID.RED_GLOW_MUSHROOM, false, 0);
    resetHeldPointLight(light);
    assert.equal(light.intensity, 0, 'reset deixou a luz acesa');
    assert.equal(light.color.getHex(), HELD_LIGHT_DEFAULT_COLOR);
    // Nunca um segundo PointLight: o custo é recompilar todos os materiais.
    assert.equal(scene.children.filter(c => c.isPointLight).length, antes);
    assert.equal(antes, 1, 'a cena tem de ter exatamente uma PointLight');
});

test('o ciclo inteiro não troca a contagem de luzes da cena', () => {
    const { scene, passo } = heldLightCiclo();
    const contar = () => scene.children.filter(c => c.isPointLight).length;
    const inicio = contar();
    for (const id of [ID.TORCH, ID.RED_GLOW_MUSHROOM, null, ID.BLUE_GLOW_MUSHROOM, ID.TORCH, null]) passo(id);
    assert.equal(contar(), inicio);
});

test('o ciclo real de jogo: tocha, os dois cogumelos, guardar e mergulhar', () => {
    // Sequência que o jogador faz de verdade, lida como `particleHeldLight` em
    // `game.js` lê (sem alocar): a cor nunca é a do item anterior e a intensidade
    // some no mesmo instante em que a luz "desliga".
    const scene = new THREE.Scene();
    const light = createHeldPointLight(THREE, scene);
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(10, 20, 30);
    const estado = (id, naAgua = false) => {
        updateHeldPointLight(light, camera, id, naAgua, 0);
        return {
            cor: light.color.getHexString(),
            intensidade: light.intensity,
            alcance: light.distance,
            particulas: light.intensity > 0.001,
        };
    };
    const tocha = estado(ID.TORCH);
    assert.equal(estado(ID.RED_GLOW_MUSHROOM).cor, 'ff4a52');
    assert.equal(estado(ID.BLUE_GLOW_MUSHROOM).cor, '4aa8ff');
    assert.deepEqual(estado(ID.TORCH), tocha, 'a tocha não voltou idêntica');
    // Guardar: apagada e âmbar — o caso que vazava a cor.
    const guardada = estado(null);
    assert.equal(guardada.particulas, false);
    assert.equal(guardada.cor, tocha.cor);
    // Mergulhar: mesma regra.
    const dentro = estado(ID.BLUE_GLOW_MUSHROOM, true);
    assert.equal(dentro.particulas, false);
    assert.equal(dentro.cor, tocha.cor);
    // E a tocha continua idêntica depois de tudo.
    assert.deepEqual(estado(ID.TORCH), tocha);
});
