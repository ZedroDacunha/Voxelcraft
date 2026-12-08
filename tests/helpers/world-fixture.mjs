// game.js inicia DOM e WebGL ao importar. Compila a classe original em Node,
// com as mesmas dependências de grade, sem inicializar a interface do jogo.
import { readFileSync } from 'node:fs';
import { chunkKey, floorDiv, idx } from '../../world-grid.js';
import { CHUNK_SIZE, WORLD_HEIGHT } from '../../world-save-settings.js';

import { extractChunkMeshSnapshot,buildChunkMeshBuffers,markChunkDirty,compareMeshPriority,createDirtyMeshSelector,createMeshFrameBudget,MAX_MESH_UPLOADS_PER_FRAME,MESH_UPLOAD_BUDGET_MS } from '../../src/world/world-mesher.js';
// A decoração de caverna é módulo puro (sem DOM/THREE), então entra direto no
// escopo do fixture: `finishGeneratedChunk` e `refreshChunkDecorations` a usam.
import { CAVE_SPIRE_VARIANTS, canPlantGlowMushroom, caveSpireVariantAt, glowMushroomVariantAt, isCaveFeatureBlock, supportsGlowMushroom } from '../../src/world/world-cave-features.js';
import { updateChunkGeometry } from '../../world-mesh-buffers.js';
import { rebuildLocalBlockLight } from '../../world-light-region.js';

const source = readFileSync(new URL('../../src/core/game.js', import.meta.url), 'utf8');
export function section(from, until) {
    const start = source.indexOf(from);
    const end = source.indexOf(until, start + from.length);
    if (start < 0 || end < 0) throw new Error(`Trecho de game.js não encontrado: ${from}`);
    return source.slice(start, end);
}

export function worldFixture(bindings = {}, declarations = '') {
    const scope = { chunkKey, floorDiv, idx, CHUNK_SIZE, WORLD_HEIGHT, RENDER_DISTANCE: 2, extractChunkMeshSnapshot,buildChunkMeshBuffers,markChunkDirty,compareMeshPriority,createDirtyMeshSelector,createMeshFrameBudget,MAX_MESH_UPLOADS_PER_FRAME,MESH_UPLOAD_BUDGET_MS,updateChunkGeometry,rebuildLocalBlockLight,CAVE_SPIRE_VARIANTS,canPlantGlowMushroom,caveSpireVariantAt,glowMushroomVariantAt,isCaveFeatureBlock,supportsGlowMushroom,...bindings };
    const World = new Function(...Object.keys(scope), `"use strict";\n${declarations}\nreturn ${section('class World {', '// =====')}`)(...Object.values(scope));
    return Object.assign(Object.create(World.prototype), {
        sightRevision: 0, chunks: new Map(), dirty: new Set(), lightDirty: new Set(), localLightDirty: new Map(), lightSourceChunks: new Set(),
        decorationsByChunk: new Map(), fallingSandAnimations: [], edits: new Map(),
    });
}
