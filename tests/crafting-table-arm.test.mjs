// Braço direito articulado da bancada de trabalho (Parte 3).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.js';
import { ID } from '../world-catalog.js';
import {
    solveTwoBoneArmIK,
    sampleArmArc,
    createCraftingTableArm,
} from '../src/player/crafting-table-arm.js';

const approx = (actual, expected, eps = 1e-5, msg = '') =>
    assert.ok(Math.abs(actual - expected) <= eps, `${msg}esperado ${expected}, recebeu ${actual}`);

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

function finiteVec(v) {
    return Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
}

function makeSlotGetter(table = { x: 0, y: 0, z: 0 }) {
    const cell = 4.5 / 16;
    return (slotIndex, out = {}) => {
        const i = Math.max(0, Math.min(8, Math.floor(slotIndex)));
        const row = Math.floor(i / 3);
        const col = i % 3;
        out.x = table.x + 0.5 + (col - 1) * cell;
        out.y = table.y + 1.0;
        out.z = table.z + 0.5 + (row - 1) * cell;
        return out;
    };
}

function makeArm(overrides = {}) {
    const scene = new THREE.Scene();
    const lightCalls = [];
    const createdPreviews = [];
    const disposedPreviews = [];
    const arm = createCraftingTableArm({
        THREE,
        scene,
        getSlotWorldPosition: makeSlotGetter({ x: 0, y: 0, z: 0 }),
        createItemPreview: (item) => {
            const geo = new THREE.BoxGeometry(0.14, 0.14, 0.14);
            const mat = new THREE.MeshLambertMaterial({ color: 0xcc8844 });
            const origGeoDispose = geo.dispose.bind(geo);
            const origMatDispose = mat.dispose.bind(mat);
            geo.dispose = () => { disposedPreviews.push(geo); origGeoDispose(); };
            mat.dispose = () => { disposedPreviews.push(mat); origMatDispose(); };
            const mesh = new THREE.Mesh(geo, mat);
            mesh.name = `preview-${item.id}`;
            createdPreviews.push({ item, mesh, geo, mat });
            return mesh;
        },
        getArmAppearance: () => ({ armorTier: null }),
        lightObject: (root, x, y, z) => lightCalls.push({ root, x, y, z }),
        ...overrides,
    });
    return { arm, scene, lightCalls, createdPreviews, disposedPreviews };
}

test('solveTwoBoneArmIK mantém comprimentos dos ossos e respeita clamp sem NaN', () => {
    const shoulder = { x: 0.34, y: 1.38, z: 0.5 };
    const upperLen = 0.36;
    const lowerLen = 0.38;
    const poleHint = { x: 0.85, y: -0.85, z: 0 };

    const targets = [
        { x: 0.2, y: 1.1, z: 0.05 },        // alcance normal
        { x: 10, y: 10, z: -20 },           // muito além do alcance
        { x: 0.34, y: 1.38, z: 0.5 },       // exatamente sobre o ombro
        { x: 0.34, y: 1.39, z: 0.5 },       // muito próximo do ombro
        { x: 0.34, y: 0.2, z: 0.5 },        // colinear com o eixo Y
    ];

    for (const target of targets) {
        const result = solveTwoBoneArmIK({ shoulder, target, upperLen, lowerLen, poleHint });
        assert.ok(finiteVec(result.elbow), 'elbow finito');
        assert.ok(finiteVec(result.hand), 'hand finita');
        approx(dist(shoulder, result.elbow), upperLen, 1e-4, 'ombro→cotovelo: ');
        approx(dist(result.elbow, result.hand), lowerLen, 1e-4, 'cotovelo→mão: ');
        const reach = dist(shoulder, result.hand);
        assert.ok(reach <= (upperLen + lowerLen) * 0.985 + 1e-5, `clamp máximo (${reach})`);
        assert.ok(reach >= Math.abs(upperLen - lowerLen), `clamp mínimo (${reach})`);
    }
});

test('solveTwoBoneArmIK dobra o cotovelo na direção do poleHint (fora/baixo)', () => {
    const shoulder = { x: 0, y: 1.5, z: 0 };
    const target = { x: 0, y: 1.2, z: -0.5 };
    const res = solveTwoBoneArmIK({
        shoulder, target, upperLen: 0.4, lowerLen: 0.4,
        poleHint: { x: 1, y: -1, z: 0 },
    });
    const mid = { x: (shoulder.x + res.hand.x) / 2, y: (shoulder.y + res.hand.y) / 2, z: (shoulder.z + res.hand.z) / 2 };
    assert.ok(res.elbow.x > mid.x, `cotovelo deve dobrar para fora (+X): ${res.elbow.x} vs ${mid.x}`);
    assert.ok(res.elbow.y < mid.y, `cotovelo deve dobrar para baixo (-Y): ${res.elbow.y} vs ${mid.y}`);
});

test('sampleArmArc começa em from, termina em to e eleva no meio', () => {
    const from = { x: 0.5, y: 1.0, z: 0.8 };
    const to = { x: -0.2, y: 1.0, z: 0.2 };
    const start = sampleArmArc(from, to, 0, 0.2);
    const mid = sampleArmArc(from, to, 0.5, 0.2);
    const end = sampleArmArc(from, to, 1, 0.2);
    approx(start.x, from.x); approx(start.y, from.y); approx(start.z, from.z);
    approx(end.x, to.x); approx(end.y, to.y); approx(end.z, to.z);
    approx(mid.x, (from.x + to.x) / 2);
    approx(mid.z, (from.z + to.z) / 2);
    approx(mid.y, 1.2, 1e-6, 'pico parabólico em t=0.5: ');

    const clamped = sampleArmArc(from, to, 2, 0.2);
    approx(clamped.y, to.y);
});

test('createCraftingTableArm anima fill, empty, move, swap e craft e volta ao repouso', () => {
    const { arm, scene, lightCalls } = makeArm();
    const ctx = {
        playerPos: { x: 0.5, y: 0, z: 1.4 },
        yaw: 0,
        eyeY: 1.62,
        station: { x: 0, y: 0, z: 0 },
        thirdViewActive: false,
    };

    assert.equal(arm.isActive(), false);
    assert.equal(arm.isAnimating(), false);

    // open mantém ocioso e invisível.
    arm.enqueueChange({ action: 'open', station: ctx.station, slots: Array(9).fill(null) });
    assert.equal(arm.isActive(), false);
    assert.equal(arm.root.visible, false);

    // fill: começa segurando o item, toca toSlot e recolhe vazio.
    arm.enqueueChange({ action: 'fill', toSlot: 2, itemId: ID.PLANKS, count: 1, station: ctx.station });
    assert.equal(arm.isActive(), true);
    arm.update(0.05, ctx);
    assert.equal(arm.root.parent, scene);
    assert.equal(arm.root.visible, true);
    assert.equal(arm.handTipAnchor.children.length, 1, 'fill segura miniatura na ida');
    assert.ok(lightCalls.length >= 1, 'ilumina o braço sobre a bancada');
    arm.update(0.16, ctx);
    assert.equal(arm.handTipAnchor.children.length, 0, 'fill solta ao recolher');
    arm.update(0.2, ctx);
    assert.equal(arm.isActive(), false, 'recolhe após terminar fill');
    assert.equal(arm.root.visible, false);

    // empty: vai vazio até fromSlot e volta segurando o item.
    arm.enqueueChange({ action: 'empty', fromSlot: 0, itemId: ID.STONE, count: 1, station: ctx.station });
    arm.update(0.04, ctx);
    assert.equal(arm.handTipAnchor.children.length, 0, 'empty vai vazio');
    arm.update(0.15, ctx);
    assert.equal(arm.handTipAnchor.children.length, 1, 'empty recolhe com miniatura');
    arm.update(0.2, ctx);
    assert.equal(arm.isActive(), false);

    // move: vazio → segura entre fromSlot e toSlot → solta no retorno.
    arm.enqueueChange({ action: 'move', fromSlot: 0, toSlot: 8, itemId: ID.DIRT, count: 1, station: ctx.station });
    arm.update(0.04, ctx);
    assert.equal(arm.handTipAnchor.children.length, 0);
    arm.update(0.12, ctx);
    assert.equal(arm.handTipAnchor.children.length, 1);
    arm.update(0.14, ctx);
    assert.equal(arm.handTipAnchor.children.length, 0);
    arm.update(0.2, ctx);
    assert.equal(arm.isActive(), false);

    // swap: troca a miniatura exibida ao alcançar o slot.
    arm.enqueueChange({ action: 'swap', fromSlot: 4, toSlot: 4, itemId: ID.STICK, count: 1, station: ctx.station });
    arm.update(0.04, ctx);
    assert.equal(arm.handTipAnchor.children.length, 0);
    arm.update(0.12, ctx);
    assert.equal(arm.handTipAnchor.children.length, 1);
    assert.equal(arm.handTipAnchor.children[0].name, `preview-${ID.STICK}`);
    arm.update(0.2, ctx);
    assert.equal(arm.isActive(), false);

    // craft: varre até o centro e recolhe com o resultado.
    arm.enqueueChange({
        action: 'craft',
        fromSlot: 1,
        toSlot: 4,
        result: { id: ID.CRAFTING_TABLE, count: 1 },
        station: ctx.station,
    });
    arm.update(0.16, ctx);
    assert.equal(arm.handTipAnchor.children.length, 1);
    assert.equal(arm.handTipAnchor.children[0].name, `preview-${ID.CRAFTING_TABLE}`);
    arm.update(0.2, ctx);
    assert.equal(arm.isActive(), false);

    arm.dispose();
});

test('fila compacta cliques rápidos e mantém resposta ágil sem acumular atraso', () => {
    const { arm } = makeArm();
    const ctx = { playerPos: { x: 0.5, y: 0, z: 1.4 }, yaw: 0, eyeY: 1.62, station: { x: 0, y: 0, z: 0 } };

    // Dispara muitos eventos seguidos (mesmos e diferentes slots).
    for (let i = 0; i < 20; i++) {
        arm.enqueueChange({ action: 'fill', toSlot: i % 9, itemId: ID.PLANKS, count: i + 1, station: ctx.station });
    }
    assert.equal(arm.isActive(), true);

    // Com fila limitada (<= 5) e duração acelerada (0.18s), tudo termina em ~1.1s a 60 fps.
    let elapsed = 0;
    const dt = 1 / 60;
    while (arm.isActive() && elapsed < 2) {
        arm.update(dt, ctx);
        elapsed += dt;
    }
    assert.equal(arm.isActive(), false, `fila drenou em tempo controlado (${elapsed.toFixed(2)}s)`);
    assert.ok(elapsed <= 1.25, `não acumulou atraso (${elapsed.toFixed(2)}s)`);
    arm.dispose();
});

test('clear cancela na hora e dispose libera geometrias e materiais sem vazar', () => {
    const { arm, scene, createdPreviews, disposedPreviews } = makeArm();
    const ctx = { playerPos: { x: 0.5, y: 0, z: 1.4 }, yaw: 0, eyeY: 1.62, station: { x: 0, y: 0, z: 0 } };

    arm.enqueueChange({ action: 'fill', toSlot: 4, itemId: ID.PLANKS, count: 1, station: ctx.station });
    arm.update(0.05, ctx);
    assert.equal(arm.isActive(), true);
    assert.equal(arm.root.parent, scene);
    assert.ok(createdPreviews.length === 1);

    arm.clear();
    assert.equal(arm.isActive(), false);
    assert.equal(arm.isAnimating(), false);
    assert.equal(arm.root.parent, null);
    assert.equal(arm.root.visible, false);
    assert.equal(arm.handTipAnchor.children.length, 0);

    arm.dispose();
    assert.ok(disposedPreviews.length >= 2, 'geometria e material do preview descartados');
    // Depois de dispose, tudo vira no-op seguro.
    arm.enqueueChange({ action: 'fill', toSlot: 0, itemId: ID.STONE, count: 1, station: ctx.station });
    arm.update(0.05, ctx);
    assert.equal(arm.isActive(), false);
    assert.equal(arm.root.parent, null);
});
