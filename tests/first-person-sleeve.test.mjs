import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.js';
import { createPlayerModel, PLAYER_MODEL_HEIGHT } from '../src/player/player-model.js';
import { createPlayerArmor } from '../src/player/player-armor.js';
import { createFirstPersonArms } from '../src/player/player-first-person-arms.js';
import { createPlayerHeldItem } from '../src/player/player-held-item.js';
import { groundPose, rigLocomotion } from '../src/player/player-locomotion.js';
import { ID } from '../world-catalog.js';

function fixture() {
    const model = createPlayerModel(THREE);
    const armor = createPlayerArmor(THREE, model, PLAYER_MODEL_HEIGHT / 32);
    createPlayerHeldItem(THREE, model.rightArm);
    const rig = rigLocomotion(THREE, model);
    return { model, armor, arms: createFirstPersonArms(THREE, model, rig) };
}
const stride = (foot, run, amplitude = 1) => groundPose({ foot, run }, 0, amplitude);

test('a primeira pessoa usa a pele, as mangas e as ombreiras reais do personagem', () => {
    const { model, armor, arms } = fixture();
    for (const [view, source] of [[arms.left, model.leftArm], [arms.right, model.rightArm]]) {
        for (const name of ['hand', 'cuff', 'shoulder']) {
            const copy = view.getObjectByName(name), original = source.getObjectByName(name);
            assert.notEqual(copy, original);
            assert.equal(copy.geometry, original.geometry);
            assert.equal(copy.material, original.material);
        }
        assert.equal(view.getObjectByName('heldItem'), undefined);
    }
    for (const id of [ID.COPPER_CHESTPLATE, ID.IRON_CHESTPLATE, ID.GOLD_CHESTPLATE, ID.DIAMOND_CHESTPLATE, null]) {
        armor.setEquipment([null, id ? { id, count: 1 } : null]);
        arms.pose(stride(0, 0, 0), 1);
        const plates = [];
        arms.right.traverseVisible(part => { if (part.name === 'chest-right-pivot') plates.push(part); });
        assert.equal(plates.length, id ? 1 : 0);
        assert.equal(arms.left.getObjectByName('shoulder').visible, !id);
    }
    armor.dispose();
    model.dispose();
});

test('braços alternam, ampliam a passada na corrida e trazem o item junto ao punho', () => {
    const { model, armor, arms } = fixture();
    const item = new THREE.Group();
    item.position.set(0, 0.03, -0.62);
    arms.grip.add(item);
    const position = obj => obj.getWorldPosition(new THREE.Vector3());
    const rightHand = arms.right.getObjectByName('hand');
    const sample = (foot, run, amount) => {
        arms.pose(stride(foot, run, amount), 1);
        return [position(arms.left.getObjectByName('hand')).y, position(rightHand).y];
    };
    const rest = sample(0, 0, 0);
    assert.ok(position(item).y < item.position.y);
    const gap = position(item).distanceTo(position(rightHand));
    const walk = sample(0, 0, 1);
    const run = sample(0, 1, 1);
    const next = sample(1, 1, 1);
    assert.ok(walk[0] > rest[0] && walk[1] < rest[1]);
    assert.ok(run[0] > walk[0] && run[1] < walk[1]);
    assert.ok(next[0] < rest[0] && next[1] > rest[1]);
    assert.ok(Math.abs(position(item).distanceTo(position(rightHand)) - gap) < 1e-8);
    assert.deepEqual(sample(1, 0, 0), rest);
    assert.equal(model.rightArm.rotation.x, 0);
    armor.dispose();
    model.dispose();
});

test('os braços sobem para a postura original durante a ação e voltam ao repouso ao soltar', () => {
    const { model, armor, arms } = fixture();
    const ground = stride(0, 0, 0);
    const position = part => part.getWorldPosition(new THREE.Vector3());
    const item = new THREE.Group();
    item.position.set(0, 0.03, -0.62);
    arms.grip.add(item);
    const heights = () => [arms.left, arms.right].map(arm => position(arm.getObjectByName('hand')).y);
    arms.pose(ground, 1);
    const rest = heights();
    arms.pose(ground, 1, { acting: true, dt: 0.03 });
    const rising = heights();
    arms.pose(ground, 1, { acting: true, dt: 0.08 });
    const raised = heights();
    assert.ok(position(item).distanceTo(item.position) < 1e-8);
    arms.pose(ground, 1, { acting: true, dt: 0.18 });
    assert.deepEqual(heights(), raised);
    arms.pose(ground, 1, { dt: 0.1 });
    const lowering = heights();
    for (let side = 0; side < 2; side++) {
        assert.ok(rest[side] < rising[side] && rising[side] < raised[side]);
        assert.ok(rest[side] < lowering[side] && lowering[side] < raised[side]);
    }
    arms.pose(ground, 1, { dt: 0.2 });
    assert.deepEqual(heights(), rest);
    armor.dispose();
    model.dispose();
});
