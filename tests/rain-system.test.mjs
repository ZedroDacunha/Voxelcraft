import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.js';
import { createCeilingMap, createRainWeather, createWorldRain, readRainCeiling } from '../src/world/world-rain.js';
import { ID } from '../world-catalog.js';
import { idx } from '../world-grid.js';
import { runChatCommand } from '../world-chat-commands.js';
import { completionsFor } from '../world-chat-completion.js';
import { validPacket } from '../world-online.js';
import { createFakeAudio, lastTarget } from './helpers/fake-audio.mjs';

function setup(readCeiling = () => -Infinity) {
    const scene = new THREE.Scene();
    const rain = createWorldRain({ scene, seed: 27, readCeiling, texture: new THREE.Texture() });
    const eye = { x: 0, y: 16, z: 0 };
    const step = (quality, dt = 1 / 60) => rain.update(dt, eye, quality, 1, 1, 0.12, 0);
    return { rain, scene, step, eye, geometry: rain.mesh.geometry };
}

test('um lote e um material cobrem as quatro variantes e os limites de qualidade', () => {
    const { scene, geometry, rain, step } = setup();
    const drops = geometry.attributes.rainDrop;
    assert.equal(scene.children.length, 2);
    assert.ok(scene.children.includes(rain.mesh) && scene.children.includes(rain.splashes.mesh));
    assert.ok(geometry.isInstancedBufferGeometry && rain.mesh.material.forceSinglePass);
    assert.equal(geometry.groups.length, 0);
    assert.equal(rain.mesh.material.depthWrite, false);
    for (let i = 0; i < 4; i++) assert.equal(geometry.attributes.rainStyle.getX(i), i / 4);
    for (const [quality, count] of [[1.5, 2200], [0.75, 450], [0.5, 0], [1, 1200], [0, 0]]) {
        step(quality);
        assert.equal(geometry.instanceCount, count);
        assert.equal(rain.mesh.visible, count > 0);
        assert.equal(geometry.attributes.rainDrop, drops);
    }
});

test('o mapa recicla faixas nos dois sentidos e invalida só a coluna ou o chunk editado', () => {
    let reads = 0;
    const map = createCeilingMap((x, z) => { reads++; return 100 * x + z; });
    map.center(-1, -1);
    map.get(-25, -25);
    map.get(0, 0);
    map.center(0, 0);
    assert.equal(map.get(24, 24), 2424);
    assert.equal(map.get(0, 0), 0);
    map.center(-1, -1);
    assert.equal(map.get(-25, -25), -2525);
    map.center(-0.1, -0.2);
    map.get(-25, -25);
    const afterMoving = 49 * 49 + 2 * (49 + 48);
    assert.equal(reads, afterMoving);
    map.invalidate(0, 0);
    map.get(0, 0);
    map.invalidateChunk(-2, -2);
    map.get(-25, -25);
    map.get(0, 0);
    assert.equal(reads, afterMoving + 2);
    map.center(100, 100);
    assert.equal(map.get(100, 100), 10100);
    assert.equal(map.get(0, 0), Infinity);
});

test('o teto lê a superfície real de sólidos, copa, porta e água corrente', () => {
    const chunk = { maxY: 5, data: new Uint8Array(16 * 16 * 6) };
    const world = { getChunk(cx, cz) { return cx === -1 && cz === -1 ? chunk : null; } };
    chunk.data[idx(15, 1, 15)] = ID.STONE;
    for (const [block, height] of [[ID.LEAVES, 6], [ID.WOOD_DOOR_TOP, 6], [ID.WOOD_DOOR_TOP_OPEN, 2],
        [ID.TALL_GRASS, 2], [ID.WATER_FLOW_1, 5.125], [0, 2]]) {
        chunk.data[idx(15, 5, 15)] = block;
        assert.equal(readRainCeiling(world, -1, -1), height);
    }
    assert.equal(readRainCeiling(world, 1, 1), Infinity);
});

test('impacto volta ao topo, caverna oculta o lote e remover o teto libera as gotas', () => {
    let roof = -Infinity;
    const { geometry, rain, eye, step } = setup(() => roof);
    step(1);
    const drops = geometry.attributes.rainDrop;
    const x = Math.floor(drops.getX(0)), z = Math.floor(drops.getZ(0));
    roof = eye.y + 2;
    rain.ceilings.invalidate(x, z);
    drops.setY(0, roof + 0.03);
    step(1, 0.02);
    assert.equal(drops.getY(0), eye.y + 16);
    roof = 120;
    eye.x = -1000; eye.z = 1000;
    step(1);
    assert.equal(rain.mesh.visible, false);
    for (let i = 0; i < geometry.instanceCount; i++) {
        assert.equal(drops.getW(i), 0);
        assert.ok(Math.hypot(drops.getX(i) - eye.x, drops.getZ(i) - eye.z) <= 22.001);
    }
    rain.ceilings.invalidate(Math.floor(drops.getX(0)), Math.floor(drops.getZ(0)));
    roof = -Infinity;
    step(1, 0);
    assert.equal(rain.mesh.visible, true);
    assert.equal(drops.getW(0), 1);
});

test('a transição leva cinco segundos e pode inverter a partir da intensidade atual', () => {
    const weather = createRainWeather(2);
    weather.set('rain'); weather.step(1);
    assert.equal(weather.intensity, 0.2);
    weather.set('clear'); weather.step(0.5);
    assert.equal(weather.intensity, 0.1);
    weather.step(1);
    assert.equal(weather.intensity, 0);
    weather.step(1000);
    assert.equal(weather.intensity, 0);
    weather.set('auto');
    for (let i = 0; i < 370 && !weather.intensity; i++) weather.step(1);
    assert.ok(weather.intensity > 0);
    weather.step(5);
    assert.equal(weather.intensity, 1);
    for (let i = 0; i < 125; i++) weather.step(1);
    assert.equal(weather.intensity, 0);
    weather.follow(0.7); weather.step(1);
    assert.equal(weather.intensity, 0.2);
});

test('chuva usa um laço filtrado, suaviza ganho e corte sob abrigo e silencia na pausa', async () => {
    const { audio, factory } = createFakeAudio();
    audio.setRainLevel(0, false);
    assert.equal(factory.created.length, 0);
    await audio.unlock();
    audio.setRainLevel(1, false);
    const ctx = factory.context, gain = ctx.gains.at(-1).gain, freq = ctx.filters.at(-1).frequency;
    const outside = lastTarget(gain)[1], openCutoff = lastTarget(freq)[1];
    audio.setRainLevel(1, true);
    assert.ok(lastTarget(gain)[1] < outside && lastTarget(freq)[1] < openCutoff);
    const events = gain.events.length;
    audio.setRainLevel(1, true);
    assert.equal(gain.events.length, events);
    audio.setRainLevel(0, true);
    assert.equal(lastTarget(gain)[1], 0);
    assert.equal(ctx.sources.length, 1);
    assert.ok(ctx.sources[0].loop && ctx.sources[0].buffer.data.some(sample => sample !== 0));
});

test('comandos, Tab e validação de pacotes reconhecem os modos de clima', () => {
    let mode;
    for (const [command, wanted] of [['weather rain', 'rain'], ['weather clear', 'clear'],
        ['clima chuva', 'rain'], ['clima limpo', 'clear'], ['clima auto', 'auto'], ['weather auto', 'auto'],
        // A tempestade entrou na Parte 1.1: os dois nomes do Minecraft e o
        // português do `/clima` chegam ao mesmo modo.
        ['weather thunder', 'storm'], ['weather storm', 'storm'], ['clima tempestade', 'storm']]) {
        assert.equal(runChatCommand('/' + command, { setWeather(value) { mode = value; } }).ok, true);
        assert.equal(mode, wanted);
        // O Tab sugere a palavra digitada, não o modo: `thunder` continua
        // `thunder` na linha, e o sistema recebe `storm`.
        if (command.split(' ')[1] !== 'storm') {
            assert.deepEqual(completionsFor('/' + command.slice(0, -1)).matches.map(m => m.insert), [command.split(' ')[1] + ' ']);
        }
        assert.ok(validPacket({ kind: 'weather', mode }));
    }
    // A palavra em português não é pacote válido: na rede o modo é o do sistema.
    assert.equal(validPacket({ kind: 'weather', mode: 'tempestade' }), false);
    assert.equal(runChatCommand('/clima tornado', {}).ok, false);
    const pose = { kind: 'pose', x: 0, y: 0, z: 0, yaw: 0, clock: 0.25 };
    for (const rain of [0, 0.4, 1]) assert.ok(validPacket({ ...pose, rain }));
    for (const rain of [NaN, 'rain', -1, 2]) assert.equal(validPacket({ ...pose, rain }), false);
    // O `storm` do pose é opcional (anfitrião antigo não manda) e tem a mesma
    // faixa da chuva quando vem.
    for (const storm of [0, 0.4, 1]) assert.ok(validPacket({ ...pose, rain: 1, storm }));
    assert.ok(validPacket(pose));
    for (const storm of [NaN, 'storm', -1, 2]) assert.equal(validPacket({ ...pose, storm }), false);
});
