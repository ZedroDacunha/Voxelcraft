import test from 'node:test';
import assert from 'node:assert/strict';

import { BLOCKS, ID, ITEMS, RECIPES, TILE, matchRecipe } from '../world-catalog.js';
import { Inventory } from '../src/inventory/inventory-model.js';
import { CHUNK_SIZE, WORLD_HEIGHT } from '../world-save-settings.js';
import { BIOME, TREE_CHANCE_FOREST, TREE_CHANCE_PLAINS, WATER_LEVEL } from '../src/world/world-constants.js';
import { TerrainGenerator, findSpawn } from '../world-terrain.js';
import { isCavePruneRock } from '../world-caves.js';
import {
    DESERT_CACTUS_TOUCH_DAMAGE,
    DESERT_CACTUS_TOUCH_INTERVAL,
    DESERT_OASIS_CELL_SIZE,
    advanceCactusContact,
    cactusContactAt,
    desertCactusHeightAt,
    desertDryBushAt,
    desertOasisAt,
    desertOasisCandidate,
    desertOasisHasWater,
    desertOasisHeight,
    desertOasisIsGreen,
    isDesertFeatureBlock,
    supportsCactus,
} from '../src/world/world-desert.js';
import {
    cactusBottomPixel,
    cactusPixel,
    cactusTopPixel,
    dryBushPixel,
    sandstonePixel,
} from '../src/textures/block-textures.js';
import { createTilePixelSource } from '../world-textures.js';

const CONFIG = Object.freeze({
    CHUNK_SIZE,
    WORLD_HEIGHT,
    WATER_LEVEL,
    ID,
    BIOME,
    TREE_CHANCE_FOREST,
    TREE_CHANCE_PLAINS,
});

function generatorFor(seed = 12345) {
    return new TerrainGenerator(seed, CONFIG);
}

function firstOasis(generator) {
    for (let cellX = -12; cellX <= 12; cellX++) {
        for (let cellZ = -12; cellZ <= 12; cellZ++) {
            const oasis = desertOasisCandidate(cellX, cellZ, generator, WATER_LEVEL, BIOME.DESERT);
            if (oasis) return { cellX, cellZ, ...oasis };
        }
    }
    return null;
}

function chunkFor(generator, cx, cz) {
    const chunk = {
        cx,
        cz,
        maxY: 0,
        data: new Uint8Array(CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT),
    };
    generator.fill(chunk);
    return chunk;
}

function count(data, type) {
    let total = 0;
    for (const block of data) if (block === type) total++;
    return total;
}

test('os IDs persistidos do deserto são novos, únicos e cabem no Uint8Array', () => {
    assert.deepEqual([ID.SAND, ID.GRAVEL, ID.MUTTON, ID.COOKED_MUTTON, ID.GLOW_MUSHROOM,
        ID.RED_GLOW_MUSHROOM, ID.BLUE_GLOW_MUSHROOM], [15, 18, 100, 101, 150, 153, 154]);
    const desertIds = [ID.SANDSTONE, ID.CACTUS, ID.DRY_BUSH];
    assert.equal(new Set(desertIds).size, desertIds.length);
    assert.ok(desertIds.every(id => Number.isInteger(id) && id >= 0 && id <= 255));
    assert.deepEqual([...new Uint8Array(desertIds)], desertIds,
        'nenhum byte é truncado ao gravar os blocos');
    assert.ok(desertIds.every(id => BLOCKS[id]), 'cada ID tem bloco no catálogo');
    assert.ok(ITEMS[ID.SANDSTONE] && ITEMS[ID.CACTUS], 'arenito e cacto são itens colocáveis');
    assert.equal(ITEMS[ID.DRY_BUSH], undefined, 'o arbusto é decoração, não um bloco coletável');
});

test('arenito tem receita 2×2 e os recursos do deserto conservam a colisão esperada', () => {
    const inventory = new Inventory(9);
    for (const slot of [0, 1, 3, 4]) inventory.slots[slot] = { id: ID.SAND, count: 1 };
    assert.deepEqual(matchRecipe(inventory, 3), { id: ID.SANDSTONE, count: 1 });
    assert.ok(RECIPES.some(recipe => recipe.result === ID.SANDSTONE));
    assert.equal(BLOCKS[ID.SANDSTONE].tiles.top, TILE.SANDSTONE_TOP);
    assert.equal(BLOCKS[ID.CACTUS].render, 'instanced');
    assert.equal(BLOCKS[ID.CACTUS].solid, true, 'cacto bloqueia o movimento');
    assert.equal(BLOCKS[ID.DRY_BUSH].solid, false, 'arbusto não bloqueia o movimento');
});

test('cavernas reconhecem o arenito como rocha estrutural sem classificar areia', () => {
    assert.equal(isCavePruneRock(ID.SANDSTONE, ID), true);
    assert.equal(isCavePruneRock(ID.STONE, ID), true);
    assert.equal(isCavePruneRock(ID.SAND, ID), false);
});

test('candidatos de oásis, alturas e zonas de água/verde são determinísticos', () => {
    assert.equal(DESERT_OASIS_CELL_SIZE, 64);
    const generator = generatorFor();
    const candidate = firstOasis(generator);
    assert.ok(candidate, 'a seed de teste contém um oásis válido');
    assert.deepEqual(
        desertOasisCandidate(candidate.cellX, candidate.cellZ, generator, WATER_LEVEL, BIOME.DESERT),
        (({ cellX, cellZ, ...oasis }) => oasis)(candidate),
    );

    const wx = Math.floor(candidate.x), wz = Math.floor(candidate.z);
    assert.equal(generator.biomeAt(wx, wz), BIOME.DESERT);
    const oasis = desertOasisAt(wx, wz, generator, WATER_LEVEL, BIOME.DESERT);
    assert.ok(oasis && oasis.distance < 1, 'o centro amostrado pertence ao candidato');
    assert.ok(desertOasisHasWater({ ...oasis, distance: 0 }));
    assert.equal(desertOasisHasWater({ ...oasis, distance: oasis.waterRadius + 0.1 }), false);
    assert.ok(desertOasisIsGreen({ ...oasis, distance: oasis.waterRadius + 2 }));
    assert.equal(desertOasisIsGreen({ ...oasis, distance: oasis.radius }), false);

    const natural = generator.heightFrom(generator.baseHeightAt(wx, wz), generator.riverStrengthAt(wx, wz));
    assert.ok(desertOasisHeight(natural, oasis) < natural, 'o leito fica abaixo da duna natural');
    assert.equal(generator.heightAt(wx, wz), desertOasisHeight(natural, oasis));
    assert.equal(generator.columnSummary(wx, wz).height, generator.heightAt(wx, wz));
});

test('fill coloca água no centro do oásis e mantém areia na margem', () => {
    const generator = generatorFor();
    const oasis = firstOasis(generator);
    assert.ok(oasis);
    const wx = Math.floor(oasis.x), wz = Math.floor(oasis.z);
    const cx = Math.floor(wx / CHUNK_SIZE), cz = Math.floor(wz / CHUNK_SIZE);
    const chunk = chunkFor(generator, cx, cz);
    const lx = wx - cx * CHUNK_SIZE, lz = wz - cz * CHUNK_SIZE;
    const h = generator.heightAt(wx, wz);
    const index = lx + lz * CHUNK_SIZE + h * CHUNK_SIZE * CHUNK_SIZE;
    assert.equal(chunk.data[index], ID.SAND, 'o anel costeiro conserva areia');
    assert.ok(h < oasis.waterTop);
    assert.equal(chunk.data[index + CHUNK_SIZE * CHUNK_SIZE], ID.WATER,
        'o nível do oásis é preenchido na geração do chunk');
});

test('o chunk de deserto gera arenito, cactos e arbustos secos de forma estável', () => {
    const generator = generatorFor();
    const desert = chunkFor(generator, -14, -38);
    assert.ok(count(desert.data, ID.SANDSTONE) > 0);
    assert.ok(count(desert.data, ID.CACTUS) > 0);
    assert.ok(count(desert.data, ID.DRY_BUSH) > 0);
    assert.ok(isDesertFeatureBlock(ID.CACTUS, ID));
    assert.ok(isDesertFeatureBlock(ID.DRY_BUSH, ID));
    assert.equal(isDesertFeatureBlock(ID.SANDSTONE, ID), false);
});

test('suporte e altura de cacto são determinísticos e aceitam arenito', () => {
    assert.equal(supportsCactus(ID.SAND, ID), true);
    assert.equal(supportsCactus(ID.SANDSTONE, ID), true);
    assert.equal(supportsCactus(ID.CACTUS, ID), true);
    assert.equal(supportsCactus(ID.STONE, ID), false);

    let found = false;
    for (let z = -100; z <= 100 && !found; z++) for (let x = -100; x <= 100; x++) {
        const height = desertCactusHeightAt(x, z, 12345);
        assert.equal(height, desertCactusHeightAt(x, z, 12345));
        assert.ok(height >= 0 && height <= 4);
        if (height > 0) { found = true; break; }
    }
    assert.ok(found, 'a distribuição de teste inclui cacto');
    assert.equal(desertDryBushAt(17, -29, 12345), desertDryBushAt(17, -29, 12345));
});

test('contato com cacto causa dano imediato e respeita intervalo e saída', () => {
    const cactusWorld = {
        getBlock: (x, y, z) => x === 2 && y === 10 && z === 0 ? ID.CACTUS : 0,
    };
    const emptyWorld = { getBlock: () => 0 };
    const player = { x: 1.7, y: 10, z: 0.5 };
    const state = { remaining: 0, separation: 0, touching: false };
    assert.ok(cactusContactAt(cactusWorld, player, 1.8, ID.CACTUS));
    assert.equal(advanceCactusContact(state, cactusWorld, player, 1.8, 0.016, { cactusId: ID.CACTUS }),
        DESERT_CACTUS_TOUCH_DAMAGE);
    assert.equal(state.remaining, DESERT_CACTUS_TOUCH_INTERVAL);
    assert.equal(advanceCactusContact(state, cactusWorld, player, 1.8, 0.89, { cactusId: ID.CACTUS }), 0);
    assert.equal(advanceCactusContact(state, cactusWorld, player, 1.8, 0.02, { cactusId: ID.CACTUS }),
        DESERT_CACTUS_TOUCH_DAMAGE);
    assert.equal(advanceCactusContact(state, emptyWorld, player, 1.8, 0.2, { cactusId: ID.CACTUS }), 0);
    assert.equal(state.touching, false, 'o estado limpa depois de sair do contato');
    assert.equal(advanceCactusContact(state, cactusWorld, player, 1.8, 0.016, { cactusId: ID.CACTUS }),
        DESERT_CACTUS_TOUCH_DAMAGE);
});

test('findSpawn evita o deserto', () => {
    const generator = generatorFor(12345);
    const spawn = findSpawn(generator, CONFIG);
    assert.notEqual(generator.biomeAt(Math.floor(spawn.x), Math.floor(spawn.z)), BIOME.DESERT);
    assert.equal(spawn.y, generator.heightAt(Math.floor(spawn.x), Math.floor(spawn.z)) + 1);
});

test('as texturas do deserto variam e repetem sem costura', () => {
    const pixels = [sandstonePixel, cactusPixel, cactusTopPixel, cactusBottomPixel, dryBushPixel];
    for (const pixel of pixels) {
        for (let coordinate = 0; coordinate < 32; coordinate++) {
            assert.deepEqual(pixel(coordinate, 0), pixel(coordinate, 32));
            assert.deepEqual(pixel(0, coordinate), pixel(32, coordinate));
        }
        const colors = new Set();
        for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
            const color = pixel(x, y);
            assert.equal(color.length, 3);
            assert.ok(color.every(channel => Number.isInteger(channel) && channel >= 0 && channel <= 255));
            colors.add(color.join(','));
        }
        assert.ok(colors.size > 4, 'a textura não é um preenchimento plano');
    }
    const tiles = createTilePixelSource();
    for (const tile of [
        TILE.SANDSTONE, TILE.SANDSTONE_TOP, TILE.CACTUS, TILE.CACTUS_SIDE_X_POS,
        TILE.CACTUS_TOP, TILE.CACTUS_SIDE_Z_NEG, TILE.CACTUS_SIDE_X_NEG,
        TILE.CACTUS_BOTTOM, TILE.DRY_BUSH,
    ]) {
        const color = tiles(tile, 8, 12);
        assert.ok(Array.isArray(color) && color.length >= 3, `tile ${tile} está ligado ao atlas`);
    }
});
