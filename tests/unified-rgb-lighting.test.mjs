// Pipeline RGB unificado: um pacote Uint16 por célula, uma tabela de emissores,
// uma amostragem volumétrica e o mesmo buffer atravessando o worker.
//
// A intensidade escalar e a matiz legada continuam sendo views de compatibilidade
// para o shader e para saves; estas provas verificam que a representação canônica
// não perde o canal B, não diverge da matiz conhecida e não deixa resíduo ao
// remover uma fonte.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import * as THREE from '../vendor/three/three.module.js';
import { BLOCKS, CAVE_MUSHROOM_LIGHT, ID } from '../world-catalog.js';
import { CHUNK_SIZE, WORLD_HEIGHT } from '../world-save-settings.js';
import { chunkKey } from '../world-grid.js';
import {
    createRgbLightBuffer, getBlockLightEmission, getHeldLightEmission, packRgbLight,
    readPackedRgbLight, readRgbLightCell, sampleRgbLightingAt, sampleVoxelLight,
    syncChunkRgbLighting, unpackRgbLight,
} from '../src/world/world-lighting.js';
import { extractChunkMeshSnapshot, meshSnapshotTransfers, buildChunkMeshBuffers } from '../src/world/world-mesher.js';
import { createMesherWorkerHandler } from '../src/world/world-mesher-worker.js';
import { particleLightInto } from '../world-particle-lighting.js';
import { updateCreatureVoxelLighting } from '../world-creature-base.js';
import { createHeldPointLight, updateHeldPointLight } from '../world-point-lights.js';
import { worldFixture } from './helpers/world-fixture.mjs';
import { rebuildSkyLightColumn } from '../src/world/world-lighting.js';

const CS = CHUNK_SIZE, PLANE = CS * CS, VOLUME = PLANE * WORLD_HEIGHT;
const at = (x, y, z) => x + z * CS + y * PLANE;
const RED = ID.RED_GLOW_MUSHROOM, BLUE = ID.BLUE_GLOW_MUSHROOM, TORCH = ID.TORCH;

function chunk(cx = 0, cz = 0) {
    return {
        cx, cz, maxY: 12, data: new Uint8Array(VOLUME), skyLight: new Uint8Array(VOLUME),
        blockLight: new Uint8Array(VOLUME), blockLightColor: new Uint8Array(VOLUME * 3),
        blockLightRgb: createRgbLightBuffer(VOLUME), lightChanged: false, revision: 0, meshVersion: 0,
    };
}

function cell(chunk, index, level, rgb = null) {
    chunk.blockLight[index] = level;
    if (rgb) chunk.blockLightColor.set(rgb, index * 3);
}

const levelOf = (packed, channel) => (packed >>> (8 - channel * 4)) & 15;

// ---------------------------------------------------------------------------
// 16 bits e emissores
// ---------------------------------------------------------------------------

test('pack/unpack preserva os três canais, inclusive B e os bits acima de um byte', () => {
    for (const rgb of [[0, 0, 0], [15, 0, 15], [1, 2, 3], [15, 15, 15], [4, 11, 9]]) {
        const packed = packRgbLight(...rgb);
        assert.ok(packed >= 0 && packed <= 0x0fff);
        assert.deepEqual(unpackRgbLight(packed), rgb);
        if (rgb[2] > 0) assert.equal(levelOf(packed, 2), rgb[2], 'o canal azul foi truncado');
    }
    assert.equal(packRgbLight(15, 0, 15), 0x0f0f);
    assert.equal(packRgbLight(0, 15, 0), 0x00f0);
    assert.equal(packRgbLight(0, 0, 15), 0x000f);
    const buffer = createRgbLightBuffer(4);
    assert.ok(buffer instanceof Uint16Array);
    buffer[0] = packRgbLight(15, 14, 13);
    assert.equal(buffer[0], 0x0fed);
    assert.deepEqual(unpackRgbLight(buffer[0], [0, 0, 0]), [15, 14, 13]);
    // Valores fora do domínio são limitados, nunca viram bits de outro canal.
    assert.deepEqual(unpackRgbLight(packRgbLight(-4, 99, NaN)), [0, 15, 0]);
});

test('a tabela única cobre tochas, fornalha, cogumelos e itens segurados', () => {
    const red = getBlockLightEmission(RED), blue = getBlockLightEmission(BLUE), torch = getBlockLightEmission(TORCH);
    assert.equal(red.light, CAVE_MUSHROOM_LIGHT);
    assert.equal(blue.light, CAVE_MUSHROOM_LIGHT);
    assert.deepEqual(red.rgbLevels, [15, 3, 3]);
    assert.deepEqual(blue.rgbLevels, [3, 8, 15]);
    assert.deepEqual(torch.rgbLevels, [15, 15, 15]);
    assert.equal(getBlockLightEmission(ID.FURNACE, { burning: false }), null);
    assert.equal(getBlockLightEmission(ID.FURNACE, { burning: true }).light, 13);
    assert.equal(getBlockLightEmission(ID.STONE), null);
    const handTorch = getHeldLightEmission(TORCH), handBlue = getHeldLightEmission(BLUE);
    assert.ok(handTorch.level > handBlue.level, 'a tocha da mão ficou mais fraca que o cogumelo');
    assert.ok(handBlue.rgbLevels[2] > handBlue.rgbLevels[0]);
    assert.equal(getHeldLightEmission(ID.STONE), null);
});

// ---------------------------------------------------------------------------
// View canônica e amostragem compartilhada
// ---------------------------------------------------------------------------

test('syncChunkRgbLighting deriva o pacote sem apagar a matiz legada nem o nível', () => {
    const c = chunk();
    cell(c, at(8, 11, 8), 6, [51, 127, 254]);
    cell(c, at(9, 11, 8), 14);
    const packed = syncChunkRgbLighting(c);
    assert.ok(packed instanceof Uint16Array);
    assert.equal(packed.length, VOLUME);
    assert.deepEqual(unpackRgbLight(packed[at(8, 11, 8)]), [1, 3, 6]);
    assert.deepEqual(unpackRgbLight(packed[at(9, 11, 8)]), [14, 14, 14]);
    assert.equal(c.blockLight[at(8, 11, 8)], 6);
    assert.deepEqual([...c.blockLightColor.subarray(at(8, 11, 8) * 3, at(8, 11, 8) * 3 + 3)], [51, 127, 254]);
    // A leitura canônica também funciona em fixtures que ainda não têm a view.
    const semPacote = chunk(); cell(semPacote, at(1, 11, 1), 6, [51, 127, 254]);
    assert.equal(readPackedRgbLight(semPacote, at(1, 11, 1)), packRgbLight(1, 3, 6));
});

test('sampleRgbLightingAt combina céu, RGB e matiz sem alocar a cada chamada', () => {
    const c = chunk();
    cell(c, at(0, 0, 0), 6, [51, 127, 254]);
    syncChunkRgbLighting(c);
    const out = { hue: [1, 1, 1], rgb: [0, 0, 0] };
    const read = (x, y, z) => (x === 0 && y === 0 && z === 0 ? readRgbLightCell(c, at(0, 0, 0), {}) : null);
    sampleRgbLightingAt(0.5, 0.5, 0.5, read, out);
    assert.equal(out.packed, packRgbLight(1, 3, 6));
    assert.ok(out.rgb[2] > out.rgb[0], 'a amostra perdeu o azul');
    assert.ok(out.hue[2] > out.hue[0]);
    const hueBefore = out.hue, rgbBefore = out.rgb;
    sampleRgbLightingAt(0.5, 0.5, 0.5, read, out);
    assert.equal(out.hue, hueBefore);
    assert.equal(out.rgb, rgbBefore);
    // A API antiga é uma fachada da mesma função, com o mesmo resultado legado.
    const legacy = sampleVoxelLight(0.5, 0.5, 0.5, read, { sky: 0, block: 0, hue: [1, 1, 1] });
    assert.equal(legacy.block, out.block);
    assert.deepEqual(legacy.hue, out.hue);
});

test('mistura vermelho + azul + âmbar mantém os canais independentes', () => {
    const cells = new Map();
    const put = (x, y, z, packed) => cells.set(`${x},${y},${z}`, { sky: 0, block: Math.max(...unpackRgbLight(packed)), packed });
    put(0, 0, 0, packRgbLight(15, 3, 3));
    put(1, 0, 0, packRgbLight(3, 8, 15));
    put(0, 1, 0, packRgbLight(15, 15, 15));
    const out = sampleRgbLightingAt(0.75, 0.75, 0.75, (x, y, z) => cells.get(`${x},${y},${z}`) ?? null, { rgb: [0, 0, 0] });
    assert.ok(out.rgb[0] > 0 && out.rgb[1] > 0 && out.rgb[2] > 0);
    assert.ok(out.rgb[2] > 0.2, `a mistura apagou o azul: ${out.rgb}`);
    assert.notEqual(out.packed, packRgbLight(15, 15, 15), 'a mistura virou âmbar neutro');
});

// ---------------------------------------------------------------------------
// Worker: pacote completo, inclusive halo
// ---------------------------------------------------------------------------

test('snapshot e worker transferem Uint16 completo, inclusive o halo da borda', () => {
    const left = chunk(0, 0), right = chunk(1, 0);
    for (const c of [left, right]) {
        for (let y = 0; y <= 5; y++) for (let z = 0; z < CS; z++) for (let x = 0; x < CS; x++) c.data[at(x, y, z)] = ID.STONE;
    }
    const edge = at(CS - 1, 3, 5);
    left.data[edge] = 0;
    left.blockLight[edge] = 9;
    left.blockLightColor.set([51, 127, 254], edge * 3);
    right.data[at(0, 3, 5)] = 0;
    syncChunkRgbLighting(left);
    const snapshot = extractChunkMeshSnapshot(right, (cx, cz) => (cx === 0 ? left : cx === 1 ? right : null), { scratch: null });
    assert.ok(snapshot.lightRgb instanceof Uint16Array);
    const side = CS + 2, haloIndex = 0 + (5 + 1) * side + 3 * side * side;
    assert.equal(snapshot.lightRgb[haloIndex], readPackedRgbLight(left, edge));
    assert.ok(meshSnapshotTransfers(snapshot).includes(snapshot.lightRgb.buffer), 'o buffer RGB não foi transferido');
    assert.equal(snapshot.hue[haloIndex * 3 + 2], 254, 'a view de matiz do mesher mudou');

    let delivered;
    createMesherWorkerHandler(message => { delivered = message; })({
        data: { kind: 'build', jobId: 9, meshVersion: snapshot.meshVersion, snapshot: structuredClone(snapshot) },
    });
    assert.ok(delivered?.result, 'o worker não devolveu a malha');
    assert.ok(delivered.snapshotBuffers.lightRgb instanceof Uint16Array);
    assert.deepEqual([...delivered.snapshotBuffers.lightRgb], [...snapshot.lightRgb]);
    const direct = buildChunkMeshBuffers(snapshot, {}, false);
    assert.deepEqual([...delivered.result.lightHue], [...direct.lightHue], 'worker e main divergiram na matiz');
});

// ---------------------------------------------------------------------------
// Remoção limpa no World real
// ---------------------------------------------------------------------------

function mundo() {
    const world = worldFixture({
        BLOCKS, ID, hash2: () => 0, isBedBlock: () => false, online: null, onlineGuest: false,
        rebuildSkyLightColumn, WaterSystem: { isBlock: () => false, waterIds: null },
        isHorizontalFacing: () => false, isGravityBlock: () => false, chests: new Map(), furnaces: new Map(), ACTIVE_FURNACE_LIGHT: 13,
    });
    world.blockFacings = { get: () => null, set() {}, delete() {} };
    world.rain = null; world.gravity = null; world.meshQueue = null; world.unsupportedBeds = [];
    world.editCache = new Map(); world.onSaveDirty = null;
    world.refreshDecorationLight = () => {}; world.markChunkDirty = () => {}; world.remeshIfReady = () => {};
    for (let cx = -1; cx <= 1; cx++) for (let cz = -1; cz <= 1; cz++) {
        const c = chunk(cx, cz);
        for (let z = 0; z < CS; z++) for (let x = 0; x < CS; x++) {
            for (let y = 0; y <= 10; y++) c.data[at(x, y, z)] = ID.STONE;
            c.data[at(x, 13, z)] = ID.STONE;
        }
        world.chunks.set(chunkKey(cx, cz), c);
    }
    return world;
}

function drain(world) {
    for (const [key, value] of world.localLightDirty) { world.localLightDirty.delete(key); world.rebuildLocalLight(value); }
    for (const c of world.lightDirty) { world.lightDirty.delete(c); world.rebuildSkyLight(c); }
}

test('quebrar uma fonte limpa o pacote RGB e a matiz em todos os chunks afetados', () => {
    for (const type of [RED, BLUE]) {
        const world = mundo();
        world.setBlock(15, 11, 8, type); drain(world);
        const antes = readPackedRgbLight(world.getChunk(1, 0), at(0, 11, 8));
        assert.ok(antes > 0, `${type}: a fonte não chegou ao chunk vizinho`);
        assert.ok(unpackRgbLight(antes)[2] > 0 || type === RED);
        world.setBlock(15, 11, 8, 0); drain(world);
        for (const c of world.chunks.values()) {
            assert.ok(c.blockLightRgb.every(v => v === 0), `resíduo RGB de ${type} em ${c.cx},${c.cz}`);
            assert.ok(c.blockLightColor.every(v => v === 0), `resíduo de matiz de ${type} em ${c.cx},${c.cz}`);
        }
    }
});

// ---------------------------------------------------------------------------
// Consumidores dinâmicos e orquestração
// ---------------------------------------------------------------------------

test('partículas e criaturas recebem a mesma amostra RGB do mundo', () => {
    const c = chunk();
    cell(c, at(0, 0, 0), 6, [51, 127, 254]);
    syncChunkRgbLighting(c);
    const light = sampleRgbLightingAt(0.5, 0.5, 0.5,
        (x, y, z) => (x === 0 && y === 0 && z === 0 ? readRgbLightCell(c, at(0, 0, 0), {}) : null), {});
    const particula = particleLightInto({ sky: light.sky, block: light.block, hue: light.hue, hueStrength: light.hueStrength }, {});
    assert.ok(particula, 'a composição de partícula não respondeu');
    const root = new THREE.Group();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), new THREE.MeshLambertMaterial());
    root.add(mesh);
    updateCreatureVoxelLighting(THREE, root, light);
    assert.ok(mesh.material, 'a criatura perdeu o material ao receber luz');
    assert.ok(Number.isFinite(light.packed));
    assert.ok(light.hue[2] > light.hue[0]);
});

test('o jogo usa a API canônica e mantém no máximo uma PointLight', () => {
    const source = readFileSync(new URL('../src/core/game.js', import.meta.url), 'utf8');
    assert.match(source, /readRgbLightCell\(chunk,i,voxelLightCell\)/);
    assert.match(source, /syncChunkRgbLighting\(part\)/);
    assert.match(source, /getBlockLightEmission\(type/);
    assert.ok(!source.includes('blockLightColorFlat'), 'a view morta voltou ao game.js');
    const scene = new THREE.Scene(), light = createHeldPointLight(THREE, scene), camera = new THREE.PerspectiveCamera();
    for (const id of [TORCH, RED, BLUE, 0, ID.STONE, TORCH]) {
        updateHeldPointLight(light, camera, id, false, 1);
        assert.equal(scene.children.filter(o => o.isPointLight).length, 1);
    }
});
