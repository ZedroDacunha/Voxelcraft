// game.js inicia DOM e WebGL ao importar. Compila a classe original em Node,
// com as mesmas dependências de grade, sem inicializar a interface do jogo.
import { readFileSync } from 'node:fs';
import { chunkKey, floorDiv, idx } from '../../world-grid.js';
import { CHUNK_SIZE, WORLD_HEIGHT } from '../../world-save-settings.js';

import { extractChunkMeshSnapshot,buildChunkMeshBuffers,markChunkDirty,compareMeshPriority,createDirtyMeshSelector,createMeshFrameBudget,MAX_MESH_UPLOADS_PER_FRAME,MESH_UPLOAD_BUDGET_MS } from '../../src/world/world-mesher.js';
// A decoração de caverna é módulo puro (sem DOM/THREE), então entra direto no
// escopo do fixture: `finishGeneratedChunk` e `refreshChunkDecorations` a usam.
import { canPlantGlowMushroom, glowMushroomPlacement, glowMushroomVariantAt, glowMushroomVariantOfBlock, isCaveFeatureBlock, isGlowMushroom, supportsGlowMushroom } from '../../src/world/world-cave-features.js';
// Os espeleotemas também: `refreshChunkDecorations` reconstitui o porte de cada
// formação com estas funções, e `refreshDecorationLight` reempacota a luz.
import { averageSpeleothemLight, isSpeleothemExtension, packInstanceLight, speleothemBatchKey, speleothemCellWeights, speleothemGrowthDirection, speleothemPartnerCell, speleothemRollFromRun, speleothemRunBounds } from '../../src/world/world-cave-speleothems.js';
// A amostragem de luz da formação usa o mesmo peso de oclusão do mesher.
import { voxelOcclusionWeight, readRgbLightCell, syncChunkRgbLighting, getBlockLightEmission } from '../../src/world/world-lighting.js';
import { BLOCKS, ID } from '../../src/world/world-catalog.js';
import { updateSpeleothemLighting } from '../../src/world/world-cave-speleothems-render.js';
import { updateChunkGeometry } from '../../world-mesh-buffers.js';
import { buildLightRegions, propagateBlockLightSpectrum, rebuildLocalBlockLight } from '../../world-light-region.js';
import { blockLightSource } from '../../world-light-spectrum.js';

const source = readFileSync(new URL('../../src/core/game.js', import.meta.url), 'utf8');
export function section(from, until) {
    const start = source.indexOf(from);
    const end = source.indexOf(until, start + from.length);
    if (start < 0 || end < 0) throw new Error(`Trecho de game.js não encontrado: ${from}`);
    return source.slice(start, end);
}

export function worldFixture(bindings = {}, declarations = '') {
    const scope = { chunkKey, floorDiv, idx, CHUNK_SIZE, WORLD_HEIGHT, RENDER_DISTANCE: 2, extractChunkMeshSnapshot,buildChunkMeshBuffers,markChunkDirty,compareMeshPriority,createDirtyMeshSelector,createMeshFrameBudget,MAX_MESH_UPLOADS_PER_FRAME,MESH_UPLOAD_BUDGET_MS,updateChunkGeometry,rebuildLocalBlockLight,buildLightRegions,propagateBlockLightSpectrum,blockLightSource,canPlantGlowMushroom,glowMushroomPlacement,glowMushroomVariantAt,glowMushroomVariantOfBlock,isCaveFeatureBlock,isGlowMushroom,supportsGlowMushroom,isSpeleothemExtension,packInstanceLight,speleothemBatchKey,speleothemGrowthDirection,speleothemPartnerCell,speleothemRollFromRun,speleothemRunBounds,averageSpeleothemLight,speleothemCellWeights,voxelOcclusionWeight,readRgbLightCell,syncChunkRgbLighting,getBlockLightEmission,BLOCKS,ID,updateSpeleothemLighting,...bindings };
    const World = new Function(...Object.keys(scope), `"use strict";\n${declarations}\nreturn ${section('class World {', '// =====')}`)(...Object.values(scope));
    return Object.assign(Object.create(World.prototype), {
        sightRevision: 0, chunks: new Map(), dirty: new Set(), lightDirty: new Set(), localLightDirty: new Map(), lightSourceChunks: new Set(),
        decorationsByChunk: new Map(), fallingSandAnimations: [], edits: new Map(),
    });
}
