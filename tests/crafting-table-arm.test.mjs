import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from '../vendor/three/three.module.js';
import { ID } from '../world-catalog.js';
import { PLAYER_MODEL_HEIGHT, createPlayerModel } from '../src/player/player-model.js';
import { rigLocomotion } from '../src/player/player-locomotion.js';
import { applyCrouchPose } from '../src/player/player-crouch-pose.js';
import { createPlayerSkeleton, resetPlayerPose } from '../src/player/player-skeleton.js';
import { H_CROUCH } from '../src/world/world-constants.js';
import { createPlayerHeldItem } from '../src/player/player-held-item.js';
import { createPlayerArmor } from '../src/player/player-armor.js';
import { createFirstPersonBody } from '../src/player/player-first-person-body.js';
import {
    computeArmPreviewTransform,
    configureUnifiedArmLighting,
    createCraftingTableArm,
    createUnifiedArmLightingUniforms,
    measureRightArmLengths,
    sampleArmArc,
    solveTwoBoneArmIK,
    updateUnifiedArmLightingUniforms,
} from '../src/player/crafting-table-arm.js';
import { createSoundEngine } from '../src/audio/sound-engine.js';
import { SOUND_RECIPES } from '../world-audio.js';

const UNIT = PLAYER_MODEL_HEIGHT / 32;

function createFixture(slotZ = 0.72) {
    const model = createPlayerModel(THREE);
    const locomotionRig = rigLocomotion(THREE, model);
    const skeleton = createPlayerSkeleton(model, locomotionRig);
    const heldItem = createPlayerHeldItem(THREE, model.rightArm);
    // Replica o reanexo real de `rigLocomotion` quando `heldItem` já existe.
    locomotionRig.elbows[1].attach(heldItem.anchor);
    const armor = createPlayerArmor(THREE, model, UNIT);
    const firstPersonBody = createFirstPersonBody(model);
    let slotOffset = { x: 0, y: 1.0, z: slotZ };
    const previews = [];

    const arm = createCraftingTableArm({
        THREE,
        playerModel: model,
        elbow: locomotionRig.elbows[1],
        playerArmor: armor,
        heldItemAnchor: heldItem.anchor,
        getSlotWorldPosition(slotIndex, out = {}) {
            const col = slotIndex % 3;
            const row = Math.floor(slotIndex / 3);
            out.x = slotOffset.x + (col - 1) * 0.22;
            out.y = slotOffset.y;
            out.z = slotOffset.z + (row - 1) * 0.22;
            return out;
        },
        createItemPreview(item) {
            const mesh = new THREE.Mesh(
                new THREE.BoxGeometry(0.1, 0.1, 0.1),
                new THREE.MeshBasicMaterial(),
            );
            mesh.userData.itemId = item.id;
            previews.push(mesh);
            return mesh;
        },
    });

    return {
        model,
        locomotionRig,
        skeleton,
        heldItem,
        armor,
        firstPersonBody,
        arm,
        previews,
        setSlotOffset(next) { slotOffset = next; },
    };
}

function assertRigidArm(arm, model, elbow, label) {
    const assertUnitScale = (node, name) => {
        assert.ok(Math.abs(node.scale.x - 1) < 1e-6, `${label}: ${name}.scale.x=${node.scale.x}`);
        assert.ok(Math.abs(node.scale.y - 1) < 1e-6, `${label}: ${name}.scale.y=${node.scale.y}`);
        assert.ok(Math.abs(node.scale.z - 1) < 1e-6, `${label}: ${name}.scale.z=${node.scale.z}`);
    };
    assertUnitScale(model.rightArm, 'rightArm');
    assertUnitScale(elbow, 'elbow');
    assertUnitScale(arm.handTipAnchor, 'handTipAnchor');
    for (const child of elbow.children) {
        if (child.name === 'heldItem') continue;
        assertUnitScale(child, child.name || 'child');
    }

    // Comprimentos medidos no espaço local rígido de `model.root`.
    model.root.updateMatrixWorld(true);
    const invRoot = new THREE.Matrix4().copy(model.root.matrixWorld).invert();
    const s = model.rightArm.getWorldPosition(new THREE.Vector3()).applyMatrix4(invRoot);
    const e = elbow.getWorldPosition(new THREE.Vector3()).applyMatrix4(invRoot);
    const tipLocal = new THREE.Vector3(0, -arm.lowerLen, 0);
    const h = tipLocal.applyMatrix4(elbow.matrixWorld).applyMatrix4(invRoot);

    for (const vec of [s, e, h]) {
        assert.ok(Number.isFinite(vec.x) && Number.isFinite(vec.y) && Number.isFinite(vec.z), `${label}: NaN/Infinity`);
    }
    const upperDist = s.distanceTo(e);
    const lowerDist = e.distanceTo(h);
    assert.ok(Math.abs(upperDist - arm.upperLen) < 1e-4, `${label}: upperDist=${upperDist} !== ${arm.upperLen}`);
    assert.ok(Math.abs(lowerDist - arm.lowerLen) < 1e-4, `${label}: lowerDist=${lowerDist} !== ${arm.lowerLen}`);
    assert.ok(model.torso.rotation.x >= -1e-6 && model.torso.rotation.x <= 0.35 + 1e-6,
        `${label}: torso.rotation.x fora do limite (${model.torso.rotation.x})`);
}

test('measureRightArmLengths lê os pivôs reais do personagem (5*unit e 7*unit)', () => {
    const model = createPlayerModel(THREE);
    const rig = rigLocomotion(THREE, model);
    const { upperLen, lowerLen } = measureRightArmLengths(model.rightArm, rig.elbows[1]);
    assert.ok(Math.abs(upperLen - 5 * UNIT) < 1e-5, `upperLen inesperado: ${upperLen}`);
    assert.ok(Math.abs(lowerLen - 7 * UNIT) < 1e-5, `lowerLen inesperado: ${lowerLen}`);
    model.dispose();
});

test('sampleArmArc faz ease-in-out cúbico com arco positivo no meio e clamp de t', () => {
    const from = { x: 0, y: 1, z: 0 };
    const to = { x: 1, y: 1, z: 2 };
    const start = sampleArmArc(from, to, -0.5, 0.2);
    const mid = sampleArmArc(from, to, 0.5, 0.2);
    const end = sampleArmArc(from, to, 1.5, 0.2);
    assert.deepEqual(start, from);
    assert.deepEqual(end, to);
    assert.ok(Math.abs(mid.x - 0.5) < 1e-6);
    assert.ok(Math.abs(mid.z - 1) < 1e-6);
    assert.ok(Math.abs(mid.y - 1.2) < 1e-6);
});

test('solveTwoBoneArmIK mantém ossos estritamente rígidos em qualquer distância e sem NaN', () => {
    const shoulder = { x: 0.34, y: 1.35, z: 0 };
    const upperLen = 5 * UNIT;
    const lowerLen = 7 * UNIT;
    const maxReach = (upperLen + lowerLen) * 0.985;
    const minReach = Math.max(0.08, Math.abs(upperLen - lowerLen) + 0.04);

    const targets = [
        { label: 'perto', pos: { x: 0.34, y: 1.35, z: 0.001 } },
        { label: 'normal', pos: { x: 0.15, y: 1.05, z: 0.45 } },
        { label: '2m', pos: { x: 0.15, y: 1.0, z: 2.0 } },
        { label: '4m', pos: { x: 0.15, y: 1.0, z: 4.0 } },
        { label: '6m', pos: { x: 0.15, y: 1.0, z: 6.0 } },
        { label: 'coincidente', pos: { x: shoulder.x, y: shoulder.y, z: shoulder.z } },
        { label: 'colinear', pos: { x: shoulder.x, y: shoulder.y - 0.6, z: shoulder.z } },
    ];
    for (const { label, pos } of targets) {
        const res = solveTwoBoneArmIK({ shoulder, target: pos, upperLen, lowerLen });
        for (const p of [res.elbow, res.hand]) {
            assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z), `${label}: NaN`);
        }
        const du = Math.hypot(res.elbow.x - shoulder.x, res.elbow.y - shoulder.y, res.elbow.z - shoulder.z);
        const dl = Math.hypot(res.hand.x - res.elbow.x, res.hand.y - res.elbow.y, res.hand.z - res.elbow.z);
        const dh = Math.hypot(res.hand.x - shoulder.x, res.hand.y - shoulder.y, res.hand.z - shoulder.z);
        assert.ok(Math.abs(du - upperLen) < 1e-4, `${label}: upper=${du} !== ${upperLen}`);
        assert.ok(Math.abs(dl - lowerLen) < 1e-4, `${label}: lower=${dl} !== ${lowerLen}`);
        assert.ok(dh >= minReach - 1e-4 && dh <= maxReach + 1e-4, `${label}: alcance fora [${minReach}, ${maxReach}] -> ${dh}`);
    }
});

test('reutiliza diretamente o braço real do personagem sem malhas substitutas', () => {
    const f = createFixture(0.6);
    assert.equal(f.arm.rightArm, f.model.rightArm);
    assert.equal(f.arm.elbow, f.locomotionRig.elbows[1]);
    assert.equal(f.arm.handTipAnchor.parent, f.locomotionRig.elbows[1]);

    const sleeve = f.locomotionRig.elbows[1].getObjectByName('sleeve');
    const hand = f.locomotionRig.elbows[1].getObjectByName('hand');
    assert.ok(sleeve && hand, 'malhas reais sleeve/hand devem permanecer sob o cotovelo real');
    assert.equal(f.arm.elbow.getObjectByName('sleeve'), sleeve);
    assert.equal(f.arm.elbow.getObjectByName('hand'), hand);

    // Nenhum BoxGeometry substituto criado além do handTipAnchor vazio.
    assert.equal(f.arm.handTipAnchor.children.length, 0);
    f.arm.dispose();
    f.armor.dispose();
    f.model.dispose();
});

test('mantém scale=(1,1,1) e comprimentos constantes em fill/empty/move/swap/craft e em 2m, 4m e 6m', () => {
    const f = createFixture(0.65);
    const actions = [
        { action: 'fill', toSlot: 4, itemId: 1, count: 1 },
        { action: 'empty', fromSlot: 4, itemId: 1, count: 1 },
        { action: 'move', fromSlot: 0, toSlot: 8, itemId: 2, count: 1 },
        { action: 'swap', fromSlot: 1, toSlot: 7, itemId: 3, count: 1 },
        { action: 'craft', fromSlot: 4, toSlot: 4, result: { id: 4, count: 1 } },
    ];
    for (const dist of [0.65, 2.0, 4.0, 6.0]) {
        f.setSlotOffset({ x: 0, y: 1.0, z: dist });
        for (const change of actions) {
            f.arm.enqueueChange(change);
            let maxLean = 0;
            for (let step = 0; step < 6; step++) {
                f.arm.update(0.05, { thirdViewActive: true });
                if (f.arm.isActive()) {
                    assertRigidArm(f.arm, f.model, f.locomotionRig.elbows[1], `${change.action}@${dist}m`);
                    maxLean = Math.max(maxLean, f.model.torso.rotation.x);
                }
            }
            if (dist >= 2.0) {
                assert.ok(maxLean > 0.05 && maxLean <= 0.35,
                    `tronco deve inclinar suavemente em ${dist}m, pico=${maxLean}`);
            }
            f.arm.clear(true);
        }
    }
    f.arm.dispose();
    f.armor.dispose();
    f.model.dispose();
});

test('em 1ª pessoa mostra só o braço direito real (e ombreira ativa), oculta heldItem e restaura tudo', () => {
    const f = createFixture(0.65);
    f.armor.setEquipment([null, { id: ID.IRON_CHESTPLATE }, null, null]);
    f.firstPersonBody.setFirstPerson(true);
    f.model.root.visible = false;
    f.heldItem.anchor.visible = true;

    const chestRightPivots = [];
    const chestLeftPivots = [];
    f.model.root.traverse((part) => {
        if (part.name === 'chest-right-pivot') chestRightPivots.push(part);
        if (part.name === 'chest-left-pivot') chestLeftPivots.push(part);
    });
    const activeRight = chestRightPivots.find((p) => p.parent?.visible);
    const inactiveRights = chestRightPivots.filter((p) => !p.parent?.visible);
    assert.ok(activeRight, 'deve existir ombreira direita no peitoral de ferro equipado');
    assert.equal(f.model.rightArm.visible, false);

    // Agacha pelo esqueleto lógico; a raiz e os membros permanecem unitários.
    resetPlayerPose(f.skeleton);
    f.model.root.scale.set(1, 1, 1);
    applyCrouchPose(f.skeleton, H_CROUCH, 0);
    f.arm.enqueueChange({ action: 'fill', toSlot: 4, itemId: 12, count: 1 });
    f.arm.update(0.08, { thirdViewActive: false, showFirstPersonBody: false });

    assert.equal(f.model.root.visible, true);
    assert.equal(f.model.rightArm.visible, true);
    assert.equal(f.model.head.visible, false);
    assert.equal(f.model.leftArm.visible, false);
    assert.equal(f.model.torso.visible, false);
    assert.equal(f.heldItem.anchor.visible, false);
    assert.equal(activeRight.visible, true, 'ombreira direita do peitoral equipado deve aparecer no gesto');
    for (const p of inactiveRights) assert.equal(p.visible, false, 'ombreiras não equipadas devem ficar ocultas');
    for (const p of chestLeftPivots) assert.equal(p.visible, false, 'ombreira esquerda deve ficar oculta em 1ª pessoa');
    assert.equal(f.model.root.scale.y, 1, '1ª pessoa não deve achatar o braço com scale.y de agachamento');
    assertRigidArm(f.arm, f.model, f.locomotionRig.elbows[1], '1p-iron-chest');

    // Troca para sem armadura: nenhuma ombreira deve aparecer.
    f.armor.setEquipment([null, null, null, null]);
    f.arm.update(0.04, { thirdViewActive: false, showFirstPersonBody: false });
    for (const p of chestRightPivots) assert.equal(p.visible, false);

    // Limpa e confirma restauração exata.
    f.arm.clear(false);
    assert.equal(f.model.root.visible, false);
    assert.equal(f.model.rightArm.visible, false);
    assert.equal(f.heldItem.anchor.visible, true);
    assert.ok(Math.abs(f.model.torso.rotation.x - 0.30) < 1e-6, 'pose de agachamento é restaurada após o gesto');
    assert.equal(f.model.root.scale.y, 1, 'a raiz permanece sem escala vertical');

    f.arm.dispose();
    f.armor.dispose();
    f.model.dispose();
});

test('em 3ª pessoa com agachamento resolve IK rígido em espaço local sem deformar escala do braço', () => {
    const f = createFixture(0.65);
    resetPlayerPose(f.skeleton);
    f.model.root.scale.set(1, 1, 1);
    applyCrouchPose(f.skeleton, H_CROUCH, 0);
    f.model.root.visible = true;
    f.heldItem.anchor.visible = true;
    f.arm.enqueueChange({ action: 'fill', toSlot: 2, itemId: 5, count: 1 });
    f.arm.update(0.1, { thirdViewActive: true });
    assertRigidArm(f.arm, f.model, f.locomotionRig.elbows[1], '3p-crouch');
    assert.equal(f.model.root.scale.y, 1);
    assert.equal(f.heldItem.anchor.visible, false);
    f.arm.clear(true);
    assert.equal(f.heldItem.anchor.visible, true);
    assert.equal(f.model.root.scale.y, 1);
    f.arm.dispose();
    f.armor.dispose();
    f.model.dispose();
});

test('fila limitada, coalescência e dispose seguro sem destruir o playerModel', () => {
    const f = createFixture(0.6);
    const sleeveGeo = f.locomotionRig.elbows[1].getObjectByName('sleeve').geometry;
    let disposedCount = 0;
    const origDispose = sleeveGeo.dispose.bind(sleeveGeo);
    sleeveGeo.dispose = () => { disposedCount++; origDispose(); };

    for (let i = 0; i < 8; i++) {
        f.arm.enqueueChange({ action: 'fill', toSlot: i % 3, itemId: 10 + i, count: 1 });
    }
    let elapsed = 0;
    while (f.arm.isActive() && elapsed < 2) {
        f.arm.update(1 / 60, { thirdViewActive: true });
        elapsed += 1 / 60;
    }
    assert.equal(f.arm.isActive(), false);
    assert.ok(elapsed <= 1.25, `fila demorou demais: ${elapsed}`);

    f.arm.dispose();
    assert.equal(disposedCount, 0, 'dispose do controlador não pode descartar geometrias do playerModel');
    f.armor.dispose();
    f.model.dispose();
});

test('código do braço não contém escalonamento dinâmico nem caixas substitutas', () => {
    const armSrc = readFileSync(new URL('../src/player/crafting-table-arm.js', import.meta.url), 'utf8');
    assert.doesNotMatch(armSrc, /MAX_STRETCH_FACTOR|reachScale|scale\.y\s*=|scale\.setScalar\(/);
    assert.doesNotMatch(armSrc, /BoxGeometry/);
    assert.match(armSrc, /scale\.set\(1,\s*1,\s*1\)/);

    const gameSrc = readFileSync(new URL('../src/core/game.js', import.meta.url), 'utf8');
    assert.match(gameSrc, /createCraftingTableArm\s*\(\{/);
    assert.match(gameSrc, /elbow:\s*locomotionRig\.elbows\[1\]/);
    assert.match(gameSrc, /playerArmor,/);
    assert.match(gameSrc, /heldItemAnchor:\s*playerHeldItem\?\.anchor/);
    assert.doesNotMatch(gameSrc, /hideThirdPersonRightArm|restoreThirdPersonRightArm|getCraftingArmAppearance/);
    assert.match(gameSrc, /hideHeldForTable[\s\S]*?hideLeftForArm[\s\S]*?if \(!pauseMenuShown && !sleep\.active && !thirdViewActive\) renderer\.render\(handScene, handCamera\);/);
    assert.match(gameSrc, /if \(craftingTableShowing\) \{\s*selectionCenter\.set\(0, -2, 0\);\s*selectionGlow\.value = 0;\s*\}/);
});

test('iluminação unificada do braço evita laranja rasante do sol, dupla iluminação e restaura materiais originais', () => {
    const uniforms = createUnifiedArmLightingUniforms(THREE);
    // Crepúsculo com sol fortemente alaranjado (0xffb070) e skyVoxel cheio.
    const sunsetColor = new THREE.Color(0xffb070);
    updateUnifiedArmLightingUniforms(uniforms, {
        sky: 1, block: 0, hue: null, hueStrength: 0,
        hemiSky: new THREE.Color(0xffb070),
        hemiGround: new THREE.Color(0x6a4a35),
        hemiIntensity: 0.34,
        sunColor: sunsetColor,
        sunIntensity: 0.25,
        sunDir: new THREE.Vector3(1, 0.1, 0.2),
    });
    assert.equal(uniforms.uArmLight.value.x, 1, 'sem dupla iluminação solar no braço');
    assert.equal(uniforms.uArmLight.value.y, 0);
    // A saturação quente (R - B) do sol deve ser amortecida pela mistura com a luminância.
    const rawSpread = sunsetColor.r - sunsetColor.b;
    const dampedSpread = uniforms.uArmSunColor.value.r - uniforms.uArmSunColor.value.b;
    assert.ok(dampedSpread < rawSpread * 0.5, `sol do pôr do sol deve ser amortecido (${dampedSpread} vs ${rawSpread})`);

    // Verifica que o shader GLSL gerado é válido, sem escapes literais nem duplicação de `voxelWarmLight`.
    const testMat = new THREE.MeshBasicMaterial();
    configureUnifiedArmLighting(testMat, uniforms);
    const shader = {
        uniforms: {},
        vertexShader: '#include <common>\n#include <begin_vertex>',
        fragmentShader: '#include <common>\n#include <color_fragment>\n#include <opaque_fragment>',
    };
    testMat.onBeforeCompile(shader);
    assert.ok(!shader.fragmentShader.includes('\\n'), 'GLSL sem escapes literais');
    assert.equal((shader.fragmentShader.match(/vec3 voxelWarmLight\(/g) ?? []).length, 1);
    assert.match(shader.fragmentShader, /RECIPROCAL_PI/);
    assert.match(shader.fragmentShader, /0\.18 \+ 0\.82 \* uArmLight\.x/);
    assert.match(shader.fragmentShader, /max\(max\(armWarm\.r,\s*armWarm\.g\),\s*armWarm\.b\)/);

    // Ciclo real com peitoral de ferro + miniatura + item equipado oculto (não tocado!).
    const f = createFixture(0.65);
    f.armor.setEquipment([null, { id: ID.IRON_CHESTPLATE }, null, null]);
    const heldChild = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshLambertMaterial({ color: 0xff0000 }));
    f.heldItem.anchor.add(heldChild);
    const origHeldMat = heldChild.material;
    const sleeve = f.locomotionRig.elbows[1].getObjectByName('sleeve');
    const origSleeveMat = sleeve.material;
    const activeChestRight = [];
    f.model.root.traverse((part) => {
        if (part.name === 'chest-right-pivot' && part.parent?.visible) {
            part.traverse((child) => { if (child.isMesh) activeChestRight.push([child, child.material]); });
        }
    });
    assert.ok(activeChestRight.length > 0);

    // Caverna fechada sem luz: uniforms ficam em piso escuro (0, 0).
    f.arm.enqueueChange({ action: 'fill', toSlot: 4, itemId: ID.PLANKS, count: 1 });
    f.arm.update(0.08, {
        thirdViewActive: false,
        showFirstPersonBody: false,
        light: {
            sky: 0, block: 0, hue: [0.2, 0.5, 1], hueStrength: 0.8,
            hemiSky: new THREE.Color(0x2a3d66),
            hemiGround: new THREE.Color(0x161f33),
            hemiIntensity: 0.22,
            sunColor: new THREE.Color(0x8fa6ff),
            sunIntensity: 0.14,
            sunDir: new THREE.Vector3(0, -1, 0),
        },
    });
    assert.equal(f.arm.lightingUniforms.uArmLight.value.x, 0);
    assert.equal(f.arm.lightingUniforms.uArmLight.value.y, 0);
    assert.notEqual(sleeve.material, origSleeveMat, 'manga recebeu cópia unificada durante o gesto');
    assert.equal(sleeve.material.isMeshBasicMaterial, true, 'cópia unificada não sofre sunLight rasante');
    assert.equal(heldChild.material, origHeldMat, 'item equipado oculto não teve seu material alterado');
    for (const [child, orig] of activeChestRight) {
        assert.notEqual(child.material, orig, 'ombreira ativa recebeu cópia unificada');
    }
    assert.ok(f.previews.length > 0, 'miniatura foi criada');
    assert.equal(f.previews[0].material.isMeshBasicMaterial, true, 'miniatura também usa material unificado');
    assertRigidArm(f.arm, f.model, f.locomotionRig.elbows[1], '1p-unified-light-cave');

    // Encerrar restaura exatamente os materiais originais (inclusive manga, ombreira e miniatura).
    f.arm.clear(false);
    assert.equal(sleeve.material, origSleeveMat, 'manga restaurada ao material original');
    assert.equal(heldChild.material, origHeldMat);
    for (const [child, orig] of activeChestRight) {
        assert.equal(child.material, orig, 'ombreira restaurada ao material original');
    }

    // Sem vazar nem descartar os materiais originais do playerModel no dispose.
    f.arm.dispose();
    f.armor.dispose();
    f.model.dispose();
    heldChild.geometry.dispose();
    origHeldMat.dispose();
    testMat.dispose();
});

test('gestos encadeados, toque no tampo, suavização do tronco e reset de inclinação da miniatura', () => {
    // Distância maior (2.6 m) força inclinação do tronco: deve suavizar progressivamente.
    const f = createFixture(2.6);
    f.arm.enqueueChange({ action: 'fill', toSlot: 0, itemId: ID.PLANKS, count: 1 });
    f.arm.enqueueChange({ action: 'empty', fromSlot: 0, itemId: ID.PLANKS, count: 1 });
    f.arm.enqueueChange({ action: 'craft', fromSlot: 0, toSlot: 4, itemId: ID.PLANKS, result: { id: ID.STICK, count: 4 } });

    // Primeiro passo curto: o tronco não salta instantaneamente até o alvo máximo.
    f.arm.update(0.016, { thirdViewActive: false, showFirstPersonBody: false });
    const leanStep1 = f.model.torso.rotation.x;
    for (let i = 0; i < 6; i++) f.arm.update(0.016, { thirdViewActive: false, showFirstPersonBody: false });
    const leanMid = f.model.torso.rotation.x;
    assert.ok(leanMid >= leanStep1, `inclinação do tronco evolui suavemente (${leanStep1} -> ${leanMid})`);
    assert.ok(leanMid <= 0.35 + 1e-6, 'tronco respeita limite rígido');

    // Acompanha transição do 1º gesto para o 2º e 3º: verifica inclinação de transporte
    // da miniatura e continuidade sem saltos bruscos.
    let handMaxDistJump = 0;
    const prevHand = new THREE.Vector3();
    const curHand = new THREE.Vector3();
    f.arm.handTipAnchor.getWorldPosition(prevHand);
    let sawHoverTilt = false;
    const lastActiveHand = new THREE.Vector3();
    for (let i = 0; i < 90; i++) {
        f.arm.update(0.016, { thirdViewActive: false, showFirstPersonBody: false });
        if (!f.arm.isActive()) break;
        f.arm.handTipAnchor.getWorldPosition(curHand);
        lastActiveHand.copy(curHand);
        const jump = curHand.distanceTo(prevHand);
        if (jump > handMaxDistJump) handMaxDistJump = jump;
        prevHand.copy(curHand);
        if (Math.abs(f.arm.handTipAnchor.rotation.x) > 0.01 || Math.abs(f.arm.handTipAnchor.rotation.z) > 0.01) {
            sawHoverTilt = true;
        }
        assertRigidArm(f.arm, f.model, f.locomotionRig.elbows[1], `chain-${i}`);
    }
    assert.equal(f.arm.isActive(), false, 'fila encadeada termina e desativa o override');
    assert.ok(sawHoverTilt, 'miniatura recebe leve inclinação de transporte durante o arco');
    assert.ok(handMaxDistJump < 0.28, `sem salto brusco entre gestos encadeados (maxJump=${handMaxDistJump})`);
    assert.ok(lastActiveHand.z >= 0.20 && lastActiveHand.y >= 0.80,
        `último frame ativo retorna ao canto inferior direito em 1ª pessoa (${lastActiveHand.toArray().join(',')})`);
    assert.equal(f.arm.handTipAnchor.rotation.x, 0, 'rotação da miniatura zera ao encerrar');
    assert.equal(f.arm.handTipAnchor.rotation.z, 0, 'roll da miniatura zera ao encerrar');
    assert.equal(f.model.torso.rotation.x, 0, 'tronco volta ao repouso ao encerrar');

    f.arm.dispose();
    f.armor.dispose();
    f.model.dispose();
});

test('coalescência da fila sob rajada: cancela fill+empty, limita backlog em 3 e craft responde mais rápido', () => {
    const events = [];
    const model = createPlayerModel(THREE);
    const locomotionRig = rigLocomotion(THREE, model);
    const arm = createCraftingTableArm({
        THREE,
        playerModel: model,
        elbow: locomotionRig.elbows[1],
        getSlotWorldPosition: (slot, out = {}) => {
            out.x = ((slot % 3) - 1) * 0.22;
            out.y = 1.0;
            out.z = 0.72 + (Math.floor(slot / 3) - 1) * 0.22;
            return out;
        },
        onContact: (ev) => events.push(ev),
    });

    // Ativo (`fill` no slot 0) + fila pendente (`fill` no 1 seguido de `empty` no 1 → se cancelam!).
    arm.enqueueChange({ action: 'fill', toSlot: 0, itemId: ID.PLANKS, count: 1 });
    arm.enqueueChange({ action: 'fill', toSlot: 1, itemId: ID.STICK, count: 1 });
    arm.enqueueChange({ action: 'empty', fromSlot: 1, itemId: ID.STICK, count: 1 });
    for (let i = 0; i < 30; i++) {
        arm.update(0.016, { thirdViewActive: false, showFirstPersonBody: false });
        if (!arm.isActive()) break;
    }
    assert.equal(arm.isActive(), false, 'par fill+empty pendente no mesmo slot foi cancelado');
    assert.equal(events.filter(e => e.slot === 1).length, 0, 'slot cancelado não gerou contato/som');
    assert.equal(events.filter(e => e.slot === 0 && e.type === 'place').length, 1);

    // Gesto `craft` isolado é mais curto que `fill` e dispara contato `craft` no slot 4.
    events.length = 0;
    const measureFrames = (change) => {
        arm.enqueueChange(change);
        let frames = 0;
        for (let i = 0; i < 60; i++) {
            arm.update(0.01, { thirdViewActive: false, showFirstPersonBody: false });
            frames++;
            if (!arm.isActive()) break;
        }
        return frames;
    };
    const fillFrames = measureFrames({ action: 'fill', toSlot: 2, itemId: ID.PLANKS, count: 1 });
    const craftFrames = measureFrames({ action: 'craft', fromSlot: 0, toSlot: 4, itemId: ID.PLANKS, result: { id: ID.STICK, count: 4 } });
    assert.ok(craftFrames < fillFrames, `craft (${craftFrames}f) deve ser mais curto que fill (${fillFrames}f)`);
    assert.ok(events.some(e => e.type === 'craft' && e.slot === 4), 'craft disparou contato no quadrante central');

    // Rajada com limite de backlog (3) + `craft` limpa pendentes redundantes.
    events.length = 0;
    for (let s = 0; s < 8; s++) {
        arm.enqueueChange({ action: 'fill', toSlot: s, itemId: ID.PLANKS, count: 1 });
    }
    arm.enqueueChange({ action: 'craft', fromSlot: 0, toSlot: 4, itemId: ID.PLANKS, result: { id: ID.STICK, count: 4 } });
    for (let i = 0; i < 60; i++) {
        arm.update(0.016, { thirdViewActive: false, showFirstPersonBody: false });
        if (!arm.isActive()) break;
    }
    assert.equal(arm.isActive(), false, 'rajada encerrou rapidamente sem reproduzir passado longo');
    assert.ok(events.some(e => e.type === 'craft'), 'craft da rajada executou normalmente');
    assert.ok(events.filter(e => e.type === 'place').length <= 1, 'craft descartou pendentes redundantes de arranjo');

    arm.dispose();
    model.dispose();
});

test('anti-clipping vertical nos slots 0..8, rigidez em agachamento e cancelamento ao fechar/quebrar', () => {
    const f = createFixture(0.68);
    const handWorld = new THREE.Vector3();
    for (let slot = 0; slot < 9; slot++) {
        resetPlayerPose(f.skeleton);
        f.model.root.scale.set(1, 1, 1);
        applyCrouchPose(f.skeleton, H_CROUCH, 0);
        f.arm.enqueueChange({ action: 'fill', toSlot: slot, itemId: ID.PLANKS, count: 1 });
        for (let i = 0; i < 30; i++) {
            f.arm.update(0.016, { thirdViewActive: false, showFirstPersonBody: false });
            if (!f.arm.isActive()) break;
            assertRigidArm(f.arm, f.model, f.locomotionRig.elbows[1], `anti-clip-s${slot}-f${i}`);
            // Durante a manipulação sobre o tampo (até o pouso), a mão nunca atravessa `tableY + 1.0`.
            if (i < 10) {
                f.arm.handTipAnchor.getWorldPosition(handWorld);
                assert.ok(handWorld.y >= 1.0 - 1e-4, `mão não atravessa tampo no slot ${slot} f${i} (y=${handWorld.y})`);
            }
        }
    }

    const sleeve = f.locomotionRig.elbows[1].getObjectByName('sleeve');
    const origMat = sleeve.material;
    f.arm.enqueueChange({ action: 'fill', toSlot: 4, itemId: ID.PLANKS, count: 1 });
    f.arm.update(0.016, {
        thirdViewActive: false,
        showFirstPersonBody: false,
        light: { sky: 1, block: 0, hue: [1, 1, 1], hueStrength: 0, hemiSky: new THREE.Color(1, 1, 1), hemiGround: new THREE.Color(0.3, 0.3, 0.3), hemiIntensity: 0.8, sunColor: new THREE.Color(1, 1, 1), sunIntensity: 0.6, sunDir: new THREE.Vector3(0, 1, 0) },
    });
    assert.equal(sleeve.material.isMeshBasicMaterial, true, 'primeiro frame já entra com material unificado');
    assert.equal(f.heldItem.anchor.visible, false, 'item equipado ocultado no primeiro frame ativo');
    f.arm.enqueueChange({ action: 'close' });
    assert.equal(f.arm.isActive(), false);
    assert.equal(sleeve.material, origMat, 'close restaura material original');
    assert.equal(f.heldItem.anchor.visible, true, 'close restaura item equipado');
    assert.ok(Math.abs(f.model.torso.rotation.x - 0.30) < 1e-6, 'pose de agachamento restaurada ao fechar o gesto');
    assert.equal(f.model.rightArm.scale.x, 1);

    f.arm.dispose();
    f.armor.dispose();
    f.model.dispose();
});

test('offsets/rotações válidas por categoria e som procedural com cooldown sem AudioContext', () => {
    const categories = ['block', 'tool', 'plant', 'flat'];
    const seen = new Set();
    for (const cat of categories) {
        const t = computeArmPreviewTransform(cat);
        assert.equal(t.category, cat);
        assert.equal(t.position.length, 3);
        assert.equal(t.rotation.length, 3);
        assert.ok(t.position.every(Number.isFinite) && t.rotation.every(Number.isFinite));
        assert.ok(t.position[2] > 0.04, `${cat}: posicionado à frente dos dedos sem entrar na manga`);
        seen.add(`${t.position.join(',')}|${t.rotation.join(',')}`);
    }
    assert.equal(seen.size, categories.length, 'cada categoria tem encaixe próprio');
    assert.equal(computeArmPreviewTransform('desconhecido').category, 'flat');

    // Garante em espaço de mundo que nenhuma categoria fica de cabeça para baixo
    // nem recuada para dentro do punho durante o transporte sobre a bancada.
    const orientFixture = createFixture(0.75);
    orientFixture.model.root.position.set(0, 0, 0);
    orientFixture.model.root.rotation.set(0, Math.PI, 0, 'YXZ');
    orientFixture.setSlotOffset({ x: 0, y: 1.0, z: -0.9 });
    orientFixture.arm.enqueueChange({ action: 'fill', toSlot: 4, itemId: ID.TORCH, count: 1 });
    for (let i = 0; i < 6; i++) {
        orientFixture.arm.update(0.025, { thirdViewActive: false, showFirstPersonBody: false });
    }
    const probe = new THREE.Object3D();
    const qWorld = new THREE.Quaternion();
    for (const cat of categories) {
        const t = computeArmPreviewTransform(cat);
        assert.ok(t.position[1] < 0, `${cat}: deslocado para a ponta dos dedos (-Y)`);
        probe.position.set(...t.position);
        probe.rotation.set(...t.rotation);
        orientFixture.arm.handTipAnchor.add(probe);
        orientFixture.arm.handTipAnchor.updateMatrixWorld(true);
        probe.getWorldQuaternion(qWorld);
        const upAxis = cat === 'tool'
            ? new THREE.Vector3(Math.SQRT1_2, Math.SQRT1_2, 0).applyQuaternion(qWorld)
            : new THREE.Vector3(0, 1, 0).applyQuaternion(qWorld);
        assert.ok(upAxis.y > 0.7, `${cat}: eixo superior deve apontar para cima no mundo (y=${upAxis.y.toFixed(3)})`);
        orientFixture.arm.handTipAnchor.remove(probe);
    }
    orientFixture.arm.dispose();
    orientFixture.armor.dispose();
    orientFixture.model.dispose();

    assert.ok(SOUND_RECIPES['craft-place']);
    assert.ok(SOUND_RECIPES['craft-pickup']);
    assert.ok(SOUND_RECIPES['craft-done']);
    assert.equal(SOUND_RECIPES['craft-done'].repeat, 2);

    let clock = 100;
    const played = [];
    const engine = createSoundEngine({
        getAudio: () => ({ play: (name, opts) => { played.push({ name, rate: opts.rate }); return true; } }),
        getPlayer: () => ({ pos: { x: 0, y: 0, z: 0 } }),
        getWorld: () => ({ getBlock: () => 0 }),
        getCurrentHit: () => null,
        ID, getDay: () => 1, WATER_LEVEL: 0,
        playing: () => true, isDead: () => false, isHidden: () => false,
        isSprinting: () => false, isCrouching: () => false, haptic: () => {},
        now: () => clock,
        random: () => 0.75,
    });
    assert.equal(engine.playCraftingTableSound('place'), true);
    clock += 20;
    assert.equal(engine.playCraftingTableSound('place'), false, 'cooldown bloqueia repetição imediata');
    assert.equal(engine.playCraftingTableSound('craft'), true, 'craft corta cooldown de place');
    clock += 80;
    assert.equal(engine.playCraftingTableSound('pickup'), true);
    assert.deepEqual(played.map(p => p.name), ['craft-place', 'craft-done', 'craft-pickup']);
    assert.ok(played.every(p => p.rate >= 0.94 && p.rate <= 1.06));

    const silentEngine = createSoundEngine({
        getAudio: () => null,
        getPlayer: () => ({ pos: { x: 0, y: 0, z: 0 } }),
        getWorld: () => ({ getBlock: () => 0 }),
        getCurrentHit: () => null,
        ID, getDay: () => 1, WATER_LEVEL: 0,
        playing: () => true, isDead: () => false, isHidden: () => false,
        isSprinting: () => false, isCrouching: () => false, haptic: () => {},
    });
    assert.equal(silentEngine.playCraftingTableSound('place'), false);
    assert.equal(silentEngine.playCraftingTableSound('invalido'), false);
});
