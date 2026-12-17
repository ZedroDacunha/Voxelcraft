// Itens 3D sobre o tampo da bancada de trabalho (Parte 2 da bancada imersiva).
//
// O display vive entre o catálogo (ITEMS/BLOCKS), o mesher (geometrias), o
// atlas (spritePixels) e a cena — mas é uma fábrica de estado com tudo entrando
// por parâmetro. Aqui ele é montado com o THREE de vendor, o mesher de verdade
// e materiais Lambert reais: o que se testa é a geometria dos quadrantes, o giro
// pelos quatro cardeais, o empilhamento por contagem, o pop-in, a posição no
// mundo por quadrante e — o mais importante — que o display nunca mexe nos
// materiais globais do mundo nem deixa geometria/material para trás.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.js';
import { BLOCKS, ID, ITEMS, atlasUV, ATLAS_UV_PAD_PX } from '../world-catalog.js';
import { FACES } from '../world-faces.js';
import { DEFAULT_BLOCK_FACING, tileForBlockFace } from '../world-block-orientation.js';
import { bedHandGeometry } from '../world-bed-hand.js';
import { createMesher } from '../src/world/world-mesher-render.js';
import { createTextureTools } from '../src/textures/texture-atlas.js';
import { createTallGrassGeometry } from '../world-tall-grass.js';
import {
    createCleanCraftingMaterial,
    createCraftingTableItemDisplay,
    craftingSlotLocalOffset,
    sampleCraftingTableSurfaceLight,
    snapCraftingTableYaw,
} from '../src/player/crafting-table-items.js';
import { updateCreatureVoxelLighting } from '../world-creature-base.js';
import { packRgbLight } from '../src/world/world-lighting.js';

const CELL = 4.5 / 16;
const CUBE_EDGE = 0.165;
const BASE_LIFT = 0.002;

const approx = (actual, expected, eps = 1e-9, msg = '') =>
    assert.ok(Math.abs(actual - expected) <= eps, `${msg}esperado ${expected}, recebeu ${actual}`);

const mesher = createMesher(THREE, {
    BLOCKS, FACES, atlasUV, ATLAS_UV_PAD_PX, tileForBlockFace, DEFAULT_BLOCK_FACING, bedHandGeometry,
});
const { buildCubeGeo, buildSpriteGeo } = mesher;
const { spritePixels } = createTextureTools(THREE);

function makeMaterials() {
    return {
        solid: new THREE.MeshLambertMaterial({ color: 0xffffff }),
        // Como no mundo real (`world.itemCutoutMaterial`): o material do
        // terreno tem `vertexColors: true` para pintar luz por vértice.
        cutout: new THREE.MeshLambertMaterial({ color: 0xffffff, alphaTest: 0.5, side: THREE.DoubleSide, vertexColors: true }),
        liquid: new THREE.MeshLambertMaterial({ color: 0x3366cc, transparent: true, opacity: 0.75, vertexColors: true }),
        tallGrass: new THREE.MeshLambertMaterial({ color: 0x44aa22, side: THREE.DoubleSide, vertexColors: true }),
        sprite: new THREE.MeshLambertMaterial({ vertexColors: true }),
    };
}

function makeDisplay(overrides = {}) {
    const scene = new THREE.Scene();
    const materials = overrides.materials ?? makeMaterials();
    const lightCalls = [];
    const display = createCraftingTableItemDisplay({
        THREE, scene, items: ITEMS, blocks: BLOCKS,
        buildCubeGeo, buildSpriteGeo, spritePixels, createTallGrassGeometry,
        materials,
        lightObject: (root, x, y, z) => lightCalls.push({ root, x, y, z }),
        ...overrides,
    });
    return { display, scene, materials, lightCalls };
}

function meshesOf(root) {
    const meshes = [];
    root.traverse(part => { if (part.isMesh) meshes.push(part); });
    return meshes;
}

function slotGroup(root, slotIndex) {
    return root.getObjectByName(`crafting-slot-${slotIndex}`);
}

function slotStack(root, slotIndex) {
    const group = slotGroup(root, slotIndex);
    return group ? group.children[0] : null;
}

// --- utilitários puros ------------------------------------------------------

test('os nove quadrantes formam uma grade 3x3 simétrica dentro do tampo', () => {
    const seen = [];
    for (let i = 0; i < 9; i++) {
        const out = craftingSlotLocalOffset(i);
        seen.push(out);
        const row = Math.floor(i / 3), col = i % 3;
        approx(out.x, (col - 1) * CELL, 1e-12, `slot ${i} x: `);
        approx(out.z, (row - 1) * CELL, 1e-12, `slot ${i} z: `);
        approx(out.y, 0, 1e-12, `slot ${i} y: `);
        assert.ok(Math.abs(out.x) < 0.35, `slot ${i}: |x|=${Math.abs(out.x)} precisa caber no tampo`);
        assert.ok(Math.abs(out.z) < 0.35, `slot ${i}: |z|=${Math.abs(out.z)} precisa caber no tampo`);
    }
    approx(CELL, 0.28125, 1e-12, '±4.5/16 m: ');
    // Centro no 4; cantos espelhados dois a dois.
    approx(seen[4].x, 0, 1e-12); approx(seen[4].z, 0, 1e-12);
    approx(seen[0].x, -seen[8].x, 1e-12); approx(seen[0].z, -seen[8].z, 1e-12);
    approx(seen[2].x, -seen[6].x, 1e-12); approx(seen[2].z, -seen[6].z, 1e-12);
    approx(seen[1].x, 0, 1e-12); approx(seen[3].x + seen[5].x, 0, 1e-12);
    // Mesma coluna compartilha x; mesma linha compartilha z.
    for (let col = 0; col < 3; col++) approx(seen[col].x, seen[6 + col].x, 1e-12);
    for (let row = 0; row < 3; row++) approx(seen[row * 3].z, seen[row * 3 + 2].z, 1e-12);

    // `out` reutilizado: nada alocado por chamada e índices fora da faixa ficam presos a 0..8.
    const scratch = { x: 99, y: 99, z: 99 };
    const reused = craftingSlotLocalOffset(8, scratch);
    assert.equal(reused, scratch);
    approx(scratch.x, CELL, 1e-12); approx(scratch.z, CELL, 1e-12);
    approx(craftingSlotLocalOffset(-5).x, -CELL, 1e-12);
    approx(craftingSlotLocalOffset(42).x, CELL, 1e-12);
});

test('o giro da bancada cai em múltiplos exatos de 90° nos quatro cardeais', () => {
    const quarter = Math.PI / 2;
    const table = { x: 0, y: 0, z: 0 };
    const cases = [
        // jogador ao sul (+Z) -> a frente da grade encara o jogador: yaw 0
        { name: '+Z', player: { x: 0.5, z: 5.5 }, expected: 0 },
        // jogador a leste (+X) -> yaw +90°
        { name: '+X', player: { x: 5.5, z: 0.5 }, expected: quarter },
        // jogador ao norte (-Z) -> yaw 180°
        { name: '-Z', player: { x: 0.5, z: -4.5 }, expected: Math.PI },
        // jogador a oeste (-X) -> yaw -90° normalizado para 270°
        { name: '-X', player: { x: -4.5, z: 0.5 }, expected: 3 * quarter },
    ];
    for (const { name, player, expected } of cases) {
        const yaw = snapCraftingTableYaw(player.x, player.z, table.x, table.z);
        approx(yaw, expected, 1e-12, `${name}: `);
        const steps = yaw / quarter;
        approx(steps, Math.round(steps), 1e-9, `${name}: precisa ser múltiplo de 90°`);
        assert.ok(yaw >= 0 && yaw < Math.PI * 2 + 1e-12, `${name}: ângulo normalizado em [0, 2π)`);
    }
    // Diagonais arredondam ao quarto de volta mais próximo; em cima do bloco, 0.
    approx(snapCraftingTableYaw(4.5, 4.5, 0, 0), quarter, 1e-12, 'diagonal +X+Z: ');
    approx(snapCraftingTableYaw(-1.5, 4.5, 0, 0), 0, 1e-12, 'diagonal -X+Z: ');
    approx(snapCraftingTableYaw(0.5, 0.5, 0, 0), 0, 1e-12, 'em cima do bloco: ');
});

// --- display: estação, grade e empilhamento --------------------------------

test('setStation põe o grupo no centro do tampo e gira a grade para o jogador', () => {
    const { display, scene, lightCalls } = makeDisplay();
    const table = { x: 10, y: 5, z: -3 };
    display.setStation(table, { playerX: 10.5, playerZ: 3.5 }); // jogador ao sul (+Z)

    assert.equal(display.root.parent, scene, 'o grupo entra na cena');
    assert.equal(display.root.visible, true);
    approx(display.root.position.x, table.x + 0.5, 1e-12);
    approx(display.root.position.y, table.y + 1.0, 1e-12);
    approx(display.root.position.z, table.z + 0.5, 1e-12);
    approx(display.root.rotation.y, 0, 1e-12);
    assert.equal(meshesOf(display.root).length, 0, 'sem itens na grade, nenhuma malha');
    assert.ok(lightCalls.length >= 1, 'ilumina o tampo logo ao posicionar');
    const last = lightCalls[lightCalls.length - 1];
    approx(last.x, table.x + 0.5, 1e-12);
    approx(last.y, table.y + 1.15, 1e-12, 'ponto de luz acima do tampo: ');
    approx(last.z, table.z + 0.5, 1e-12);

    // Outro lado do bloco: o giro acompanha (jogador a leste => 90°).
    display.setStation(table, { playerX: 13.5, playerZ: -2.5 });
    approx(display.root.rotation.y, Math.PI / 2, 1e-12);

    // Estação inválida limpa e tira da cena.
    display.setStation(null);
    assert.equal(display.root.parent, null);
    assert.equal(display.root.visible, false);
    display.dispose();
});

test('syncSlots desenha blocos e sprites nos nove quadrantes e empilha por contagem', () => {
    const { display } = makeDisplay();
    display.setStation({ x: 0, y: 0, z: 0 }, { playerX: 0.5, playerZ: 4.5 });

    const slots = Array(9).fill(null);
    slots[0] = { id: ID.PLANKS, count: 1 };     // bloco, 1 camada
    slots[1] = { id: ID.STONE, count: 2 };      // bloco, 2 camadas
    slots[2] = { id: ID.DIRT, count: 20 };      // bloco, 3 camadas
    slots[3] = { id: ID.STICK, count: 1 };      // sprite deitado, 1 camada
    slots[4] = { id: ID.STICK, count: 2 };      // mesmo sprite, 2 camadas
    slots[8] = { id: ID.PLANKS, count: 64 };    // mesmo bloco, 3 camadas
    display.syncSlots(slots);

    // Blocos: centro da camada base em 0.0825 + 0.002, passo de uma aresta.
    for (const [slot, layers] of [[0, 1], [1, 2], [2, 3], [8, 3]]) {
        const stack = slotStack(display.root, slot);
        const meshes = stack.children.filter(child => child.isMesh);
        assert.equal(meshes.length, layers, `slot ${slot}: camadas da pilha de bloco`);
        meshes.forEach((mesh, layer) => {
            approx(mesh.position.y, CUBE_EDGE / 2 + BASE_LIFT + layer * (CUBE_EDGE + BASE_LIFT), 1e-9,
                `slot ${slot} camada ${layer}: `);
            approx(mesh.position.x, 0, 1e-12);
            approx(mesh.position.z, 0, 1e-12);
            assert.equal(mesh.rotation.x, 0, 'bloco fica em pé, sem deitar');
        });
    }

    // Sprites: deitados (rotation.x = -90°), com diagonal orgânica própria do
    // quadrante e camadas extras empilhando de leve.
    for (const [slot, layers] of [[3, 1], [4, 2]]) {
        const meshes = slotStack(display.root, slot).children.filter(child => child.isMesh);
        assert.equal(meshes.length, layers, `slot ${slot}: camadas da pilha de sprite`);
        meshes.forEach((mesh, layer) => {
            approx(mesh.rotation.x, -Math.PI / 2, 1e-12, `slot ${slot}: sprite deitado `);
            assert.ok(Math.abs(mesh.rotation.z) > 0.05, 'diagonal orgânica por quadrante');
            if (layer > 0) assert.ok(mesh.position.y > meshes[layer - 1].position.y, 'camada extra sobe');
        });
    }
    // Quadrantes diferentes do mesmo sprite não ficam com a mesma diagonal.
    const tilt3 = slotStack(display.root, 3).children.find(c => c.isMesh).rotation.z;
    const tilt4 = slotStack(display.root, 4).children.find(c => c.isMesh).rotation.z;
    assert.notEqual(tilt3, tilt4);

    // Quadrantes vazios (5, 6, 7) não têm malha visível.
    for (const empty of [5, 6, 7]) {
        const stack = slotStack(display.root, empty);
        const meshes = stack.children.filter(child => child.isMesh);
        assert.equal(meshes.length, 0);
        assert.equal(stack.visible, false);
    }

    // Caches por item: o mesmo item em dois quadrantes compartilha a BufferGeometry.
    const g0 = slotStack(display.root, 0).children[0].geometry;
    const g8 = slotStack(display.root, 8).children[0].geometry;
    assert.equal(g0, g8, 'geometria de bloco em cache por item');
    const g3 = slotStack(display.root, 3).children[0].geometry;
    const g4 = slotStack(display.root, 4).children[0].geometry;
    assert.equal(g3, g4, 'geometria de sprite em cache por item');

    // Cogumelo luminoso: item de ícone-modelo (`cave-mushroom`) vira sprite
    // deitado, como o graveto — não cubo.
    slots[5] = { id: ID.RED_GLOW_MUSHROOM, count: 1 };
    display.syncSlots(slots);
    const mushroom = slotStack(display.root, 5).children.filter(c => c.isMesh);
    assert.equal(mushroom.length, 1);
    approx(mushroom[0].rotation.x, -Math.PI / 2, 1e-12, 'cogumelo é sprite deitado: ');
    assert.notEqual(mushroom[0].geometry, g0);

    // Esvaziar um quadrante remove a malha dele e esconde a pilha.
    slots[0] = null;
    display.syncSlots(slots);
    assert.equal(slotStack(display.root, 0).children.length, 0);
    assert.equal(slotStack(display.root, 0).visible, false);
    display.dispose();
});

test('bloco do tipo instanced usa a geometria alta e item sem sprite cai no cubo do bloco', () => {
    // Catálogo sintético: id 900 é um bloco `instanced` (capim) e o item 900 é
    // um bloco sem `sprite` (só `block`), exercitando os dois ramos de bloco.
    const blocks = { ...BLOCKS, 900: { ...BLOCKS[ID.TALL_GRASS] } };
    const items = {
        ...ITEMS,
        900: { name: 'Grama alta', maxStack: 64, block: 900, sprite: { kind: 'block', mat: '900' } },
        901: { name: 'Bloco sem sprite', maxStack: 64, block: ID.PLANKS },
    };
    const { display } = makeDisplay({ blocks, items });
    display.setStation({ x: 0, y: 0, z: 0 }, { playerX: 0.5, playerZ: 4.5 });
    const slots = Array(9).fill(null);
    slots[0] = { id: 900, count: 1 };
    slots[1] = { id: 901, count: 1 };
    display.syncSlots(slots);

    const grassMesh = slotStack(display.root, 0).children.filter(c => c.isMesh)[0];
    assert.ok(grassMesh, 'item 900 desenhou');
    assert.equal(grassMesh.material.userData.craftingTableItemMaterial, 'tallGrass');
    grassMesh.geometry.computeBoundingBox();
    const box = grassMesh.geometry.boundingBox;
    const height = box.max.y - box.min.y;
    assert.ok(height > 0.05, `geometria alta do capim (altura ${height})`);
    // O capim nasce em pé (não é sprite deitado).
    assert.equal(grassMesh.rotation.x, 0);

    const cubeMesh = slotStack(display.root, 1).children.filter(c => c.isMesh)[0];
    assert.ok(cubeMesh, 'item 901 desenhou');
    cubeMesh.geometry.computeBoundingBox();
    const cbox = cubeMesh.geometry.boundingBox;
    approx(cbox.max.x - cbox.min.x, CUBE_EDGE, 1e-6, 'cubo do bloco sem sprite: ');
    approx(cubeMesh.position.y, CUBE_EDGE / 2 + BASE_LIFT, 1e-9);
    display.dispose();
});

test('o pop-in escala 0.35 -> 1.0 em ~110 ms com ease-out cúbico', () => {
    const { display } = makeDisplay();
    display.setStation({ x: 0, y: 0, z: 0 }, { playerX: 0.5, playerZ: 4.5 });
    const slots = Array(9).fill(null);
    slots[4] = { id: ID.PLANKS, count: 1 };
    display.syncSlots(slots);

    const stack = slotStack(display.root, 4);
    approx(stack.scale.x, 0.35, 1e-12, 'nasce pequeno: ');
    display.update(0.055, slots); // metade do tempo
    const mid = stack.scale.x;
    assert.ok(mid > 0.35 && mid < 1, `meio do pop-in em transição (${mid})`);
    // Ease-out cúbico em t=0.5: 1 - 0.5³ = 0.875 -> 0.35 + 0.65 * 0.875.
    approx(mid, 0.35 + 0.65 * 0.875, 1e-6, 'curva do meio: ');
    display.update(0.2, slots);
    approx(stack.scale.x, 1, 1e-12, 'assenta em 1.0: ');
    assert.equal(stack.scale.y, 1);
    assert.equal(stack.scale.z, 1);

    // Trocar o conteúdo de um quadrante reinicia o pop-in só nele.
    slots[4] = { id: ID.PLANKS, count: 2 };
    display.syncSlots(slots);
    approx(stack.scale.x, 0.35, 1e-12, 'conteúdo novo reinicia o pop-in: ');
    display.update(0.2, slots);
    approx(stack.scale.x, 1, 1e-12);
    display.dispose();
});

// --- posição no mundo por quadrante (insumo da Parte 3) --------------------

test('getSlotWorldPosition devolve o centro do quadrante no mundo, girando com a bancada', () => {
    const { display } = makeDisplay();
    const table = { x: 4, y: 6, z: -2 };

    // Jogador ao sul (+Z): yaw 0, linhas da UI crescem para perto do jogador (+Z).
    display.setStation(table, { playerX: 4.5, playerZ: 2.5 });
    const center = display.getSlotWorldPosition(4);
    approx(center.x, table.x + 0.5, 1e-12);
    approx(center.z, table.z + 0.5, 1e-12);
    approx(center.y, table.y + 1.0, 1e-12);

    const s0 = display.getSlotWorldPosition(0);
    const s2 = display.getSlotWorldPosition(2);
    const s6 = display.getSlotWorldPosition(6);
    const s8 = display.getSlotWorldPosition(8);
    approx(s0.x, table.x + 0.5 - CELL, 1e-12); approx(s0.z, table.z + 0.5 - CELL, 1e-12);
    approx(s2.x, table.x + 0.5 + CELL, 1e-12); approx(s2.z, table.z + 0.5 - CELL, 1e-12);
    approx(s6.x, table.x + 0.5 - CELL, 1e-12); approx(s6.z, table.z + 0.5 + CELL, 1e-12);
    approx(s8.x, table.x + 0.5 + CELL, 1e-12); approx(s8.z, table.z + 0.5 + CELL, 1e-12);
    // Linha 0 fica longe do jogador; linha 2 fica perto.
    assert.ok(s0.z < center.z && s6.z > center.z);
    // Coluna 0 fica à esquerda do jogador; coluna 2 à direita.
    assert.ok(s0.x < center.x && s2.x > center.x);

    // Jogador a leste (+X): yaw 90°. A esquerda do jogador passa a ser +Z e a
    // direita -Z; a linha 0 (fundo) fica do lado -X (longe do jogador).
    display.setStation(table, { playerX: 7.5, playerZ: -1.5 });
    const e0 = display.getSlotWorldPosition(0);
    const e2 = display.getSlotWorldPosition(2);
    const e6 = display.getSlotWorldPosition(6);
    approx(e0.x, table.x + 0.5 - CELL, 1e-9, 'coluna esquerda do jogador a leste fica no fundo (-X): ');
    approx(e0.z, table.z + 0.5 + CELL, 1e-9, 'coluna 0 a leste fica à esquerda (+Z): ');
    approx(e2.z, table.z + 0.5 - CELL, 1e-9, 'coluna 2 a leste fica à direita (-Z): ');
    approx(e6.z, table.z + 0.5 + CELL, 1e-9);
    approx(e6.x, table.x + 0.5 + CELL, 1e-9, 'linha 2 a leste fica perto do jogador (+X): ');

    // Distância ao centro: 0 no meio, CELL nas bordas e a diagonal nos cantos.
    const expectedDistance = [Math.hypot(CELL, CELL), CELL, Math.hypot(CELL, CELL),
        CELL, 0, CELL, Math.hypot(CELL, CELL), CELL, Math.hypot(CELL, CELL)];
    for (const slot of [0, 1, 2, 3, 4, 5, 6, 7, 8]) {
        const p = display.getSlotWorldPosition(slot);
        const dx = p.x - (table.x + 0.5), dz = p.z - (table.z + 0.5);
        approx(Math.hypot(dx, dz), expectedDistance[slot], 1e-9, `slot ${slot} distância: `);
    }

    // `out` reutilizado devolve o mesmo objeto.
    const scratch = {};
    assert.equal(display.getSlotWorldPosition(5, scratch), scratch);
    display.dispose();
});

// --- isolamento de materiais, iluminação, clear/dispose e vazamentos -------

test('materiais clonados: iluminar o tampo não altera os materiais globais do mundo', () => {
    const materials = makeMaterials();
    const originals = new Map(Object.entries(materials));
    const { display } = makeDisplay({
        materials,
        // Gancho de luz que marca os materiais das malhas, como o
        // `updateCreatureVoxelLighting` faz ao travar cópias na raiz.
        lightObject: (root) => {
            root.traverse(part => {
                if (part.isMesh && part.material) part.material.userData.lit = true;
            });
        },
    });
    display.setStation({ x: 0, y: 0, z: 0 }, { playerX: 0.5, playerZ: 4.5 });
    const slots = Array(9).fill(null);
    slots[0] = { id: ID.PLANKS, count: 1 };
    slots[1] = { id: ID.STICK, count: 1 };
    slots[2] = { id: ID.RED_GLOW_MUSHROOM, count: 1 };
    display.syncSlots(slots);
    // Reconstrói os quadrantes algumas vezes para exercitar a re-registragem.
    slots[3] = { id: ID.LEAVES, count: 1 };
    display.syncSlots(slots);
    const leavesBeforeClear = slotStack(display.root, 3).children[0].material;
    assert.equal(leavesBeforeClear.userData.craftingTableItemMaterial, 'cutout');
    slots[3] = null;
    display.syncSlots(slots);

    for (const mesh of meshesOf(display.root)) {
        for (const original of originals.values()) {
            assert.notEqual(mesh.material, original, 'a malha do tampo nunca usa o material global');
        }
        assert.equal(mesh.material.userData.lit, true, 'a cópia do display recebeu a luz');
        assert.equal(mesh.material.userData.craftingTableItemMaterial != null, true, 'a cópia se identifica');
    }
    for (const [key, original] of originals) {
        assert.equal(original.userData.lit, undefined, `${key}: material global ficou intocado`);
        assert.equal(original.userData.craftingTableItemMaterial, undefined, `${key}: sem marca do display`);
    }
    // O material de folhas (cutout) é o clone da família certa; o cogumelo
    // luminoso é item de ícone-modelo (sprite), não cubo.
    const mushroom = slotStack(display.root, 2).children[0].material;
    assert.equal(mushroom.userData.craftingTableItemMaterial, 'sprite');
    const stick = slotStack(display.root, 1).children[0].material;
    assert.equal(stick.userData.craftingTableItemMaterial, 'sprite');
    const plank = slotStack(display.root, 0).children[0].material;
    assert.equal(plank.userData.craftingTableItemMaterial, 'solid');
    display.dispose();
});

test('clones do tampo desligam vertexColors onde a geometria não tem cor e não são descartados por culling', () => {
    const materials = makeMaterials();
    // Água não é item do catálogo: entra um item sintético apontando para o
    // bloco líquido para exercitar a família `liquid`.
    const items = { ...ITEMS, 902: { name: 'Bloco líquido', maxStack: 64, block: ID.WATER } };
    const { display } = makeDisplay({ materials, items });
    display.setStation({ x: 0, y: 0, z: 0 }, { playerX: 0.5, playerZ: 4.5 });
    const slots = Array(9).fill(null);
    slots[0] = { id: ID.PLANKS, count: 1 };          // cubo (solid)
    slots[1] = { id: ID.LEAVES, count: 1 };          // cubo cutout (terreno tem vertexColors)
    slots[2] = { id: ID.STICK, count: 1 };           // sprite (cor por vértice)
    slots[3] = { id: 902, count: 1 };                // cubo liquid (terreno tem vertexColors)
    display.syncSlots(slots);

    const cubeGeo = slotStack(display.root, 0).children[0].geometry;
    const cutoutGeo = slotStack(display.root, 1).children[0].geometry;
    assert.equal(cubeGeo.attributes.color, undefined, 'buildCubeGeo não gera atributo color');
    assert.equal(cutoutGeo.attributes.color, undefined, 'o cubo de folhas também não tem color');

    for (const [slot, expected, key] of [[0, false, 'solid'], [1, false, 'cutout'], [3, false, 'liquid'], [2, true, 'sprite']]) {
        const mesh = slotStack(display.root, slot).children[0];
        assert.equal(mesh.material.userData.craftingTableItemMaterial, key);
        assert.equal(mesh.material.vertexColors, expected,
            `${key}: vertexColors ${expected ? 'mantido (cor por vértice)' : 'desligado (sem atributo color)'}`);
        // O material global correspondente fica intocado.
        if (key !== 'solid') assert.equal(materials[key].vertexColors, true, `${key}: material global intacto`);
        else assert.equal(materials[key].vertexColors, false, 'solid: material global sem vertexColors como veio');
    }

    // `needsUpdate` recompila o programa: a versão do clone sobe frente à origem.
    const leafClone = slotStack(display.root, 1).children[0].material;
    assert.ok(leafClone.version > materials.cutout.version - 1, 'material clonado marcado para recompilar');

    // Nenhuma malha do tampo confia no culling por esfera do frustum.
    const meshes = meshesOf(display.root);
    assert.ok(meshes.length >= 4);
    for (const mesh of meshes) assert.equal(mesh.frustumCulled, false, 'mini-item do tampo nunca é descartado por culling');

    // A geometria de sprite TEM atributo color (buildSpriteGeo) e mantém vertexColors.
    const spriteGeo = slotStack(display.root, 2).children[0].geometry;
    assert.ok(spriteGeo.attributes.color, 'sprite gera cor por vértice');
    display.dispose();
});

test('syncSlots com animate:false desenha em escala cheia (sem pop-in) e o pop-in normal continua', () => {
    const { display } = makeDisplay();
    display.setStation({ x: 0, y: 0, z: 0 }, { playerX: 0.5, playerZ: 4.5 });
    const slots = Array(9).fill(null);
    slots[4] = { id: ID.PLANKS, count: 1 };
    display.syncSlots(slots, { animate: false });
    const stack = slotStack(display.root, 4);
    approx(stack.scale.x, 1, 1e-12, 'animate:false nasce em escala cheia: ');
    approx(stack.scale.y, 1, 1e-12);
    approx(stack.scale.z, 1, 1e-12);
    // Um update curto não mexe na escala: não há animação pendente.
    display.update(0.016, slots);
    approx(stack.scale.x, 1, 1e-12, 'sem pop-in pendente: ');

    // Troca normal (animate:true padrão) volta a nascer pequena e crescer.
    slots[4] = { id: ID.PLANKS, count: 2 };
    display.syncSlots(slots);
    approx(stack.scale.x, 0.35, 1e-12, 'padrão continua animando: ');
    display.update(0.2, slots);
    approx(stack.scale.x, 1, 1e-12, 'e assenta em 1.0: ');

    // A opção também vale para o quadrante vazio (sem malha) e para sprites.
    slots[4] = null;
    slots[0] = { id: ID.STICK, count: 1 };
    display.syncSlots(slots, { animate: false });
    assert.equal(slotStack(display.root, 4).visible, false);
    approx(slotStack(display.root, 0).scale.x, 1, 1e-12, 'sprite com animate:false: ');
    display.dispose();
});

test('clear esvazia e sai da cena sem descartar caches; dispose não vaza geometria nem material', () => {
    const { display, scene, materials } = makeDisplay();
    const tracked = { geometry: new Set(), material: new Set() };
    const watch = (object) => {
        const proto = object;
        const originalDispose = proto.dispose.bind(proto);
        proto.dispose = () => { tracked[object.isBufferGeometry ? 'geometry' : 'material'].add(object); originalDispose(); };
    };

    display.setStation({ x: 0, y: 0, z: 0 }, { playerX: 0.5, playerZ: 4.5 });
    const slots = Array(9).fill(null);
    slots[0] = { id: ID.PLANKS, count: 1 };
    slots[1] = { id: ID.STICK, count: 1 };
    display.syncSlots(slots);
    const geometryBefore = slotStack(display.root, 0).children[0].geometry;
    watch(geometryBefore);
    const materialBefore = slotStack(display.root, 0).children[0].material;
    watch(materialBefore);

    // clear: tira da cena, esvazia quadrantes, mas guarda geometrias e materiais.
    display.clear();
    assert.equal(display.root.parent, null);
    assert.equal(display.root.visible, false);
    assert.equal(meshesOf(display.root).length, 0);
    assert.equal(tracked.geometry.size, 0, 'clear não descarta geometria');
    assert.equal(tracked.material.size, 0, 'clear não descarta material');

    // Reabrir reusa a MESMA geometria em cache (pop-in recomeça do zero).
    display.setStation({ x: 0, y: 0, z: 0 }, { playerX: 0.5, playerZ: 4.5 });
    display.syncSlots(slots);
    assert.equal(slotStack(display.root, 0).children[0].geometry, geometryBefore, 'cache sobreviveu ao clear');
    approx(slotStack(display.root, 0).scale.x, 0.35, 1e-12);

    // Ciclos repetidos não acumulam malhas nem materiais: no máximo 3 camadas
    // por quadrante e um clone por família de material.
    const cycle = [ID.PLANKS, ID.STONE, ID.DIRT, ID.STICK, ID.APPLE, ID.RED_GLOW_MUSHROOM, ID.LEAVES, ID.TORCH, ID.SAND];
    for (let round = 0; round < 4; round++) {
        for (let i = 0; i < 9; i++) slots[i] = { id: cycle[(i + round) % cycle.length], count: 1 + round * 8 };
        display.syncSlots(slots);
    }
    assert.ok(meshesOf(display.root).length <= 27, 'no máximo 3 camadas x 9 quadrantes');
    const usedMaterials = new Set(meshesOf(display.root).map(mesh => mesh.material));
    assert.ok(usedMaterials.size <= 5, `um clone por família de material (viu ${usedMaterials.size})`);
    for (const mesh of meshesOf(display.root)) {
        assert.notEqual(mesh.material, materials.sprite);
        assert.notEqual(mesh.material, materials.solid);
    }

    // dispose: descarta o que o display criou (geometria em cache + clones) e
    // nunca os materiais globais recebidos.
    const clones = new Set(meshesOf(display.root).map(mesh => mesh.material));
    const geometries = new Set(meshesOf(display.root).map(mesh => mesh.geometry));
    for (const clone of clones) watch(clone);
    for (const geometry of geometries) watch(geometry);
    for (const original of Object.values(materials)) watch(original);
    tracked.geometry.clear(); tracked.material.clear();

    display.dispose();
    assert.equal(display.root.parent, null);
    assert.equal(meshesOf(display.root).length, 0);
    for (const clone of clones) assert.ok(tracked.material.has(clone), 'material clonado foi descartado');
    for (const geometry of geometries) assert.ok(tracked.geometry.has(geometry), 'geometria do cache foi descartada');
    for (const original of Object.values(materials)) {
        assert.ok(!tracked.material.has(original), 'material global nunca é descartado pelo display');
    }
    // Depois do dispose tudo é no-op seguro.
    display.setStation({ x: 0, y: 0, z: 0 }, { playerX: 0.5, playerZ: 4.5 });
    display.syncSlots(slots);
    display.update(0.016, slots);
    display.clear();
    display.dispose();
    assert.equal(display.root.parent, null);
    assert.equal(meshesOf(display.root).length, 0);
    assert.equal(scene.children.includes(display.root), false);
});

test('o display só é criado com cena e THREE e a luz é chamada com o centro do tampo', () => {
    assert.throws(() => createCraftingTableItemDisplay({}), /THREE e scene/);
    const { display, lightCalls } = makeDisplay();
    display.setStation({ x: -2, y: 3, z: 8 }, { playerX: -1.5, playerZ: 12.5 });
    const before = lightCalls.length;
    display.update(0.016, Array(9).fill(null));
    assert.ok(lightCalls.length > before, 'update reilumina o tampo');
    const call = lightCalls[lightCalls.length - 1];
    approx(call.x, -2 + 0.5, 1e-12);
    approx(call.y, 3 + 1.15, 1e-12);
    approx(call.z, 8 + 0.5, 1e-12);
    display.dispose();
});

// BUG-20261215 (definitivo): ciclo completo abrir → colocar bloco e sprite em
// slots distintos → malhas visíveis acima do tampo → fechar e limpar.
test('ciclo da bancada: bloco e sprite em slots distintos ficam visíveis acima do tampo e somem ao fechar', () => {
    const scene = new THREE.Scene();
    const display = createCraftingTableItemDisplay({
        THREE, scene, items: ITEMS, blocks: BLOCKS, buildCubeGeo, buildSpriteGeo, spritePixels,
        createTallGrassGeometry, materials: makeMaterials(), lightObject: () => {},
    });
    const table = { x: 10, y: 64, z: -5 };
    const spriteId = Number(Object.entries(ITEMS).find(([, it]) => it.sprite && it.sprite.kind !== 'block' && !it.maxDurability)[0]);
    const slots = Array(9).fill(null);
    slots[0] = { id: ID.STONE, count: 1 };   // canto fundo-esquerdo
    slots[8] = { id: spriteId, count: 1 };   // canto frente-direito

    display.setStation(table, { playerX: 10.5, playerZ: 0 });
    display.syncSlots(slots, { animate: false });
    assert.equal(display.root.parent, scene, 'grupo raiz entra na cena');
    assert.equal(display.root.visible, true);
    approx(display.root.position.y, table.y + 1.0, 1e-9, 'raiz no topo da bancada: ');
    display.root.updateMatrixWorld(true);

    const meshes = [];
    display.root.traverse((o) => { if (o.isMesh) meshes.push(o); });
    assert.equal(meshes.length, 2, 'um mini-item por slot ocupado');
    const slotsWithMesh = new Set(meshes.map((m) => m.parent.parent.name));
    assert.deepEqual([...slotsWithMesh].sort(), ['crafting-slot-0', 'crafting-slot-8']);
    for (const mesh of meshes) {
        let visible = true;
        for (let o = mesh; o && o !== scene; o = o.parent) visible = visible && o.visible;
        assert.equal(visible, true, 'malha e todos os ancestrais visíveis');
        assert.equal(mesh.frustumCulled, false);
        assert.ok(mesh.geometry.attributes.position.count > 0, 'geometria não vazia');
        assert.ok(mesh.parent.children.length > 0 && display.root.children.length === 9);
        const world = mesh.getWorldPosition(new THREE.Vector3());
        assert.ok(world.y > table.y + 1.0, `malha acima do tampo (y=${world.y})`);
        assert.ok(mesh.material.vertexColors === Boolean(mesh.geometry.attributes.color),
            'vertexColors só ligado quando a geometria tem atributo color (senão fica preto)');
    }
    // Os dois slots ficam em quadrantes opostos da grade (não sobrepostos).
    const [a, b] = [display.getSlotWorldPosition(0), display.getSlotWorldPosition(8)];
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 2 * CELL, 'slots 0 e 8 em extremos da grade 3x3');

    display.clear();
    assert.equal(display.root.parent, null, 'fechar tira o grupo da cena');
    assert.equal(display.root.visible, false);
    let leftovers = 0;
    display.root.traverse((o) => { if (o.isMesh) leftovers++; });
    assert.equal(leftovers, 0, 'sem malhas sobrando depois de fechar');
});

// --- iluminação unificada e materiais limpos sem hooks de chunk ------------

test('createCleanCraftingMaterial nunca herda onBeforeCompile/sandConnection/torchInfluence do terreno', () => {
    const dirtySolid = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true });
    dirtySolid.customProgramCacheKey = () => 'voxel-terrain-daylight-v6-warm-sand-connection-v1';
    dirtySolid.onBeforeCompile = () => { throw new Error('não deveria copiar onBeforeCompile do terreno'); };

    const cleanSolid = createCleanCraftingMaterial(THREE, dirtySolid, { vertexColors: false, tag: 'solid' });
    assert.equal(cleanSolid.vertexColors, false);
    assert.doesNotMatch(cleanSolid.customProgramCacheKey(), /sand-connection|torch-flicker|voxel-terrain/);
    assert.equal(cleanSolid.onBeforeCompile, THREE.Material.prototype.onBeforeCompile);
    const shader = { uniforms: {}, vertexShader: '#include <common>', fragmentShader: '#include <common>\n#include <color_fragment>\n#include <emissivemap_fragment>' };
    assert.doesNotThrow(() => cleanSolid.onBeforeCompile(shader));
    assert.equal(dirtySolid.vertexColors, true, 'material original permanece intocado');

    // Na bancada, blocos sólidos/cutout/liquid usam cópia limpa e `sprite` mantém `vertexColors: true`.
    const { display } = makeDisplay({
        materials: { ...makeMaterials(), solid: dirtySolid },
    });
    display.setStation({ x: 0, y: 0, z: 0 }, { playerX: 0.5, playerZ: 4.5 });
    const slots = Array(9).fill(null);
    slots[0] = { id: ID.STONE, count: 1 };
    slots[1] = { id: ID.STICK, count: 1 };
    display.syncSlots(slots, { animate: false });

    const stoneMat = slotStack(display.root, 0).children[0].material;
    const stickMat = slotStack(display.root, 1).children[0].material;
    assert.equal(stoneMat.vertexColors, false);
    assert.equal(stickMat.vertexColors, true);
    assert.doesNotMatch(stoneMat.customProgramCacheKey(), /sand-connection|torch-flicker|voxel-terrain/);
    assert.equal(stoneMat.onBeforeCompile, THREE.Material.prototype.onBeforeCompile);
    assert.doesNotThrow(() => stoneMat.onBeforeCompile(shader));

    // Com `updateCreatureVoxelLighting`, o shader final fica limpo e sem duplicar `voxelWarmLight`.
    updateCreatureVoxelLighting(THREE, display.root, { sky: 1, block: 0.5, hue: null, hueStrength: 0 });
    const litStoneMat = slotStack(display.root, 0).children[0].material;
    const litShader = { uniforms: {}, vertexShader: '#include <common>', fragmentShader: '#include <common>\n#include <color_fragment>\n#include <emissivemap_fragment>' };
    litStoneMat.onBeforeCompile(litShader);
    assert.ok(litShader.uniforms.uVoxelObjectLight);
    assert.equal((litShader.fragmentShader.match(/vec3 voxelWarmLight\(/g) ?? []).length, 1);
    assert.equal(litShader.uniforms.uSandMask, undefined);
    display.dispose();
});

test('sampleCraftingTableSurfaceLight lê 100% do ar acima da mesa, sem dupla iluminação solar', () => {
    const table = { x: 4, y: 64, z: -2 };
    const makeRead = (airSky, airBlock, hue = null, hueStrength = 0) => (x, y, z) => {
        // Interior sólido da própria bancada (não pode contaminar o tampo!).
        if (x === table.x && y === table.y && z === table.z) {
            return { sky: 0, block: 0, packed: 0, hue: null, hueStrength: 0 };
        }
        // Voxel de ar imediatamente acima da bancada.
        if (x === table.x && y === table.y + 1 && z === table.z) {
            const packed = hue && hueStrength > 0
                ? packRgbLight(hue[0] * airBlock, hue[1] * airBlock, hue[2] * airBlock)
                : packRgbLight(airBlock, airBlock, airBlock);
            return { sky: airSky, block: airBlock, packed, hue, hueStrength };
        }
        return { sky: 0, block: 0, packed: 0, hue: null, hueStrength: 0 };
    };

    const out = {};
    // Ao ar livre (crepúsculo/noite): sky permanece 1.0 (sem multiplicar por daylightForObjects!).
    sampleCraftingTableSurfaceLight(table.x + 0.5, table.y + 1.15, table.z + 0.5, makeRead(15, 0), null, out);
    approx(out.sky, 1.0, 1e-9, 'sky não é contaminado pelo bloco sólido nem por daylightForObjects: ');
    approx(out.block, 0, 1e-9);

    // Verifica que o uniform enviado ao MeshLambertMaterial da bancada dá 1.0 (sem cair para 0.29!).
    const scene = new THREE.Scene();
    const { display } = makeDisplay({ scene });
    display.setStation(table, { playerX: table.x + 0.5, playerZ: table.z + 3.5 });
    const slots = Array(9).fill(null);
    slots[0] = { id: ID.PLANKS, count: 1 };
    display.syncSlots(slots, { animate: false });
    updateCreatureVoxelLighting(THREE, display.root, out);
    const litMat = slotStack(display.root, 0).children[0].material;
    const shader = { uniforms: {}, vertexShader: '#include <common>', fragmentShader: '#include <common>\n#include <color_fragment>\n#include <emissivemap_fragment>' };
    litMat.onBeforeCompile(shader);
    approx(shader.uniforms.uVoxelObjectLight.value.x, 1.0, 1e-6, 'tampo ao ar livre não cai para preto à noite: ');

    // Caverna fechada sem luz: respeita o piso escuro do terreno (0.20, 0).
    sampleCraftingTableSurfaceLight(table.x + 0.5, table.y + 1.15, table.z + 0.5, makeRead(0, 0), null, out);
    approx(out.sky, 0, 1e-9);
    approx(out.block, 0, 1e-9);
    updateCreatureVoxelLighting(THREE, display.root, out);
    approx(shader.uniforms.uVoxelObjectLight.value.x, 0.20, 1e-6, 'caverna fechada mantém piso escuro: ');
    approx(shader.uniforms.uVoxelObjectLight.value.y, 0, 1e-6);

    // Tocha colocada ao lado: 100% do nível no ar acima da bancada.
    sampleCraftingTableSurfaceLight(table.x + 0.5, table.y + 1.15, table.z + 0.5, makeRead(0, 14), null, out);
    approx(out.block, 14 / 15, 1e-9);
    assert.equal(out.hueStrength, 0);

    // Cogumelo azul + tocha segurada: preserva cor do cogumelo e reduz saturação ao somar chama da mão.
    sampleCraftingTableSurfaceLight(
        table.x + 0.5, table.y + 1.15, table.z + 0.5,
        makeRead(0, 10, [0.2, 0.53, 1.0], 0.8),
        { active: true, x: table.x + 0.5, y: table.y + 1.65, z: table.z + 1.5, intensity: 2.2, distance: 8, decay: 2 },
        out,
    );
    assert.ok(out.block > 10 / 15, `tocha segurada deve elevar blockLight (${out.block})`);
    assert.ok(out.hueStrength > 0 && out.hueStrength < 0.8, `saturação do cogumelo deve cair ao somar tocha (${out.hueStrength})`);
    display.dispose();
});

test('reuso de cópia iluminada viva evita removeFromParent/dispose em cada clique e sprites 32x32 cabem no slot', () => {
    const scene = new THREE.Scene();
    const table = { x: 2, y: 4, z: 3 };
    let removals = 0;
    let builtPx = null;
    const { display } = makeDisplay({
        scene,
        spritePixels: () => Array.from({ length: 32 }, () => Array(32).fill('#ffffff')),
        buildSpriteGeo: (pixels, px, depth) => {
            builtPx = px;
            return new THREE.BoxGeometry(px * pixels.length, depth, px * pixels.length);
        },
    });
    const origRemove = display.root.removeFromParent.bind(display.root);
    display.root.removeFromParent = () => { removals++; return origRemove(); };

    display.setStation(table, { playerX: table.x + 0.5, playerZ: table.z + 3.5 });
    const slots = Array(9).fill(null);
    slots[0] = { id: ID.PLANKS, count: 1 };
    display.syncSlots(slots, { animate: false });
    const removalsAfterFirst = removals;
    // Simula a substituição de material feita por updateCreatureVoxelLighting.
    const solidLit = new THREE.MeshLambertMaterial({ color: 0xffffff });
    slotStack(display.root, 0).children[0].material = solidLit;

    // Segundo bloco da mesma família reutiliza `solidLit` sem re-registrar a raiz.
    slots[1] = { id: ID.PLANKS, count: 2 };
    display.syncSlots(slots, { animate: false });
    assert.equal(removals, removalsAfterFirst, 'não re-registra a raiz quando já há cópia iluminada viva da família');
    assert.equal(slotStack(display.root, 1).children[0].material, solidLit);
    // Camada superior de bloco recebe giro Y determinístico mantendo X/Z centrados.
    assert.notEqual(slotStack(display.root, 1).children[1].rotation.y, 0, 'camada extra ganha leve giro Y');
    approx(slotStack(display.root, 1).children[1].position.x, 0, 1e-12);
    approx(slotStack(display.root, 1).children[1].position.z, 0, 1e-12);

    // Sprite 32x32 é reescalado pela metade para caber no mesmo espaço de um 16x16.
    slots[4] = { id: ID.STICK, count: 1 };
    display.syncSlots(slots, { animate: false });
    approx(builtPx, 0.015 * 0.5, 1e-9, 'pixel de sprite 32x32 escalado para caber no quadrante: ');

    // `pulseSlot` inicia leve bounce no item sem alterar luz nem dimensões base.
    display.pulseSlot(4, 0.80);
    approx(slotStack(display.root, 4).scale.x, 0.80, 1e-9);
    display.update(0.2);
    approx(slotStack(display.root, 4).scale.x, 1.0, 1e-9);

    solidLit.dispose();
    display.dispose();
});
