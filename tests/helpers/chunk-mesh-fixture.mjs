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
import { bedHandGeometry } from '../../world-bed-hand.js';
import { createMesher } from '../../src/world/world-mesher.js';
import { NO_ORIENTATION, NO_SHAPES, TORCH_PARTS, doorPartShape, variantTile } from '../../src/world/world-geometry.js';
import { ACTIVE_FURNACE_LIGHT, BLOCK_LIGHT_GAIN, BLOCK_LIGHT_MAX, BIOME, TREE_CHANCE_FOREST, TREE_CHANCE_PLAINS } from '../../src/world/world-constants.js';
import { section, worldFixture } from './world-fixture.mjs';

const { BLOCKS, ID, atlasUV, ATLAS_UV_PAD_PX } = catalog;
const WaterSystem = createWaterSystemClass({ THREE, BLOCKS, ID, WORLD_HEIGHT });
// buildTorchFlameGeometry vive no mesher (src/world/world-mesher.js); o fixture
// desempenha a factory com a THREE e as tabelas, como o game.js faz.
const mesher = createMesher(THREE, {
    BLOCKS, FACES, atlasUV, ATLAS_UV_PAD_PX, tileForBlockFace: orientation.tileForBlockFace,
    DEFAULT_BLOCK_FACING: orientation.DEFAULT_BLOCK_FACING, bedHandGeometry,
});
const declarations = [
    section('const TERRAIN_CONFIG', 'const worldClouds'),
].join('\n');

export function meshBytes(seed) {
    const furnaces = new Map(), openChests = new Set();
    const bindings = { ...catalog, ...orientation, ...buffers, THREE, WaterSystem, TerrainGenerator,
        FACES, faceNaBordaDaCelula, hash2, bedColor, bedPart, bedShapes, woodDoorShape, furnaces, openChests,
        WATER_LEVEL: 26, TORCH_PARTS, doorPartShape, variantTile, BIOME, TREE_CHANCE_FOREST, TREE_CHANCE_PLAINS,
        NO_SHAPES, NO_ORIENTATION, ACTIVE_FURNACE_LIGHT, BLOCK_LIGHT_GAIN, BLOCK_LIGHT_MAX,
        buildTorchFlameGeometry: mesher.buildTorchFlameGeometry };
    const world = worldFixture(bindings, declarations);
    const cx = seed === 42 ? -1 : 2, cz = -1;
    Object.assign(world, { scene: new THREE.Scene(), meshScratch: {}, water: new WaterSystem(null),
        animatedSandTargets: new Set(), blockFacings: new orientation.BlockFacingStore() });
    const { Chunk, generator } = new Function('TerrainGenerator', 'CHUNK_SIZE', 'WORLD_HEIGHT', 'WATER_LEVEL', 'ID', 'seed', 'BIOME', 'TREE_CHANCE_FOREST', 'TREE_CHANCE_PLAINS',
        section('const TERRAIN_CONFIG', 'const worldClouds') + '\nreturn { Chunk, generator: new TerrainGenerator(seed, TERRAIN_CONFIG) };'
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
    if (seed !== 42) world.animatedSandTargets.add(key(11));
    chunk.maxY = Math.max(chunk.maxY, y + 1);
    world.meshChunk(chunk);

    const bytes = [];
    for (const { geometry } of [chunk.mesh, chunk.flameMesh]) {
        bytes.push(Buffer.from(JSON.stringify(geometry.groups) + '\n'));
        for (const [name, attr] of Object.entries({ ...geometry.attributes, index: geometry.index })) {
            const a = attr.array;
            bytes.push(Buffer.from(`${name}:${a.constructor.name}:${attr.itemSize}:${a.length}\n`),
                Buffer.from(a.buffer, a.byteOffset, a.byteLength));
        }
    }
    return Buffer.concat(bytes);
}
