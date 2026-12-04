// Física de gravidade do cascalho: perda de apoio, queda com velocidade
// terminal, solidificação, item dropado e limites de performance. O módulo
// é testado sem DOM (THREE/buildCubeGeo nulos): só a lógica de física.
import test from 'node:test';
import assert from 'node:assert/strict';

import { BLOCKS, ID } from '../src/world/world-catalog.js';
import {
    createFallingBlocksSystem, MAX_FALLING_BLOCKS,
    FALLING_BLOCK_GRAVITY, TERMINAL_VELOCITY,
} from '../src/world/world-falling-blocks.js';

const WORLD_HEIGHT = 64;
const cellKey = (x, y, z) => `${x},${y},${z}`;

function fakeWorld() {
    const blocks = new Map();
    return {
        blocks,
        getBlock: (x, y, z) => blocks.get(cellKey(x, y, z)) ?? 0,
        setBlock: (x, y, z, type) => {
            const key = cellKey(x, y, z);
            if ((blocks.get(key) ?? 0) === type) return false;
            if (type === 0) blocks.delete(key);
            else blocks.set(key, type);
            return true;
        },
        countWhere: predicate => [...blocks.values()].filter(predicate).length,
    };
}

/** Sistema sem THREE: só a lógica de física, com relógio controlável. */
function createGravity(world, { onLanded = () => {}, spawnDrop = () => {} } = {}) {
    let clock = 0;
    const gravity = createFallingBlocksSystem({
        BLOCKS, ID, WORLD_HEIGHT,
        THREE: null, buildCubeGeo: null, material: null,
        playSound: () => {},
        spawnDrop,
        onLanded,
        now: () => clock,
    });
    /** Avança o relógio e simula `dt` segundos. */
    const step = dt => { clock += dt * 1000; gravity.update(world, dt); };
    /** Simula até a queda acabar (com tolerância de tempo). */
    const settle = (maxSteps = 4000) => {
        for (let i = 0; i < maxSteps && (gravity.activeCount > 0 || gravity.pendingCount > 0); i++) step(0.05);
    };
    return { gravity, step, settle };
}

test('cascalho no ar cai e solidifica no primeiro suporte sólido', () => {
    const world = fakeWorld();
    // Chão de pedra em y=20; cascalho solto em y=30.
    world.setBlock(0, 20, 0, ID.STONE);
    world.setBlock(0, 30, 0, ID.GRAVEL);

    const { gravity, settle } = createGravity(world);
    gravity.scheduleGravityCheck(world, 0, 30, 0);
    assert.equal(gravity.pendingCount, 1, 'a célula sem apoio entra na fila');

    settle();
    assert.equal(gravity.activeCount, 0, 'a queda termina');
    assert.equal(gravity.pendingCount, 0, 'a fila de apoio esvazia');
    assert.equal(world.getBlock(0, 21, 0), ID.GRAVEL, 'solidifica uma célula acima do chão');
    assert.equal(world.getBlock(0, 30, 0), 0, 'a posição original fica vazia');
});

test('cascalho cai através da água e solidifica no suporte abaixo', () => {
    const world = fakeWorld();
    world.setBlock(0, 20, 0, ID.STONE);      // suporte sólido
    for (let y = 21; y <= 30; y++) world.setBlock(0, y, 0, ID.WATER); // coluna d'água
    world.setBlock(0, 31, 0, ID.GRAVEL);     // cascalho acima da água

    const { gravity, settle } = createGravity(world);
    gravity.scheduleGravityCheck(world, 0, 31, 0);
    settle();

    assert.equal(world.getBlock(0, 21, 0), ID.GRAVEL, 'passa pela água e assenta no suporte');
    assert.equal(world.getBlock(0, 31, 0), 0);
});

test('quebrar o apoio faz a coluna de cascalho desabar em sequência', () => {
    const world = fakeWorld();
    world.setBlock(0, 19, 0, ID.STONE);    // chão
    world.setBlock(0, 20, 0, ID.STONE);    // apoio que será removido
    for (let y = 21; y <= 23; y++) world.setBlock(0, y, 0, ID.GRAVEL); // torre de 3

    const { gravity, settle } = createGravity(world);
    // O bloco de apoio some: a célula acima (21) perdeu suporte.
    world.setBlock(0, 20, 0, 0);
    gravity.scheduleGravityCheck(world, 0, 21, 0);
    settle();

    assert.equal(gravity.activeCount, 0);
    assert.equal(world.getBlock(0, 20, 0), ID.GRAVEL, 'o primeiro cascalho pousa no chão');
    assert.equal(world.getBlock(0, 21, 0), ID.GRAVEL, 'o segundo se reassentou');
    assert.equal(world.getBlock(0, 22, 0), ID.GRAVEL, 'o terceiro se reassentou');
    assert.equal(world.getBlock(0, 23, 0), 0, 'o topo da torre some');
});

test('pouso sobre bloco não-cheio gera item dropado (não sobrescreve)', () => {
    const world = fakeWorld();
    world.setBlock(0, 20, 0, ID.STONE);
    world.setBlock(0, 29, 0, ID.TALL_GRASS); // não-cheio: não é apoio válido
    world.setBlock(0, 30, 0, ID.GRAVEL);

    const drops = [];
    const { gravity, settle } = createGravity(world, { spawnDrop: (x, y, z) => drops.push([x, y, z]) });
    gravity.scheduleGravityCheck(world, 0, 30, 0);
    settle();

    assert.equal(gravity.activeCount, 0);
    assert.deepEqual(drops, [[0, 30, 0]], 'o cascalho vira item onde parou (acima do não-cheio)');
    assert.equal(world.getBlock(0, 29, 0), ID.TALL_GRASS, 'o não-cheio não é sobrescrito');
    assert.equal(world.getBlock(0, 30, 0), 0);
});

test('queda abaixo do chão do mundo (y<0) gera item dropado', () => {
    const world = fakeWorld();
    world.setBlock(0, 0, 0, ID.GRAVEL); // nada abaixo: cai para fora do mundo

    const drops = [];
    const { gravity, settle } = createGravity(world, { spawnDrop: (x, y, z) => drops.push([x, y, z]) });
    gravity.scheduleGravityCheck(world, 0, 0, 0);
    settle();

    assert.equal(gravity.activeCount, 0);
    assert.deepEqual(drops, [[0, 0, 0]], 'caindo abaixo do mundo, vira item');
    assert.equal(world.getBlock(0, 0, 0), 0);
});

test('não há avalanche durante a geração: GRAVEL apoiado não cai', () => {
    const world = fakeWorld();
    world.setBlock(0, 20, 0, ID.STONE);
    world.setBlock(0, 21, 0, ID.GRAVEL); // apoiado no chão

    const { gravity, step } = createGravity(world);
    // Nenhum agendamento foi feito — a geração não reage em cadeia.
    for (let i = 0; i < 50; i++) step(0.05);
    assert.equal(gravity.activeCount, 0, 'cascalho apoiado não inicia queda');
    assert.equal(world.getBlock(0, 21, 0), ID.GRAVEL, 'continua no lugar');
});

test('limita o número de blocos caindo simultaneamente a MAX_FALLING_BLOCKS', () => {
    const world = fakeWorld();
    const { gravity, step } = createGravity(world);
    // Muitas colunas soltas: o teto evita que todos caiam de uma vez.
    for (let x = 0; x < 300; x++) {
        world.setBlock(x, 30, 0, ID.GRAVEL);
        gravity.scheduleGravityCheck(world, x, 30, 0);
    }
    let maxObserved = 0;
    for (let i = 0; i < 120; i++) {
        step(0.05);
        maxObserved = Math.max(maxObserved, gravity.activeCount);
    }
    assert.ok(maxObserved <= MAX_FALLING_BLOCKS,
        `nunca ultrapassa ${MAX_FALLING_BLOCKS} caindo (máximo ${maxObserved})`);
    assert.ok(maxObserved > 0, 'algum bloco chegou a cair');
});

test('assentamento antes do save solidifica os blocos ainda caindo', () => {
    const world = fakeWorld();
    world.setBlock(0, 20, 0, ID.STONE);
    world.setBlock(0, 30, 0, ID.GRAVEL);

    const { gravity, step } = createGravity(world);
    gravity.scheduleGravityCheck(world, 0, 30, 0);
    // Após a hesitação, a entidade substitui o voxel estático.
    step(0.06);
    assert.equal(gravity.activeCount, 1, 'a queda está em progresso');
    assert.equal(world.getBlock(0, 30, 0), 0, 'o voxel não está mais estático');

    gravity.settleForSave(world);
    assert.equal(gravity.activeCount, 0, 'o assentamento encerra a queda');
    assert.equal(world.getBlock(0, 21, 0), ID.GRAVEL, 'o cascalho está assentado no save');
});

test('assentamento sem suporte vira item (não se perde no save)', () => {
    const world = fakeWorld();
    world.setBlock(0, 10, 0, ID.GRAVEL); // nada abaixo

    const drops = [];
    const { gravity, step } = createGravity(world, { spawnDrop: (x, y, z) => drops.push([x, y, z]) });
    gravity.scheduleGravityCheck(world, 0, 10, 0);
    step(0.06);
    assert.equal(gravity.activeCount, 1);

    gravity.settleForSave(world);
    assert.equal(gravity.activeCount, 0);
    assert.deepEqual(drops, [[0, 0, 0]]);
});

test('gravidade acelera até a velocidade terminal (não ultrapassa o limite)', () => {
    const world = fakeWorld();
    const { gravity, step } = createGravity(world);
    world.setBlock(0, 60, 0, ID.GRAVEL);
    gravity.scheduleGravityCheck(world, 0, 60, 0);
    step(0.06);
    assert.equal(gravity.activeCount, 1);
    const initial = gravity._falling[0].vy;
    step(0.05);
    assert.ok(Math.abs(gravity._falling[0].vy - initial + FALLING_BLOCK_GRAVITY * 0.05) < 1e-6);
    let observed = 0;
    for (let i = 0; i < 30; i++) {
        step(0.05);
        const b = gravity._falling[0];
        assert.ok(b);
        assert.ok(b.vy >= TERMINAL_VELOCITY);
        observed = Math.min(observed, b.vy);
    }
    assert.equal(observed, TERMINAL_VELOCITY);
});

test('pilha mista preserva cada material e cai de baixo para cima', () => {
    const world = fakeWorld();
    world.setBlock(0, 10, 0, ID.STONE);
    world.setBlock(0, 15, 0, ID.SAND);
    world.setBlock(0, 16, 0, ID.GRAVEL);
    world.setBlock(0, 17, 0, ID.SAND);
    const { gravity, step, settle } = createGravity(world);
    gravity.scheduleGravityCheck(world, 0, 15, 0);
    step(0.03);
    assert.equal(gravity.activeCount, 0);
    step(0.03);
    assert.equal(gravity.activeCount, 1);
    settle();
    assert.deepEqual([11, 12, 13].map(y => world.getBlock(0, y, 0)), [ID.SAND, ID.GRAVEL, ID.SAND]);
});

test('areia sobre porta fechada vira item do tipo correto', () => {
    const world = fakeWorld(), drops = [];
    world.setBlock(0, 10, 0, ID.WOOD_DOOR_TOP);
    world.setBlock(0, 15, 0, ID.SAND);
    const { gravity, settle } = createGravity(world, { spawnDrop: (...args) => drops.push(args) });
    gravity.scheduleGravityCheck(world, 0, 15, 0);
    settle();
    assert.deepEqual(drops, [[0, 11, 0, ID.SAND]]);
    assert.equal(world.getBlock(0, 10, 0), ID.WOOD_DOOR_TOP);
});

test('salvamento também assenta a fila antes do desprendimento', () => {
    const world = fakeWorld();
    world.setBlock(0, 10, 0, ID.STONE);
    world.setBlock(0, 15, 0, ID.SAND);
    const { gravity } = createGravity(world);
    gravity.scheduleGravityCheck(world, 0, 15, 0);
    gravity.settleForSave(world);
    assert.equal(world.getBlock(0, 11, 0), ID.SAND);
    assert.equal(gravity.pendingCount, 0);
});

test('suporte opaco e completo aceita areia; móveis e formas especiais não', () => {
    const { gravity } = createGravity(fakeWorld());
    for (const id of [ID.STONE, ID.DIRT, ID.GRASS, ID.SAND, ID.GRAVEL]) assert.equal(gravity.isSolidSupport(id), true);
    for (const id of [0, ID.WATER, ID.TALL_GRASS, ID.BED_FOOT, ID.WOOD_DOOR_TOP, ID.FURNACE, ID.CHEST]) assert.equal(gravity.isSolidSupport(id), false);
});

test('queda na água desacelera e sinaliza a entrada apenas uma vez', () => {
    const world = fakeWorld();
    let time = 0, entries = 0;
    const gravity = createFallingBlocksSystem({ BLOCKS, ID, WORLD_HEIGHT, now: () => time,
        onWaterEntry: () => entries++ });
    world.setBlock(0, 0, 0, ID.STONE);
    for (let y = 1; y <= 25; y++) world.setBlock(0, y, 0, ID.WATER);
    world.setBlock(0, 35, 0, ID.SAND);
    gravity.scheduleGravityCheck(world, 0, 35, 0);
    const step = () => { time += 50; gravity.update(world, 0.05); };
    for (let i = 0; i < 400 && gravity.activeCount + gravity.pendingCount; i++) step();
    assert.equal(entries, 1);
    assert.equal(world.getBlock(0, 1, 0), ID.SAND);
});

test('assentamento aguarda 105 ms e remalha após gravar o voxel', () => {
    const world = fakeWorld(), events = [];
    let time = 0;
    const gravity = createFallingBlocksSystem({ BLOCKS, ID, WORLD_HEIGHT, now: () => time,
        onImpact: () => events.push('impact'),
        remesh: (w, x, y, z) => events.push(w.getBlock(x, y, z)) });
    world.setBlock(0, 5, 0, ID.STONE);
    world.setBlock(0, 8, 0, ID.SAND);
    gravity.scheduleGravityCheck(world, 0, 8, 0);
    const step = () => { time += 10; gravity.update(world, 0.01); };
    for (let i = 0; i < 200 && !events.includes('impact'); i++) step();
    assert.ok(events.includes('impact'));
    assert.equal(world.getBlock(0, 6, 0), 0);
    for (let i = 0; i < 7; i++) step();
    assert.equal(world.getBlock(0, 6, 0), 0);
    for (let i = 0; i < 10; i++) step();
    assert.equal(world.getBlock(0, 6, 0), ID.SAND);
    assert.deepEqual(events, [0, 'impact', ID.SAND]);
});
