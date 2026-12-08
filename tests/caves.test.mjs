import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { BLOCKS, ID } from '../world-catalog.js';
import { CHUNK_SIZE, WORLD_HEIGHT } from '../world-save-settings.js';
import { BIOME, TREE_CHANCE_FOREST, TREE_CHANCE_PLAINS, WATER_LEVEL } from '../src/world/world-constants.js';
import { TerrainGenerator, findSpawn } from '../world-terrain.js';
import { CaveGenerator, carveCavesForChunk, pruneUnsupportedCaveOres, pruneFloatingCaveRocks } from '../world-caves.js';
import { caveAmbienceLevel } from '../world-ambient-sounds.js';
import { createTerrainWorkerSource } from '../world-terrain-worker.js';

const CONFIG = Object.freeze({
    CHUNK_SIZE, WORLD_HEIGHT, WATER_LEVEL, ID, BIOME,
    TREE_CHANCE_FOREST, TREE_CHANCE_PLAINS,
});

function makeChunk(cx, cz, top = 48) {
    const chunk = { cx, cz, maxY: top, data: new Uint8Array(CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT) };
    for (let y = 0; y <= top; y++) {
        for (let z = 0; z < CHUNK_SIZE; z++) {
            for (let x = 0; x < CHUNK_SIZE; x++) {
                chunk.data[x + z * CHUNK_SIZE + y * CHUNK_SIZE * CHUNK_SIZE] = ID.STONE;
            }
        }
    }
    return chunk;
}

function runWorker(seed, cx, cz) {
    const source = createTerrainWorkerSource({ CHUNK_SIZE, WORLD_HEIGHT, TERRAIN_CONFIG: CONFIG });
    let result = null;
    const self = { onmessage: null, postMessage: message => { result = message; } };
    const factory = new Function('self', source + '\nreturn self;');
    factory(self).onmessage({ data: { jobId: 1, seed, cx, cz } });
    return result;
}

test('mesma seed reproduz os blocos de caverna byte a byte na main thread e no worker', () => {
    for (const [seed, cx, cz] of [[18473, 0, 0], [18473, -2, 3], [991, 4, -1]]) {
        const expected = { cx, cz, maxY: 0, data: new Uint8Array(CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT) };
        new TerrainGenerator(seed, CONFIG).fill(expected);
        const again = { cx, cz, maxY: 0, data: new Uint8Array(CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT) };
        new TerrainGenerator(seed, CONFIG).fill(again);
        assert.equal(again.maxY, expected.maxY);
        assert.deepEqual(again.data, expected.data, 'mesma seed e coordenadas são reproduzíveis');

        const worker = runWorker(seed, cx, cz);
        assert.equal(worker.maxY, expected.maxY);
        assert.deepEqual(new Uint8Array(worker.data), expected.data, 'worker usa o mesmo escavador 3D');
    }
});

test('o campo 3D atravessa a divisa sem parede artificial entre chunks', () => {
    const caves = new CaveGenerator(24681357, CONFIG);
    let crossing = null;
    for (let y = 6; y <= 40 && !crossing; y++) {
        for (let z = 0; z < CHUNK_SIZE; z++) {
            if (caves.isTunnel(CHUNK_SIZE - 1, y, z) && caves.isTunnel(CHUNK_SIZE, y, z)) {
                crossing = { y, z };
                break;
            }
        }
    }
    assert.ok(crossing, 'seed fixa tem uma galeria atravessando x=16');

    const terrain = {
        config: CONFIG, caves,
        heightAt: () => 48,
        riverStrengthAt: () => 0,
    };
    const left = makeChunk(0, 0);
    const right = makeChunk(1, 0);
    carveCavesForChunk(left, terrain);
    carveCavesForChunk(right, terrain);
    const plane = CHUNK_SIZE * CHUNK_SIZE;
    assert.equal(left.data[CHUNK_SIZE - 1 + crossing.z * CHUNK_SIZE + crossing.y * plane], 0);
    assert.equal(right.data[crossing.z * CHUNK_SIZE + crossing.y * plane], 0);
});

test('fundo y<=2 e teto sob areia/cascalho permanecem estruturalmente sólidos', () => {
    const caves = new CaveGenerator(4567, CONFIG);
    let candidate = null;
    for (let y = 6; y <= 26 && !candidate; y++) {
        for (let z = 0; z < CHUNK_SIZE && !candidate; z++) {
            for (let x = 0; x < CHUNK_SIZE; x++) {
                if (caves.shouldCarve(x, y, z)) { candidate = { x, y, z }; break; }
            }
        }
    }
    assert.ok(candidate, 'a seed de teste produz pelo menos uma galeria/câmara');

    const at = (x, y, z) => x + z * CHUNK_SIZE + y * CHUNK_SIZE * CHUNK_SIZE;
    const terrain = {
        config: CONFIG, caves, heightAt: () => 48, riverStrengthAt: () => 0,
    };
    for (const gravity of [ID.SAND, ID.GRAVEL]) {
        const chunk = makeChunk(0, 0);
        chunk.data[at(candidate.x, candidate.y + 1, candidate.z)] = gravity;
        carveCavesForChunk(chunk, terrain);
        assert.equal(chunk.data[at(candidate.x, candidate.y, candidate.z)], ID.STONE);
        for (let y = 0; y <= 2; y++) {
            for (let z = 0; z < CHUNK_SIZE; z++) {
                for (let x = 0; x < CHUNK_SIZE; x++) assert.equal(chunk.data[at(x, y, z)], ID.STONE);
            }
        }
    }
});

test('minério exposto continua apoiado e minério quase flutuante vira pedra', () => {
    const chunk = { cx: 0, cz: 0, data: new Uint8Array(CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT) };
    const at = (x, y, z) => x + z * CHUNK_SIZE + y * CHUNK_SIZE * CHUNK_SIZE;
    chunk.data[at(8, 12, 8)] = ID.DIAMOND_ORE;
    chunk.data[at(9, 12, 8)] = ID.STONE;
    pruneUnsupportedCaveOres(chunk, CONFIG);
    assert.equal(chunk.data[at(8, 12, 8)], ID.STONE, 'um apoio não sustenta um bloco exposto');

    chunk.data[at(8, 12, 8)] = ID.IRON_ORE;
    chunk.data[at(9, 12, 8)] = ID.STONE;
    chunk.data[at(8, 13, 8)] = ID.STONE;
    pruneUnsupportedCaveOres(chunk, CONFIG);
    assert.equal(chunk.data[at(8, 12, 8)], ID.IRON_ORE, 'minério com duas faces de apoio permanece');
});

test('spawn permanece na superfície e não nasce dentro de uma entrada escavada', () => {
    const generator = new TerrainGenerator(97231, CONFIG);
    const spawn = findSpawn(generator, CONFIG);
    const x = Math.floor(spawn.x);
    const z = Math.floor(spawn.z);
    const surface = generator.heightAt(x, z);
    assert.equal(spawn.y, surface + 1);
    const cx = Math.floor(x / CHUNK_SIZE);
    const cz = Math.floor(z / CHUNK_SIZE);
    const lx = x - cx * CHUNK_SIZE;
    const lz = z - cz * CHUNK_SIZE;
    const chunk = { cx, cz, maxY: 0, data: new Uint8Array(CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT) };
    generator.fill(chunk);
    const at = y => chunk.data[lx + lz * CHUNK_SIZE + y * CHUNK_SIZE * CHUNK_SIZE];
    assert.ok(BLOCKS[at(surface)]?.solid !== false, 'o piso do spawn é sólido');
    assert.ok(at(surface + 1) === 0 || at(surface + 1) === ID.TALL_GRASS, 'espaço dos pés livre');
    assert.equal(at(surface + 2), 0, 'espaço da cabeça livre');
});

test('ambiência subterrânea cresce com profundidade e some sob céu, água ou superfície', () => {
    assert.equal(caveAmbienceLevel({ skyLight: 15, playerY: 5, surfaceY: 40 }), 0);
    assert.equal(caveAmbienceLevel({ skyLight: 0, playerY: 5, surfaceY: 40, submerged: true }), 0);
    assert.equal(caveAmbienceLevel({ skyLight: 0, playerY: 38, surfaceY: 40 }), 0);
    const mid = caveAmbienceLevel({ skyLight: 0, playerY: 25, surfaceY: 40 });
    const deep = caveAmbienceLevel({ skyLight: 0, playerY: 5, surfaceY: 40 });
    assert.ok(mid > 0 && mid < 1);
    assert.equal(deep, 1);
});

test('world-caves é puro e não depende de aleatoriedade global, DOM ou Three.js', () => {
    const source = readFileSync(new URL('../world-caves.js', import.meta.url), 'utf8');
    assert.doesNotMatch(source, /Math\.random\s*\(/);
    assert.doesNotMatch(source, /from ['"]three(?:\/|['"])/);
    assert.doesNotMatch(source, /document|window|HTMLElement/);
});


test('poda ilhas subterrâneas pequenas e preserva componentes ancorados', () => {
    const terrain = {
        config: CONFIG,
        caves: new CaveGenerator(7781, CONFIG),
    };
    const chunk = makeChunk(0, 0, 48);
    const at = (x, y, z) => x + z * CHUNK_SIZE + y * CHUNK_SIZE * CHUNK_SIZE;
    // Câmara de teste: vazio ao redor dos fragmentos.
    for (let y = 4; y < 20; y++) {
        for (let z = 2; z < 14; z++) {
            for (let x = 2; x < 14; x++) chunk.data[at(x, y, z)] = 0;
        }
    }
    chunk.data[at(5, 10, 5)] = ID.STONE;
    chunk.data[at(7, 10, 5)] = ID.STONE;
    chunk.data[at(8, 10, 5)] = ID.STONE;
    chunk.data[at(9, 10, 5)] = ID.STONE;
    chunk.data[at(10, 10, 5)] = ID.STONE;
    chunk.data[at(11, 10, 5)] = ID.STONE;
    // Dez blocos conectados atingem o limite e são preservados.
    for (let x = 3; x < 13; x++) chunk.data[at(x, 14, 8)] = ID.STONE;
    // Fragmento que alcança a borda do chunk representa continuidade no halo.
    chunk.data[at(0, 10, 10)] = ID.STONE;
    // Componente maior que o limite, ligado ao maciço pela borda: a ancoragem
    // parcial precisa propagar-se para o restante do componente.
    for (let x = 1; x < 13; x++) chunk.data[at(x, 18, 11)] = ID.STONE;

    pruneFloatingCaveRocks(chunk, terrain);
    assert.equal(chunk.data[at(5, 10, 5)], 0, 'ilha de um bloco removida');
    for (let x = 7; x <= 11; x++) assert.equal(chunk.data[at(x, 10, 5)], 0, 'cacho pequeno removido');
    for (let x = 3; x < 13; x++) assert.equal(chunk.data[at(x, 14, 8)], ID.STONE, 'componente >= 10 preservado');
    assert.equal(chunk.data[at(0, 10, 10)], ID.STONE, 'fragmento na borda preservado pelo halo');
    for (let x = 1; x < 13; x++) assert.equal(chunk.data[at(x, 18, 11)], ID.STONE, 'ancoragem parcial preserva a componente inteira');
});

test('múltiplas seeds e chunks não geram pedras unitárias isoladas no interior das cavernas', () => {
    const at = (data, x, y, z) => x + z * CHUNK_SIZE + y * CHUNK_SIZE * CHUNK_SIZE;
    for (const seed of [18473, 991, 7781]) {
        const generator = new TerrainGenerator(seed, CONFIG);
        for (const [cx, cz] of [[0, 0], [1, 0], [0, 1], [-1, -1]]) {
            const chunk = { cx, cz, maxY: 0, data: new Uint8Array(CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT) };
            generator.fill(chunk);
            for (let y = 3; y < 42; y++) {
                for (let z = 1; z < CHUNK_SIZE - 1; z++) {
                    for (let x = 1; x < CHUNK_SIZE - 1; x++) {
                        const i = at(chunk.data, x, y, z);
                        if (chunk.data[i] !== ID.STONE && chunk.data[i] !== ID.COAL_ORE
                            && chunk.data[i] !== ID.COPPER_ORE && chunk.data[i] !== ID.IRON_ORE
                            && chunk.data[i] !== ID.GOLD_ORE && chunk.data[i] !== ID.DIAMOND_ORE) continue;
                        assert.ok(
                            chunk.data[i - 1] !== 0 || chunk.data[i + 1] !== 0
                            || chunk.data[i - CHUNK_SIZE] !== 0 || chunk.data[i + CHUNK_SIZE] !== 0
                            || chunk.data[i - CHUNK_SIZE * CHUNK_SIZE] !== 0
                            || chunk.data[i + CHUNK_SIZE * CHUNK_SIZE] !== 0,
                            `bloco isolado na seed=${seed}, chunk=${cx},${cz}, pos=${x},${y},${z}`,
                        );
                    }
                }
            }
        }
    }
});
