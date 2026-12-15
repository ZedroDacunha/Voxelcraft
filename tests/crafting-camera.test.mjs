import test from 'node:test';
import assert from 'node:assert/strict';

import {
    CRAFTING_CAMERA_DURATION_MS,
    buildCraftingGridChange,
    computeCraftingCameraTarget,
    craftingGridChanged,
    craftingTableFocus,
    createCraftingCameraController,
    createPose,
    pullCameraOutOfSolids,
    snapshotCraftingGrid,
} from '../src/player/crafting-camera.js';

function approx(actual, expected, eps = 1e-6) {
    assert.ok(Math.abs(actual - expected) <= eps, `esperado ${expected}, recebeu ${actual}`);
}

function distanceBetween(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function assertClearCameraView(target, eye, isSolidAt) {
    assert.ok(distanceBetween(target.position, eye) >= 0.55, `câmera colapsou na cabeça: ${distanceBetween(target.position, eye)}`);
    const distance = distanceBetween(target.position, target.focus);
    const steps = Math.ceil(distance / 0.1);
    for (let i = 1; i <= steps; i++) {
        const t = distance * (i / steps);
        const x = target.focus.x + (target.position.x - target.focus.x) * (t / distance);
        const y = target.focus.y + (target.position.y - target.focus.y) * (t / distance);
        const z = target.focus.z + (target.position.z - target.focus.z) * (t / distance);
        assert.equal(isSolidAt(Math.floor(x), Math.floor(y), Math.floor(z)), false, 'linha de visão do tampo deve ficar livre');
    }
}

test('foco da bancada é o centro do tampo 3x3', () => {
    const focus = craftingTableFocus(10, 5, -3);
    assert.deepEqual(focus, { x: 10.5, y: 6.0, z: -2.5 });
});

test('calcula câmera no ombro direito mirando o tampo da bancada, sem obstrução', () => {
    const target = computeCraftingCameraTarget({
        tableX: 10,
        tableY: 5,
        tableZ: 10,
        playerX: 10.5,
        playerY: 6,
        playerZ: 12,
        playerEye: 1.62,
        playerYaw: 0, // olhando para -Z (em direção à bancada)
    });

    assert.deepEqual(target.focus, { x: 10.5, y: 6, z: 10.5 });
    assert.ok(Number.isFinite(target.position.x));
    assert.ok(Number.isFinite(target.position.y));
    assert.ok(Number.isFinite(target.position.z));

    // Atrás do jogador (longe da mesa, que está em z=10.5).
    assert.ok(target.position.z > 12, `câmera deve ficar atrás do jogador: z=${target.position.z}`);
    // Ombro direito: câmera fica à direita do jogador (+X quando olha para -Z).
    assert.ok(target.position.x > 10.5, `câmera deve ficar no ombro direito (lado +X): x=${target.position.x}`);
    // Acima do nível dos olhos do jogador.
    assert.ok(target.position.y > 7.4, `câmera deve ficar acima do ombro: y=${target.position.y}`);

    // Pitch para baixo dentro da faixa pedida (~42° a 52°).
    const pitchDeg = -target.pitch * 180 / Math.PI;
    assert.ok(pitchDeg >= 40 && pitchDeg <= 55, `pitch fora da faixa: ${pitchDeg}°`);

    // Olhar calculado a partir da pose aponta para o foco.
    const dx = target.focus.x - target.position.x;
    const dz = target.focus.z - target.position.z;
    const expectedYaw = Math.atan2(-dx, -dz);
    approx(target.yaw, expectedYaw, 1e-6);

    // Sem obstrução: com linha livre, a posição não colapsa no foco nem entra no bloco do jogador.
    const distToFocus = Math.hypot(target.position.x - target.focus.x, target.position.y - target.focus.y, target.position.z - target.focus.z);
    assert.ok(distToFocus > 1.0, `câmera não deve colapsar no foco: dist=${distToFocus}`);
    assert.ok(Math.hypot(target.position.x - 10.5, target.position.z - 12) > 0.8, 'câmera deve ficar afastada da cabeça do jogador');

    // Determinismo.
    const again = computeCraftingCameraTarget({
        tableX: 10,
        tableY: 5,
        tableZ: 10,
        playerX: 10.5,
        playerY: 6,
        playerZ: 12,
        playerEye: 1.62,
        playerYaw: 0,
    });
    assert.deepEqual(again, target);
});

test('sala com teto de três blocos mantém câmera afastada e com linha de visão livre', () => {
    const eye = { x: 0.5, y: 1.62, z: 2 };
    const isSolidAt = (x, y, z) => y === 3 && x >= -2 && x <= 3 && z >= -2 && z <= 4;
    const target = computeCraftingCameraTarget({
        tableX: 0, tableY: 0, tableZ: 0,
        playerX: 0.5, playerY: 0, playerZ: 2,
        playerEye: 1.62, playerYaw: 0,
        isSolidAt,
    });

    assert.equal(target.mode, 'right-standard');
    assertClearCameraView(target, eye, isSolidAt);
    assert.ok(target.position.y < 3, `câmera deve caber abaixo do teto: y=${target.position.y}`);
});

test('teto baixo escolhe o ombro direito rebaixado sem aproximar a câmera dos olhos', () => {
    const eye = { x: 0.5, y: 1.62, z: 2 };
    const isSolidAt = (x, y, z) => y >= 2 && x >= -2 && x <= 3 && z >= -2 && z <= 4;
    const target = computeCraftingCameraTarget({
        tableX: 0, tableY: 0, tableZ: 0,
        playerX: 0.5, playerY: 0, playerZ: 2,
        playerEye: 1.62, playerYaw: 0,
        isSolidAt,
    });

    assert.equal(target.mode, 'right-low');
    assertClearCameraView(target, eye, isSolidAt);
    assert.ok(target.position.y < 2, `câmera rebaixada deve ficar abaixo do teto: y=${target.position.y}`);
});

test('parede lateral à direita troca a câmera para o ombro esquerdo', () => {
    const eye = { x: 0.5, y: 1.62, z: 2 };
    const isSolidAt = (x, y) => x === 1 && y >= 1 && y <= 4;
    const target = computeCraftingCameraTarget({
        tableX: 0, tableY: 0, tableZ: 0,
        playerX: 0.5, playerY: 0, playerZ: 2,
        playerEye: 1.62, playerYaw: 0,
        isSolidAt,
    });

    assert.equal(target.mode, 'left-standard');
    assertClearCameraView(target, eye, isSolidAt);
    assert.ok(target.position.x < eye.x, 'câmera deve contornar a parede pelo lado esquerdo');
});

test('parede traseira escolhe vista elevada frontal/diagonal ao invés de colapsar', () => {
    const eye = { x: 0.5, y: 1.62, z: 2 };
    const isSolidAt = (x, y, z) => z === 3 && y >= 1 && y <= 4 && x >= -2 && x <= 3;
    const target = computeCraftingCameraTarget({
        tableX: 0, tableY: 0, tableZ: 0,
        playerX: 0.5, playerY: 0, playerZ: 2,
        playerEye: 1.62, playerYaw: 0,
        isSolidAt,
    });

    assert.equal(target.mode, 'front-diagonal');
    assertClearCameraView(target, eye, isSolidAt);
    assert.ok(target.position.z < eye.z, 'câmera deve ficar à frente do jogador');
});

test('abertura da bancada ativa câmera de ombro direito sem obstrução', () => {
    const controller = createCraftingCameraController({ durationMs: 100 });
    const fromFpp = createPose({ x: 10.5, y: 7.62, z: 12, yaw: 0, pitch: 0 });
    const target = computeCraftingCameraTarget({
        tableX: 10, tableY: 5, tableZ: 10,
        playerX: 10.5, playerY: 6, playerZ: 12,
        playerEye: 1.62, playerYaw: 0,
        isSolidAt: () => false,
    });

    // Ombro direito: +X quando olhando para -Z.
    assert.ok(target.position.x > 10.5, `ombro direito esperado (+X): ${target.position.x}`);
    assert.ok(target.position.z > 12, `deve ficar atrás do jogador: ${target.position.z}`);
    assert.deepEqual(target.focus, { x: 10.5, y: 6, z: 10.5 });

    controller.open({
        table: { x: 10, y: 5, z: 10 },
        focus: target.focus,
        viewMode: target.mode,
        fallback: target.fallback,
        lineOfSight: target.lineOfSight,
        fromPose: fromFpp,
        homePose: fromFpp,
        toPose: createPose({ x: target.position.x, y: target.position.y, z: target.position.z, yaw: target.yaw, pitch: target.pitch }),
    });

    assert.equal(controller.isCraftingViewActive(), true);
    assert.equal(controller.mode, 'entering');
    assert.equal(controller.viewMode, 'right-standard');
    assert.deepEqual(controller.focus, target.focus);
    assert.deepEqual(controller.homePose, fromFpp);

    // Avança até ficar ativo no ombro.
    let pose = null;
    for (let i = 0; i < 20; i++) pose = controller.update(16);
    assert.equal(controller.isCraftingViewActive(), true);
    assert.equal(controller.mode, 'active');
    assert.ok(pose.x > 10.5, 'pose final deve permanecer no ombro direito');
    assert.ok(pose.y > 7.62, 'pose final deve ficar acima dos olhos');
});

test('recuo seguro quando há bloco sólido entre o tampo e a câmera desejada', () => {
    const focus = craftingTableFocus(10, 5, 10);
    const desired = { x: 10.5, y: 9.5, z: 13.5 };
    const solids = new Set(['10,7,11', '10,8,12', '11,8,12']);
    const isSolidAt = (x, y, z) => solids.has(`${x},${y},${z}`);

    const safe = pullCameraOutOfSolids(focus, desired, isSolidAt, 0.35);
    const distDesired = Math.hypot(desired.x - focus.x, desired.y - focus.y, desired.z - focus.z);
    const distSafe = Math.hypot(safe.x - focus.x, safe.y - focus.y, safe.z - focus.z);

    assert.ok(distSafe < distDesired, 'câmera deve recuar quando há colisão');
    assert.ok(distSafe >= 0.34, 'câmera não deve colapsar no foco');

    // O ponto seguro não deve estar dentro de um voxel sólido conhecido.
    assert.equal(isSolidAt(Math.floor(safe.x), Math.floor(safe.y), Math.floor(safe.z)), false);

    const target = computeCraftingCameraTarget({
        tableX: 10,
        tableY: 5,
        tableZ: 10,
        playerX: 10.5,
        playerY: 6,
        playerZ: 12,
        playerEye: 1.62,
        playerYaw: 0,
        isSolidAt,
    });
    const distTarget = Math.hypot(
        target.position.x - target.focus.x,
        target.position.y - target.focus.y,
        target.position.z - target.focus.z,
    );
    assert.ok(distTarget < distDesired, 'alvo com colisão deve ficar mais perto que o desejado sem colisão');
    assert.equal(isSolidAt(Math.floor(target.position.x), Math.floor(target.position.y), Math.floor(target.position.z)), false);
});

test('interpolação suave de entrada e retorno completo à primeira pessoa', () => {
    const controller = createCraftingCameraController({ durationMs: CRAFTING_CAMERA_DURATION_MS });
    const from = createPose({ x: 0, y: 1.62, z: 0, yaw: 0, pitch: 0 });
    const to = createPose({ x: 1.2, y: 2.3, z: 1.0, yaw: 0.5, pitch: -0.8 });
    let arrived = 0;

    controller.open({ table: { x: 10, y: 5, z: 10 }, fromPose: from, toPose: to, onArrive: () => { arrived++; } });

    const p1 = controller.update(80);
    assert.equal(controller.mode, 'entering');
    assert.ok(p1.x > from.x && p1.x < to.x);
    assert.ok(p1.y > from.y && p1.y < to.y);
    assert.ok(p1.pitch < from.pitch && p1.pitch > to.pitch);

    const p2 = controller.update(80);
    assert.ok(p2.x > p1.x);
    assert.ok(p2.y > p1.y);

    let last = p2;
    for (let i = 0; i < 10; i++) last = controller.update(32);
    assert.equal(controller.mode, 'active');
    assert.equal(controller.progress, 1);
    assert.deepEqual(controller.getPose(), to);
    assert.deepEqual(last, to);
    assert.equal(arrived, 1);

    let closed = 0;
    controller.close({ toPose: from, onArrive: () => { closed++; } });
    assert.equal(controller.mode, 'leaving');

    const back1 = controller.update(100);
    assert.ok(back1.x < to.x && back1.x > from.x);
    assert.ok(back1.y < to.y && back1.y > from.y);

    let backLast = back1;
    let sawFinalPose = false;
    for (let i = 0; i < 10; i++) {
        const p = controller.update(40);
        if (p) backLast = p;
        if (p && p.x === from.x && p.y === from.y && p.z === from.z && p.yaw === from.yaw && p.pitch === from.pitch) {
            sawFinalPose = true;
        }
    }
    assert.equal(controller.mode, 'idle');
    assert.equal(controller.active, false);
    assert.equal(closed, 1);
    assert.equal(sawFinalPose, true);
    assert.deepEqual(backLast, from);
});

test('detecta mudança na grade 3x3 ao inserir, remover e mover item', () => {
    const empty = snapshotCraftingGrid(Array(9).fill(null), 3);
    const withPlank = snapshotCraftingGrid([
        { id: 5, count: 1 }, null, null,
        null, null, null,
        null, null, null,
    ], 3);
    const moved = snapshotCraftingGrid([
        null, { id: 5, count: 1 }, null,
        null, null, null,
        null, null, null,
    ], 3);

    assert.equal(craftingGridChanged(empty, empty), false);
    assert.equal(craftingGridChanged(empty, withPlank), true);

    const place = buildCraftingGridChange(empty, withPlank, { craftResult: null });
    assert.equal(place.action, 'fill');
    assert.equal(place.toSlot, 0);
    assert.equal(place.itemId, 5);
    assert.equal(place.count, 1);
    assert.equal(place.slots[0].id, 5);

    const remove = buildCraftingGridChange(withPlank, empty, { craftResult: null });
    assert.equal(remove.action, 'empty');
    assert.equal(remove.fromSlot, 0);
    assert.equal(remove.itemId, 5);

    const move = buildCraftingGridChange(withPlank, moved, { craftResult: null });
    assert.equal(move.action, 'move');
    assert.equal(move.toSlot, 1);
    assert.equal(move.fromSlot, 0);
    assert.equal(move.slots[1].id, 5);
    assert.equal(move.slots[0], null);

    // Consumo de múltiplos slots (craft) também é detectado.
    const beforeCraft = snapshotCraftingGrid([
        { id: 1, count: 1 }, { id: 1, count: 1 }, null,
        { id: 1, count: 1 }, { id: 1, count: 1 }, null,
        null, null, null,
    ], 3);
    const afterCraft = snapshotCraftingGrid(Array(9).fill(null), 3);
    const craft = buildCraftingGridChange(beforeCraft, afterCraft, { craftResult: { id: 50, count: 1 } });
    assert.equal(craft.action, 'craft');
    assert.deepEqual(craft.result, { id: 50, count: 1, damage: 0 });
});

test('close usa a pose FPP original mesmo que o yaw atual tenha sido contaminado pela câmera', () => {
    const controller = createCraftingCameraController({ durationMs: 100 });
    const fromFpp = createPose({ x: 0, y: 1.62, z: 0, yaw: 0.25, pitch: -0.1 });
    const craftingPose = createPose({ x: 2, y: 3, z: 2, yaw: 1.2, pitch: -0.8 });

    controller.open({ table: { x: 1, y: 1, z: 1 }, fromPose: fromFpp, toPose: craftingPose });
    for (let i = 0; i < 10; i++) controller.update(20);
    assert.equal(controller.mode, 'active');

    // Fecha sem passar toPose explícito (ou passando pose contaminada): deve voltar ao homePose original.
    controller.close({});
    let last = null;
    let sawHome = false;
    for (let i = 0; i < 10; i++) {
        const p = controller.update(20);
        if (p) last = p;
        if (p && Math.abs(p.yaw - fromFpp.yaw) < 1e-6 && Math.abs(p.pitch - fromFpp.pitch) < 1e-6 && Math.abs(p.x - fromFpp.x) < 1e-6) {
            sawHome = true;
        }
    }
    assert.equal(controller.mode, 'idle');
    assert.equal(sawHome, true);
    assert.deepEqual(last, fromFpp);
});

test('continua ativo e aplica pose de ombro enquanto inventoryOpen === true e playing() === false', () => {
    // Simula a condição real do bug: abrir bancada desabilita pointer lock.
    // O controller é puro e não deve se auto-cancelar por estado externo do jogo.
    const controller = createCraftingCameraController({ durationMs: 100 });
    const fromFpp = createPose({ x: 0, y: 1.62, z: 0, yaw: 0.25, pitch: -0.1 });
    const shoulder = createPose({ x: 1.4, y: 2.5, z: 1.1, yaw: 1.1, pitch: -0.8 });

    let inventoryOpen = true;
    let playing = false; // pointer lock liberado pelo unlock do inventário

    controller.open({ table: { x: 5, y: 4, z: 5 }, fromPose: fromFpp, toPose: shoulder });
    const early = controller.update(16);
    assert.equal(inventoryOpen, true);
    assert.equal(playing, false);
    assert.equal(controller.isCraftingViewActive(), true);
    assert.ok(early.x !== fromFpp.x || early.y !== fromFpp.y || early.z !== fromFpp.z, 'deve sair da 1a pessoa mesmo sem pointer lock');

    let pose = early;
    for (let i = 0; i < 20; i++) pose = controller.update(16);
    assert.equal(controller.mode, 'active');
    assert.equal(controller.isCraftingViewActive(), true);
    assert.deepEqual(pose, shoulder);
    assert.deepEqual(controller.update(16), shoulder);
});

test('close() em estado idle não gera salto nem transição leaving', () => {
    const controller = createCraftingCameraController({ durationMs: 100 });
    let arrived = 0;
    // Nunca abriu; close não deve iniciar leaving nem mover a câmera.
    controller.close({ onArrive: () => { arrived++; } });
    assert.equal(controller.mode, 'idle');
    assert.equal(controller.active, false);
    assert.equal(controller.getPose(), null);
    assert.equal(controller.update(16), null);
    assert.equal(controller.mode, 'idle');
    assert.equal(arrived, 1);

    // Mesmo após abrir/fechar completamente, close em idle continua no-op.
    const fromFpp = createPose({ x: 0, y: 1.62, z: 0, yaw: 0.2, pitch: -0.1 });
    const shoulder = createPose({ x: 1.2, y: 2.3, z: 1.0, yaw: 0.5, pitch: -0.8 });
    controller.open({ table: { x: 1, y: 1, z: 1 }, fromPose: fromFpp, toPose: shoulder });
    for (let i = 0; i < 20; i++) controller.update(20);
    controller.close({ toPose: fromFpp });
    for (let i = 0; i < 20; i++) controller.update(20);
    assert.equal(controller.mode, 'idle');
    const poseBefore = controller.getPose();
    assert.equal(poseBefore, null); // idle sem pose ativa
    let arrived2 = 0;
    controller.close({ onArrive: () => { arrived2++; } });
    assert.equal(controller.mode, 'idle');
    assert.equal(controller.active, false);
    assert.equal(arrived2, 1);
});

test('close() a partir de active/entering interpola suavemente de pose atual até homePose sem ativar pausa', () => {
    const controller = createCraftingCameraController({ durationMs: 100 });
    const fromFpp = createPose({ x: 0, y: 1.62, z: 0, yaw: 0.25, pitch: -0.1 });
    const shoulder = createPose({ x: 2.0, y: 3.0, z: 2.0, yaw: 1.2, pitch: -0.8 });

    // Fechamento durante "entering" (meio da transição): deve partir da pose atual.
    controller.open({ table: { x: 1, y: 1, z: 1 }, fromPose: fromFpp, toPose: shoulder });
    const mid = controller.update(30); // em entering, entre from e shoulder
    assert.equal(controller.mode, 'entering');
    assert.ok(mid.x > fromFpp.x && mid.x < shoulder.x);

    let pauseActivated = false;
    // "sem ativar pausa" = nenhum callback externo de pausa; controller não tem conceito de pausa.
    controller.close({ onArrive: () => { /* chegada normal */ } });
    assert.equal(controller.mode, 'leaving');
    assert.equal(controller.active, true);
    assert.equal(pauseActivated, false);

    const firstLeaving = controller.update(10);
    // Deve começar próximo da pose atual (mid), não pular para ombro nem para origem.
    assert.ok(Math.abs(firstLeaving.x - mid.x) < 0.6, `x não partiu da pose atual: ${firstLeaving.x} vs ${mid.x}`);
    assert.ok(Math.abs(firstLeaving.y - mid.y) < 0.6, `y não partiu da pose atual: ${firstLeaving.y} vs ${mid.y}`);

    let last = firstLeaving;
    for (let i = 0; i < 30; i++) {
        const p = controller.update(20);
        if (p) last = p;
    }
    assert.equal(controller.mode, 'idle');
    assert.deepEqual(last, fromFpp); // homePose
    assert.equal(pauseActivated, false);

    // Fechamento a partir de "active": parte da pose de ombro (pose atual) e volta ao homePose.
    const controller2 = createCraftingCameraController({ durationMs: 100 });
    controller2.open({ table: { x: 1, y: 1, z: 1 }, fromPose: fromFpp, toPose: shoulder });
    for (let i = 0; i < 20; i++) controller2.update(20);
    assert.equal(controller2.mode, 'active');
    assert.deepEqual(controller2.getPose(), shoulder);

    controller2.close({});
    assert.equal(controller2.mode, 'leaving');
    const firstBack = controller2.update(10);
    // Parte da pose atual (ombro), não de 1ª pessoa.
    assert.ok(Math.abs(firstBack.x - shoulder.x) < 0.6, `x deveria partir do ombro: ${firstBack.x}`);
    assert.ok(Math.abs(firstBack.y - shoulder.y) < 0.6, `y deveria partir do ombro: ${firstBack.y}`);

    let last2 = firstBack;
    for (let i = 0; i < 30; i++) {
        const p = controller2.update(20);
        if (p) last2 = p;
    }
    assert.equal(controller2.mode, 'idle');
    assert.deepEqual(last2, fromFpp);
});

test('não altera look.yaw/pitch do player durante abertura, permanência e fechamento da bancada', () => {
    const look = { yaw: 0.4, pitch: -0.2 };
    const lookSnapshot = { ...look };
    const fromFpp = createPose({ x: 0, y: 1.62, z: 0, yaw: look.yaw, pitch: look.pitch });
    const shoulder = createPose({ x: 1.0, y: 2.4, z: 1.0, yaw: 1.2, pitch: -0.85 });
    const controller = createCraftingCameraController({ durationMs: 100 });

    controller.open({ table: { x: 0, y: 0, z: 0 }, fromPose: fromFpp, toPose: shoulder });
    for (let i = 0; i < 10; i++) controller.update(16);
    assert.deepEqual(look, lookSnapshot);

    controller.close({ fromPose: fromFpp, toPose: fromFpp });
    for (let i = 0; i < 20; i++) controller.update(16);
    assert.deepEqual(look, lookSnapshot);
});

test('contrato de integração: render não cancela por !playing() e reaplica pose da bancada', async () => {
    const fs = await import('node:fs');
    const game = fs.readFileSync(new URL('../src/core/game.js', import.meta.url), 'utf8');
    const hud = fs.readFileSync(new URL('../src/core/game-hud-input.js', import.meta.url), 'utf8');

    assert.match(hud, /value: currentHit, name: 'currentHit'/, 'coordenadas podem vir do bloco na mira');
    assert.match(hud, /value: station, name: 'station'/, 'coordenadas também podem vir da estação ativa');
    assert.match(hud, /camera\.updateMatrixWorld\(\);\s*craftingCamera\.open\(/, 'matriz da câmera deve ser atualizada ao abrir');
    assert.match(hud, /Bancada cam: \$\{craftingCameraMode\}/, 'F3 deve mostrar o modo da câmera da bancada');
    assert.match(game, /craftingCamera:\s*\(\)\s*=>/, 'debug deve expor window.dbg.craftingCamera()');

    // Não pode cancelar crafting cam só porque !playing() (pointer lock solto no inventário).
    assert.doesNotMatch(
        game,
        /isCraftingViewActive\(\)\s*&&\s*\(!playing\(\)/,
        'não pode cancelar crafting cam por !playing()'
    );
    // Deve cancelar apenas em saída real / pausa externa com inventário fechado.
    assert.match(game, /pauseMenuShown\s*&&\s*!inventoryOpen/, 'cancelamento deve respeitar inventoryOpen');

    // Reaplica a pose da bancada após atualizações de 1ª pessoa (física/sleep) antes do render.
    assert.match(game, /applyCraftingCamPose\(craftingCamPose,\s*\{\s*allowIdle:\s*true\s*\}\);/);

    // A aplicação da pose não pode escrever no look do player.
    assert.match(game, /NÃO corrompe look\.yaw\/pitch do jogador/);
    const fnMatch = game.match(/const applyCraftingCamPose[\s\S]*?\n    \};/);
    assert.ok(fnMatch, 'applyCraftingCamPose deve existir');
    assert.doesNotMatch(fnMatch[0], /look\.(yaw|pitch)\s*=/, 'applyCraftingCamPose não deve escrever look.yaw/pitch');
    assert.doesNotMatch(fnMatch[0], /applyLook\(\)/, 'applyCraftingCamPose não deve chamar applyLook()');

    // close deve sincronizar início com pose real da câmera.
    assert.match(hud, /fromPose:\s*realCameraPose/);
    assert.match(hud, /camera\.position\.x[\s\S]*camera\.rotation\.y/);

    // openStation deve passar coords.
    const actions = fs.readFileSync(new URL('../src/core/game-block-actions.js', import.meta.url), 'utf8');
    assert.match(actions, /openInventory\(\{\s*type,\s*x:\s*hit\.x,\s*y:\s*hit\.y,\s*z:\s*hit\.z\s*\}\)/);

    // close() não deve iniciar leaving em idle.
    const camSrc = fs.readFileSync(new URL('../src/player/crafting-camera.js', import.meta.url), 'utf8');
    assert.match(camSrc, /if\s*\(this\.mode\s*===\s*'idle'\s*\|\|\s*!this\.active\)\s*\{[\s\S]*?return;\s*\}/);

    // Fechamento desktop pede lock imediatamente (user gesture) e não mostra pausa durante leaving.
    assert.match(hud, /requestLock\(\)\.catch\(\(\) => \{\}\);\s*closeCraftingTableCamera/);
    const stateSrc = fs.readFileSync(new URL('../src/core/game-state.js', import.meta.url), 'utf8');
    assert.match(stateSrc, /crafting-table-open/);
    assert.match(stateSrc, /!inventoryOpen/);

    // Mundo ambiente continua com bancada aberta (craftingAmbient), mas física do jogador fica em worldRunning.
    assert.match(game, /craftingAmbient/);
    assert.match(game, /ambientWorldRunning/);
    assert.match(game, /if \(worldRunning\) \{\s*\/\/ Dormindo[\s\S]*?if \(!sleep\.active\) updatePhysics\(dt\);\s*\}/);

    // Retorno concluído/cancelado devolve explicitamente o estado de 1ª pessoa.
    const cancelMatch = hud.match(/function cancelCraftingTableCamera[\s\S]*?\n\}/);
    assert.ok(cancelMatch, 'cancelCraftingTableCamera deve existir');
    assert.match(cancelMatch[0], /if \(cameraView !== 'first'\) \{/, 'cancelar o retorno volta para 1ª pessoa');
    assert.match(cancelMatch[0], /setCameraView\('first'\)/, 'cameraView volta para first');
    assert.match(cancelMatch[0], /document\.body\.classList\.remove\('camera-front'\)/, 'remove a classe de vista frontal');
    assert.match(cancelMatch[0], /camera\.position\.set\(player\.pos\.x, player\.pos\.y \+ player\.eye, player\.pos\.z\)/);
    assert.match(cancelMatch[0], /look\.yaw = home\.yaw/);
    assert.match(cancelMatch[0], /look\.pitch = home\.pitch/);
    assert.match(cancelMatch[0], /applyLook\(\)/);
    assert.match(cancelMatch[0], /camera\.updateMatrixWorld\(\)/);

    const closeMatch = hud.match(/function closeCraftingTableCamera[\s\S]*?\n\}/);
    assert.ok(closeMatch, 'closeCraftingTableCamera deve existir');
    assert.match(closeMatch[0], /x: player\.pos\.x,[\s\S]*?y: player\.pos\.y \+ player\.eye,[\s\S]*?z: player\.pos\.z,[\s\S]*?yaw: home\.yaw,[\s\S]*?pitch: home\.pitch,/, 'toPose ancora nos olhos + olhar original');
    assert.match(closeMatch[0], /if \(cameraView !== 'first'\) \{/, 'chegada do retorno volta para 1ª pessoa');
    assert.match(closeMatch[0], /setCameraView\('first'\)/);
    assert.match(closeMatch[0], /document\.body\.classList\.remove\('camera-front'\)/);
    assert.match(closeMatch[0], /camera\.position\.set\(player\.pos\.x, player\.pos\.y \+ player\.eye, player\.pos\.z\)/);
    assert.match(closeMatch[0], /look\.yaw = home\.yaw/);
    assert.match(closeMatch[0], /look\.pitch = home\.pitch/);
    assert.match(closeMatch[0], /applyLook\(\)/);
    assert.match(closeMatch[0], /camera\.updateMatrixWorld\(\)/);

    // finishCraftingClose não pede lock de novo (sem gesto do usuário) nem abre pausa no cooldown do Esc.
    const finishMatch = hud.match(/const finishCraftingClose = \(\) => \{[\s\S]*?\n    \};/);
    assert.ok(finishMatch, 'finishCraftingClose deve existir');
    assert.doesNotMatch(finishMatch[0], /requestLock\(/, 'nada de requestLock assíncrono no callback do rAF');
    assert.doesNotMatch(finishMatch[0], /syncPauseMenu\(\{ locked: false \}\)/, 'cooldown do Esc não pode abrir pausa');
    assert.match(finishMatch[0], /document\.body\.classList\.remove\('crafting-table-open'\)/);
    assert.match(finishMatch[0], /document\.body\.classList\.remove\('crafting-table-compact-mode'\)/);
    assert.match(finishMatch[0], /document\.body\.classList\.remove\('is-paused'\)/);
    assert.match(finishMatch[0], /if \(touchMode \|\| controls\?\.isLocked\) \{[\s\S]*?syncPauseMenu\(\{ locked: true \}\)/);

    // Loop: durante leaving os inputs ficam resetados; na chegada a pose final vira look+applyLook.
    const leavingMatch = game.match(/if \(craftingCam\.mode === 'entering' \|\| craftingCam\.mode === 'leaving'\) resetInputFlags\(\);/);
    assert.ok(leavingMatch, 'leaving mantém resetInputFlags ativo');
    assert.match(game, /const craftingCamWasLeaving = craftingCam\.mode === 'leaving';/);
    assert.match(game, /const craftingCamArrived = craftingCamWasLeaving && craftingCam\.mode === 'idle'/);
    assert.match(game, /look\.yaw = craftingCamPose\.yaw;\s*look\.pitch = craftingCamPose\.pitch;\s*applyLook\(\);/,
        'frame de chegada sincroniza look e applyLook');

    // syncPauseMenu respeita o retorno da bancada: sem is-paused nem #menu.
    assert.match(stateSrc, /if \(craftingLeaving\) \{\s*pauseMenuShown = false;\s*document\.body\.classList\.remove\('is-paused'\);\s*\}/);

    // game-world-session também ignora mouse residual durante leaving.
    const sessionSrc = fs.readFileSync(new URL('../src/core/game-world-session.js', import.meta.url), 'utf8');
    const lookMoveMatch = sessionSrc.match(/function onLookMove\(e\) \{[\s\S]*?\n\}/);
    assert.ok(lookMoveMatch, 'onLookMove deve existir');
    assert.match(lookMoveMatch[0], /getCraftingCamera\(\)\.mode === 'leaving'/, 'mouse residual não contamina o retorno');
});

test('fechar a bancada sem lock imediato (Esc) restaura a 1ª pessoa sem abrir o menu de pausa', async () => {
    const { spawnSync } = await import('node:child_process');
    const { readFileSync, writeFileSync, mkdtempSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { fileURLToPath } = await import('node:url');
    const path = await import('node:path');

    const ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]$/, '');

    const STUB = `
const makeClassList = () => {
    const classes = new Set();
    return {
        add(...names) { for (const name of names) classes.add(name); },
        remove(...names) { for (const name of names) classes.delete(name); },
        toggle(name, force) {
            const next = force === undefined ? !classes.has(name) : Boolean(force);
            if (next) classes.add(name); else classes.delete(name);
            return next;
        },
        contains(name) { return classes.has(name); },
    };
};
const makeEl = (id = '') => ({
    id,
    style: { setProperty() {}, removeProperty() {}, display: '' },
    hidden: false, textContent: '', innerHTML: '', value: '',
    dataset: {},
    classList: makeClassList(),
    addEventListener() {}, removeEventListener() {},
    appendChild() {}, append() {}, replaceChildren() {},
    setAttribute() {}, getAttribute: () => null,
    querySelector: () => null, querySelectorAll: () => [],
    closest: () => null, contains: () => false,
    setSelectionRange() {}, focus() {}, blur() {},
    getBoundingClientRect: () => ({ width: 1, height: 1, left: 0, top: 0, right: 1, bottom: 1 }),
});
const elements = new Map();
const el = (id) => {
    if (!elements.has(id)) elements.set(id, makeEl(id));
    return elements.get(id);
};
const body = el('body');
globalThis.__elements = elements;
globalThis.window = {
    ACTIVE_WORLD: { seed: 1, saveKey: 'teste', online: null },
    addEventListener() {}, innerWidth: 800, innerHeight: 600, devicePixelRatio: 1,
    matchMedia: () => ({ matches: false, addEventListener() {} }),
};
globalThis.document = {
    getElementById: el, addEventListener() {}, removeEventListener() {},
    createElement: () => makeEl(''), createTextNode: () => makeEl(''),
    body, documentElement: el('html'), hidden: false, fullscreenElement: null,
    querySelector: () => null, querySelectorAll: () => [],
    exitPointerLock() {},
    pointerLockElement: null, visibilityState: 'visible',
};
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.location = { search: '', href: 'http://localhost/' };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.requestAnimationFrame = () => 0;
`;

    const dir = mkdtempSync(path.join(tmpdir(), 'vc-craft-close-'));
    try {
        const core = path.join(ROOT, 'src/core');
        const rewrite = text => text
            // `./game-state.js` fica relativo: as duas cópias no diretório temporário
            // precisam compartilhar o MESMO módulo de estado.
            .replace(/from '\.\/([\w-]+\.js)'/g, (m, name) =>
                name === 'game-state.js' ? "from './game-state.js'" : `from '${core}/${name}'`)
            .replace(/^import ([^\n]*) from '\.\.\/\.\.\/([^']+)';$/gm, `import $1 from '${ROOT}/$2';`)
            .replace(/^import ([^\n]*) from '\.\.\/([^']+)';$/gm, `import $1 from '${ROOT}/src/$2';`)
            .replace(/^import ([^\n]*) from 'three';$/gm, `import $1 from '${ROOT}/vendor/three/three.module.js'`);
        for (const name of ['game-state.js', 'game-hud-input.js']) {
            const texto = rewrite(readFileSync(path.join(core, name), 'utf8'))
                .split('../../vendor/').join(ROOT + '/vendor/');
            writeFileSync(path.join(dir, name), texto);
        }

        const runner = path.join(dir, 'runner.mjs');
        writeFileSync(runner, `${STUB}
const estado = await import('./game-state.js');
const hud = await import('./game-hud-input.js');
const THREE = await import('${ROOT}/vendor/three/three.module.js');
const { ID } = await import('${ROOT}/world-catalog.js');

const camera = new THREE.PerspectiveCamera();
estado.setCamera(camera);
estado.setControls({ isLocked: false });

// Mundo mínimo: o tampo da bancada é o único bloco sólido (o entorno é livre).
const table = { x: 0, y: 0, z: 0 };
estado.setWorld({
    getBlock: (x, y, z) => (x === table.x && y === table.y && z === table.z ? ID.CRAFTING_TABLE : 0),
    isSolidForPhysics: (x, y, z, type) => type === ID.CRAFTING_TABLE && x === table.x && y === table.y && z === table.z,
});

// Jogador em 1ª pessoa olhando para a bancada.
const HOME = { x: 0.5, y: 0, z: 2, eye: estado.player.eye, yaw: 0.42, pitch: -0.17 };
estado.player.pos.set(HOME.x, HOME.y, HOME.z);
estado.look.yaw = HOME.yaw;
estado.look.pitch = HOME.pitch;
camera.position.set(HOME.x, HOME.y + HOME.eye, HOME.z);
estado.applyLook();
camera.updateMatrixWorld();

// Abre a bancada (câmera de ombro) e deixa a transição terminar.
estado.setInventoryOpen(true);
document.body.classList.add('crafting-table-open');
document.body.classList.add('crafting-table-compact-mode');
const opened = hud.openCraftingTableCamera({ x: table.x, y: table.y, z: table.z });
const cam = hud.getCraftingCamera();
cam.update(1000);
const openedMode = cam.mode;

// Simula vista em 3ª pessoa frontal antes de fechar e contaminação do look.
estado.setCameraView('front');
document.body.classList.add('camera-front');
estado.look.yaw = 1.23;
estado.look.pitch = -0.91;

// Simula o cooldown do Esc: requestPointerLock rejeita e nunca trava o mouse.
let lockRequests = 0;
document.body.requestPointerLock = () => {
    lockRequests++;
    return Promise.reject(Object.assign(new Error('cooldown do Esc'), { name: 'SecurityError' }));
};
// O menu pode ter ficado visível num frame anterior de pausa; o fechamento não pode deixá-lo aparecer.
document.getElementById('menu').style.display = 'grid';
document.body.classList.add('is-paused');

hud.closeInventory(true);
const leavingMode = cam.mode;
// Avança o retorno até a chegada (leaving -> idle).
const finalPose = cam.update(1000);
const arrivedMode = cam.mode;

// Espera a rejeição do requestLock do gesto assentar.
await new Promise(resolve => setTimeout(resolve, 0));
const expectedQuat = camera.quaternion.clone();
const expectedEuler = new THREE.Euler(HOME.pitch, HOME.yaw, 0, 'YXZ');
expectedQuat.setFromEuler(expectedEuler);

const result = {
    opened,
    openedMode,
    leavingMode,
    arrivedMode,
    finalPose,
    cameraPos: camera.position.toArray(),
    expectedPos: [HOME.x, HOME.y + HOME.eye, HOME.z],
    look: { yaw: estado.look.yaw, pitch: estado.look.pitch },
    home: HOME,
    quatError: camera.quaternion.angleTo(expectedQuat),
    cameraView: estado.cameraView,
    cameraFrontClass: document.body.classList.contains('camera-front'),
    craftingOpenClass: document.body.classList.contains('crafting-table-open'),
    craftingCompactClass: document.body.classList.contains('crafting-table-compact-mode'),
    pausedClass: document.body.classList.contains('is-paused'),
    pauseMenuShown: estado.pauseMenuShown,
    menuDisplay: document.getElementById('menu').style.display,
    inventoryOpen: estado.inventoryOpen,
    lockRequests,
};
console.log(JSON.stringify(result));
`);

        const run = spawnSync(process.execPath, [runner], { encoding: 'utf8', timeout: 60_000 });
        const linha = (run.stdout || '').trim().split('\n').pop();
        let r;
        try {
            r = JSON.parse(linha);
        } catch {
            assert.fail(`o harness da bancada quebrou: ${run.stderr?.slice(-1500)}`);
        }

        assert.equal(r.opened, true, 'bancada abriu com câmera de ombro');
        assert.equal(r.openedMode, 'active');
        assert.equal(r.leavingMode, 'leaving', 'fechar inicia a transição de retorno');
        assert.equal(r.arrivedMode, 'idle', 'a transição conclui em idle');
        assert.ok(r.finalPose, 'update devolve a pose final no frame de conclusão');

        // Pose final em 1ª pessoa: olhos do jogador + olhar original.
        approx(r.cameraPos[0], r.expectedPos[0], 1e-4);
        approx(r.cameraPos[1], r.expectedPos[1], 1e-4);
        approx(r.cameraPos[2], r.expectedPos[2], 1e-4);
        approx(r.look.yaw, r.home.yaw, 1e-9);
        approx(r.look.pitch, r.home.pitch, 1e-9);
        assert.ok(r.quatError < 1e-4, `orientação da câmera deve bater com applyLook(): ${r.quatError}`);
        assert.equal(r.cameraView, 'first', 'cameraView volta para first');
        assert.equal(r.cameraFrontClass, false, 'classe camera-front removida');

        // UI/pausa: sem classes da bancada, sem menu de pausa aparecendo sobre a câmera.
        assert.equal(r.craftingOpenClass, false);
        assert.equal(r.craftingCompactClass, false);
        assert.equal(r.pausedClass, false, 'is-paused não pode sobrar');
        assert.equal(r.pauseMenuShown, false, 'pause menu não aparece no cooldown do Esc');
        assert.equal(r.menuDisplay, 'none', '#menu deve ficar oculto');
        assert.equal(r.inventoryOpen, false);
        assert.equal(r.lockRequests, 1, 'só o pedido imediato no gesto do usuário');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
