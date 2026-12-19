import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.js';
import { createPlayerModel } from '../src/player/player-model.js';
import { rigLocomotion } from '../src/player/player-locomotion.js';
import { applyPlayerPose, createPlayerSkeleton, jointNames, resetPlayerPose } from '../src/player/player-skeleton.js';

function node(position = [0, 0, 0], rotation = [0, 0, 0]) {
    return {
        position: { x: position[0], y: position[1], z: position[2] },
        rotation: { x: rotation[0], y: rotation[1], z: rotation[2] },
        scale: { x: 1, y: 1, z: 1 },
    };
}

function vector(value) {
    return [value.x, value.y, value.z];
}

test('o esqueleto referencia as juntas reais, reaproveita pescoço/cabeça e tolera pivôs opcionais ausentes', () => {
    const model = createPlayerModel(THREE, {}, { outfit: false });
    const rig = rigLocomotion(THREE, model);
    const skeleton = createPlayerSkeleton(model, rig);

    assert.equal(Object.isFrozen(jointNames), true);
    assert.strictEqual(skeleton.jointNames, jointNames);
    assert.deepEqual(jointNames, [
        'root', 'torso', 'head', 'leftShoulder', 'rightShoulder', 'leftElbow', 'rightElbow',
        'leftHip', 'rightHip', 'leftKnee', 'rightKnee',
    ]);
    assert.strictEqual(skeleton.joints.root, model.root);
    assert.strictEqual(skeleton.joints.torso, model.torso);
    assert.strictEqual(skeleton.joints.head, model.head);
    assert.strictEqual(model.neck, model.head, 'pescoço é um alias do pivô de cabeça existente');
    assert.strictEqual(skeleton.joints.neck, model.head);
    assert.strictEqual(skeleton.rest.neck, skeleton.rest.head, 'o alias não duplica a pose de repouso');
    assert.strictEqual(skeleton.joints.leftShoulder, model.leftArm);
    assert.strictEqual(skeleton.joints.rightShoulder, model.rightArm);
    assert.strictEqual(skeleton.joints.leftElbow, rig.elbows[0]);
    assert.strictEqual(skeleton.joints.rightElbow, rig.elbows[1]);
    assert.strictEqual(skeleton.joints.leftHip, model.leftLeg);
    assert.strictEqual(skeleton.joints.rightHip, model.rightLeg);
    assert.strictEqual(skeleton.joints.leftKnee, rig.knees[0]);
    assert.strictEqual(skeleton.joints.rightKnee, rig.knees[1]);
    assert.equal(skeleton.skin[0].bones[1], rig.knees[0]);
    assert.equal(skeleton.skin[1].bones[1], rig.knees[1]);
    assert.ok(model.leftLeg.getObjectByName('trousers').isSkinnedMesh);
    assert.ok(model.rightLeg.getObjectByName('trousers').isSkinnedMesh);
    assert.equal(skeleton.rest.root, undefined, 'a raiz não faz parte da pose de repouso');

    const optional = createPlayerSkeleton(model, { elbows: null, knees: null });
    assert.equal(optional.joints.leftElbow, null);
    assert.equal(optional.joints.rightElbow, null);
    assert.equal(optional.joints.leftKnee, null);
    assert.equal(optional.joints.rightKnee, null);
    model.dispose();
});

test('reset restaura posição e rotação, preservando raiz e escala', () => {
    const root = node([8, 9, 10], [0.4, 0.5, 0.6]);
    const torso = node([1, 2, 3], [0.1, 0.2, 0.3]);
    const leftLeg = node([-0.2, 0.6, 0.1], [-0.4, 0.5, -0.6]);
    const skeleton = createPlayerSkeleton({ root, torso, leftLeg });
    torso.position.x = 7;
    torso.position.y = -4;
    torso.position.z = 2.5;
    torso.rotation.x = 1.2;
    torso.rotation.y = -0.8;
    torso.rotation.z = 0.9;
    torso.scale.x = 2;
    torso.scale.y = 3;
    torso.scale.z = 4;
    leftLeg.position.x = 1;
    leftLeg.position.y = 2;
    leftLeg.position.z = 3;
    leftLeg.rotation.x = 1;
    leftLeg.rotation.y = 2;
    leftLeg.rotation.z = 3;
    const torsoScale = vector(torso.scale);

    root.position.x = -5;
    root.rotation.y = -1.1;
    root.scale.y = 0.75;
    const changedRoot = {
        position: vector(root.position), rotation: vector(root.rotation), scale: vector(root.scale),
    };
    resetPlayerPose(skeleton);

    assert.deepEqual(vector(torso.position), [1, 2, 3]);
    assert.deepEqual(vector(torso.rotation), [0.1, 0.2, 0.3]);
    assert.deepEqual(vector(leftLeg.position), [-0.2, 0.6, 0.1]);
    assert.deepEqual(vector(leftLeg.rotation), [-0.4, 0.5, -0.6]);
    assert.deepEqual(vector(torso.scale), torsoScale, 'a escala da junta não é restaurada nem alterada');
    assert.deepEqual({ position: vector(root.position), rotation: vector(root.rotation), scale: vector(root.scale) }, changedRoot,
        'posição, orientação e escala físicas da raiz permanecem intactas');
});

test('applyPlayerPose soma deltas ponderados e ignora raiz, juntas ausentes e valores não numéricos', () => {
    const root = node([9, 8, 7], [0.7, 0.8, 0.9]);
    const torso = node([2, 3, 4], [0.1, 0.2, 0.3]);
    const elbow = node([4, 5, 6], [0.4, 0.5, 0.6]);
    const skeleton = createPlayerSkeleton({ root, torso }, { elbows: [elbow, null], knees: null });
    const rootBefore = {
        position: vector(root.position), rotation: vector(root.rotation), scale: vector(root.scale),
    };
    const scalesBefore = [vector(torso.scale), vector(elbow.scale)];

    torso.position.x = 7;
    torso.rotation.x = 1.1;
    applyPlayerPose(skeleton, {
        root: { px: 20, rx: 9 },
        torso: { px: 0.4, py: -2, rx: 0.6, rz: Number.NaN, pz: 'ignored' },
        leftElbow: { pz: -0.4, ry: 0.8 },
        rightElbow: { rx: 5 },
        leftKnee: { rx: 1 },
        unknown: { rx: 2 },
    }, 0.5, { mode: 'add' });

    assert.equal(torso.position.x, 7.2);
    assert.equal(torso.position.y, 2);
    assert.ok(Math.abs(torso.rotation.x - 1.4) < 1e-12);
    assert.equal(torso.rotation.z, 0.3);
    assert.equal(elbow.position.z, 5.8);
    assert.equal(elbow.rotation.y, 0.9);
    assert.deepEqual({ position: vector(root.position), rotation: vector(root.rotation), scale: vector(root.scale) }, rootBefore);
    assert.deepEqual([vector(torso.scale), vector(elbow.scale)], scalesBefore, 'a escala continua (1, 1, 1)');
});

test('applyPlayerPose em set interpola até repouso + alvo e limita o peso a 0..1', () => {
    const root = node();
    const torso = node([2, 3, 4], [0.1, 0.2, 0.3]);
    const skeleton = createPlayerSkeleton({ root, torso });
    const scaleBefore = vector(torso.scale);

    torso.position.x = 7.2;
    torso.rotation.x = 1.4;
    applyPlayerPose(skeleton, { torso: { px: -1, rx: 0.5 } }, 0.25, { mode: 'set' });
    assert.equal(torso.position.x, 5.65, 'interpola de 7.2 ao alvo repouso 2 + (-1)');
    assert.equal(torso.rotation.x, 1.2, 'interpola de 1.4 ao alvo repouso 0.1 + 0.5');

    applyPlayerPose(skeleton, { torso: { px: 3, rx: -0.2 } }, 2, { mode: 'set' });
    assert.equal(torso.position.x, 5, 'peso maior que um é limitado ao alvo');
    assert.ok(Math.abs(torso.rotation.x + 0.1) < 1e-12);

    const beforeNoOp = { position: vector(torso.position), rotation: vector(torso.rotation) };
    applyPlayerPose(skeleton, { torso: { px: 100, rx: 100 } }, 0, { mode: 'set' });
    applyPlayerPose(skeleton, { torso: { px: 100, rx: 100 } }, -1, { mode: 'set' });
    applyPlayerPose(skeleton, null);
    assert.deepEqual({ position: vector(torso.position), rotation: vector(torso.rotation) }, beforeNoOp,
        'peso zero, peso set negativo e pose ausente não alteram a junta');
    assert.deepEqual(vector(torso.scale), scaleBefore, 'escala fica inalterada em todas as operações');
});
