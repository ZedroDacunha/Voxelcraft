import assert from 'node:assert/strict';
import * as THREE from '../../vendor/three/three.module.js';
import * as catalog from '../../world-catalog.js';
import * as orientation from '../../world-block-orientation.js';
import * as buffers from '../../world-mesh-buffers.js';
import { FACES, faceNaBordaDaCelula } from '../../world-faces.js';
import { hash2 } from '../../world-math.js';
import { bedColor, bedPart, bedShapes } from '../../world-bed.js';
import { woodDoorShape } from '../../world-door.js';
import { createWaterSystemClass } from '../../world-water.js';
import { TerrainGenerator } from '../../world-terrain.js';
import { CHUNK_SIZE, WORLD_HEIGHT } from '../../world-save-settings.js';
import { chunkKey, idx } from '../../world-grid.js';
import { NO_SHAPES, doorPartShape, variantTile } from '../../src/world/world-geometry.js';
import { displayFurnaceFuel } from '../../world-furnace-rules.js';
import { ACTIVE_FURNACE_LIGHT, BLOCK_LIGHT_GAIN, BLOCK_LIGHT_MAX, BIOME, TREE_CHANCE_FOREST, TREE_CHANCE_PLAINS } from '../../src/world/world-constants.js';
import { section, sectionIn, worldFixture } from './world-fixture.mjs';
import { sandConnectionMaskAt } from '../../src/world/world-mesher.js';

const { BLOCKS, ID } = catalog;
const WaterSystem = createWaterSystemClass({ THREE, BLOCKS, ID, WORLD_HEIGHT });
// TERRAIN_CONFIG mora em game.js; `class Chunk` foi para game-world-session.js
// na modularização do núcleo. O fixture compila exatamente esses dois trechos
// (nada de imports, que o `new Function` não aceita).
const declarations = [
    // TERRAIN_CONFIG agora vive no game-state.js (raiz do grafo).
    sectionIn('src/core/game-state.js', 'export const TERRAIN_CONFIG', '\nexport const HAND_BASE')
        .replace(/^export /gm, ''),
    sectionIn('src/core/game-world-session.js', 'class Chunk {', 'class World {'),
].join('\n');

export function meshBytes(seed, { inspectGeometry = null } = {}) {
    const furnaces = new Map(), openChests = new Set();
    const bindings = { ...catalog, ...orientation, ...buffers, THREE, WaterSystem, TerrainGenerator,
        FACES, faceNaBordaDaCelula, hash2, bedColor, bedPart, bedShapes, woodDoorShape, furnaces, openChests,
        WATER_LEVEL: 26, doorPartShape, variantTile, displayFurnaceFuel, BIOME, TREE_CHANCE_FOREST, TREE_CHANCE_PLAINS,
        NO_SHAPES, ACTIVE_FURNACE_LIGHT, BLOCK_LIGHT_GAIN, BLOCK_LIGHT_MAX };
    const world = worldFixture(bindings, declarations);
    const cx = seed === 42 ? -1 : 2, cz = -1;
    Object.assign(world, { scene: new THREE.Scene(), meshScratch: {}, water: new WaterSystem(null),
        blockFacings: new orientation.BlockFacingStore(), sandConnectionMaskAt });
    const { Chunk, generator } = new Function('TerrainGenerator', 'CHUNK_SIZE', 'WORLD_HEIGHT', 'WATER_LEVEL', 'ID', 'seed', 'BIOME', 'TREE_CHANCE_FOREST', 'TREE_CHANCE_PLAINS',
        declarations + '\nreturn { Chunk, generator: new TerrainGenerator(seed, TERRAIN_CONFIG) };'
    )(TerrainGenerator, CHUNK_SIZE, WORLD_HEIGHT, 26, ID, seed, BIOME, TREE_CHANCE_FOREST, TREE_CHANCE_PLAINS);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        const c = new Chunk(cx + dx, cz + dz);
        generator.fill(c);
        for (let i = 0; i < c.data.length; i++) {
            c.skyLight[i] = (i + seed) % 16;
            c.blockLight[i] = (i + dx + dz + seed) % 13;
        }
        world.chunks.set(chunkKey(c.cx, c.cz), c);
    }
    const chunk = world.getChunk(cx, cz);
    const y = WORLD_HEIGHT - 3;
    const set = (x, dy, z, id) => { chunk.data[idx(x, y + dy, z)] = id; };
    set(0, 0, 6, ID.WATER); set(1, 0, 6, ID.WATER_FLOW_7);
    set(15, 0, 9, ID.LEAVES); set(14, 0, 9, ID.LEAVES);
    set(3, 0, 6, ID.TORCH_WALL_XN);
    set(5, 0, 6, ID.WOOD_DOOR_BOTTOM); set(5, 1, 6, ID.WOOD_DOOR_TOP);
    set(8, 0, 6, ID.BED_FOOT); set(8, 0, 7, ID.BED_HEAD);
    set(10, 0, 6, ID.SAND); set(11, 0, 6, ID.SAND);
    set(12, 0, 6, ID.FURNACE); set(13, 0, 6, ID.CHEST);
    const key = x => `${cx * CHUNK_SIZE + x},${y},${cz * CHUNK_SIZE + 6}`;
    furnaces.set(key(12), { burn: 15 });
    openChests.add(key(13));
    // Entidade cadente ocupa o lugar visual; a célula estática de origem é ar.
    if (seed !== 42) set(11, 0, 6, 0);
    chunk.maxY = Math.max(chunk.maxY, y + 1);
    let torchCells;
    world.placedTorches = { sync(c, cells) { assert.equal(c, chunk); torchCells = cells; } };
    world.meshChunk(chunk);
    assert.deepEqual(torchCells, [[3, y, 6, ID.TORCH_WALL_XN]]);

    const bytes = [];
    const { geometry } = chunk.mesh;
    inspectGeometry?.(geometry);
    // A face direita da areia restante deve existir quando a vizinha se desprende.
    const pos = geometry.attributes.position, norm = geometry.attributes.normal;
    let exposed = 0;
    for (let i = 0; i < pos.count; i++) {
        if (pos.getX(i) === 11 && pos.getY(i) >= y && pos.getY(i) <= y + 1 &&
            pos.getZ(i) >= 6 && pos.getZ(i) <= 7 && norm.getX(i) === 1) exposed++;
    }
    assert.equal(exposed, seed === 137 ? 4 : 0, 'face de contato da areia após desprendimento');
    bytes.push(Buffer.from(JSON.stringify(geometry.groups) + '\n'));
    for (const [name, attr] of Object.entries({ ...geometry.attributes, index: geometry.index })) {
        // O golden histórico verifica todos os atributos anteriores byte a
        // byte. A nova máscara é verificada separadamente em sand-connection.
        if(name==='sandConnection')continue;
        const a = attr.array;
        bytes.push(Buffer.from(`${name}:${a.constructor.name}:${attr.itemSize}:${a.length}\n`),
            Buffer.from(a.buffer, a.byteOffset, a.byteLength));
    }
    return Buffer.concat(bytes);
}
