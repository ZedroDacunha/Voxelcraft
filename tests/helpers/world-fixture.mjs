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
import { isLightTransparentDecoration, voxelOcclusionWeight, readRgbLightCell, syncChunkRgbLighting, getBlockLightEmission } from '../../src/world/world-lighting.js';
import { BLOCKS, ID } from '../../src/world/world-catalog.js';
import { updateSpeleothemLighting } from '../../src/world/world-cave-speleothems-render.js';
import { createDesertFeatureAssets, createDesertFeatureGeometry } from '../../src/world/world-desert-render.js';
import { advanceCactusContact, isDesertFeatureBlock, supportsCactus, supportsCactusContactShadow } from '../../src/world/world-desert.js';
import { hash2 } from '../../world-math.js';
import { updateChunkGeometry } from '../../world-mesh-buffers.js';
import { buildLightRegions, propagateBlockLightSpectrum, rebuildLocalBlockLight } from '../../world-light-region.js';
import { blockLightSource } from '../../world-light-spectrum.js';
import { CACTUS_CONTACT_SHADOW_SIZE, CONTACT_SHADOW_OFFSET } from '../../world-contact-shadows.js';

// A modularização de 2026-12-11 levou `class World` para game-world-session.js.
// O fixture compila o mesmo código, só que lido do módulo onde ele vive agora.
import { CORE_FILES } from './core-source.mjs';
const source = CORE_FILES
    .map(file => readFileSync(new URL('../../' + file, import.meta.url), 'utf8'))
    .join('\n');
export function section(from, until) {
    const start = source.indexOf(from);
    const end = source.indexOf(until, start + from.length);
    if (start < 0 || end < 0) throw new Error(`Trecho de game.js não encontrado: ${from}`);
    return source.slice(start, end);
}

// Trechos que atravessam arquivos do núcleo (ex.: TERRAIN_CONFIG vive no game.js
// e Chunk no game-world-session.js): monta a partir de cada arquivo separado,
// para que a modularização não esconda nenhum pedaço do código compilado.
export function coreFileSource(file) {
    return readFileSync(new URL('../../' + file, import.meta.url), 'utf8');
}
export function sectionIn(file, from, until) {
    const text = coreFileSource(file);
    const start = text.indexOf(from);
    const end = text.indexOf(until, start + from.length);
    if (start < 0 || end < 0) throw new Error(`Trecho ${from} não encontrado em ${file}`);
    return text.slice(start, end);
}
export function sectionAcross(fromFile, from, toFile, until) {
    const a = coreFileSource(fromFile);
    const b = coreFileSource(toFile);
    const start = a.indexOf(from);
    if (start < 0) throw new Error(`Trecho ${from} não encontrado em ${fromFile}`);
    const end = b.indexOf(until);
    if (end < 0) throw new Error(`Trecho ${until} não encontrado em ${toFile}`);
    return a.slice(start) + '\n' + b.slice(0, end);
}

// `class World { ... }` com o fechamento real da classe (o código foi extraído do
// game.js, onde a seção terminava num comentário; agora a classe vive num módulo
// próprio e o fim é a última chave do arquivo antes dos setters).
export function worldClassSource() {
    const start = source.indexOf('class World {');
    if (start < 0) throw new Error('classe World não encontrada no núcleo');
    const marker = '\n// Escritas vindas de fora:';
    const stop = source.indexOf(marker, start);
    return source.slice(start, stop < 0 ? undefined : stop);
}

export function worldFixture(bindings = {}, declarations = '') {
    const scope = { chunkKey, floorDiv, idx, CHUNK_SIZE, WORLD_HEIGHT, CACTUS_CONTACT_SHADOW_SIZE, CONTACT_SHADOW_OFFSET, RENDER_DISTANCE: 2, extractChunkMeshSnapshot,buildChunkMeshBuffers,markChunkDirty,compareMeshPriority,createDirtyMeshSelector,createMeshFrameBudget,MAX_MESH_UPLOADS_PER_FRAME,MESH_UPLOAD_BUDGET_MS,updateChunkGeometry,rebuildLocalBlockLight,buildLightRegions,propagateBlockLightSpectrum,blockLightSource,canPlantGlowMushroom,glowMushroomPlacement,glowMushroomVariantAt,glowMushroomVariantOfBlock,isCaveFeatureBlock,isGlowMushroom,supportsGlowMushroom,isSpeleothemExtension,packInstanceLight,speleothemBatchKey,speleothemGrowthDirection,speleothemPartnerCell,speleothemRollFromRun,speleothemRunBounds,averageSpeleothemLight,speleothemCellWeights,isLightTransparentDecoration,voxelOcclusionWeight,readRgbLightCell,syncChunkRgbLighting,getBlockLightEmission,createDesertFeatureAssets,createDesertFeatureGeometry,advanceCactusContact,isDesertFeatureBlock,supportsCactus,supportsCactusContactShadow,hash2,BLOCKS,ID,updateSpeleothemLighting,...bindings };
    const World = new Function(...Object.keys(scope), `"use strict";\n${declarations}\nreturn ${worldClassSource()}`)(...Object.values(scope));
    return Object.assign(Object.create(World.prototype), {
        sightRevision: 0, chunks: new Map(), dirty: new Set(), lightDirty: new Set(), localLightDirty: new Map(), lightSourceChunks: new Set(),
        decorationsByChunk: new Map(), fallingSandAnimations: [], edits: new Map(),
    });
}
