import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from '../vendor/three/three.module.js';
import { createPlayerArmor } from '../src/player/player-armor.js';
import { createFirstPersonBody } from '../src/player/player-first-person-body.js';
import { createPlayerModel, PLAYER_MODEL_HEIGHT } from '../src/player/player-model.js';
import { applyGroundPose, groundPose, rigLocomotion } from '../src/player/player-locomotion.js';
import { applyCrouchPose, CROUCH_HIP_PITCH, CROUCH_KNEE_FLEX, CROUCH_TORSO_DROP,
    CROUCH_TORSO_LEAN, crouchPoseWeight } from '../src/player/player-crouch-pose.js';
import { createPlayerSkeleton, resetPlayerPose } from '../src/player/player-skeleton.js';
import { H_CROUCH, H_STAND } from '../src/world/world-constants.js';
import { ID } from '../world-catalog.js';

const UNIT = PLAYER_MODEL_HEIGHT / 32;
const near = (actual, expected, epsilon = 1e-9, message = '') => {
    assert.ok(Math.abs(actual - expected) <= epsilon,
        `${message ? `${message}: ` : ''}${actual} !== ${expected} (±${epsilon})`);
};

function minimumSkinnedY(root) {
    let minimum = Infinity;
    const point = new THREE.Vector3();
    root.updateWorldMatrix(true, true);
    root.traverse(mesh => {
        if (!mesh.isSkinnedMesh) return;
        mesh.skeleton.update();
        const position = mesh.geometry.getAttribute('position');
        for (let i = 0; i < position.count; i++) {
            mesh.getVertexPosition(i, point);
            point.applyMatrix4(mesh.matrixWorld);
            minimum = Math.min(minimum, point.y);
        }
    });
    return minimum;
}

function fixture(options) {
    const model = createPlayerModel(THREE, {}, options);
    const rig = rigLocomotion(THREE, model);
    const skeleton = createPlayerSkeleton(model, rig);
    return { model, rig, skeleton };
}

test('peso do agachamento vem da altura física e desaparece proporcionalmente durante o nado', () => {
    near(crouchPoseWeight(H_STAND), 0);
    near(crouchPoseWeight(H_CROUCH), 1);
    near(crouchPoseWeight((H_STAND + H_CROUCH) / 2), 0.5);
    near(crouchPoseWeight(H_CROUCH, 0.25), 0.75);
    near(crouchPoseWeight((H_STAND + H_CROUCH) / 2, 0.5), 0.25);
    near(crouchPoseWeight(H_CROUCH, 1), 0);
    near(crouchPoseWeight(H_STAND + 4, 0.2), 0);
    near(crouchPoseWeight(H_CROUCH - 4, -1), 1);
    near(crouchPoseWeight(Number.NaN), 0);
    near(crouchPoseWeight(H_CROUCH, Number.NaN), 1);
});

test('reset entre quadros evita deriva e a pose não cria nós novos', () => {
    const { model, skeleton } = fixture({ outfit: false });
    const rootChildren = model.root.children.length;
    const torsoChildren = model.torso.children.length;
    model.root.scale.set(1, 1, 1);
    for (let frame = 0; frame < 60; frame++) {
        resetPlayerPose(skeleton);
        applyCrouchPose(skeleton, H_CROUCH, 0);
    }
    near(model.torso.position.y, 12 * UNIT - CROUCH_TORSO_DROP);
    near(model.torso.rotation.x, CROUCH_TORSO_LEAN);
    near(model.head.position.y, model.torso.position.y + 12 * UNIT * Math.cos(CROUCH_TORSO_LEAN));
    assert.equal(model.root.children.length, rootChildren);
    assert.equal(model.torso.children.length, torsoChildren);
    assert.deepEqual(model.root.scale.toArray(), [1, 1, 1]);
    model.dispose();
});

test('updatePlayerBody integra a pose depois da passada/animações e sincroniza armadura em ambas as câmeras', () => {
    const source = readFileSync(new URL('../src/core/game-render-environment.js', import.meta.url), 'utf8');
    const start = source.indexOf('function updatePlayerBody(');
    const end = source.indexOf('\nfunction sheepSkyLight', start);
    assert.ok(start >= 0 && end > start, 'função updatePlayerBody encontrada');
    const body = source.slice(start, end);
    assert.match(body, /resetPlayerPose\(playerSkeleton\);\s*playerModel\.root\.scale\.set\(1, 1, 1\)/);
    assert.doesNotMatch(body, /root\.scale\.y\s*=\s*player\.height\s*\/\s*H_STAND/);

    const firstPersonAt = body.indexOf('if (firstPerson)');
    const firstBranch = body.slice(firstPersonAt, body.indexOf('const tpHeldMesh'));
    assert.ok(body.indexOf('applyGroundPose') < firstPersonAt, 'a passada é composta antes do agachamento');
    assert.match(firstBranch, /applySmoothedBodyPose\(\)[\s\S]*?firstPersonBody\.align[\s\S]*?playerArmor\.sync\(\)/);
    const thirdBranch = body.slice(body.indexOf('const tpHeldMesh'));
    assert.match(thirdBranch, /applyThirdPersonEatPose[\s\S]*?applySmoothedBodyPose\(\)[\s\S]*?pendingAppleCrumbBites[\s\S]*?playerArmor\.sync\(\)/);
    assert.match(source, /applyCrouchPoseWeight\(playerSkeleton, playerPoseSmoothing\.crouch, supportWeight\)/);
    assert.match(source, /playerPoseSmoothingPose\(playerPoseSmoothing, smoothedPlayerPose\)/);
    assert.match(source, /compensatePlayerFeet\(playerSkeleton, supportWeight\)/);
});

test('pose aditiva baixa e inclina o tronco sem alterar o olhar, a passada ou escalas', () => {
    const { model, skeleton } = fixture({ outfit: false });
    const rootBefore = {
        position: model.root.position.toArray(),
        rotation: model.root.rotation.toArray(),
        scale: model.root.scale.toArray(),
    };
    const scalesBefore = Object.values(skeleton.joints).filter(Boolean)
        .map(joint => [joint, joint.scale.toArray()]);

    // Simula canais já escritos pela passada/animações: agachar soma, não substitui.
    model.torso.rotation.y = 0.08;
    model.head.rotation.x = 0.12;
    model.leftArm.rotation.x = -0.42;
    model.rightArm.rotation.x = 0.31;
    model.leftLeg.rotation.x = 0.18;
    model.rightLeg.rotation.x = -0.07;
    const leftElbowBefore = skeleton.joints.leftElbow.rotation.x;
    const rightElbowBefore = skeleton.joints.rightElbow.rotation.x;

    const weight = applyCrouchPose(skeleton, H_CROUCH, 0);
    near(weight, 1);
    near(model.torso.position.y, 12 * UNIT - CROUCH_TORSO_DROP);
    near(model.torso.rotation.x, CROUCH_TORSO_LEAN);
    near(model.torso.rotation.y, 0.08);
    near(model.head.rotation.x, 0.12, 1e-9, 'a cabeça não cancela nem recebe inclinação do tronco');
    near(model.leftArm.rotation.x, -0.42 + CROUCH_TORSO_LEAN);
    near(model.rightArm.rotation.x, 0.31 + CROUCH_TORSO_LEAN);
    near(model.leftLeg.rotation.x, 0.18 + CROUCH_HIP_PITCH);
    near(model.rightLeg.rotation.x, -0.07 + CROUCH_HIP_PITCH);
    near(skeleton.joints.leftElbow.rotation.x, leftElbowBefore);
    near(skeleton.joints.rightElbow.rotation.x, rightElbowBefore);
    assert.deepEqual({
        position: model.root.position.toArray(),
        rotation: model.root.rotation.toArray(),
        scale: model.root.scale.toArray(),
    }, rootBefore, 'a pose lógica não move nem escala a raiz');
    for (const [joint, scale] of scalesBefore) assert.deepEqual(joint.scale.toArray(), scale, `${joint.name} mantém sua escala`);

    resetPlayerPose(skeleton);
    applyCrouchPose(skeleton, H_CROUCH, 0.5);
    near(model.torso.rotation.x, CROUCH_TORSO_LEAN * 0.5);
    near(model.torso.position.y, 12 * UNIT - CROUCH_TORSO_DROP * 0.5);
    near(model.leftArm.rotation.x, CROUCH_TORSO_LEAN * 0.5);
    near(model.leftLeg.rotation.x, CROUCH_HIP_PITCH * 0.5);
    model.dispose();
});

test('cabeça e ombros acompanham a ponta inclinada do tronco; pernas inteiras mantêm os pés junto ao chão', () => {
    const { model, skeleton } = fixture({ outfit: false });
    const rootChildrenBefore = model.root.children.map(node => node.name);
    resetPlayerPose(skeleton);
    model.root.scale.set(1, 1, 1);
    applyCrouchPose(skeleton, H_CROUCH, 0);
    model.root.updateMatrixWorld(true);

    const link = new THREE.Vector3(0, 12 * UNIT, 0).applyQuaternion(model.torso.quaternion);
    const torsoTop = model.torso.position.clone().add(link);
    near(model.head.position.x, torsoTop.x);
    near(model.head.position.y, torsoTop.y);
    near(model.head.position.z, torsoTop.z);
    for (const shoulder of [model.leftArm, model.rightArm]) {
        near(shoulder.position.y, torsoTop.y);
        near(shoulder.position.z, torsoTop.z);
        near(shoulder.rotation.x, CROUCH_TORSO_LEAN);
    }
    const gaze = new THREE.Vector3(0, 0, 1).applyQuaternion(model.head.quaternion);
    near(gaze.y, 0, 1e-9, 'cabeça acompanha sem inclinar a direção do olhar');

    assert.ok(model.torso.position.y < model.leftLeg.position.y,
        'o tronco se sobrepõe à linha dos quadris, sem abrir uma fenda anatômica');
    for (const [name, leg] of [['pé esquerdo', model.leftLeg], ['pé direito', model.rightLeg]]) {
        const minimumY = minimumSkinnedY(leg);
        assert.ok(minimumY > -0.03 && minimumY < 0.03,
            `${name} fica junto ao chão (min.y=${minimumY})`);
    }
    assert.deepEqual(model.root.children.map(node => node.name), rootChildrenBefore,
        'a composição não reparenta nem cria juntas no modelo');
    for (const joint of Object.values(skeleton.joints).filter(Boolean)) {
        assert.deepEqual(joint.scale.toArray(), [1, 1, 1], `${joint.name || 'junta'} não recebe escala de agachamento`);
    }
    model.dispose();
});

test('passada e agachamento articulam joelhos reais sem duplicar pivôs', () => {
    const { model, rig, skeleton } = fixture({ outfit: false });
    assert.strictEqual(skeleton.joints.leftKnee, rig.knees[0]);
    assert.strictEqual(skeleton.joints.rightKnee, rig.knees[1]);
    resetPlayerPose(skeleton);
    model.root.scale.set(1, 1, 1);
    const gait = groundPose({ foot: 0, run: 0.25 }, 0.72, 0.34);
    applyGroundPose(model, rig, gait, 1);
    const gaitLeftLeg = model.leftLeg.rotation.x;
    const gaitRightLeg = model.rightLeg.rotation.x;
    const gaitLeftKnee = rig.knees[0].rotation.x;
    const gaitRightKnee = rig.knees[1].rotation.x;
    const gaitLeftArm = model.leftArm.rotation.x;
    const gaitRightArm = model.rightArm.rotation.x;
    applyCrouchPose(skeleton, H_CROUCH, 0);
    near(model.leftLeg.rotation.x, gaitLeftLeg + CROUCH_HIP_PITCH);
    near(model.rightLeg.rotation.x, gaitRightLeg + CROUCH_HIP_PITCH);
    near(rig.knees[0].rotation.x, gaitLeftKnee + CROUCH_KNEE_FLEX);
    near(rig.knees[1].rotation.x, gaitRightKnee + CROUCH_KNEE_FLEX);
    near(model.leftArm.rotation.x, gaitLeftArm + CROUCH_TORSO_LEAN);
    near(model.rightArm.rotation.x, gaitRightArm + CROUCH_TORSO_LEAN);
    near(model.root.scale.y, 1);

    const leftKnee = new THREE.Group();
    const rightKnee = new THREE.Group();
    leftKnee.name = 'left-knee-test';
    rightKnee.name = 'right-knee-test';
    model.leftLeg.add(leftKnee);
    model.rightLeg.add(rightKnee);
    const withKnees = createPlayerSkeleton(model, { ...rig, knees: [leftKnee, rightKnee] });
    resetPlayerPose(withKnees);
    applyCrouchPose(withKnees, H_CROUCH, 0.25);
    near(leftKnee.rotation.x, CROUCH_KNEE_FLEX * 0.75);
    near(rightKnee.rotation.x, CROUCH_KNEE_FLEX * 0.75);
    model.dispose();
});

test('armadura acompanha a pose depois da sincronização e conserva os pivôs ocultos em primeira pessoa', () => {
    const { model, skeleton } = fixture();
    const armor = createPlayerArmor(THREE, model, UNIT);
    armor.setEquipment([
        { id: ID.IRON_HELMET }, { id: ID.IRON_CHESTPLATE },
        { id: ID.IRON_LEGGINGS }, { id: ID.IRON_BOOTS },
    ]);
    resetPlayerPose(skeleton);
    applyCrouchPose(skeleton, H_CROUCH, 0);
    armor.sync();

    const pivots = { torso: [], left: [], right: [] };
    model.root.traverse(node => {
        if (node.name === 'chest-torso-pivot') pivots.torso.push(node);
        if (node.name === 'chest-left-pivot') pivots.left.push(node);
        if (node.name === 'chest-right-pivot') pivots.right.push(node);
    });
    const activeTorso = pivots.torso.find(node => node.parent.visible);
    assert.ok(activeTorso, 'o peitoral equipado tem pivô ativo');
    near(activeTorso.position.y, model.torso.position.y);
    near(activeTorso.position.z, model.torso.position.z);
    near(activeTorso.quaternion.angleTo(model.torso.quaternion), 0, 1e-7);
    assert.deepEqual(activeTorso.scale.toArray(), model.torso.scale.toArray());
    for (const [i, shoulder] of [model.leftArm, model.rightArm].entries()) {
        const armorShoulder = (i === 0 ? pivots.left : pivots.right).find(node => node.parent.visible);
        assert.ok(armorShoulder, `ombreira ${i} equipada`);
        near(armorShoulder.position.y, shoulder.position.y);
        near(armorShoulder.position.z, shoulder.position.z);
        near(armorShoulder.quaternion.angleTo(model.torso.quaternion), 0, 1e-7);
    }

    const hiddenBody = createFirstPersonBody(model);
    hiddenBody.setFirstPerson(true);
    assert.equal(model.head.visible, false);
    assert.equal(model.leftArm.visible, false);
    assert.equal(model.rightArm.visible, false);
    for (const node of [...pivots.left, ...pivots.right]) assert.equal(node.visible, false);
    assert.equal(activeTorso.visible, true, 'o pivô do peitoral continua visível em primeira pessoa');
    armor.dispose();
    model.dispose();
});
