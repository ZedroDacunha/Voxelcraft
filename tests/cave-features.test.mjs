import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { BLOCKS, CAVE_MUSHROOM_LIGHT, ID, ITEMS, TILE, TILE_PX } from '../world-catalog.js';
import { CHUNK_SIZE, WORLD_HEIGHT } from '../world-save-settings.js';
import { BIOME, TREE_CHANCE_FOREST, TREE_CHANCE_PLAINS, WATER_LEVEL } from '../src/world/world-constants.js';
import { TerrainGenerator } from '../world-terrain.js';
import { createTerrainWorkerSource } from '../world-terrain-worker.js';
import {
    CAVE_FEATURE_RULES, GLOW_MUSHROOM_VARIANTS,
    canPlantGlowMushroom, columnHasNoSkylight,
    generateCaveFeatures, glowMushroomBoxes, glowMushroomVariantAt, isCaveFeatureBlock, isGlowMushroom,
    isMushroomAnchorAt, placeMushroomCluster, placeSpeleothems, supportsGlowMushroom,
} from '../src/world/world-cave-features.js';
// A morfologia das formações mudou de módulo: os testes de porte, par de gotejo,
// vão livre e luz ficam em `tests/cave-speleothems.test.mjs`. Aqui continuam as
// regras de câmara e tudo que é do cogumelo.
import { SPELEOTHEM_RULES, speleothemRollFromRun, speleothemRunBounds } from '../src/world/world-cave-speleothems.js';
import { withStubCanvas } from './helpers/texture-canvas.mjs';

const CONFIG = Object.freeze({
    CHUNK_SIZE, WORLD_HEIGHT, WATER_LEVEL, ID, BIOME,
    TREE_CHANCE_FOREST, TREE_CHANCE_PLAINS,
});
const PLANE = CHUNK_SIZE * CHUNK_SIZE;
const at = (x, y, z) => x + z * CHUNK_SIZE + y * PLANE;
// Célula-base de cada família (a que encosta na rocha-mãe e vira instância).
const SPIRES = [ID.STALACTITE, ID.STALAGMITE];
// Todas as células de espeleotema, incluindo a continuação do par.
const SPIRE_CELLS = [ID.STALACTITE, ID.STALACTITE_TIP, ID.STALAGMITE, ID.STALAGMITE_TOP];
const FAMILIA = {
    [ID.STALACTITE]: 'stalactite', [ID.STALACTITE_TIP]: 'stalactite',
    [ID.STALAGMITE]: 'stalagmite', [ID.STALAGMITE_TOP]: 'stalagmite',
};

function runWorker(seed, cx, cz) {
    const source = createTerrainWorkerSource({ CHUNK_SIZE, WORLD_HEIGHT, TERRAIN_CONFIG: CONFIG });
    let result = null;
    const self = { onmessage: null, postMessage: message => { result = message; } };
    new Function('self', `${source}\nreturn self;`)(self).onmessage({ data: { jobId: 1, seed, cx, cz } });
    return result;
}

/** Gera um chunk e devolve também a altura do terreno de cada coluna. */
function generate(seed, cx, cz) {
    const generator = new TerrainGenerator(seed, CONFIG);
    const chunk = { cx, cz, maxY: 0, data: new Uint8Array(PLANE * WORLD_HEIGHT) };
    generator.fill(chunk);
    const heights = new Int16Array(PLANE);
    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        for (let lx = 0; lx < CHUNK_SIZE; lx++) {
            heights[lx + lz * CHUNK_SIZE] = generator.heightAt(cx * CHUNK_SIZE + lx, cz * CHUNK_SIZE + lz);
        }
    }
    return { generator, chunk, heights, seed: generator.caves.seed };
}

const SAMPLES = [[18473, 0, 0], [18473, -2, 3], [991, 4, -1], [97231, 1, 1], [7781, -3, -2]];

test('o módulo de decoração é puro: sem DOM, Three.js ou aleatoriedade global', () => {
    const source = readFileSync(new URL('../src/world/world-cave-features.js', import.meta.url), 'utf8');
    assert.doesNotMatch(source, /Math\.random\s*\(/);
    assert.doesNotMatch(source, /from ['"]three(?:\/|['"])/);
    assert.doesNotMatch(source, /\bTHREE\b/);
    // Só uso real de DOM conta: "documentação" em comentário pt-BR não vale.
    assert.doesNotMatch(source, /\b(?:document|window|HTMLElement|navigator)\s*[.,;)\]]/);
    assert.ok(source.includes("world-math.js'"), 'a aleatoriedade vem do world-math');
});

test('main thread e worker geram exatamente as mesmas formações para a mesma seed', () => {
    for (const [seed, cx, cz] of SAMPLES) {
        const expected = { cx, cz, maxY: 0, data: new Uint8Array(PLANE * WORLD_HEIGHT) };
        new TerrainGenerator(seed, CONFIG).fill(expected);
        const again = { cx, cz, maxY: 0, data: new Uint8Array(PLANE * WORLD_HEIGHT) };
        new TerrainGenerator(seed, CONFIG).fill(again);
        assert.deepEqual(again.data, expected.data, `geração não é reproduzível em ${cx},${cz}`);

        const worker = runWorker(seed, cx, cz);
        assert.equal(worker.maxY, expected.maxY);
        assert.deepEqual(new Uint8Array(worker.data), expected.data,
            `worker diverge da main thread em seed=${seed}, chunk=${cx},${cz}`);

        const features = expected.data.reduce((total, type) => total + (isCaveFeatureBlock(type, ID) ? 1 : 0), 0);
        assert.ok(features > 0, `nenhuma decoração em seed=${seed}, chunk=${cx},${cz}`);
    }
});

test('o worker serializa as regras e as funções da decoração', () => {
    const source = createTerrainWorkerSource({ CHUNK_SIZE, WORLD_HEIGHT, TERRAIN_CONFIG: CONFIG });
    for (const dependency of [
        'const CAVE_FEATURE_RULES = {', 'generateCaveFeatures', 'placeMushroomCluster',
        'columnHasNoSkylight', 'isMushroomAnchorAt', 'mushroomAnchorHash',
        // Espeleotemas: as regras, os seis templates e o sorteio do porte.
        'const SPELEOTHEM_RULES = {', 'const SPELEOTHEM_TEMPLATES = [', 'placeSpeleothems',
        'speleothemRollFromRun', 'speleothemPorteIndex', 'speleothemMaxPorte',
        `"mushroomMaxY":${CAVE_FEATURE_RULES.mushroomMaxY}`,
        `"minHeadroom":${SPELEOTHEM_RULES.minHeadroom}`,
        `"tallMinHeadroom":${SPELEOTHEM_RULES.tallMinHeadroom}`,
        `"minClearance":${SPELEOTHEM_RULES.minClearance}`,
        `"estalactite-alongada"`, `"estalagmite-broto"`,
    ]) assert.ok(source.includes(dependency), `worker sem ${dependency}`);
    assert.ok(!source.includes('caveSpireVariantAt'), 'sobrou a espira antiga no worker');
});

test('estalactite pendura de teto de pedra e estalagmite apoia em piso de pedra', () => {
    for (const [seed, cx, cz] of SAMPLES) {
        const { chunk, heights } = generate(seed, cx, cz);
        let stalactites = 0;
        let stalagmites = 0;
        for (let y = 3; y < WORLD_HEIGHT - 1; y++) {
            for (let lz = 0; lz < CHUNK_SIZE; lz++) {
                for (let lx = 0; lx < CHUNK_SIZE; lx++) {
                    const i = at(lx, y, lz);
                    const type = chunk.data[i];
                    if (type === ID.STALACTITE) {
                        stalactites++;
                        assert.equal(chunk.data[i + PLANE], ID.STONE,
                            `estalactite sem teto de pedra em ${cx},${cz} ${lx},${y},${lz}`);
                        assert.ok(y <= heights[lx + lz * CHUNK_SIZE] - 1, 'estalactite acima da superfície');
                    } else if (type === ID.STALAGMITE) {
                        stalagmites++;
                        assert.equal(chunk.data[i - PLANE], ID.STONE,
                            `estalagmite sem piso de pedra em ${cx},${cz} ${lx},${y},${lz}`);
                    } else if (type === ID.STALACTITE_TIP) {
                        // A continuação do par só existe pendurada da base.
                        assert.equal(chunk.data[i + PLANE], ID.STALACTITE,
                            `ponta de estalactite órfã em ${cx},${cz} ${lx},${y},${lz}`);
                    } else if (type === ID.STALAGMITE_TOP) {
                        assert.equal(chunk.data[i - PLANE], ID.STALAGMITE,
                            `topo de estalagmite órfão em ${cx},${cz} ${lx},${y},${lz}`);
                    }
                }
            }
        }
        assert.ok(stalactites + stalagmites > 0, `sem formações em ${cx},${cz}`);
    }
});

test('formações só nascem com pé-direito >= 5 e deixam vão livre >= 3 para o jogador', () => {
    const rules = SPELEOTHEM_RULES;
    for (const [seed, cx, cz] of SAMPLES) {
        const { chunk, seed: worldSeed } = generate(seed, cx, cz);
        let columns = 0;
        for (let lz = 0; lz < CHUNK_SIZE; lz++) {
            for (let lx = 0; lx < CHUNK_SIZE; lx++) {
                const column = lx + lz * CHUNK_SIZE;
                const wx = cx * CHUNK_SIZE + lx;
                const wz = cz * CHUNK_SIZE + lz;
                const cellAt = y => (y < 0 || y >= WORLD_HEIGHT ? -1 : chunk.data[column + y * PLANE]);
                for (let y = 3; y < WORLD_HEIGHT - 1; y++) {
                    if (!SPIRES.includes(cellAt(y))) continue;
                    // Corrida de ar reconstruída do mundo: a decoração é voxel mas
                    // não é sólida, então conta como ar — é exatamente o intervalo
                    // que o gerador mediu antes de escrever a primeira célula.
                    const run = speleothemRunBounds(cellAt, y, ID, {
                        ceilLimit: WORLD_HEIGHT - 1,
                        alsoFree: type => isGlowMushroom(type, ID),
                    });
                    assert.equal(cellAt(run.floorY - 1), ID.STONE,
                        `piso da corrida não é pedra em ${cx},${cz} ${lx},${y},${lz}`);
                    assert.equal(cellAt(run.ceilY + 1), ID.STONE,
                        `teto da corrida não é pedra em ${cx},${cz} ${lx},${y},${lz}`);
                    assert.ok(run.headroom >= rules.minHeadroom,
                        `pé-direito ${run.headroom} < ${rules.minHeadroom} em ${cx},${cz} ${lx},${y},${lz}`);

                    // Pontas reais, medidas nas células que o mundo guarda.
                    let topoPiso = -1, baseTeto = WORLD_HEIGHT;
                    for (let level = run.floorY; level <= run.ceilY; level++) {
                        const familia = FAMILIA[cellAt(level)];
                        if (familia === 'stalagmite') topoPiso = Math.max(topoPiso, level);
                        if (familia === 'stalactite') baseTeto = Math.min(baseTeto, level);
                    }
                    assert.ok(baseTeto - topoPiso - 1 >= rules.minClearance,
                        `vão livre ${baseTeto - topoPiso - 1} < ${rules.minClearance} em ${cx},${cz} ${lx},${y},${lz}`);

                    // E o vão também confere com a altura **visual** que o render
                    // vai desenhar (o porte recuperado do mundo é o do gerador).
                    const rollDe = (baseY, kind, extId) => {
                        if (FAMILIA[cellAt(baseY)] !== kind || cellAt(baseY) === extId) return null;
                        const dir = kind === 'stalagmite' ? 1 : -1;
                        return speleothemRollFromRun(kind, wx, baseY, wz, worldSeed, run.headroom,
                            { hasExtension: cellAt(baseY + dir) === extId });
                    };
                    const piso = rollDe(run.floorY, 'stalagmite', ID.STALAGMITE_TOP);
                    const teto = rollDe(run.ceilY, 'stalactite', ID.STALACTITE_TIP);
                    const usadas = (piso?.height ?? 0) + (teto?.height ?? 0);
                    assert.ok(run.headroom - usadas >= rules.minClearance,
                        `vão visual ${(run.headroom - usadas).toFixed(2)} < ${rules.minClearance} em ${cx},${cz} ${lx},${y},${lz}`);
                    // O porte colunar (o único de duas células) exige salão alto.
                    for (const roll of [piso, teto]) {
                        if (!roll) continue;
                        assert.ok(run.headroom >= roll.template.minHeadroom,
                            `porte ${roll.template.porte} em pé-direito ${run.headroom}`);
                        assert.equal(roll.cells, roll.template.cells);
                    }
                    columns++;
                    y = run.ceilY;
                }
            }
        }
        assert.ok(columns > 0, `nenhuma formação para medir em ${cx},${cz}`);
    }
});

test('cogumelos só nascem no escuro, sobre pedra e nas camadas médias/profundas', () => {
    for (const [seed, cx, cz] of SAMPLES) {
        const { chunk, heights } = generate(seed, cx, cz);
        let mushrooms = 0;
        for (let y = 0; y < WORLD_HEIGHT; y++) {
            for (let lz = 0; lz < CHUNK_SIZE; lz++) {
                for (let lx = 0; lx < CHUNK_SIZE; lx++) {
                    const i = at(lx, y, lz);
                    if (!isGlowMushroom(chunk.data[i], ID)) continue;
                    mushrooms++;
                    assert.ok(y >= 3, `cogumelo no fundo do mundo (y=${y})`);
                    assert.ok(y <= CAVE_FEATURE_RULES.mushroomMaxY,
                        `cogumelo acima da camada profunda (y=${y} > ${CAVE_FEATURE_RULES.mushroomMaxY})`);
                    assert.equal(chunk.data[i - PLANE], ID.STONE, 'cogumelo sem piso de pedra');
                    // Sem luz do céu: há um bloco sólido entre a célula e a superfície,
                    // que é exatamente o que zera a coluna em rebuildSkyLightColumn.
                    const surface = heights[lx + lz * CHUNK_SIZE];
                    assert.ok(columnHasNoSkylight(chunk.data, PLANE, lx + lz * CHUNK_SIZE, y, surface,
                        Math.min(WORLD_HEIGHT - 2, surface - 1)),
                        `cogumelo exposto ao céu em ${cx},${cz} ${lx},${y},${lz}`);
                }
            }
        }
        assert.ok(mushrooms > 0, `nenhum cogumelo em ${cx},${cz}`);
    }
});

test('cada cogumelo pertence a um aglomerado de 1 a 3 ancorado numa coluna sorteada', () => {
    for (const [seed, cx, cz] of SAMPLES) {
        const { chunk, seed: worldSeed } = generate(seed, cx, cz);
        for (let y = 3; y < WORLD_HEIGHT; y++) {
            for (let lz = 0; lz < CHUNK_SIZE; lz++) {
                for (let lx = 0; lx < CHUNK_SIZE; lx++) {
                    if (!isGlowMushroom(chunk.data[at(lx, y, lz)], ID)) continue;
                    const wx = cx * CHUNK_SIZE + lx;
                    const wz = cz * CHUNK_SIZE + lz;
                    let anchored = false;
                    for (let dz = -1; dz <= 1 && !anchored; dz++) {
                        for (let dx = -1; dx <= 1 && !anchored; dx++) {
                            if (isMushroomAnchorAt(wx + dx, wz + dz, worldSeed)) anchored = true;
                        }
                    }
                    assert.ok(anchored, `cogumelo órfão (nenhuma âncora por perto) em ${cx},${cz} ${lx},${y},${lz}`);
                }
            }
        }
    }
});

test('duas âncoras de cogumelo nunca são vizinhas e a escolha não depende do chunk', () => {
    const seed = 18473;
    let anchors = 0;
    for (let wz = -24; wz < 24; wz++) {
        for (let wx = -24; wx < 24; wx++) {
            if (!isMushroomAnchorAt(wx, wz, seed)) continue;
            anchors++;
            for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
                assert.ok(!isMushroomAnchorAt(wx + dx, wz + dz, seed),
                    `âncoras coladas em ${wx},${wz} e ${wx + dx},${wz + dz}`);
            }
        }
    }
    assert.ok(anchors > 0, 'a densidade de teste não produz nenhuma âncora');
    assert.ok(anchors < 200, `densidade alta demais: ${anchors} âncoras em 48×48 colunas`);
});

test('placeMushroomCluster planta de 1 a 3 cogumelos e nunca ocupa célula preenchida', () => {
    const data = new Uint8Array(PLANE * WORLD_HEIGHT);
    const y = 12;
    // Piso de pedra em todas as colunas e ar livre acima.
    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        for (let lx = 0; lx < CHUNK_SIZE; lx++) data[at(lx, y - 1, lz)] = ID.STONE;
    }
    // O aglomerado inteiro sai **da mesma cor**: 0 = vermelho, 1 = azul.
    for (const variant of [0, 1]) {
        const planted = new Uint8Array(PLANE * WORLD_HEIGHT);
        for (let lz = 0; lz < CHUNK_SIZE; lz++) {
            for (let lx = 0; lx < CHUNK_SIZE; lx++) planted[at(lx, y - 1, lz)] = ID.STONE;
        }
        const expected = GLOW_MUSHROOM_VARIANTS[variant].block;
        const count = placeMushroomCluster(planted, PLANE, CHUNK_SIZE, 8, 8, y, 3, 8, 8, 18473, ID, 48, 47,
            CAVE_FEATURE_RULES, variant);
        assert.ok(count >= 1 && count <= 3, `aglomerado de ${count} cogumelos`);
        assert.equal(planted[at(8, y, 8)], expected, 'a âncora sempre planta o primeiro');
        // Nenhuma célula do aglomerado tem a cor da outra variante.
        const other = GLOW_MUSHROOM_VARIANTS[1 - variant].block;
        const total = planted.reduce((acc, type) => acc + (type === expected ? 1 : 0), 0);
        const crossed = planted.reduce((acc, type) => acc + (type === other ? 1 : 0), 0);
        assert.equal(total, count, 'contagem devolvida bate com as células escritas');
        assert.equal(crossed, 0, 'o aglomerado não mistura as duas cores');
    }

    // Célula já ocupada (estalagmite) não é sobrescrita.
    const busy = new Uint8Array(PLANE * WORLD_HEIGHT);
    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        for (let lx = 0; lx < CHUNK_SIZE; lx++) busy[at(lx, y - 1, lz)] = ID.STONE;
    }
    busy[at(8, y, 8)] = ID.STALAGMITE;
    const skipped = placeMushroomCluster(busy, PLANE, CHUNK_SIZE, 8, 8, y, 3, 8, 8, 18473, ID, 48, 47);
    assert.equal(busy[at(8, y, 8)], ID.STALAGMITE, 'formação existente preservada');
    assert.ok(skipped <= 2, `aglomerado invadiu célula ocupada (${skipped})`);
});

test('geração nunca escreve no fundo do mundo nem sobrescreve bloco sólido', () => {
    for (const [seed, cx, cz] of SAMPLES) {
        const { chunk } = generate(seed, cx, cz);
        // O fundo do mundo continua intocado: rocha ou minério, nunca decoração.
        for (let y = 0; y <= 2; y++) {
            for (let lz = 0; lz < CHUNK_SIZE; lz++) {
                for (let lx = 0; lx < CHUNK_SIZE; lx++) {
                    const type = chunk.data[at(lx, y, lz)];
                    assert.ok(!isCaveFeatureBlock(type, ID), `decoração no fundo do mundo em y=${y}`);
                    assert.equal(BLOCKS[type]?.solid, true, `fundo do mundo perfurado em y=${y}`);
                }
            }
        }
        // Decoração é sempre não-sólida: nada de formação virar parede.
        for (const type of [...SPIRES, ID.RED_GLOW_MUSHROOM, ID.BLUE_GLOW_MUSHROOM]) {
            assert.equal(BLOCKS[type].solid, false, `${BLOCKS[type].name} não pode ser sólido`);
            assert.equal(BLOCKS[type].opaque, false, `${BLOCKS[type].name} não pode ser opaco`);
            assert.equal(BLOCKS[type].render, 'instanced', `${BLOCKS[type].name} precisa ir para o lote instanciado`);
        }
    }
});

test('cada cogumelo emite luz suave, menor que a da tocha, e continua coletável', () => {
    // Etapa 2: **dois** blocos, um por cor, com espectro próprio. O antigo 150
    // não é um bloco colocado (o save o migra para o vermelho) — o alias existe
    // só no `ID`.
    for (const variant of GLOW_MUSHROOM_VARIANTS) {
        const block = BLOCKS[variant.block];
        assert.ok(block, `bloco do cogumelo ${variant.name} ausente`);
        assert.equal(block.light, CAVE_MUSHROOM_LIGHT);
        assert.ok(block.light >= 6 && block.light <= 7, `luz ${block.light} fora da faixa 6–7`);
        assert.ok(block.light < BLOCKS[ID.TORCH].light, 'mais fraco que a tocha');
        assert.ok(block.light < BLOCKS[ID.MOFIM_LANTERN].light, 'mais fraco que a lanterna');
        assert.equal(block.lightSpectrum, variant.spectrum, 'o espectro do bloco é o da variante');
        assert.equal(CAVE_FEATURE_RULES.lightLevel, block.light, 'regras e catálogo dizem a mesma coisa');
        // Coleta: quebrar solta o item e o item replanta o **mesmo** bloco.
        assert.equal(block.drop, variant.block);
        const item = ITEMS[variant.block];
        assert.equal(item.block, variant.block);
        assert.equal(item.maxStack, 64);
        assert.equal(item.sprite.mat, variant.name, `ícone ${variant.name}`);
        assert.ok(item.iconTile >= Object.keys(TILE).length, 'ícone não invade célula de tile');
        assert.notEqual(block.requiresTool, true, 'quebrar à mão funciona');
    }
    assert.notEqual(ITEMS[ID.RED_GLOW_MUSHROOM].iconTile, ITEMS[ID.BLUE_GLOW_MUSHROOM].iconTile,
        'vermelho e azul têm células próprias no atlas (ícones distintos)');
    // O alias 150 continua nomeável, mas não é um bloco inserível no mundo.
    assert.equal(ID.GLOW_MUSHROOM, 150, 'o 150 histórico não muda de número');
    assert.equal(BLOCKS[ID.GLOW_MUSHROOM], undefined, 'o 150 não é um bloco: o save o migra');
    for (const type of SPIRES) {
        assert.equal(BLOCKS[type].drop, null, `${BLOCKS[type].name} só libera o espaço`);
        assert.equal(BLOCKS[type].collectible, false);
        assert.equal(BLOCKS[type].tool, 'pickaxe', 'picareta é a ferramenta certa');
        assert.notEqual(BLOCKS[type].requiresTool, true, 'dá para quebrar à mão');
    }
});

test('replantio exige apoio de pedra ou terra e escuridão', () => {
    for (const support of [ID.STONE, ID.DIRT, ID.GRASS, ID.COBBLE, ID.GRAVEL]) {
        assert.ok(supportsGlowMushroom(support, ID), `${BLOCKS[support].name} devia servir de apoio`);
    }
    for (const support of [0, ID.SAND, ID.WATER, ID.PLANKS, ID.LOG]) {
        assert.ok(!supportsGlowMushroom(support, ID), `${support} não devia servir de apoio`);
    }
    assert.ok(canPlantGlowMushroom({ support: ID.STONE, skyLight: 0 }, ID), 'pedra no escuro aceita');
    assert.ok(!canPlantGlowMushroom({ support: ID.STONE, skyLight: 7 }, ID), 'luz do céu recusa');
    assert.ok(!canPlantGlowMushroom({ support: ID.SAND, skyLight: 0 }, ID), 'areia recusa');
    assert.ok(!canPlantGlowMushroom({ support: ID.STONE, skyLight: 0, below: ID.STONE }, ID), 'célula ocupada recusa');
});

test('o cogumelo é feito de caixas puras dentro do voxel e não fecha o vão', () => {
    // Com e sem broto: nenhuma caixa sai do voxel e nada passa de 3/4 de bloco.
    for (const [variant, bud] of [[0, false], [1, false], [1, true]]) {
        const boxes = glowMushroomBoxes(variant, { bud });
        for (const part of boxes) {
            for (const axis of [0, 1, 2]) {
                assert.ok(part.min[axis] >= 0 && part.max[axis] <= 1, `caixa do cogumelo ${variant}${bud ? '+broto' : ''} fora do voxel`);
            }
        }
        const mushroomTop = Math.max(...boxes.map(part => part.max[1]));
        assert.ok(mushroomTop <= 0.75, `cogumelo alto demais (${mushroomTop})`);
    }
    assert.equal(GLOW_MUSHROOM_VARIANTS.length, 2, 'vermelho e azul');
    assert.notEqual(GLOW_MUSHROOM_VARIANTS[0].cap, GLOW_MUSHROOM_VARIANTS[1].cap);
    assert.notEqual(GLOW_MUSHROOM_VARIANTS[0].capTop, GLOW_MUSHROOM_VARIANTS[1].capTop);
    assert.deepEqual(GLOW_MUSHROOM_VARIANTS.map(v => v.name), ['red', 'blue']);
    assert.deepEqual(GLOW_MUSHROOM_VARIANTS.map(v => v.spectrum), ['red', 'blue']);
    // A raiz é a primeira peça e usa o tile claro da haste.
    assert.equal(glowMushroomBoxes(0)[0].tiles.side, TILE.GLOW_MUSHROOM_STEM, 'haste usa o tile claro próprio');
    assert.equal(glowMushroomBoxes(0)[0].min[1], 0, 'a primeira peça é a raiz, no chão');
    // O chapéu de cada cor usa os tiles da própria cor (de cima, de lado) e as
    // lamelas por baixo; nenhuma cor usa o tile da outra.
    const chapeus = variant => glowMushroomBoxes(variant).filter(part => part.ownLight === true);
    assert.ok(chapeus(0).length >= 3 && chapeus(1).length >= 4, 'níveis do chapéu');
    for (const part of chapeus(0)) {
        assert.deepEqual([part.tiles.top, part.tiles.side, part.tiles.bottom],
            [TILE.GLOW_MUSHROOM_CAP_RED_TOP, TILE.GLOW_MUSHROOM_CAP_RED, TILE.GLOW_MUSHROOM_GILLS]);
    }
    for (const part of chapeus(1)) {
        assert.deepEqual([part.tiles.top, part.tiles.side, part.tiles.bottom],
            [TILE.GLOW_MUSHROOM_CAP_BLUE_TOP, TILE.GLOW_MUSHROOM_CAP_BLUE, TILE.GLOW_MUSHROOM_GILLS]);
    }
    // As duas cores têm silhuetas **próprias** (vermelho robusto, azul esguio):
    // a haste do azul é mais fina e o chapéu dele tem mais níveis.
    const forma = variant => glowMushroomBoxes(variant).map(b => [b.min, b.max]);
    assert.notDeepEqual(forma(0), forma(1), 'as duas cores desenham a mesma silhueta');
    const larguraDaHaste = variant => {
        const haste = glowMushroomBoxes(variant).filter(b => b.tiles.side === TILE.GLOW_MUSHROOM_STEM && b.min[1] > 0 && !b.ownLight);
        return Math.max(...haste.map(b => b.max[0] - b.min[0]));
    };
    assert.ok(larguraDaHaste(1) < larguraDaHaste(0), 'a haste do azul tem de ser mais fina que a do vermelho');
});

test('a cor do cogumelo é determinística e as duas aparecem no mundo', () => {
    for (const [wx, y, wz] of [[0, 12, 0], [-7, 20, 13], [123, 8, -45]]) {
        const color = glowMushroomVariantAt(wx, y, wz, 18473);
        assert.equal(color, glowMushroomVariantAt(wx, y, wz, 18473), 'mesma entrada, mesma cor');
        assert.ok(color === 0 || color === 1);
    }
    // As duas cores de chapéu aparecem no mundo (nenhuma fica sem uso).
    const seen = new Set();
    for (const [seed, cx, cz] of SAMPLES) {
        const { chunk, seed: worldSeed } = generate(seed, cx, cz);
        for (let y = 3; y < WORLD_HEIGHT; y++) {
            for (let lz = 0; lz < CHUNK_SIZE; lz++) {
                for (let lx = 0; lx < CHUNK_SIZE; lx++) {
                    if (!isGlowMushroom(chunk.data[at(lx, y, lz)], ID)) continue;
                    seen.add(glowMushroomVariantAt(cx * CHUNK_SIZE + lx, y, cz * CHUNK_SIZE + lz, worldSeed));
                }
            }
        }
    }
    assert.deepEqual([...seen].sort(), [0, 1], 'as duas cores aparecem');
});

test('a decoração não interfere na poda nem na navegabilidade das cavernas', async () => {
    // Gera uma grade contínua 3×3 e confere que nenhuma decoração ficou
    // pendurada em célula errada nem criou bloco de pedra isolado no ar.
    const { hash2 } = await import('../world-math.js');
    assert.equal(typeof hash2, 'function');
    const SIZE = CHUNK_SIZE * 3;
    const worldPlane = SIZE * SIZE;
    const worldIndex = (x, y, z) => x + z * SIZE + y * worldPlane;
    const generator = new TerrainGenerator(18473, CONFIG);
    const world = new Uint8Array(worldPlane * WORLD_HEIGHT);
    for (let cz = -1; cz <= 1; cz++) {
        for (let cx = -1; cx <= 1; cx++) {
            const chunk = { cx, cz, maxY: 0, data: new Uint8Array(PLANE * WORLD_HEIGHT) };
            generator.fill(chunk);
            for (let y = 0; y < WORLD_HEIGHT; y++) {
                for (let lz = 0; lz < CHUNK_SIZE; lz++) {
                    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
                        world[worldIndex((cx + 1) * CHUNK_SIZE + lx, y, (cz + 1) * CHUNK_SIZE + lz)]
                            = chunk.data[at(lx, y, lz)];
                    }
                }
            }
        }
    }
    let features = 0;
    for (let y = 3; y < 44; y++) {
        for (let z = 0; z < SIZE; z++) {
            for (let x = 0; x < SIZE; x++) {
                const type = world[worldIndex(x, y, z)];
                if (!isCaveFeatureBlock(type, ID)) continue;
                features++;
                // Decoração nunca divide o mundo: continua não-sólida e não opaca.
                assert.equal(BLOCKS[type].solid, false);
                if (type === ID.STALACTITE) assert.equal(world[worldIndex(x, y + 1, z)], ID.STONE);
                if (type === ID.STALAGMITE) assert.equal(world[worldIndex(x, y - 1, z)], ID.STONE);
                if (type === ID.GLOW_MUSHROOM) assert.equal(world[worldIndex(x, y - 1, z)], ID.STONE);
            }
        }
    }
    assert.ok(features > 0, 'a grade 3×3 não produziu decoração');
});

test('generateCaveFeatures é utilizável fora do TerrainGenerator e devolve quantas células decorou', () => {
    // Um salão de teste: piso e teto de pedra com 7 blocos de pé-direito.
    const chunk = { cx: 0, cz: 0, maxY: 0, data: new Uint8Array(PLANE * WORLD_HEIGHT) };
    for (let y = 0; y < WORLD_HEIGHT; y++) {
        for (let lz = 0; lz < CHUNK_SIZE; lz++) {
            for (let lx = 0; lx < CHUNK_SIZE; lx++) chunk.data[at(lx, y, lz)] = ID.STONE;
        }
    }
    for (let y = 10; y <= 16; y++) {
        for (let lz = 2; lz < 14; lz++) {
            for (let lx = 2; lx < 14; lx++) chunk.data[at(lx, y, lz)] = 0;
        }
    }
    const terrain = {
        config: CONFIG,
        caves: { seed: 4241 },
        heightAt: () => 48,
    };
    const fundoAntes = chunk.data.slice(0, PLANE * 3);
    const placed = generateCaveFeatures(chunk, terrain);
    assert.ok(placed > 0, 'o salão de teste não recebeu nenhuma formação');
    assert.deepEqual(chunk.data.slice(0, PLANE * 3), fundoAntes, 'y <= 2 foi tocado');
    let pares = 0;
    for (let lz = 2; lz < 14; lz++) {
        for (let lx = 2; lx < 14; lx++) {
            const floor = chunk.data[at(lx, 10, lz)];
            const ceiling = chunk.data[at(lx, 16, lz)];
            // O piso recebe estalagmite (e a continuação do par logo acima) ou, no
            // escuro, um cogumelo; o teto recebe estalactite (continuação abaixo).
            assert.ok([0, ID.STALAGMITE, ID.STALAGMITE_TOP, ID.RED_GLOW_MUSHROOM, ID.BLUE_GLOW_MUSHROOM].includes(floor),
                `bloco inesperado no piso do salão: ${floor}`);
            assert.ok([0, ID.STALACTITE, ID.STALACTITE_TIP].includes(ceiling),
                `bloco inesperado no teto do salão: ${ceiling}`);
            if (floor === ID.STALAGMITE && ceiling === ID.STALACTITE) {
                pares++;
                // Pé-direito de 7 células: o vão que sobra entre as pontas, já com
                // a altura visual real de cada formação.
                const piso = speleothemRollFromRun('stalagmite', lx, 10, lz, 4241, 7,
                    { hasExtension: chunk.data[at(lx, 11, lz)] === ID.STALAGMITE_TOP });
                const teto = speleothemRollFromRun('stalactite', lx, 16, lz, 4241, 7,
                    { hasExtension: chunk.data[at(lx, 15, lz)] === ID.STALACTITE_TIP });
                const gap = 7 - piso.height - teto.height;
                assert.ok(gap >= SPELEOTHEM_RULES.minClearance, `vão de ${gap.toFixed(2)} blocos`);
            }
        }
    }
    assert.ok(pares > 0, 'o salão de teste não produziu nenhum par de gotejo');
    // Salão raso (4 blocos) não ganha formação nenhuma: o jogador precisa do vão.
    const shallow = { cx: 0, cz: 0, maxY: 0, data: new Uint8Array(PLANE * WORLD_HEIGHT) };
    shallow.data.set(chunk.data);
    for (let y = 10; y <= 16; y++) {
        for (let lz = 0; lz < CHUNK_SIZE; lz++) {
            for (let lx = 0; lx < CHUNK_SIZE; lx++) shallow.data[at(lx, y, lz)] = ID.STONE;
        }
    }
    for (let y = 20; y <= 23; y++) {
        for (let lz = 2; lz < 14; lz++) {
            for (let lx = 2; lx < 14; lx++) shallow.data[at(lx, y, lz)] = 0;
        }
    }
    generateCaveFeatures(shallow, terrain);
    for (let y = 20; y <= 23; y++) {
        for (let lz = 2; lz < 14; lz++) {
            for (let lx = 2; lx < 14; lx++) {
                assert.ok(!SPIRE_CELLS.includes(shallow.data[at(lx, y, lz)]),
                    `formação em salão de 4 blocos (${lx},${y},${lz})`);
            }
        }
    }
});

// ---------------------------------------------------------------------------
// Lado de render: geometrias, materiais e o lote instanciado.
//
// Usa o THREE de verdade (o mesmo `vendor/three` do navegador) porque o que se
// protege aqui é a conta de vértices/UV e o contrato do shader — nada disso
// existe num stub. Nenhuma das funções abaixo toca em WebGL.
// ---------------------------------------------------------------------------

test('cada cor de cogumelo tem a sua geometria com os tiles certos', async () => {
    const THREE = await import('../vendor/three/three.module.js');
    const { ATLAS_UV_PAD_PX, atlasUV } = await import('../world-catalog.js');
    const { createGlowMushroomGeometry } = await import('../src/world/world-cave-features-render.js');
    const dentro = (valor, inicio, tamanho) => valor >= inicio - 1e-6 && valor <= inicio + tamanho + 1e-6;
    const noTile = (u, v, cell) => dentro(u, cell.u0, cell.uWidth) && dentro(v, cell.v0, cell.vHeight);
    const rect = tile => atlasUV(tile, ATLAS_UV_PAD_PX);
    const vistos = [[0, false], [1, false], [1, true]].map(([index, bud]) => {
        const variant = GLOW_MUSHROOM_VARIANTS[index];
        const geometry = createGlowMushroomGeometry(THREE, index, { bud });
        // Os cinco tiles do modelo: o chapéu (de lado e de cima), as lamelas (de
        // baixo e de perfil) e a haste. Nenhum vértice cai fora deles — nem no
        // tile do chapéu da **outra** cor.
        const permitidos = new Map([
            ['lado', rect(variant.cap)], ['cima', rect(variant.capTop)],
            ['lamelas', rect(TILE.GLOW_MUSHROOM_GILLS)], ['perfil', rect(TILE.GLOW_MUSHROOM_GILLS_SIDE)],
            ['haste', rect(TILE.GLOW_MUSHROOM_STEM)],
        ]);
        const outra = GLOW_MUSHROOM_VARIANTS[1 - index];
        const proibidos = [rect(outra.cap), rect(outra.capTop)];
        const uv = geometry.attributes.uv.array;
        const contagem = Object.fromEntries([...permitidos.keys()].map(k => [k, 0]));
        for (let v = 0; v < uv.length; v += 2) {
            const achou = [...permitidos].find(([, cell]) => noTile(uv[v], uv[v + 1], cell));
            if (!achou) assert.fail('vértice com UV fora dos tiles do cogumelo');
            assert.ok(!proibidos.some(cell => noTile(uv[v], uv[v + 1], cell)), 'vértice com o tile do chapéu da outra cor');
            contagem[achou[0]]++;
        }
        for (const [nome, n] of Object.entries(contagem)) assert.ok(n > 0, `o modelo não usa o tile de ${nome}`);
        const position = geometry.attributes.position.array;
        let topo = 0;
        for (let v = 1; v < position.length; v += 3) topo = Math.max(topo, position[v]);
        assert.ok(topo <= 0.75, `cogumelo mais alto que 3/4 do voxel (${topo})`);
        geometry.dispose();
        return contagem;
    });
    assert.equal(vistos.length, 3);
    // O broto soma peças à mesma cor: mais vértices de haste e de chapéu.
    assert.ok(vistos[2].haste > vistos[1].haste && vistos[2].cima > vistos[1].cima, 'o broto não acrescentou geometria');
});

test('o material lê a luz empacotada no instanceColor e o cogumelo brilha sozinho', async () => {
    const THREE = await import('../vendor/three/three.module.js');
    const { createCaveFeatureMaterial } = await import('../src/world/world-cave-features-render.js');
    const atlas = new THREE.Texture();
    const pedra = createCaveFeatureMaterial(THREE, atlas);
    const cogumelo = createCaveFeatureMaterial(THREE, atlas, { glow: CAVE_MUSHROOM_LIGHT / 15 });
    for (const material of [pedra, cogumelo]) {
        assert.ok(material.vertexColors, 'precisa de vertexColors para o instanceColor agir');
        assert.equal(material.map, atlas, 'a decoração usa o atlas do terreno');
        const shader = {
            uniforms: {},
            vertexShader: '#include <common>\n#include <color_vertex>\n#include <begin_vertex>',
            fragmentShader: '#include <common>\n#include <color_fragment>\n#include <emissivemap_fragment>',
        };
        material.onBeforeCompile(shader, {});
        assert.match(shader.vertexShader, /instanceColor\.r/, 'o céu entra pelo canal R');
        assert.match(shader.vertexShader, /vCaveBlock = instanceColor\.g/, 'a luz de bloco entra pelo canal G');
        assert.match(shader.fragmentShader, /voxelWarmLight\(vCaveBlock\)/, 'tocha aquece a decoração');
        assert.match(shader.fragmentShader, /uCaveGlow/, 'o brilho próprio é uniforme');
        assert.ok(shader.vertexShader.includes('#include <color_vertex>') === false
            || shader.vertexShader.includes('vCaveBlock'), 'o include foi substituído');
    }
    assert.equal(pedra.userData.caveFeatureShader.uniforms.uCaveGlow.value, 0, 'pedra não brilha');
    const glow = cogumelo.userData.caveFeatureShader.uniforms.uCaveGlow.value;
    assert.ok(Math.abs(glow - CAVE_MUSHROOM_LIGHT / 15) < 1e-9, `glow ${glow}`);
    assert.notEqual(pedra.customProgramCacheKey(), cogumelo.customProgramCacheKey(),
        'glow diferente não pode compartilhar programa');
    pedra.dispose();
    cogumelo.dispose();
});

test('toda a decoração de um lote cabe em um InstancedMesh por tipo, com swap-and-pop', async () => {
    const THREE = await import('../vendor/three/three.module.js');
    const { InstancedBlockManager } = await import('../world-instanced-manager.js');
    const { createCaveFeatureAssets } = await import('../src/world/world-cave-features-render.js');
    const atlas = new THREE.Texture();
    // Os espeleotemas assam a própria textura (canvas), então o bake roda com o
    // canvas falso do helper — o que se testa aqui é o lote instanciado.
    const assets = await withStubCanvas(() => createCaveFeatureAssets(THREE, atlas, { mushroomLight: CAVE_MUSHROOM_LIGHT }));
    assert.equal(assets.geometries.mushroom.length, GLOW_MUSHROOM_VARIANTS.length);
    assert.equal(assets.materials.mushroom.length, GLOW_MUSHROOM_VARIANTS.length);

    const scene = { children: [], add(mesh) { this.children.push(mesh); }, remove(mesh) {
        const at = this.children.indexOf(mesh);
        if (at !== -1) this.children.splice(at, 1);
    } };
    const manager = new InstancedBlockManager(THREE, scene, { maxCapacity: 2000 });
    // Um tipo por template de espeleotema e um por cor de cogumelo: é o que dá
    // um draw call por variante, sem uma malha por formação.
    const broto = assets.geometries.speleothem.get('estalagmite-broto');
    manager.registerType('speleo-stalagmite-broto@0,0', broto, assets.materials.speleothem, { maxCapacity: 256 });
    manager.registerType('cave-mushroom-0@0,0', assets.geometries.mushroom[0], assets.materials.mushroom[0], { maxCapacity: 256 });
    assert.equal(scene.children.length, 2, 'um objeto de cena (um draw call) por tipo');

    const ids = [];
    for (let n = 0; n < 40; n++) {
        // Rotação Y discreta e micro-escala, como o gerador sorteia.
        ids.push(manager.addInstance('speleo-stalagmite-broto@0,0', [n, 10, 3],
            [0, (n % 4) * Math.PI * 0.5, 0], [1, 1.08, 1], [0, 0.4, 1]));
    }
    for (let n = 0; n < 12; n++) {
        ids.push(manager.addInstance('cave-mushroom-0@0,0', [n, 12, 5], [0, n * 0.5, 0], 0.9, [0, 0, 1]));
    }
    assert.equal(manager.getCount('speleo-stalagmite-broto@0,0'), 40);
    assert.equal(manager.getCount('cave-mushroom-0@0,0'), 12);
    assert.equal(scene.children.length, 2, 'nenhuma malha nova por instância');

    // Quebrar uma formação no meio do lote: a última instância ocupa o lugar
    // dela (swap-and-pop) e o count cai — sem buraco nem draw call extra.
    const spireMesh = manager.getMesh('speleo-stalagmite-broto@0,0');
    const ultimaMatriz = spireMesh.instanceMatrix.array.slice((40 - 1) * 16, 40 * 16);
    assert.ok(manager.removeInstance('speleo-stalagmite-broto@0,0', ids[4]));
    assert.equal(manager.getCount('speleo-stalagmite-broto@0,0'), 39);
    assert.deepEqual(Array.from(spireMesh.instanceMatrix.array.slice(4 * 16, 5 * 16)),
        Array.from(ultimaMatriz), 'a última instância veio para o slot liberado');
    assert.ok(manager.removeInstance('cave-mushroom-0@0,0', ids[45]));
    assert.equal(manager.getCount('cave-mushroom-0@0,0'), 11);

    // O instanceColor carrega a luz da célula (R = céu, G = bloco) e pode ser
    // reescrito no lugar quando a luz da vizinhança muda.
    const cor = manager.getMesh('cave-mushroom-0@0,0').instanceColor;
    assert.ok(cor, 'o lote tem instanceColor');
    assert.equal(cor.getX(0), 0);
    assert.equal(cor.getY(0), 0);
    assert.ok(manager.updateInstanceColor('cave-mushroom-0@0,0', ids[40], [0, 14 / 15, 1]),
        'a cor da instância é atualizável');
    assert.ok(Math.abs(cor.getY(0) - 14 / 15) < 1e-6, 'a luz nova chegou no slot certo');
    assert.equal(manager.updateInstanceColor('cave-mushroom-0@0,0', 999999, [1, 1, 1]), false,
        'instância inexistente não atualiza nada');
    manager.dispose();
    for (const geometry of assets.geometries.speleothem.values()) geometry.dispose();
    for (const geometry of assets.geometries.mushroom) geometry.dispose();
    assets.materials.speleothem.dispose();
    for (const material of assets.materials.mushroom) material.dispose();
    assets.speleothemTexture.dispose();
    atlas.dispose();
});

test('a decoração não muda a luz do mundo: não sólida, não opaca, não oclui', async () => {
    const { isAirLikeVegetation, rebuildSkyLightColumn, voxelOcclusionWeight } = await import('../src/world/world-lighting.js');
    const { idx } = await import('../world-grid.js');
    for (const type of [ID.STALACTITE, ID.STALACTITE_TIP, ID.STALAGMITE, ID.STALAGMITE_TOP, ID.RED_GLOW_MUSHROOM, ID.BLUE_GLOW_MUSHROOM]) {
        assert.ok(isAirLikeVegetation(BLOCKS[type]), `${BLOCKS[type].name} precisa ser tratada como ar`);
        assert.equal(voxelOcclusionWeight(BLOCKS[type]), 0, 'decoração não faz sombra de canto');
    }
    // A coluna de sky light atravessa a decoração como atravessa o capim.
    const volume = CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT;
    const chunk = {
        cx: 0, cz: 0, maxY: 20,
        data: new Uint8Array(volume), skyLight: new Uint8Array(volume), blockLight: new Uint8Array(volume),
        lightChanged: false,
    };
    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        for (let lx = 0; lx < CHUNK_SIZE; lx++) chunk.data[idx(lx, 10, lz)] = ID.STONE;
    }
    chunk.data[idx(5, 11, 5)] = ID.STALAGMITE;
    rebuildSkyLightColumn(chunk, 5, 5, { WORLD_HEIGHT, ID, BLOCKS, idx, WaterSystem: { isBlock: () => false } });
    assert.equal(chunk.skyLight[idx(5, 11, 5)], 15, 'a formação não interrompe a luz do céu');
    assert.equal(chunk.skyLight[idx(5, 10, 5)], 0, 'a pedra continua zerando a coluna');
    // O cogumelo é fonte de luz de bloco: entra no mapa como a tocha entra.
    chunk.data[idx(6, 11, 6)] = ID.RED_GLOW_MUSHROOM;
    assert.equal(BLOCKS[ID.RED_GLOW_MUSHROOM].light, CAVE_MUSHROOM_LIGHT);
    chunk.data[idx(7, 11, 7)] = ID.BLUE_GLOW_MUSHROOM;
    assert.equal(BLOCKS[ID.BLUE_GLOW_MUSHROOM].light, CAVE_MUSHROOM_LIGHT);
});

test('editar a decoração (quebrar espinha, replantar cogumelo) vai e volta no save', async () => {
    const { createWorldSaveCodec, WORLD_SAVE_VERSION } = await import('../world-save-codec.js');
    const { BlockFacingStore } = await import('../world-block-orientation.js');
    const { Inventory } = await import('../src/inventory/inventory-model.js');
    const { PLAYER_INVENTORY_SIZE } = await import('../world-save-settings.js');
    const codec = createWorldSaveCodec({ version: WORLD_SAVE_VERSION });
    // Quebrou a estalactite da célula 900 e plantou um cogumelo na 901.
    const edits = new Map([['-2,3', new Map([[900, 0], [901, ID.RED_GLOW_MUSHROOM], [902, ID.STALAGMITE], [903, ID.BLUE_GLOW_MUSHROOM]])]]);
    const world = { edits, editCache: new Map(), blockFacings: new BlockFacingStore() };
    const state = {
        seed: 97231, worldTime: 0.2, world,
        player: { x: -25.5, y: 12, z: 55.5, health: 20, hunger: 20, saturation: 5, breath: 20 },
        selectedSlot: 0,
        inventory: new Inventory(PLAYER_INVENTORY_SIZE).slots,
        drops: [], chests: new Map(), furnaces: new Map(), bedSpawn: null,
    };
    // O cogumelo colhido está no inventário: o item precisa existir e ser válido.
    state.inventory[0] = { id: ID.BLUE_GLOW_MUSHROOM, count: 3, damage: 0 };
    const loaded = codec.validate(codec.build(state), 97231);
    assert.ok(loaded, 'o save com decoração editada é aceito');
    assert.equal(loaded.edits.get('-2,3').get(900), 0, 'estalactite quebrada persiste');
    assert.equal(loaded.edits.get('-2,3').get(901), ID.RED_GLOW_MUSHROOM, 'replantio vermelho persiste');
    assert.equal(loaded.edits.get('-2,3').get(903), ID.BLUE_GLOW_MUSHROOM, 'replantio azul persiste');
    assert.equal(loaded.edits.get('-2,3').get(902), ID.STALAGMITE, 'estalagmite persiste');
    // `sanitizeStack` descarta `damage: 0`; o que importa é o item voltar inteiro.
    assert.deepEqual(loaded.inventory[0], { id: ID.BLUE_GLOW_MUSHROOM, count: 3 });
});

test('os tiles novos são minerais: sem magenta de fallback, sem cor estourada', async () => {
    globalThis.document = {
        createElement: () => ({
            width: 0, height: 0,
            getContext: () => ({
                fillRect() {}, drawImage() {},
                getImageData: () => ({ data: new Uint8ClampedArray(4) }),
            }),
        }),
    };
    const THREE = {
        CanvasTexture: class { constructor(image) { this.image = image; } },
        NearestFilter: 1006, ClampToEdgeWrapping: 1001, SRGBColorSpace: 'srgb',
    };
    try {
        const { createTextureTools, createTilePixelSource } = await import('../world-textures.js');
        const pixel = createTilePixelSource();
        const ferramentas = createTextureTools(THREE);
        for (const [nome, tile] of [
            ['chapéu vermelho', TILE.GLOW_MUSHROOM_CAP_RED],
            ['chapéu azul', TILE.GLOW_MUSHROOM_CAP_BLUE],
            ['haste', TILE.GLOW_MUSHROOM_STEM],
        ]) {
            let brilho = 0, saturacao = 0, tons = new Set();
            for (let y = 0; y < TILE_PX; y++) {
                for (let x = 0; x < TILE_PX; x++) {
                    const cor = pixel(tile, x, y);
                    assert.equal(cor.length, 3, `${nome}: pixel sem RGB`);
                    // O fallback de tile não mapeado é magenta puro (§13.2 proíbe
                    // primária estourada, e o teste pegaria o tile esquecido).
                    assert.ok(!(cor[0] > 240 && cor[1] < 20 && cor[2] > 240), `${nome}: magenta de fallback`);
                    for (const canal of cor) {
                        assert.ok(canal >= 0 && canal <= 255, `${nome}: canal fora de 0..255`);
                    }
                    const maior = Math.max(...cor), menor = Math.min(...cor);
                    saturacao = Math.max(saturacao, maior > 0 ? (maior - menor) / maior : 0);
                    brilho += (cor[0] + cor[1] + cor[2]) / 3;
                    tons.add(cor.map(Math.round).join(','));
                }
            }
            brilho /= TILE_PX * TILE_PX;
            // Variação orgânica, sem banding: dezenas de tons num tile de 32×32.
            assert.ok(tons.size >= 12, `${nome}: só ${tons.size} tons (banding)`);
            // Nem preto puro nem branco estourado; a haste é a mais clara das três.
            assert.ok(brilho > 60 && brilho < 235, `${nome}: brilho médio ${brilho.toFixed(0)}`);
            assert.ok(saturacao < 0.9, `${nome}: saturação ${saturacao.toFixed(2)} estourada`);
        }
        // A haste é clara e fria; os chapéus são coloridos e mais escuros que ela.
        const media = tile => {
            let soma = 0;
            for (let y = 0; y < TILE_PX; y++) for (let x = 0; x < TILE_PX; x++) {
                const cor = pixel(tile, x, y);
                soma += (cor[0] + cor[1] + cor[2]) / 3;
            }
            return soma / (TILE_PX * TILE_PX);
        };
        assert.ok(media(TILE.GLOW_MUSHROOM_STEM) > media(TILE.GLOW_MUSHROOM_CAP_RED),
            'a haste precisa ler mais clara que o chapéu');
        assert.ok(media(TILE.GLOW_MUSHROOM_STEM) > media(TILE.GLOW_MUSHROOM_CAP_BLUE),
            'a haste precisa ler mais clara que o chapéu azul');
        // Nenhum dos dois chapéus é cinza: cada um puxa para a sua cor.
        const rubi = pixel(TILE.GLOW_MUSHROOM_CAP_RED, 16, 16);
        assert.ok(rubi[0] > rubi[1] && rubi[0] > rubi[2], 'vermelho sem rubi');
        const cobalto = pixel(TILE.GLOW_MUSHROOM_CAP_BLUE, 16, 16);
        assert.ok(cobalto[2] > cobalto[0] && cobalto[2] > cobalto[1], 'azul sem cobalto');

        // O ícone do item é o modelo desenhado com as mesmas caixas do mundo.
        for (const cor of ['red', 'blue']) {
            const sprite = ferramentas.spritePixels('cave-mushroom', cor);
            assert.equal(sprite.length, TILE_PX, 'ícone na resolução do atlas');
            let cheios = 0, xs = [], ys = [];
            sprite.forEach((linha, y) => linha.forEach((pixelCor, x) => {
                if (!pixelCor) return;
                cheios++; xs.push(x); ys.push(y);
            }));
            assert.ok(cheios > 100, `ícone ${cor} quase vazio (${cheios} pixels)`);
            assert.ok(cheios < TILE_PX * TILE_PX * 0.6, `ícone ${cor} preenche a célula inteira`);
            // Dentro da célula, sem tocar a borda (o atlas não pode vazar).
            assert.ok(Math.min(...xs) > 0 && Math.max(...xs) < TILE_PX - 1, 'ícone encosta na borda em X');
            assert.ok(Math.min(...ys) > 0 && Math.max(...ys) < TILE_PX - 1, 'ícone encosta na borda em Y');
        }
        // As duas cores desenham silhuetas **próprias** no ícone (vermelho robusto,
        // azul esguio): a forma é parte da identidade, não só a cor do chapéu.
        const silhouette = cor => ferramentas.spritePixels('cave-mushroom', cor)
            .map(linha => linha.map(pixelCor => (pixelCor ? 1 : 0)).join('')).join('');
        assert.notEqual(silhouette('red'), silhouette('blue'), 'os dois ícones têm a mesma silhueta');
    } finally {
        delete globalThis.document;
    }
});
