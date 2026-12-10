// Cogumelos luminosos azul e vermelho: a cor da luz **nunca** pode ser cortada
// numa divisa de chunk nem perdida para o âmbar da tocha.
//
// Sintoma original: o cogumelo iluminava a parede com a cor certa só em
// algumas posições. Em outras (borda de chunk, perto de uma tocha, depois de
// editar uma tocha no chunk ao lado) a luz continuava lá, mas **sem matiz**: o
// shader só enxerga a curva âmbar onde `blockLightColor` é zero, então o azul
// virava laranja de tocha, com um corte reto na divisa.
//
// Causas (todas na cor, nenhuma no nível escalar — que sempre esteve certo):
//
//  1. O kernel de cor (`propagateBlockLightSpectrum`) deduzia a grade da região
//     pelo **número** de chunks (`round(sqrt(n))` colunas, índice `cz*colunas+cx`).
//     `collectChunkRegion` entrega a lista com `dx` externo (X e Z trocados), e a
//     edição local entregava caixas 2×1 (1 coluna × 2 linhas): a cor saía para o
//     chunk errado — ou nenhum — em toda divisa.
//  2. `rebuildLocalLight` só rodava a cor quando o **nível** mudava. Cogumelo
//     colocado dentro da luz de uma tocha não muda nível nenhum: nascia sem cor.
//  3. A passada local zerava a cor dos chunks que mudaram e só re-semeava as
//     fontes **desses** chunks: a cor do cogumelo do chunk vizinho sumia.
//  4. `rebuildSkyLight` zerava e reescrevia também o halo externo, cujas fontes
//     estavam incompletas.
//
// Aqui tudo roda no `World` real (`tests/helpers/world-fixture.mjs`), com malhas
// reais, medido contra um oráculo independente que não conhece chunks.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { BLOCKS, CAVE_MUSHROOM_LIGHT, ID } from '../world-catalog.js';
import { CHUNK_SIZE, WORLD_HEIGHT } from '../world-save-settings.js';
import { chunkKey } from '../world-grid.js';
import { blockLightSource, spectrumColor } from '../world-light-spectrum.js';
import { collectChunkRegion, propagateBlockLightSpectrum } from '../world-light-region.js';
import { rebuildSkyLightColumn } from '../src/world/world-lighting.js';
import { extractChunkMeshSnapshot, buildChunkMeshBuffers } from '../src/world/world-mesher.js';
import { worldFixture, section } from './helpers/world-fixture.mjs';

const CS = CHUNK_SIZE;
const PLANE = CS * CS;
const at = (lx, y, lz) => lx + lz * CS + y * PLANE;
const RED = ID.RED_GLOW_MUSHROOM, BLUE = ID.BLUE_GLOW_MUSHROOM, TORCH = ID.TORCH;
const MUSHROOMS = [[BLUE, 'azul'], [RED, 'vermelho']];

// Caverna de teste: piso em y=10, corredor de ar em y=11 e y=12, teto em y=13.
// Sem céu: toda a luz que existe vem das fontes colocadas.
const FLOOR_Y = 10, Y = 11, CEILING_Y = 13;

const SPECTRUM = { [RED]: spectrumColor('red'), [BLUE]: spectrumColor('blue') };

// ---------------------------------------------------------------------------
// Mundo de teste (o `World` de produção, sem DOM nem WebGL)
// ---------------------------------------------------------------------------

function emptyWorld() {
    const world = worldFixture({
        BLOCKS, ID, hash2: () => 0, isBedBlock: () => false, online: null, onlineGuest: false,
        rebuildSkyLightColumn, WaterSystem: { isBlock: () => false, waterIds: null },
        isHorizontalFacing: () => false, isGravityBlock: () => false,
        chests: new Map(), furnaces: new Map(), ACTIVE_FURNACE_LIGHT: 13,
    });
    world.blockFacings = { get: () => null, set() {}, delete() {} };
    world.rain = null; world.gravity = null; world.meshQueue = null; world.unsupportedBeds = [];
    world.editCache = new Map(); world.onSaveDirty = null;
    world.refreshDecorationLight = () => {};
    // Quem foi remalhado: a cor só aparece na tela se o chunk for refeito.
    world.dirtied = new Set();
    world.markChunkDirty = (chunk) => { world.dirtied.add(chunk); };
    world.remeshIfReady = (cx, cz) => { const c = world.getChunk(cx, cz); if (c) world.dirtied.add(c); };
    return world;
}

/** Terreno de teste: `floorAt(x, z)` dá o topo do piso e o teto fica em `ceilingY`. */
function buildChunk(cx, cz, edits, floorAt, ceilingY) {
    const chunk = {
        cx, cz, maxY: ceilingY,
        data: new Uint8Array(PLANE * WORLD_HEIGHT), skyLight: new Uint8Array(PLANE * WORLD_HEIGHT),
        blockLight: new Uint8Array(PLANE * WORLD_HEIGHT), blockLightColor: new Uint8Array(PLANE * WORLD_HEIGHT * 3),
        lightChanged: false, revision: 0, meshVersion: 0, tallGrassCount: 0,
    };
    for (let lz = 0; lz < CS; lz++) for (let lx = 0; lx < CS; lx++) {
        for (let y = 0; y <= floorAt(cx * CS + lx, cz * CS + lz); y++) chunk.data[at(lx, y, lz)] = ID.STONE;
        chunk.data[at(lx, ceilingY, lz)] = ID.STONE;
    }
    // O terreno já nasce com as fontes dentro do `data` (como o gerador faz).
    for (const [x, y, z, type] of edits) {
        if (Math.floor(x / CS) === cx && Math.floor(z / CS) === cz) chunk.data[at(x - cx * CS, y, z - cz * CS)] = type;
    }
    return chunk;
}
const caveChunk = (cx, cz, edits = []) => buildChunk(cx, cz, edits, () => FLOOR_Y, CEILING_Y);

/** Caverna de degraus: o piso muda de altura (10..13) a cada 4 blocos, nos dois
 * eixos, e atravessa todas as divisas de chunk; o teto fica em y=19. */
const slopeFloor = (x, z) => 10 + ((Math.floor(x / 4) + Math.floor(z / 4)) % 4 + 4) % 4;
const slopedChunk = (cx, cz, edits = []) => buildChunk(cx, cz, edits, slopeFloor, 19);

/** O que `finishGeneratedChunk` faz ao receber um chunk: marca fontes e põe ele
 * e os vizinhos já carregados na fila de luz. */
function arrive(world, chunk) {
    world.chunks.set(chunkKey(chunk.cx, chunk.cz), chunk);
    world.refreshLightSourceChunk(chunk.cx, chunk.cz, chunk);
    world.lightDirty.add(chunk);
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        const neighbor = dx || dz ? world.getChunk(chunk.cx + dx, chunk.cz + dz) : null;
        if (neighbor) world.lightDirty.add(neighbor);
    }
}

/** Mesmo laço do jogo: fila local primeiro, depois os chunks sujos. */
function drain(world) {
    for (let guard = 0; (world.localLightDirty.size || world.lightDirty.size) && guard < 500; guard++) {
        for (const [key, cell] of world.localLightDirty) { world.localLightDirty.delete(key); world.rebuildLocalLight(cell); }
        for (const chunk of world.lightDirty) { world.lightDirty.delete(chunk); world.rebuildSkyLight(chunk); }
    }
}

/** Grade `(2r+1)²` de chunks, carregada na `order` dada, com as fontes já no terreno. */
function loadedWorld({ radius = 1, edits = [], order = 'rows', make = caveChunk } = {}) {
    const world = emptyWorld();
    const coords = [];
    for (let cx = -radius; cx <= radius; cx++) for (let cz = -radius; cz <= radius; cz++) coords.push([cx, cz]);
    if (order === 'columns') coords.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
    if (order === 'reverse') coords.reverse();
    if (order === 'spiral') coords.sort((a, b) => (a[0] ** 2 + a[1] ** 2) - (b[0] ** 2 + b[1] ** 2));
    for (const [cx, cz] of coords) { arrive(world, make(cx, cz, edits)); drain(world); }
    return world;
}

const TEMPLATES = new Map();
/** Mundo 3×3 apagado e sem fontes, clonado por cenário: recarregar nove chunks
 * custa ~0,3 s e a maior parte dos cenários só precisa de um chão limpo. */
function freshWorld(make = caveChunk) {
    if (!TEMPLATES.has(make)) TEMPLATES.set(make, loadedWorld({ make }));
    const world = emptyWorld();
    for (const base of TEMPLATES.get(make).chunks.values()) {
        const chunk = make(base.cx, base.cz);
        chunk.skyLight.set(base.skyLight);
        world.chunks.set(chunkKey(chunk.cx, chunk.cz), chunk);
    }
    return world;
}

// ---------------------------------------------------------------------------
// Leitura e oráculo
// ---------------------------------------------------------------------------

function cellAt(world, x, y, z) {
    const chunk = world.getChunk(Math.floor(x / CS), Math.floor(z / CS));
    if (!chunk) return null;
    const i = at(x - chunk.cx * CS, y, z - chunk.cz * CS);
    return { type: chunk.data[i], level: chunk.blockLight[i], rgb: [...chunk.blockLightColor.subarray(i * 3, i * 3 + 3)] };
}

const passable = (cell) => cell && (cell.type === 0 || BLOCKS[cell.type]?.solid === false);

/** Oráculo: o que o jogo deveria pintar, por BFS em **coordenadas de mundo**
 * (nenhuma noção de chunk), com a atenuação de 1 por passo do nível. */
function oracle(world, sources) {
    const expected = new Map();
    for (const { x, y, z, type } of sources) {
        const rgb = SPECTRUM[type], level = BLOCKS[type].light;
        const best = new Map([[`${x},${y},${z}`, level]]);
        const queue = [[x, y, z, level]];
        for (let head = 0; head < queue.length; head++) {
            const [cx, cy, cz, l] = queue[head];
            const key = `${cx},${cy},${cz}`;
            const cur = expected.get(key) ?? [0, 0, 0];
            for (let c = 0; c < 3; c++) cur[c] = Math.max(cur[c], rgb[c] * l / level);
            expected.set(key, cur);
            for (const [a, b, d] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
                const nl = l - 1, nx = cx + a, ny = cy + b, nz = cz + d;
                if (nl < 2 || !passable(cellAt(world, nx, ny, nz))) continue;
                const k = `${nx},${ny},${nz}`;
                if ((best.get(k) ?? 0) >= nl) continue;
                best.set(k, nl); queue.push([nx, ny, nz, nl]);
            }
        }
    }
    return expected;
}

/** Cada célula no raio do cogumelo tem **a cor do oráculo** (a menos do
 * truncamento de byte) e nenhuma outra célula tem cor. Para uma fonte só. */
function assertColorField(world, sources, label, { radius = CAVE_MUSHROOM_LIGHT + 2, yMin = FLOOR_Y, yMax = CEILING_Y } = {}) {
    const expected = oracle(world, sources);
    let colored = 0;
    for (const s of sources) {
        for (let dx = -radius; dx <= radius; dx++) for (let dz = -radius; dz <= radius; dz++) {
            for (let y = yMin; y <= yMax; y++) {
                const x = s.x + dx, z = s.z + dz, cell = cellAt(world, x, y, z);
                if (!cell) continue;
                const want = expected.get(`${x},${y},${z}`);
                const where = `${label}: (${x},${y},${z}) chunk ${Math.floor(x / CS)},${Math.floor(z / CS)} nível ${cell.level}`;
                if (!want) { assert.deepEqual(cell.rgb, [0, 0, 0], `${where} tem cor onde nenhuma fonte alcança: ${cell.rgb}`); continue; }
                colored++;
                assert.ok(cell.level >= 2, `${where}: o cogumelo devia iluminar aqui`);
                for (let c = 0; c < 3; c++) {
                    assert.ok(Math.abs(cell.rgb[c] - want[c]) <= 6,
                        `${where}: perdeu a cor — esperado [${want.map(Math.round)}], veio [${cell.rgb}]`);
                }
            }
        }
    }
    assert.ok(colored > 20, `${label}: o oráculo quase não colore nada (${colored})`);
    return colored;
}

/** Cor de todas as células coloridas, relativa a um centro: serve para provar
 * que mover o cogumelo (para uma divisa, para outro chunk) não muda nada. */
function relativeField(world, center, radius = 8) {
    const field = new Map();
    for (let dx = -radius; dx <= radius; dx++) for (let dz = -radius; dz <= radius; dz++) {
        for (let y = FLOOR_Y; y <= CEILING_Y; y++) {
            const cell = cellAt(world, center.x + dx, y, center.z + dz);
            if (cell && cell.rgb.some(v => v > 0)) field.set(`${dx},${y - Y},${dz}`, cell.rgb.join(','));
        }
    }
    return field;
}

const dominant = (rgb) => (rgb[2] > rgb[0] ? 'azul' : rgb[0] > rgb[2] ? 'vermelho' : 'neutro');

// Posições críticas (x, z de mundo): meio de chunk, lx = 15, lx = 0, cantos,
// origem e coordenadas negativas (16n−1 e 16n). Todas a ≤ 4 células de chunks
// carregados no mundo 3×3 (−1..1), que é o alcance real da cor.
const CRITICAL = [
    ['meio de chunk', 8, 8],
    ['x%16 = 15', 15, 8], ['x%16 = 0', 16, 8], ['x = 0', 0, 8], ['x = -1', -1, 8],
    ['z%16 = 15', 8, 15], ['z%16 = 0', 8, 16], ['z = 0', 8, 0], ['z = -1', 8, -1],
    ['canto 15,15', 15, 15], ['canto 16,16', 16, 16], ['canto 15,16', 15, 16], ['canto 16,15', 16, 15],
    ['origem 0,0', 0, 0], ['canto negativo -1,-1', -1, -1], ['canto 0,-1', 0, -1], ['canto -1,0', -1, 0],
];

// ---------------------------------------------------------------------------
// 1. O kernel de cor: a forma e a ordem da região não podem importar
// ---------------------------------------------------------------------------

const KERNEL = Object.freeze({
    blocks: BLOCKS, chunkSize: CS, leavesId: ID.LEAVES,
    emission: (t) => blockLightSource(t),
    sourcesOf: (c) => {
        const list = [];
        for (let i = 0; i < c.data.length; i++) if (BLOCKS[c.data[i]]?.light > 0) list.push(i);
        return list.length ? list : null;
    },
});

/** Chunk de caverna com o nível já saturado em 15: isola a **cor** do nível. */
function litChunk(cx, cz, edits = []) {
    const chunk = caveChunk(cx, cz, edits);
    for (let i = 0; i < chunk.data.length; i++) if (chunk.data[i] === 0 || BLOCKS[chunk.data[i]]?.solid === false) chunk.blockLight[i] = 15;
    return chunk;
}

const colorCells = (chunks) => {
    const found = [];
    for (const c of chunks) {
        for (let i = 0; i < c.blockLightColor.length / 3; i++) {
            if (c.blockLightColor[i * 3] | c.blockLightColor[i * 3 + 1] | c.blockLightColor[i * 3 + 2]) {
                const lx = i % CS, lz = Math.floor(i / CS) % CS, y = Math.floor(i / PLANE);
                found.push(`${c.cx * CS + lx},${y},${c.cz * CS + lz}:${c.blockLightColor[i * 3]},${c.blockLightColor[i * 3 + 1]},${c.blockLightColor[i * 3 + 2]}`);
            }
        }
    }
    return found.sort();
};

test('kernel: a cor vai para o vizinho certo, seja qual for a ordem ou a forma da região', () => {
    // Azul em x=15 (borda leste do chunk 0,0), z=8.
    const edits = [[15, Y, 8, BLUE]];
    const build = () => {
        const chunks = new Map();
        for (let cx = -1; cx <= 1; cx++) for (let cz = -1; cz <= 1; cz++) chunks.set(`${cx},${cz}`, litChunk(cx, cz, edits));
        return chunks;
    };
    const run = (pick) => {
        const chunks = build();
        const region = pick(chunks);
        propagateBlockLightSpectrum(region, region.map(c => c.blockLightColor), { ...KERNEL, scratch: {} });
        return { chunks, found: colorCells(region) };
    };
    const get = (m, cx, cz) => m.get(`${cx},${cz}`);

    // A ordem que o jogo realmente usa: `collectChunkRegion` (dx externo).
    const game = run(m => collectChunkRegion({ cx: 0, cz: 0, radius: 1, getChunk: (cx, cz) => get(m, cx, cz) ?? null }));
    const rowMajor = run(m => { const l = []; for (let cz = -1; cz <= 1; cz++) for (let cx = -1; cx <= 1; cx++) l.push(get(m, cx, cz)); return l; });
    const reversed = run(m => collectChunkRegion({ cx: 0, cz: 0, radius: 1, getChunk: (cx, cz) => get(m, cx, cz) ?? null }).reverse());

    assert.ok(game.found.length > 30, 'o kernel não pintou o cogumelo');
    assert.deepEqual(game.found, rowMajor.found, 'a ordem dx-externo pintou diferente da ordem linha a linha');
    assert.deepEqual(game.found, reversed.found, 'a ordem invertida pintou diferente');

    // O vizinho leste (1,0) recebe a cor do outro lado da divisa...
    const east = get(game.chunks, 1, 0);
    const eastCell = at(0, Y, 8) * 3;
    assert.ok(east.blockLightColor[eastCell + 2] > east.blockLightColor[eastCell], 'sem azul na primeira célula do chunk leste');
    // ...e o vizinho sul (0,1), que os eixos trocados confundiam com ele, fica limpo.
    for (const [cx, cz] of [[0, 1], [0, -1], [-1, 0], [1, 1], [1, -1]]) {
        assert.equal(colorCells([get(game.chunks, cx, cz)]).length, 0, `cor fantasma no chunk ${cx},${cz}`);
    }
});

test('kernel: região 2×1 (a caixa de uma edição junto da divisa) não vira 1 coluna × 2 linhas', () => {
    for (const [label, edit] of [['leste', [15, Y, 8, RED]], ['oeste', [16, Y, 8, RED]]]) {
        const a = litChunk(0, 0, [edit]), b = litChunk(1, 0, [edit]);
        for (const region of [[a, b], [b, a]]) {
            for (const chunk of [a, b]) chunk.blockLightColor.fill(0);
            propagateBlockLightSpectrum(region, region.map(c => c.blockLightColor), { ...KERNEL, scratch: {} });
            assert.ok(colorCells([a]).length > 5 && colorCells([b]).length > 5,
                `${label}: a cor parou na divisa (a=${colorCells([a]).length}, b=${colorCells([b]).length})`);
        }
    }
});

test('kernel: chunk sem vizinho carregado não vaza cor nem derruba o kernel', () => {
    const lone = litChunk(0, 0, [[15, Y, 8, BLUE]]);
    assert.doesNotThrow(() => propagateBlockLightSpectrum([lone], [lone.blockLightColor], { ...KERNEL, scratch: {} }));
    // A borda leste não tem chunk: o que sobra é só o lado de dentro.
    assert.ok(colorCells([lone]).length > 5);
    assert.ok(colorCells([lone]).every(entry => Number(entry.split(',')[0]) <= 15), 'cor passou da borda do mundo carregado');
});

test('kernel: chunk marcado como somente leitura (`null`) alimenta a cor mas não é tocado', () => {
    // O halo da região de luz tem fontes, mas as fontes **de fora** dele estão
    // faltando: gravar ali apagaria cor que o halo não tem como refazer.
    const source = litChunk(0, 0, [[15, Y, 8, BLUE]]);
    const halo = litChunk(1, 0);
    const mark = at(2, Y, 8) * 3;
    halo.blockLightColor[mark] = 7; halo.blockLightColor[mark + 1] = 8; halo.blockLightColor[mark + 2] = 9;
    propagateBlockLightSpectrum([source, halo], [source.blockLightColor, null], { ...KERNEL, scratch: {} });
    assert.deepEqual([...halo.blockLightColor.subarray(mark, mark + 3)], [7, 8, 9], 'o halo somente leitura foi apagado/reescrito');
    assert.ok(colorCells([source]).length > 5, 'o chunk gravável ficou sem cor');
});

test('kernel: sem fonte colorida só apaga o rastro (e não aloca os acumuladores)', () => {
    const chunk = litChunk(0, 0, [[8, Y, 8, RED]]);
    const painted = {};
    propagateBlockLightSpectrum([chunk], [chunk.blockLightColor], { ...KERNEL, scratch: painted });
    assert.ok(colorCells([chunk]).length > 20, 'o vermelho não foi pintado');
    assert.ok(painted.acc, 'com fonte colorida os acumuladores existem');

    // O cogumelo some e o kernel roda com OUTRO scratch (outro caminho de relight):
    // o rastro mora no array de cor, não no scratch de quem pintou.
    chunk.data[at(8, Y, 8)] = 0;
    const clean = {};
    const changed = propagateBlockLightSpectrum([chunk], [chunk.blockLightColor], { ...KERNEL, scratch: clean });
    assert.equal(changed, 0);
    assert.equal(colorCells([chunk]).length, 0, 'sobrou luz fantasma depois de quebrar o cogumelo');
    assert.deepEqual(clean.changedChunks, [0], 'o kernel não avisou que o chunk mudou');
    assert.equal(clean.acc, undefined, 'a passada de limpeza alocou os acumuladores');

    // E uma passada em que nada muda não avisa ninguém (nada a remalhar).
    propagateBlockLightSpectrum([chunk], [chunk.blockLightColor], { ...KERNEL, scratch: clean });
    assert.deepEqual(clean.changedChunks, [], 'avisou mudança onde nada mudou');
    // Tocha sozinha não é fonte colorida: nenhuma cor, nenhuma alocação.
    const torch = litChunk(0, 0, [[8, Y, 8, TORCH]]);
    const torchScratch = {};
    assert.equal(propagateBlockLightSpectrum([torch], [torch.blockLightColor], { ...KERNEL, scratch: torchScratch }), 0);
    assert.equal(colorCells([torch]).length, 0);
    assert.equal(torchScratch.acc, undefined);
});

// ---------------------------------------------------------------------------
// 2. Carga do mundo (`rebuildSkyLight`): é assim que o save e o terreno chegam
// ---------------------------------------------------------------------------

test('carga: azul e vermelho fiéis e contínuos em toda posição crítica — e idênticos ao do meio do chunk', () => {
    for (const [type, name] of MUSHROOMS) {
        const reference = relativeField(loadedWorld({ edits: [[8, Y, 8, type]] }), { x: 8, z: 8 });
        assert.ok(reference.size > 30, `${name}: referência sem luz`);
        for (const [label, x, z] of CRITICAL) {
            const world = loadedWorld({ edits: [[x, Y, z, type]] });
            assertColorField(world, [{ x, y: Y, z, type }], `${name} em ${label} (${x},${z})`);
            // Mover o cogumelo para uma divisa não pode mudar o desenho da luz.
            assert.deepEqual([...relativeField(world, { x, z })].sort(), [...reference].sort(), `${name} em ${label}: a luz mudou de forma ao mudar de lugar`);
        }
    }
});

test('carga progressiva (um chunk por vez, em qualquer ordem) não corta nem apaga a cor', () => {
    for (const order of ['rows', 'columns', 'reverse', 'spiral']) {
        for (const [type, name] of MUSHROOMS) {
            const x = 15, z = 15;
            const world = loadedWorld({ edits: [[x, Y, z, type]], order });
            assertColorField(world, [{ x, y: Y, z, type }], `${name}, chegada ${order}`);
        }
    }
});

test('carga com chunk faltando (borda do mundo carregado) não perde a cor dos chunks presentes', () => {
    // Mundo 3×3 sem o chunk (1,1): a região de luz de quem está ao lado fica
    // com 8 chunks — o caso que `round(sqrt(n))` lia como uma grade quebrada.
    const world = emptyWorld();
    const edits = [[15, Y, 15, BLUE]];
    for (let cx = -1; cx <= 1; cx++) for (let cz = -1; cz <= 1; cz++) {
        if (cx === 1 && cz === 1) continue;
        arrive(world, caveChunk(cx, cz, edits)); drain(world);
    }
    assertColorField(world, [{ x: 15, y: Y, z: 15, type: BLUE }], 'azul com o chunk 1,1 ausente');
});

test('terreno irregular (degraus que cruzam a divisa): a luz segue a geometria, sem corte', () => {
    const range = { yMin: 8, yMax: 20 };
    for (const [type, name] of MUSHROOMS) {
        // Carga (o terreno já nasce com o cogumelo): as posições de divisa mais difíceis.
        for (const [label, x, z] of CRITICAL.filter((_, i) => i % 2 === 0)) {
            const y = slopeFloor(x, z) + 1;
            const world = loadedWorld({ edits: [[x, y, z, type]], make: slopedChunk });
            assertColorField(world, [{ x, y, z, type }], `carga ${name} em ${label} (${x},${y},${z})`, range);
        }
        // Colocar, quebrar e recolocar pelo jogador em todas as posições críticas.
        for (const [label, x, z] of CRITICAL) {
            const y = slopeFloor(x, z) + 1, tag = `${name} em ${label} (${x},${y},${z})`;
            const world = freshWorld(slopedChunk);
            world.setBlock(x, y, z, type); drain(world);
            assertColorField(world, [{ x, y, z, type }], `colocar ${tag}`, range);
            world.setBlock(x, y, z, 0); drain(world);
            for (const chunk of world.chunks.values()) assert.ok(chunk.blockLightColor.every(v => v === 0), `luz fantasma de ${tag}`);
            world.setBlock(x, y, z, type); drain(world);
            assertColorField(world, [{ x, y, z, type }], `recolocar ${tag}`, range);
        }
    }
});

// ---------------------------------------------------------------------------
// 3. O jogador coloca e quebra (`setBlock` → fila local)
// ---------------------------------------------------------------------------

test('colocar, quebrar e recolocar em qualquer posição: cor fiel, sem corte, sem resíduo', () => {
    for (const [type, name] of MUSHROOMS) {
        const interior = freshWorld(); interior.setBlock(8, Y, 8, type); drain(interior);
        const reference = relativeField(interior, { x: 8, z: 8 });
        for (const [label, x, z] of CRITICAL) {
            const tag = `${name} em ${label} (${x},${z})`;
            const world = freshWorld();
            world.setBlock(x, Y, z, type); drain(world);
            assertColorField(world, [{ x, y: Y, z, type }], `colocar ${tag}`);
            // O desenho da luz na divisa é o do meio do chunk.
            const first = relativeField(world, { x, z });
            assert.deepEqual([...first].sort(), [...reference].sort(), `${tag}: a luz na divisa difere da do meio do chunk`);

            world.setBlock(x, Y, z, 0); drain(world);
            for (const chunk of world.chunks.values()) {
                assert.ok(chunk.blockLightColor.every(v => v === 0), `luz fantasma de ${tag} no chunk ${chunk.cx},${chunk.cz}`);
                assert.ok(chunk.blockLight.every(v => v === 0), `nível fantasma de ${tag}`);
            }
            world.setBlock(x, Y, z, type); drain(world);
            assert.deepEqual([...relativeField(world, { x, z })].sort(), [...first].sort(), `${tag}: recolocar mudou a luz`);
        }
    }
});

test('trocar o azul pelo vermelho (e vice-versa) na mesma célula troca a matiz inteira', () => {
    for (const [x, z] of [[8, 8], [15, 8], [16, 16]]) {
        const world = freshWorld();
        world.setBlock(x, Y, z, BLUE); drain(world);
        world.setBlock(x, Y, z, 0); drain(world);
        world.setBlock(x, Y, z, RED); drain(world);
        assertColorField(world, [{ x, y: Y, z, type: RED }], `vermelho depois do azul em ${x},${z}`);
        for (const chunk of world.chunks.values()) {
            for (let i = 0; i < chunk.data.length; i++) {
                const rgb = [...chunk.blockLightColor.subarray(i * 3, i * 3 + 3)];
                if (rgb.some(v => v > 0)) assert.equal(dominant(rgb), 'vermelho', `sobrou azul em ${chunk.cx},${chunk.cz}/${i}`);
            }
        }
    }
});

// ---------------------------------------------------------------------------
// 4. Coexistência com tochas
// ---------------------------------------------------------------------------

test('tocha por perto não lava, não corta e não toma a cor do cogumelo (qualquer ordem)', () => {
    // [torch x, torch z, descrição, também testa a carga?]: do lado, na divisa, no chunk vizinho.
    const torches = [[9, 8, 'ao lado', true], [7, 8, 'do outro lado', false], [14, 8, 'perto da divisa', false], [17, 8, 'no chunk vizinho', true], [8, 9, 'em z', false]];
    for (const [type, name] of MUSHROOMS) {
        for (const [label, x, z] of [['meio', 8, 8], ['divisa x', 15, 8], ['divisa x (lado de lá)', 16, 8]]) {
            const alone = freshWorld(); alone.setBlock(x, Y, z, type); drain(alone);
            const reference = relativeField(alone, { x, z });
            for (const [tx, tz, torchLabel, alsoLoad] of torches) {
                if (tx === x && tz === z) continue;
                // cogumelo primeiro, tocha depois
                const afterwards = freshWorld();
                afterwards.setBlock(x, Y, z, type); drain(afterwards);
                afterwards.setBlock(tx, Y, tz, TORCH); drain(afterwards);
                // tocha primeiro, cogumelo depois (o nível não muda nem uma célula)
                const beforehand = freshWorld();
                beforehand.setBlock(tx, Y, tz, TORCH); drain(beforehand);
                beforehand.setBlock(x, Y, z, type); drain(beforehand);
                const cases = [['cogumelo → tocha', afterwards], ['tocha → cogumelo', beforehand]];
                // os dois já no terreno (carga)
                if (alsoLoad) cases.push(['carga', loadedWorld({ edits: [[x, Y, z, type], [tx, Y, tz, TORCH]] })]);
                for (const [when, world] of cases) {
                    const tag = `${name} em ${label}, tocha ${torchLabel}, ${when}`;
                    assert.deepEqual([...relativeField(world, { x, z })].sort(), [...reference].sort(), `${tag}: a cor do cogumelo mudou`);
                    assert.equal(dominant(cellAt(world, x, Y, z).rgb), name, `${tag}: a célula do cogumelo perdeu a cor`);
                    // A tocha continua âmbar: onde a cor do cogumelo não chega, a cor é zero.
                    const torchCell = cellAt(world, tx, Y, tz);
                    const inReach = reference.has(`${tx - x},0,${tz - z}`);
                    if (!inReach) assert.deepEqual(torchCell.rgb, [0, 0, 0], `${tag}: a tocha foi tingida`);
                    assert.ok(torchCell.level >= 13, `${tag}: a tocha perdeu a luz`);
                }
            }
        }
    }
});

test('editar uma tocha num chunk não apaga a cor do cogumelo do chunk vizinho', () => {
    // Azul em z=17 (chunk 0,1, lz=1): a cor chega a z=13..16 do chunk 0,0.
    // Uma tocha colocada longe da divisa só mexe no chunk 0,0 — que perdia a cor.
    for (const [type, name] of MUSHROOMS) {
        for (const torchZ of [2, 5, 9]) {
            const world = freshWorld();
            world.setBlock(8, Y, 17, type); drain(world);
            const before = relativeField(world, { x: 8, z: 17 });
            assert.ok(before.size > 30, `${name}: sem luz antes da tocha`);
            world.setBlock(8, Y, torchZ, TORCH); drain(world);
            assert.deepEqual([...relativeField(world, { x: 8, z: 17 })].sort(), [...before].sort(), `${name}: a tocha em z=${torchZ} mexeu na cor do chunk vizinho`);
            world.setBlock(8, Y, torchZ, 0); drain(world);
            assert.deepEqual([...relativeField(world, { x: 8, z: 17 })].sort(), [...before].sort(), `${name}: tirar a tocha em z=${torchZ} mexeu na cor`);
        }
    }
});

test('quebrar o cogumelo que está na luz de uma tocha limpa a cor (sem luz fantasma)', () => {
    for (const [type, name] of MUSHROOMS) {
        for (const [label, x, z] of [['meio', 8, 8], ['divisa', 15, 8]]) {
            const world = freshWorld();
            world.setBlock(x - 1, Y, z, TORCH); drain(world);   // a tocha já ilumina tudo >= 6
            world.setBlock(x, Y, z, type); drain(world);
            assert.ok(relativeField(world, { x, z }).size > 30, `${name} em ${label}: sem cor com a tocha ao lado`);
            world.setBlock(x, Y, z, 0); drain(world);
            for (const chunk of world.chunks.values()) {
                assert.ok(chunk.blockLightColor.every(v => v === 0), `${name} em ${label}: cor fantasma no chunk ${chunk.cx},${chunk.cz}`);
            }
            assert.ok(cellAt(world, x - 1, Y, z).level >= 13, 'a tocha continua acesa');
        }
    }
});

test('um azul e um vermelho vizinhos coexistem: cada um mantém a própria matiz e a tocha não muda nada', () => {
    // O kernel funde as ondas num BFS só (uma passada por célula e nível): onde as
    // duas cores se sobrepõem a mistura é aproximada, e isso é anterior e
    // independente de divisa. O que tem de valer sempre é o que está aqui.
    const sources = [{ x: 14, y: Y, z: 8, type: BLUE }, { x: 17, y: Y, z: 8, type: RED }];
    const build = (withTorch) => {
        const world = freshWorld();
        world.setBlock(14, Y, 8, BLUE); drain(world);
        world.setBlock(17, Y, 8, RED); drain(world);
        if (withTorch) { world.setBlock(15, Y, 11, TORCH); drain(world); }
        return world;
    };
    const plain = build(false), withTorch = build(true);
    assert.equal(dominant(cellAt(plain, 14, Y, 8).rgb), 'azul');
    assert.equal(dominant(cellAt(plain, 17, Y, 8).rgb), 'vermelho');
    // Colorido exatamente onde alguma das duas fontes alcança: nem um corte na
    // divisa (x = 15|16), nem cor onde nenhuma alcança.
    const reach = oracle(plain, sources);
    for (let x = 6; x <= 25; x++) for (let z = 0; z <= 16; z++) for (let y = FLOOR_Y; y <= CEILING_Y; y++) {
        const cell = cellAt(plain, x, y, z);
        assert.equal(cell.rgb.some(v => v > 0), reach.has(`${x},${y},${z}`), `suporte da cor errado em (${x},${y},${z}) nível ${cell.level}`);
    }
    // A tocha (o nível muda, a cor não) não toca em nenhum byte de cor.
    for (const chunk of plain.chunks.values()) {
        assert.deepEqual([...withTorch.getChunk(chunk.cx, chunk.cz).blockLightColor], [...chunk.blockLightColor], `a tocha mexeu na cor do chunk ${chunk.cx},${chunk.cz}`);
    }
});

test('colocar um bloco sólido sobre o cogumelo (relight completo) não deixa luz fantasma', () => {
    for (const withTorch of [false, true]) {
        const world = freshWorld();
        if (withTorch) { world.setBlock(3, Y, 3, TORCH); drain(world); }
        world.setBlock(15, Y, 8, BLUE); drain(world);
        assert.ok(relativeField(world, { x: 15, z: 8 }).size > 30);
        world.setBlock(15, Y, 8, ID.STONE); drain(world);
        for (const chunk of world.chunks.values()) {
            assert.ok(chunk.blockLightColor.every(v => v === 0), `cor fantasma depois de cobrir o cogumelo (tocha: ${withTorch})`);
        }
    }
});

// ---------------------------------------------------------------------------
// 5. A cor só aparece na tela se o chunk for remalhado
// ---------------------------------------------------------------------------

test('colocar e quebrar remalha todo chunk cuja cor mudou, inclusive com a luz já coberta por uma tocha', () => {
    // O cogumelo a 2 células da divisa (x=14) pinta o chunk vizinho (x=16,17) sem
    // estar na borda: `setBlock` não remalha o vizinho, e com a tocha cobrindo o
    // nível nenhuma célula de **nível** muda. Só a mudança de cor pode pedir a malha.
    for (const [type, name] of MUSHROOMS) {
        for (const withTorch of [false, true]) {
            const world = freshWorld();
            if (withTorch) { world.setBlock(13, Y, 8, TORCH); drain(world); }
            for (const edit of [type, 0]) {
                world.dirtied.clear();
                world.setBlock(14, Y, 8, edit); drain(world);
                const tag = `${name}${withTorch ? ' + tocha' : ''}, ${edit ? 'colocar' : 'quebrar'}`;
                for (const [cx, cz] of [[0, 0], [1, 0]]) {
                    assert.ok(world.dirtied.has(world.getChunk(cx, cz)), `${tag}: o chunk ${cx},${cz} mudou de cor e não foi remalhado`);
                }
            }
        }
    }
});

test('editar uma tocha num mundo sem cogumelo remalha exatamente os mesmos chunks de antes', () => {
    // Linha de base medida no código anterior à correção: a tocha em (8,8) escreve
    // nível no losango de raio 14, que toca estes cinco chunks. A passada de cor
    // não pode acrescentar nenhum (sem cogumelo, nada de cor muda).
    const world = freshWorld();
    world.dirtied.clear();
    world.setBlock(8, Y, 8, TORCH); drain(world);
    assert.deepEqual([...world.dirtied].map(c => `${c.cx},${c.cz}`).sort(), ['-1,0', '0,-1', '0,0', '0,1', '1,0']);
    for (const chunk of world.chunks.values()) assert.ok(chunk.blockLightColor.every(v => v === 0), 'a tocha pintou cor');
    // E quebrar a tocha também não deixa cor nem mexe em mais chunks.
    world.dirtied.clear();
    world.setBlock(8, Y, 8, 0); drain(world);
    assert.deepEqual([...world.dirtied].map(c => `${c.cx},${c.cz}`).sort(), ['-1,0', '0,-1', '0,0', '0,1', '1,0']);
});

// ---------------------------------------------------------------------------
// 6. Malha real: a matiz chega ao vértice dos dois lados da divisa
// ---------------------------------------------------------------------------

function meshOf(world, cx, cz) {
    const chunk = world.getChunk(cx, cz);
    const snapshot = extractChunkMeshSnapshot(chunk, (x, z) => world.getChunk(x, z) ?? null, { scratch: null });
    return buildChunkMeshBuffers(snapshot, {}, false);
}

/** Vértices de uma face da malha (o filtro olha posição e normal) com a luz que
 * o shader recebe: nível de bloco do canto (`glow`) e a matiz (`rgb`, `strength`). */
function faceVertices(mesh, cx, cz, accept) {
    const out = [];
    for (let v = 0; v < mesh.positions.length / 3; v++) {
        const px = mesh.positions[v * 3], py = mesh.positions[v * 3 + 1], pz = mesh.positions[v * 3 + 2];
        if (!accept(px + cx * CS, py, pz + cz * CS, mesh.normals[v * 3], mesh.normals[v * 3 + 1], mesh.normals[v * 3 + 2])) continue;
        const r = mesh.lightHue[v * 3], g = mesh.lightHue[v * 3 + 1], b = mesh.lightHue[v * 3 + 2];
        const peak = Math.max(r, g, b);
        out.push({
            x: px + cx * CS, y: py, z: pz + cz * CS,
            glow: mesh.torchInfluence[v * 2], rgb: [r, g, b], strength: peak > 0 ? (peak - Math.min(r, g, b)) / peak : 0,
        });
    }
    return out;
}
/** O **piso**: face de cima do bloco y=10, no plano y=11. */
const onFloor = (x, y, z, nx, ny) => y === Y && ny > 0.9;
function floorVertices(mesh, cx, cz) { return faceVertices(mesh, cx, cz, onFloor); }

test('malha: os vértices dos dois lados da divisa herdam a matiz e nenhuma outra cor', () => {
    for (const [type, name] of MUSHROOMS) {
        for (const [label, x, z] of [['x%16 = 15', 15, 8], ['x%16 = 0', 16, 8], ['z%16 = 15', 8, 15], ['canto', 15, 15]]) {
            const world = freshWorld();
            world.setBlock(x, Y, z, type); drain(world);
            const sides = [[0, 0], [1, 0], [0, 1], [1, 1]];
            const perChunk = sides.map(([cx, cz]) => floorVertices(meshOf(world, cx, cz), cx, cz));
            let tinted = 0;
            for (const vertices of perChunk) for (const v of vertices) {
                if (v.strength < 0.02) continue;
                tinted++;
                assert.equal(dominant(v.rgb), name, `${name} em ${label}: vértice com a matiz errada ${v.rgb}`);
                assert.ok(v.strength > 0.4, `${name} em ${label}: matiz lavada (${v.strength.toFixed(2)}) em (${v.x},${v.z})`);
            }
            assert.ok(tinted > 4, `${name} em ${label}: quase nenhum vértice tingido (${tinted})`);
            // Cada vértice iluminado do piso, de qualquer lado, é tingido: nenhum
            // pedaço de parede com luz e sem matiz (o corte reto de antes).
            for (const vertices of perChunk) for (const v of vertices) {
                const d = Math.hypot(v.x - (x + 0.5), v.z - (z + 0.5));
                if (d <= 2.5 && v.glow > 0.02) assert.ok(v.strength > 0.4, `${name} em ${label}: piso aceso e sem cor a ${d.toFixed(1)} de distância em (${v.x},${v.z})`);
            }
        }
    }
});

test('malha: com a tocha encostada o piso perto do cogumelo continua da cor dele', () => {
    for (const [type, name] of MUSHROOMS) {
        const world = freshWorld();
        world.setBlock(14, Y, 8, TORCH); drain(world);
        world.setBlock(15, Y, 8, type); drain(world);
        for (const [cx, cz] of [[0, 0], [1, 0]]) {
            for (const v of floorVertices(meshOf(world, cx, cz), cx, cz)) {
                const d = Math.hypot(v.x - 15.5, v.z - 8.5);
                if (d <= 2) {
                    assert.equal(dominant(v.rgb), name, `${name}: vértice (${v.x},${v.z}) perto da tocha perdeu a matiz`);
                    assert.ok(v.strength > 0.4, `${name}: vértice (${v.x},${v.z}) lavado (${v.strength.toFixed(2)})`);
                }
            }
        }
    }
});

// ---------------------------------------------------------------------------
// 7. Brilho suave e local (mais delicado que uma tocha)
// ---------------------------------------------------------------------------

/** Maior `glow` por anel de distância (em blocos, a partir do centro da célula). */
function glowByRing(world, x, z, rings = 8) {
    const best = new Array(rings + 1).fill(0);
    for (let cx = -1; cx <= 1; cx++) for (let cz = -1; cz <= 1; cz++) {
        for (const v of floorVertices(meshOf(world, cx, cz), cx, cz)) {
            const ring = Math.round(Math.hypot(v.x - (x + 0.5), v.z - (z + 0.5)));
            if (ring <= rings) best[ring] = Math.max(best[ring], v.glow);
        }
    }
    return best;
}

test('brilho: o cogumelo ilumina o piso com queda suave, mais fraco e curto que a tocha', () => {
    const torchWorld = freshWorld(); torchWorld.setBlock(8, Y, 8, TORCH); drain(torchWorld);
    const torch = glowByRing(torchWorld, 8, 8);
    for (const [type, name] of MUSHROOMS) {
        const world = freshWorld(); world.setBlock(8, Y, 8, type); drain(world);
        const glow = glowByRing(world, 8, 8);
        // Ilumina o chão ao redor (não é decoração apagada)...
        assert.ok(glow[1] > 0.12, `${name}: o chão colado no cogumelo está escuro (${glow[1].toFixed(3)})`);
        assert.ok(glow[2] > 0.08 && glow[3] > 0.04, `${name}: a luz não chega a 2–3 blocos (${glow.slice(0, 5).map(v => v.toFixed(3))})`);
        // ...cai de forma monótona e some dentro do alcance do nível 6...
        for (let r = 2; r <= 6; r++) assert.ok(glow[r] <= glow[r - 1] + 1e-9, `${name}: o brilho subiu entre os anéis ${r - 1} e ${r}`);
        assert.ok(glow[2] > glow[5], `${name}: sem queda entre 2 e 5 blocos`);
        assert.equal(glow[7], 0, `${name}: a luz passou do alcance do cogumelo`);
        // ...e é bem mais delicada e localizada do que uma tocha.
        assert.ok(glow[1] < torch[1] * 0.6, `${name}: tão forte quanto uma tocha (${glow[1].toFixed(3)} contra ${torch[1].toFixed(3)})`);
        assert.ok(glow[4] < torch[4] * 0.5, `${name}: alcança como uma tocha a 4 blocos`);
        assert.equal(glow.findLastIndex(v => v > 0) < torch.findLastIndex(v => v > 0), true, `${name}: alcance igual ao da tocha`);
    }
});

test('brilho: o cogumelo também ilumina o teto e a parede de um bloco colado nele, com a própria cor', () => {
    for (const [type, name] of MUSHROOMS) {
        for (const [label, x, z] of [['meio', 8, 8], ['divisa x', 15, 8]]) {
            const world = freshWorld();
            // Um pilar de pedra de 2 de altura colado ao cogumelo, no lado de -x.
            const wallX = x - 1;
            world.setBlock(wallX, Y, z, ID.STONE); world.setBlock(wallX, Y + 1, z, ID.STONE); drain(world);
            world.setBlock(x, Y, z, type); drain(world);
            const tag = `${name} em ${label}`;
            const faces = { teto: [], parede: [] };
            for (let cx = -1; cx <= 1; cx++) for (let cz = -1; cz <= 1; cz++) {
                const mesh = meshOf(world, cx, cz);
                faces.teto.push(...faceVertices(mesh, cx, cz, (vx, vy, vz, nx, ny) => vy === CEILING_Y && ny < -0.9));
                // A face do pilar voltada para o cogumelo (+x), no plano x = wallX + 1.
                faces.parede.push(...faceVertices(mesh, cx, cz, (vx, vy, vz, nx) => vx === wallX + 1 && nx > 0.9 && vy >= Y && vy <= Y + 2));
            }
            const near = (v) => Math.hypot(v.x - (x + 0.5), v.z - (z + 0.5)) <= 2.5;
            for (const [what, vertices] of Object.entries(faces)) {
                const lit = vertices.filter(v => near(v) && v.glow > 0.05);
                assert.ok(lit.length >= 3, `${tag}: o ${what} perto do cogumelo não recebeu luz (${lit.length} vértices)`);
                for (const v of lit) {
                    assert.equal(dominant(v.rgb), name, `${tag}: ${what} com a matiz errada em (${v.x},${v.y},${v.z}): ${v.rgb}`);
                    assert.ok(v.strength > 0.4, `${tag}: ${what} sem cor (${v.strength.toFixed(2)}) em (${v.x},${v.y},${v.z})`);
                    assert.ok(v.glow < 0.5, `${tag}: ${what} estourou (${v.glow.toFixed(2)}) — a luz do cogumelo é sutil`);
                }
            }
        }
    }
});

test('brilho: o mesmo desenho de luz na divisa e no meio do chunk', () => {
    for (const [type, name] of MUSHROOMS) {
        const mid = freshWorld(); mid.setBlock(8, Y, 8, type); drain(mid);
        const edge = freshWorld(); edge.setBlock(15, Y, 8, type); drain(edge);
        const a = glowByRing(mid, 8, 8), b = glowByRing(edge, 15, 8);
        for (let r = 0; r <= 8; r++) assert.ok(Math.abs(a[r] - b[r]) < 1e-6, `${name}: anel ${r} muda na divisa (${a[r]} vs ${b[r]})`);
    }
});

// ---------------------------------------------------------------------------
// 8. O teto de PointLight não sobe: cogumelo colocado é luz de vértice
// ---------------------------------------------------------------------------

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
function shippedSources(directory = '.') {
    const files = [];
    for (const entry of readdirSync(path.join(ROOT, directory), { withFileTypes: true })) {
        const relative = path.join(directory, entry.name);
        if (entry.isDirectory()) {
            if (!['.git', 'node_modules', 'vendor', 'tests', 'tools', 'docs', '_site'].includes(entry.name)) files.push(...shippedSources(relative));
        } else if (entry.name.endsWith('.js')) files.push(relative);
    }
    return files;
}

test('PointLight: continua existindo uma só (a da mão); cogumelo colocado não cria luz dinâmica', async () => {
    const creators = shippedSources().filter(file => /new\s+(THREE\.)?PointLight\s*\(/.test(readFileSync(path.join(ROOT, file), 'utf8')));
    assert.deepEqual(creators, ['world-point-lights.js'], 'surgiu uma segunda fonte de PointLight no jogo');
    assert.ok(!/PointLight/.test(section('class World {', '// =====')), 'o World passou a gerenciar PointLight');

    const THREE = await import('../vendor/three/three.module.js');
    const { createHeldPointLight, updateHeldPointLight, HELD_LIGHT_DEFAULT_COLOR } = await import('../world-point-lights.js');
    const scene = new THREE.Scene();
    const light = createHeldPointLight(THREE, scene);
    const camera = new THREE.PerspectiveCamera(); camera.updateMatrixWorld();
    const colors = [];
    for (const item of [TORCH, BLUE, TORCH, RED, BLUE, RED, TORCH]) {
        updateHeldPointLight(light, camera, item, false, 1);
        colors.push(light.color.getHex());
        assert.equal(scene.children.filter(o => o.isPointLight).length, 1, 'a contagem de PointLight mudou');
    }
    // Tocha e cogumelos não roubam a cor um do outro ao alternar o item.
    assert.equal(colors[0], HELD_LIGHT_DEFAULT_COLOR);
    assert.equal(colors[2], colors[0]);
    assert.equal(colors[6], colors[0]);
    assert.equal(colors[1], colors[4]);
    assert.equal(colors[3], colors[5]);
    assert.notEqual(colors[1], colors[3]);
    assert.notEqual(colors[1], colors[0]);
    updateHeldPointLight(light, camera, BLUE, true, 1);
    assert.equal(light.color.getHex(), HELD_LIGHT_DEFAULT_COLOR, 'guardar/mergulhar não devolveu o âmbar');
    assert.equal(light.intensity, 0);
});

test('catálogo: os dois cogumelos continuam emitindo o mesmo nível curto e cada um a sua cor', () => {
    assert.equal(BLOCKS[RED].light, CAVE_MUSHROOM_LIGHT);
    assert.equal(BLOCKS[BLUE].light, CAVE_MUSHROOM_LIGHT);
    assert.ok(CAVE_MUSHROOM_LIGHT <= BLOCKS[TORCH].light / 2, 'cogumelo deixou de ser bem mais fraco que a tocha');
    assert.notDeepEqual(SPECTRUM[RED], SPECTRUM[BLUE]);
});
