// game.js inicia DOM e WebGL ao importar. Compila a classe original em Node,
// com as mesmas dependências de grade, sem inicializar a interface do jogo.
import { readFileSync } from 'node:fs';
import { chunkKey, floorDiv, idx } from '../../world-grid.js';
import { CHUNK_SIZE, WORLD_HEIGHT } from '../../world-save-settings.js';

const source = readFileSync(new URL('../../src/core/game.js', import.meta.url), 'utf8');
export function section(from, until) {
    const start = source.indexOf(from);
    const end = source.indexOf(until, start + from.length);
    if (start < 0 || end < 0) throw new Error(`Trecho de game.js não encontrado: ${from}`);
    return source.slice(start, end);
}

export function worldFixture(bindings = {}, declarations = '') {
    const scope = { chunkKey, floorDiv, idx, CHUNK_SIZE, WORLD_HEIGHT, RENDER_DISTANCE: 2, ...bindings };
    const World = new Function(...Object.keys(scope), `"use strict";\n${declarations}\nreturn ${section('class World {', '// =====')}`)(...Object.values(scope));
    return Object.assign(Object.create(World.prototype), {
        sightRevision: 0, chunks: new Map(), dirty: new Set(), lightDirty: new Set(), lightSourceChunks: new Set(),
        decorationsByChunk: new Map(), fallingSandAnimations: [], edits: new Map(),
    });
}
