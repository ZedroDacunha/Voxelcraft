import { TreeShapes } from './world-tree-shapes.js';
import { clamp01, hash2, hash3, mulberry32, Noise2D, Noise3D, smoothstep } from './world-math.js';
import {
    CaveGenerator,
    carveCavesForChunk,
    pruneUnsupportedCaveOres,
    pruneFloatingCaveRocks,
    isCavePruneRock,
    isCavePruneWater,
    caveHaloSolid,
    fillCaveHaloColumn,
    caveNeighborKind,
    caveCellHasAir,
    HALO,
    MIN_ANCHORED_COMPONENT_SIZE,
    MAX_PRUNE_PASSES,
    CAVE_CELL_AIR,
    CAVE_CELL_WATER,
    CAVE_CELL_ROCK,
    CAVE_CELL_STRUCTURAL,
} from './world-caves.js';
import { CAVE_ENTRANCE_ROOF_DEPTH, CAVE_ROOF_DEPTH, CHAMBER_CELL_XZ, CHAMBER_CELL_Y, isCaveEntrance } from './world-caves.js';
import {
    CAVE_FEATURE_RULES,
    GLOW_MUSHROOM_VARIANTS,
    columnHasNoSkylight,
    generateCaveFeatures,
    isMushroomAnchorAt,
    mushroomAnchorHash,
    mushroomPocketAt,
    placeMushroomCluster,
    placeSpeleothems,
} from './src/world/world-cave-features.js';
// A morfologia das formações é pura, então o worker a recebe inteira: os seis
// templates (JSON), as regras (JSON) e as funções de sorteio, na ordem em que se
// chamam. Sem elas, main thread e worker divergiriam no porte de cada coluna.
import {
    SPELEOTHEM_RULES,
    SPELEOTHEM_TEMPLATES,
    speleothemCellsFor,
    speleothemMaxPorte,
    speleothemPorteIndex,
    speleothemRollAt,
    speleothemRollFromRun,
    speleothemTemplatesFor,
} from './src/world/world-cave-speleothems.js';
import { COAL_VEIN_CONFIG, OreGenerator } from './world-ore-generation.js';
import {
    DESERT_CACTUS_CHANCE, DESERT_DRY_BUSH_CHANCE,
    DESERT_OASIS_CELL_SIZE, DESERT_OASIS_CHANCE,
    desertCactusHeightAt, desertDryBushAt, desertOasisAt, desertOasisCandidate,
    desertOasisHasWater, desertOasisHeight, desertOasisIsGreen,
} from './src/world/world-desert.js';
import { TerrainGenerator } from './world-terrain.js';

// Monta o código do Web Worker. O worker não recebe imports: cada peça usada
// pelo gerador precisa ser injetada explicitamente. Manter esta lista num
// módulo próprio permite testar a paridade com o gerador da thread principal.
// A poda de pedras flutuantes usa o mesmo halo determinístico nos dois lados:
// se uma destas funções ficar de fora, main thread e worker divergem.
export function createTerrainWorkerSource({ CHUNK_SIZE, WORLD_HEIGHT, TERRAIN_CONFIG }) {
    return [
        `const CHUNK_SIZE = ${CHUNK_SIZE};`,
        `const WORLD_HEIGHT = ${WORLD_HEIGHT};`,
        `const TERRAIN_CONFIG = ${JSON.stringify(TERRAIN_CONFIG)};`,
        `const COAL_VEIN_CONFIG = ${JSON.stringify(COAL_VEIN_CONFIG)};`,
        `const DESERT_OASIS_CELL_SIZE = ${DESERT_OASIS_CELL_SIZE};`,
        `const DESERT_OASIS_CHANCE = ${DESERT_OASIS_CHANCE};`,
        `const DESERT_CACTUS_CHANCE = ${DESERT_CACTUS_CHANCE};`,
        `const DESERT_DRY_BUSH_CHANCE = ${DESERT_DRY_BUSH_CHANCE};`,
        `const CHAMBER_CELL_XZ = ${CHAMBER_CELL_XZ};`,
        `const CHAMBER_CELL_Y = ${CHAMBER_CELL_Y};`,
        `const CAVE_ROOF_DEPTH = ${CAVE_ROOF_DEPTH};`,
        `const CAVE_ENTRANCE_ROOF_DEPTH = ${CAVE_ENTRANCE_ROOF_DEPTH};`,
        `const HALO = ${HALO};`,
        `const MIN_ANCHORED_COMPONENT_SIZE = ${MIN_ANCHORED_COMPONENT_SIZE};`,
        `const MAX_PRUNE_PASSES = ${MAX_PRUNE_PASSES};`,
        `const CAVE_CELL_AIR = ${CAVE_CELL_AIR};`,
        `const CAVE_CELL_WATER = ${CAVE_CELL_WATER};`,
        `const CAVE_CELL_ROCK = ${CAVE_CELL_ROCK};`,
        `const CAVE_CELL_STRUCTURAL = ${CAVE_CELL_STRUCTURAL};`,
        // Decoração subterrânea: as regras entram como um objeto só (JSON) e as
        // funções na ordem em que se chamam, para o worker gerar exatamente as
        // mesmas estalactites, estalagmites e cogumelos que a thread principal.
        `const CAVE_FEATURE_RULES = ${JSON.stringify(CAVE_FEATURE_RULES)};`,
        `const GLOW_MUSHROOM_VARIANTS = ${JSON.stringify(GLOW_MUSHROOM_VARIANTS)};`,
        `const SPELEOTHEM_RULES = ${JSON.stringify(SPELEOTHEM_RULES)};`,
        `const SPELEOTHEM_TEMPLATES = ${JSON.stringify(SPELEOTHEM_TEMPLATES)};`,
        `const clamp01 = ${clamp01.toString()};`,
        `const smoothstep = ${smoothstep.toString()};`,
        mulberry32.toString(),
        hash2.toString(),
        desertOasisCandidate.toString(),
        desertOasisAt.toString(),
        desertOasisHeight.toString(),
        desertOasisHasWater.toString(),
        desertOasisIsGreen.toString(),
        desertCactusHeightAt.toString(),
        desertDryBushAt.toString(),
        Noise2D.toString(),
        hash3.toString(),
        Noise3D.toString(),
        CaveGenerator.toString(),
        pruneUnsupportedCaveOres.toString(),
        isCaveEntrance.toString(),
        isCavePruneRock.toString(),
        isCavePruneWater.toString(),
        fillCaveHaloColumn.toString(),
        caveHaloSolid.toString(),
        caveNeighborKind.toString(),
        caveCellHasAir.toString(),
        pruneFloatingCaveRocks.toString(),
        speleothemTemplatesFor.toString(),
        speleothemCellsFor.toString(),
        speleothemMaxPorte.toString(),
        speleothemPorteIndex.toString(),
        speleothemRollAt.toString(),
        speleothemRollFromRun.toString(),
        placeSpeleothems.toString(),
        columnHasNoSkylight.toString(),
        mushroomAnchorHash.toString(),
        mushroomPocketAt.toString(),
        isMushroomAnchorAt.toString(),
        placeMushroomCluster.toString(),
        generateCaveFeatures.toString(),
        carveCavesForChunk.toString(),
        OreGenerator.toString(),
        TreeShapes.toString(),
        TerrainGenerator.toString(),
        `let workerGenerator = null; let workerSeed = null;`,
        `self.onmessage = ({ data }) => {`,
        `  if (!workerGenerator || workerSeed !== data.seed) {`,
        `    workerGenerator = new TerrainGenerator(data.seed, TERRAIN_CONFIG);`,
        `    workerSeed = data.seed;`,
        `  }`,
        `  const chunk = { cx: data.cx, cz: data.cz, data: new Uint8Array(CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT), maxY: 0 };`,
        `  workerGenerator.fill(chunk);`,
        `  self.postMessage({ jobId: data.jobId, cx: data.cx, cz: data.cz, maxY: chunk.maxY, data: chunk.data.buffer }, [chunk.data.buffer]);`,
        `};`,
    ].join('\n');
}
