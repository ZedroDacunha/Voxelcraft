import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { BLOCKS, ID } from '../world-catalog.js';
import { CHUNK_SIZE, WORLD_HEIGHT } from '../world-save-settings.js';
import { BIOME, TREE_CHANCE_FOREST, TREE_CHANCE_PLAINS, WATER_LEVEL } from '../src/world/world-constants.js';
import { TerrainGenerator, findSpawn } from '../world-terrain.js';
import { CAVE_ENTRANCE_ROOF_DEPTH, CAVE_ROOF_DEPTH, CaveGenerator, carveCavesForChunk, isCaveEntrance, isCavePruneRock, pruneUnsupportedCaveOres, pruneFloatingCaveRocks } from '../world-caves.js';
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

test('arenito é rocha estrutural para escavação e poda de cavernas', () => {
    assert.equal(isCavePruneRock(ID.SANDSTONE, ID), true);
    assert.equal(isCavePruneRock(ID.STONE, ID), true);
    assert.equal(isCavePruneRock(ID.SAND, ID), false, 'areia continua fora da poda de rocha');
});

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
    // Dez blocos conectados ficam abaixo do limiar de 12 e são removidos.
    for (let x = 3; x < 13; x++) chunk.data[at(x, 14, 8)] = ID.STONE;
    // Doze blocos compactos (2×2×3) atingem o limiar e são preservados.
    // Bloco compacto, não viga de 1 bloco: a Etapa B corrói pontas com 5 AIR,
    // mas células de bloco compacto têm < 5 AIR e permanecem.
    for (let y = 16; y < 18; y++) {
        for (let z = 8; z < 11; z++) {
            for (let x = 3; x < 5; x++) chunk.data[at(x, y, z)] = ID.STONE;
        }
    }
    // Bloco na divisa ligado ao maciço (vizinhos fora da câmara) permanece:
    // a âncora é a conexão real com massa/halo sólido, não a divisa em si.
    chunk.data[at(0, 10, 10)] = ID.STONE;
    // Componente compacto ligado ao maciço pela borda: a ancoragem parcial
    // precisa propagar-se para o restante do componente.
    for (let y = 18; y < 20; y++) {
        for (let z = 11; z < 13; z++) {
            for (let x = 1; x < 4; x++) chunk.data[at(x, y, z)] = ID.STONE;
        }
    }

    pruneFloatingCaveRocks(chunk, terrain);
    assert.equal(chunk.data[at(5, 10, 5)], 0, 'ilha de um bloco removida');
    for (let x = 7; x <= 11; x++) assert.equal(chunk.data[at(x, 10, 5)], 0, 'cacho pequeno removido');
    for (let x = 3; x < 13; x++) assert.equal(chunk.data[at(x, 14, 8)], 0, 'componente < 12 removido');
    for (let y = 16; y < 18; y++) {
        for (let z = 8; z < 11; z++) {
            for (let x = 3; x < 5; x++) assert.equal(chunk.data[at(x, y, z)], ID.STONE, 'componente >= 12 preservado');
        }
    }
    assert.equal(chunk.data[at(0, 10, 10)], ID.STONE, 'bloco na divisa ligado ao maciço preservado');
    for (let y = 18; y < 20; y++) {
        for (let z = 11; z < 13; z++) {
            for (let x = 1; x < 4; x++) assert.equal(chunk.data[at(x, y, z)], ID.STONE, 'ancoragem parcial preserva a componente inteira');
        }
    }
});

test('poda em cascata remove pontas e não deixa ilha órfã de 1–2 blocos', () => {
    const terrain = {
        config: CONFIG,
        caves: new CaveGenerator(7781, CONFIG),
    };
    const chunk = makeChunk(0, 0, 48);
    const at = (x, y, z) => x + z * CHUNK_SIZE + y * CHUNK_SIZE * CHUNK_SIZE;
    // Câmara de ar ao redor da ponta pendurada no teto.
    for (let y = 8; y < 16; y++) {
        for (let z = 4; z < 12; z++) {
            for (let x = 4; x < 12; x++) chunk.data[at(x, y, z)] = 0;
        }
    }
    // Ponta vertical de 2 blocos pendurada: o bloco inferior tem 5 AIR e sai
    // na Etapa B; o superior fica órfão e sai no pass seguinte (Etapa A/B).
    chunk.data[at(8, 15, 8)] = ID.STONE;
    chunk.data[at(8, 14, 8)] = ID.STONE;
    // Piso onde o jogador pisa: sólido abaixo, ar acima — preservado.
    chunk.data[at(6, 8, 6)] = ID.STONE;
    chunk.data[at(6, 7, 6)] = ID.STONE;
    // Teto protegido sob cascalho isolado no ar: a poda roda depois da proteção
    // e não pode derrubar a tampinha que sustenta o bolsão granular.
    chunk.data[at(10, 9, 10)] = ID.STONE;
    chunk.data[at(10, 10, 10)] = ID.GRAVEL;

    pruneFloatingCaveRocks(chunk, terrain);
    assert.equal(chunk.data[at(8, 14, 8)], 0, 'ponta inferior removida');
    assert.equal(chunk.data[at(8, 15, 8)], 0, 'ponta órfã removida em cascata');
    assert.equal(chunk.data[at(6, 8, 6)], ID.STONE, 'piso preservado');
    assert.equal(chunk.data[at(6, 7, 6)], ID.STONE, 'suporte do piso preservado');
    assert.equal(chunk.data[at(10, 9, 10)], ID.STONE, 'tampo sob cascalho preservado');
    assert.equal(chunk.data[at(10, 10, 10)], ID.GRAVEL, 'bolsão de cascalho intacto');
    for (let y = 0; y <= 2; y++) {
        for (let z = 0; z < CHUNK_SIZE; z++) {
            for (let x = 0; x < CHUNK_SIZE; x++) assert.equal(chunk.data[at(x, y, z)], ID.STONE);
        }
    }
});

test('grade 3×3 contínua não deixa ilhas de 1–11 blocos nas divisas (halo real)', () => {
    const isPruneRock = type => type === ID.STONE || type === ID.SANDSTONE || type === ID.COAL_ORE || type === ID.COPPER_ORE
        || type === ID.IRON_ORE || type === ID.GOLD_ORE || type === ID.DIAMOND_ORE;
    const isWater = type => type === ID.WATER
        || (ID.WATER_FLOW_1 !== undefined && ID.WATER_FALL !== undefined
            && type >= ID.WATER_FLOW_1 && type <= ID.WATER_FALL);
    const WORLD_W = CHUNK_SIZE * 3;
    const WORLD_D = CHUNK_SIZE * 3;
    const plane = WORLD_W * WORLD_D;
    const worldIndex = (x, y, z) => x + z * WORLD_W + y * plane;

    for (const seed of [18473, 991]) {
        const generator = new TerrainGenerator(seed, CONFIG);
        const world = new Uint8Array(WORLD_W * WORLD_D * WORLD_HEIGHT);
        for (let cz = -1; cz <= 1; cz++) {
            for (let cx = -1; cx <= 1; cx++) {
                const chunk = { cx, cz, maxY: 0, data: new Uint8Array(CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT) };
                generator.fill(chunk);
                for (let y = 0; y < WORLD_HEIGHT; y++) {
                    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
                        for (let lx = 0; lx < CHUNK_SIZE; lx++) {
                            const wx = (cx + 1) * CHUNK_SIZE + lx;
                            const wz = (cz + 1) * CHUNK_SIZE + lz;
                            world[worldIndex(wx, y, wz)] = chunk.data[lx + lz * CHUNK_SIZE + y * CHUNK_SIZE * CHUNK_SIZE];
                        }
                    }
                }
            }
        }

        const visited = new Uint8Array(world.length);
        const queue = new Int32Array(world.length);
        const small = [];
        for (let y = 3; y < 42; y++) {
            for (let z = 0; z < WORLD_D; z++) {
                for (let x = 0; x < WORLD_W; x++) {
                    const start = worldIndex(x, y, z);
                    if (visited[start] || !isPruneRock(world[start])) continue;
                    let head = 0;
                    let tail = 0;
                    let touchesStructural = false;
                    let touchesEdge = false;
                    let touchesDivisa = false;
                    queue[tail++] = start;
                    visited[start] = 1;
                    while (head < tail) {
                        const cur = queue[head++];
                        const cy = Math.floor(cur / plane);
                        const rem = cur - cy * plane;
                        const cz = Math.floor(rem / WORLD_W);
                        const cx = rem - cz * WORLD_W;
                        if (cx === 0 || cx === WORLD_W - 1 || cz === 0 || cz === WORLD_D - 1) touchesEdge = true;
                        // Divisas internas: colunas locais 0/15 de cada chunk.
                        if (cx % CHUNK_SIZE === 0 || cx % CHUNK_SIZE === CHUNK_SIZE - 1
                            || cz % CHUNK_SIZE === 0 || cz % CHUNK_SIZE === CHUNK_SIZE - 1) touchesDivisa = true;
                        const dirs = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
                        for (const [dx, dy, dz] of dirs) {
                            const nx = cx + dx;
                            const ny = cy + dy;
                            const nz = cz + dz;
                            if (nx < 0 || nx >= WORLD_W || nz < 0 || nz >= WORLD_D || ny < 0 || ny >= WORLD_HEIGHT) continue;
                            const nIndex = worldIndex(nx, ny, nz);
                            const nType = world[nIndex];
                            if (nType === 0 || isWater(nType)) continue;
                            if (isPruneRock(nType)) {
                                if (!visited[nIndex]) {
                                    visited[nIndex] = 1;
                                    queue[tail++] = nIndex;
                                }
                            } else {
                                touchesStructural = true;
                            }
                        }
                    }
                    if (tail >= 1 && tail <= 11 && !touchesStructural && !touchesEdge) {
                        small.push({ size: tail, touchesDivisa, at: [x, y, z] });
                    }
                }
            }
        }
        assert.equal(small.length, 0,
            `seed=${seed}: ilhas de 1–11 blocos desconectadas no ar: ${JSON.stringify(small.slice(0, 5))}`);
    }

    // Ilhas sintéticas de 1–2 blocos encostadas na divisa com halo de ar
    // (caverna continua no vizinho) precisam ser removidas — a divisa 0/15
    // não ancora mais por si só.
    const caves = new CaveGenerator(7781, CONFIG);
    const realShouldCarve = caves.shouldCarve.bind(caves);
    caves.shouldCarve = (wx, y, wz, entrance = false, surfaceDepth = 0) => {
        const inHalo = wx < 0 || wx >= CHUNK_SIZE || wz < 0 || wz >= CHUNK_SIZE;
        if (inHalo && y >= 4 && y <= 20) return true;
        return realShouldCarve(wx, y, wz, entrance, surfaceDepth);
    };
    const terrain = { config: CONFIG, caves, heightAt: () => 48, riverStrengthAt: () => 0 };
    const chunk = makeChunk(0, 0, 48);
    const at = (x, y, z) => x + z * CHUNK_SIZE + y * CHUNK_SIZE * CHUNK_SIZE;
    for (let y = 4; y < 20; y++) {
        for (let z = 2; z < 14; z++) {
            for (let x = 2; x < 14; x++) chunk.data[at(x, y, z)] = 0;
        }
    }
    // Ilha de 1 bloco na divisa oeste, com ar no chunk e ar no halo.
    chunk.data[at(0, 10, 8)] = ID.STONE;
    chunk.data[at(1, 10, 8)] = 0;
    chunk.data[at(0, 9, 8)] = 0;
    chunk.data[at(0, 11, 8)] = 0;
    chunk.data[at(0, 10, 7)] = 0;
    chunk.data[at(0, 10, 9)] = 0;
    // Aglomerado de 2 blocos na divisa leste.
    chunk.data[at(15, 10, 8)] = ID.STONE;
    chunk.data[at(15, 11, 8)] = ID.STONE;
    chunk.data[at(14, 10, 8)] = 0;
    chunk.data[at(14, 11, 8)] = 0;
    chunk.data[at(15, 9, 8)] = 0;
    chunk.data[at(15, 12, 8)] = 0;
    chunk.data[at(15, 10, 7)] = 0;
    chunk.data[at(15, 10, 9)] = 0;
    chunk.data[at(15, 11, 7)] = 0;
    chunk.data[at(15, 11, 9)] = 0;
    pruneFloatingCaveRocks(chunk, terrain);
    assert.equal(chunk.data[at(0, 10, 8)], 0, 'ilha de 1 bloco na divisa removida');
    assert.equal(chunk.data[at(15, 10, 8)], 0, 'aglomerado de 2 blocos na divisa removido');
    assert.equal(chunk.data[at(15, 11, 8)], 0, 'aglomerado de 2 blocos na divisa removido');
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


test('caverna não escava os cinco voxels de teto, exceto na boca', () => {
    assert.equal(CAVE_ROOF_DEPTH, 5, 'a profundidade do teto é o contrato da Parte 1.1');
    assert.ok(CAVE_ENTRANCE_ROOF_DEPTH < CAVE_ROOF_DEPTH, 'a entrada abre mais que o teto comum');

    let colunasFechadas = 0;
    let bocas = 0;
    for (const seed of [18473, 991, 4242]) {
        for (const [cx, cz] of [[0, 0], [-2, 3], [4, -1], [-5, -4], [-4, -2]]) {
            const terrain = new TerrainGenerator(seed, CONFIG);
            const chunk = { cx, cz, maxY: WORLD_HEIGHT - 1, data: new Uint8Array(CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT) };
            terrain.fill(chunk);
            // O que o terreno já entregava como ar não é responsabilidade da
            // caverna: só a remoção de sólido conta como violação de teto.
            const antesDoCarve = Uint8Array.from(chunk.data);
            carveCavesForChunk(chunk, terrain);
            for (let z = 0; z < CHUNK_SIZE; z++) {
                for (let x = 0; x < CHUNK_SIZE; x++) {
                    const wx = cx * CHUNK_SIZE + x;
                    const wz = cz * CHUNK_SIZE + z;
                    const surface = terrain.heightAt(wx, wz);
                    const surfaceDrop = Math.max(
                        surface - terrain.heightAt(wx - 1, wz),
                        surface - terrain.heightAt(wx + 1, wz),
                        surface - terrain.heightAt(wx, wz - 1),
                        surface - terrain.heightAt(wx, wz + 1),
                    );
                    // O pipeline real passa `waterTops` por coluna, com rio fundo
                    // acima do nível do mar. Reproduzir o mesmo valor é o que faz
                    // a exceção da boca coincidir com a decisão do carve.
                    const riverStrength = terrain.riverStrengthAt(wx, wz);
                    const baseHeight = Math.floor(terrain.baseHeightAt(wx, wz));
                    const waterTop = riverStrength > 0.72
                        ? Math.max(WATER_LEVEL, baseHeight - 2) : WATER_LEVEL;
                    const boca = isCaveEntrance({
                        wx, wz, surface, waterTop,
                        river: riverStrength, surfaceDrop,
                        seed, WATER_LEVEL,
                    });
                    if (boca) { bocas++; continue; }
                    colunasFechadas++;
                    // O topo escavável é `surface - CAVE_ROOF_DEPTH`; logo os
                    // voxels protegidos são as profundidades 1..CAVE_ROOF_DEPTH-1,
                    // que somam exatamente CAVE_ROOF_DEPTH camadas de teto.
                    for (let depth = 1; depth < CAVE_ROOF_DEPTH; depth++) {
                        const y = surface - depth;
                        if (y < 0 || y >= WORLD_HEIGHT) continue;
                        const i = x + z * CHUNK_SIZE + y * CHUNK_SIZE * CHUNK_SIZE;
                        if (antesDoCarve[i] === 0) continue;
                        assert.notEqual(chunk.data[i], 0,
                            `seed ${seed} chunk ${cx},${cz}: caverna abriu o teto a ${depth} voxels da superfície`);
                    }
                }
            }
        }
    }
    assert.ok(colunasFechadas > 0, 'o teste precisa exercitar colunas fechadas');
    assert.ok(bocas > 0, 'alguma coluna do recorte é boca de caverna (senão a exceção não é testada)');
});
