import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from '../vendor/three/three.module.js';
import { createPlayerModel, PLAYER_MODEL_HEIGHT } from '../src/player/player-model.js';
import { createPlayerArmor } from '../src/player/player-armor.js';
import { ID } from '../world-catalog.js';
import {
    advancePlayerPoseSmoothing,
    createPlayerPoseSmoothing,
    playerPoseSmoothingPose,
    rigLocomotion,
    smoothPlayerEyeHeight,
} from '../src/player/player-locomotion.js';
import { createPlayerSkeleton, resetPlayerPose } from '../src/player/player-skeleton.js';

function nearly(actual, expected, epsilon = 1e-10, message = '') {
    assert.ok(Math.abs(actual - expected) <= epsilon,
        `${message ? `${message}: ` : ''}${actual} !== ${expected} (±${epsilon})`);
}

function simulatePoseSmoothing(fps, duration, input) {
    const state = createPlayerPoseSmoothing();
    const dt = 1 / fps;
    for (let frame = 0; frame < fps * duration; frame++) advancePlayerPoseSmoothing(state, dt, input);
    return state;
}

test('transições de agachamento, olhar e repouso não dependem da taxa de quadros', () => {
    const input = {
        onGround: true,
        airborne: false,
        swimBlend: 0,
        verticalVelocity: 0,
        lookPitch: 0.8,
        crouchWeight: 1,
        gaitAmplitude: 0,
    };
    const at30 = simulatePoseSmoothing(30, 1, input);
    const at120 = simulatePoseSmoothing(120, 1, input);
    for (const field of ['crouch', 'air', 'falling', 'lookPitch', 'idle', 'idlePhase']) {
        nearly(at30[field], at120[field], 1e-12, field);
    }
    assert.ok(at30.crouch > 0.99 && at30.crouch < 1);
    assert.ok(at30.lookPitch > 0.79 && at30.lookPitch < 0.8);
    assert.equal(at30.air, 0);
    assert.ok(at30.idle > 0.9);

    const previous = at30.crouch;
    advancePlayerPoseSmoothing(at30, 1 / 60, { ...input, crouchWeight: 0, lookPitch: -0.8 });
    assert.ok(at30.crouch < previous && at30.crouch > 0.7, 'soltar o agachamento inicia um fade, não um corte');
    assert.ok(at30.lookPitch < 0.8 && at30.lookPitch > 0.5, 'o olhar também atravessa uma transição suave');
});

test('a altura visual dos olhos acompanha o agachamento com amortecimento exponencial independente do FPS', () => {
    const start = 1.62;
    const target = 1.32;
    const simulate = fps => {
        let eye = start;
        for (let frame = 0; frame < fps * 0.2; frame++) eye = smoothPlayerEyeHeight(eye, target, 1 / fps);
        return eye;
    };
    const at30 = simulate(30);
    const at120 = simulate(120);
    nearly(at30, at120, 1e-12, 'altura dos olhos');
    assert.ok(at30 < start && at30 > target, 'o olho continua a transição sem saltar direto à altura de agachamento');
    assert.ok(smoothPlayerEyeHeight(start, target, 1 / 60) < start);
    assert.ok(smoothPlayerEyeHeight(target, start, 1 / 60) > target);
});

test('queda e aterrissagem produzem uma flexão curta e amortecida sem tocar na física', () => {
    const state = createPlayerPoseSmoothing();
    const grounded = {
        onGround: true, airborne: false, swimBlend: 0, verticalVelocity: 0,
        lookPitch: 0, crouchWeight: 0, gaitAmplitude: 0,
    };
    advancePlayerPoseSmoothing(state, 1 / 60, grounded);
    advancePlayerPoseSmoothing(state, 0.1, { ...grounded, onGround: false, airborne: true, verticalVelocity: -6 });
    assert.ok(state.air > 0.6 && state.air < 1);
    assert.ok(state.falling > 0.5 && state.falling < 1);
    assert.equal(state.fallSpeed, -6);

    const output = {
        torso: {}, head: {}, leftShoulder: {}, rightShoulder: {}, leftElbow: {}, rightElbow: {},
        leftHip: {}, rightHip: {}, leftKnee: {}, rightKnee: {},
    };
    const fallPose = playerPoseSmoothingPose(state, output);
    assert.strictEqual(fallPose, output, 'o mesmo buffer de pose pode ser reutilizado');
    assert.ok(fallPose.leftShoulder.rz < 0 && fallPose.rightShoulder.rz > 0, 'braços se abrem em sentidos opostos');
    const fallKneeFlex = fallPose.leftKnee.rx;

    advancePlayerPoseSmoothing(state, 1 / 60, grounded);
    nearly(state.landing, 1, 1e-12, 'impacto forte arma o pulso de aterrissagem');
    const landingPose = playerPoseSmoothingPose(state, output);
    assert.ok(landingPose.leftKnee.rx > fallKneeFlex, 'o joelho absorve o impacto');
    assert.equal(state.fallSpeed, 0, 'a velocidade vertical usada no blend é descartada após o contato');
    advancePlayerPoseSmoothing(state, 0.25, grounded);
    assert.ok(state.landing < 0.16 && state.landing > 0, 'a flexão de aterrissagem desaparece sem salto');
});

test('joelho deforma a metade inferior da perna e deixa a coxa estável em repouso', () => {
    const model = createPlayerModel(THREE, {}, { outfit: false });
    const rig = rigLocomotion(THREE, model);
    const skeleton = createPlayerSkeleton(model, rig);
    const trousers = model.leftLeg.getObjectByName('trousers');
    assert.ok(trousers.isSkinnedMesh, 'a geometria existente recebe os atributos de pele');
    assert.strictEqual(skeleton.joints.leftKnee, rig.knees[0]);
    assert.strictEqual(trousers.skeleton, skeleton.skin[0]);

    const position = trousers.geometry.getAttribute('position');
    const skinIndex = trousers.geometry.getAttribute('skinIndex');
    const skinWeight = trousers.geometry.getAttribute('skinWeight');
    let upperVertex = -1, lowerVertex = -1;
    let upperY = -Infinity, lowerY = Infinity;
    for (let i = 0; i < position.count; i++) {
        if (skinIndex.getX(i) === 0 && skinWeight.getX(i) > 0.999 && position.getY(i) > upperY) {
            upperVertex = i;
            upperY = position.getY(i);
        }
        if (skinIndex.getY(i) === 1 && skinWeight.getY(i) > 0.999 && position.getY(i) < lowerY) {
            lowerVertex = i;
            lowerY = position.getY(i);
        }
    }
    assert.ok(upperVertex >= 0 && lowerVertex >= 0, 'há vértices ligados às duas juntas');

    model.root.updateMatrixWorld(true);
    skeleton.skin[0].update();
    const upperRest = trousers.getVertexPosition(upperVertex, new THREE.Vector3());
    const lowerRest = trousers.getVertexPosition(lowerVertex, new THREE.Vector3());
    rig.knees[0].rotation.x = 0.6;
    model.root.updateMatrixWorld(true);
    skeleton.skin[0].update();
    const upperBent = trousers.getVertexPosition(upperVertex, new THREE.Vector3());
    const lowerBent = trousers.getVertexPosition(lowerVertex, new THREE.Vector3());

    assert.ok(upperBent.distanceTo(upperRest) < 1e-6, 'a coxa permanece presa ao quadril');
    assert.ok(lowerBent.distanceTo(lowerRest) > 0.04, 'a canela acompanha a flexão do joelho');
    assert.ok(trousers.boundingSphere.containsPoint(lowerBent), 'a margem evita culling de vértices deformados');
    assert.ok(trousers.boundingBox.containsPoint(lowerBent), 'a caixa também contém a pose do joelho');
    resetPlayerPose(skeleton);
    model.dispose();
});

test('malhas de armadura continuam trocáveis e seguem o rig skinned das pernas', () => {
    const model = createPlayerModel(THREE);
    const armor = createPlayerArmor(THREE, model, PLAYER_MODEL_HEIGHT / 32);
    const rig = rigLocomotion(THREE, model);
    const skeleton = createPlayerSkeleton(model, rig);
    const diamondLeg = model.leftLeg.getObjectByName('diamond-leggings-preview');
    const diamondMesh = diamondLeg.getObjectByName('copper-leg');
    assert.ok(diamondMesh.isSkinnedMesh);

    armor.setEquipment([null, null, { id: ID.DIAMOND_LEGGINGS }, { id: ID.IRON_BOOTS }]);
    assert.equal(diamondLeg.visible, true);
    assert.equal(model.leftLeg.getObjectByName('iron-boot-preview').visible, true);
    rig.knees[0].rotation.x = 0.35;
    model.root.updateMatrixWorld(true);
    skeleton.skin[0].update();
    armor.sync();

    armor.setEquipment([]);
    assert.equal(diamondLeg.visible, false);
    assert.equal(model.leftLeg.getObjectByName('trousers-preview').visible, true);
    armor.dispose();
    model.dispose();
});

test('o loop avança o blend visual fora da física e o corpo o compõe após a passada', () => {
    const game = readFileSync(new URL('../src/core/game.js', import.meta.url), 'utf8');
    const render = readFileSync(new URL('../src/core/game-render-environment.js', import.meta.url), 'utf8');
    assert.match(game, /advancePlayerVisualPose\(dt\);/);
    assert.match(render, /function advancePlayerVisualPose\(dt\)/);
    assert.match(render, /function applySmoothedBodyPose\(\)[\s\S]*?applyCrouchPoseWeight[\s\S]*?playerPoseSmoothingPose[\s\S]*?applyPlayerPose[\s\S]*?compensatePlayerFeet/);
    assert.match(render, /applyGroundPose\(playerModel, locomotionRig, ground, 1 - swimState\.blend\);[\s\S]*?applySmoothedBodyPose\(\)/);
    assert.doesNotMatch(render, /playerModel\.root\.scale\.y\s*=\s*player\.height/);
});
