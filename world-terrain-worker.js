import { TreeShapes } from './world-tree-shapes.js';
import { clamp01, hash2, hash3, mulberry32, Noise2D, Noise3D, smoothstep } from './world-math.js';
import { CaveGenerator, carveCavesForChunk, pruneUnsupportedCaveOres, pruneFloatingCaveRocks, isCavePruneRock, visitCavePruneNeighbor, MAX_COMPONENT_CHECK } from './world-caves.js';
import { CHAMBER_CELL_XZ, CHAMBER_CELL_Y } from './world-caves.js';
import { COAL_VEIN_CONFIG, OreGenerator } from './world-ore-generation.js';
import { TerrainGenerator } from './world-terrain.js';

// Monta o código do Web Worker. O worker não recebe imports: cada peça usada
// pelo gerador precisa ser injetada explicitamente. Manter esta lista num
// módulo próprio permite testar a paridade com o gerador da thread principal.
export function createTerrainWorkerSource({ CHUNK_SIZE, WORLD_HEIGHT, TERRAIN_CONFIG }) {
    return [
        `const CHUNK_SIZE = ${CHUNK_SIZE};`,
        `const WORLD_HEIGHT = ${WORLD_HEIGHT};`,
        `const TERRAIN_CONFIG = ${JSON.stringify(TERRAIN_CONFIG)};`,
        `const COAL_VEIN_CONFIG = ${JSON.stringify(COAL_VEIN_CONFIG)};`,
        `const CHAMBER_CELL_XZ = ${CHAMBER_CELL_XZ};`,
        `const CHAMBER_CELL_Y = ${CHAMBER_CELL_Y};`,
        `const MAX_COMPONENT_CHECK = ${MAX_COMPONENT_CHECK};`,
        `const clamp01 = ${clamp01.toString()};`,
        `const smoothstep = ${smoothstep.toString()};`,
        mulberry32.toString(),
        hash2.toString(),
        Noise2D.toString(),
        hash3.toString(),
        Noise3D.toString(),
        CaveGenerator.toString(),
        pruneUnsupportedCaveOres.toString(),
        isCavePruneRock.toString(),
        visitCavePruneNeighbor.toString(),
        pruneFloatingCaveRocks.toString(),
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
