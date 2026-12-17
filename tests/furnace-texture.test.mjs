// Textura e estados visuais da Fornalha (FURNACE) no novo molde de pedra.
//
// Cobre:
// - 8 tiles no catálogo (vazia, carvão apagado, madeira apagada, carvão aceso,
//   madeira acesa, lateral, tampo com chaminé e base em lajes) sem colisões com
//   itens do atlas;
// - 8 quadros animados de fogo para carvão e 8 quadros para madeira;
// - determinismo, faixa RGB segura (1..254) e moldura travada pixel a pixel;
// - regras de combustível (`furnaceFuelKind`, `displayFurnaceFuel`,
//   `furnaceAnimationFrame`, `stepFurnace`);
// - atualização in-place dos dois tiles animados no canvas do atlas;
// - codificação de estados no snapshot do mesher (`empty`, `coalOff`,
//   `woodOff`, `coalOn`, `woodOn`).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { TILE, TILE_PX, ATLAS_COLUMNS, ATLAS_ROWS, BLOCKS, ITEMS, ID, atlasTileRect } = await import('../world-catalog.js');
const {
    createTilePixelSource,
    FURNACE_PALETTE,
    FURNACE_COAL_ON_FRAMES,
    FURNACE_WOOD_ON_FRAMES,
    updateFurnaceAtlasFrames,
} = await import('../world-textures.js');
const {
    FURNACE_FIRE_FRAME_COUNT,
    FURNACE_FIRE_LOOP,
    furnaceFuelKind,
    displayFurnaceFuel,
    furnaceAnimationFrame,
    stepFurnace,
} = await import('../world-furnace-rules.js');
const {
    extractChunkMeshSnapshot,
    buildChunkMeshBuffers,
} = await import('../src/world/world-mesher.js');
const { CHUNK_SIZE, WORLD_HEIGHT } = await import('../world-save-settings.js');

const pixel = createTilePixelSource();

function face(tile) {
    const rows = [];
    for (let y = 0; y < TILE_PX; y++) {
        const line = [];
        for (let x = 0; x < TILE_PX; x++) line.push(pixel(tile, x, y));
        rows.push(line);
    }
    return rows;
}

const lum = ([r, g, b]) => (r + g + b) / 3;
const STATIC_FACES = [
    ['frente vazia', TILE.FURNACE_FRONT],
    ['carvão apagado', TILE.FURNACE_FRONT_COAL],
    ['madeira apagada', TILE.FURNACE_FRONT_WOOD],
    ['carvão aceso', TILE.FURNACE_FRONT_ON],
    ['madeira acesa', TILE.FURNACE_FRONT_ON_WOOD],
    ['lateral', TILE.FURNACE_SIDE],
    ['tampo', TILE.FURNACE_TOP],
    ['base', TILE.FURNACE_BOTTOM],
];

test('todos os 8 tiles da fornalha são determinísticos e usam paleta segura 1..254', () => {
    for (let i = 0; i < FURNACE_PALETTE.length; i++) {
        const [r, g, b] = FURNACE_PALETTE[i];
        assert.ok(r >= 1 && r <= 254 && g >= 1 && g <= 254 && b >= 1 && b <= 254,
            `paleta[${i}] fora de 1..254: ${r},${g},${b}`);
    }
    for (const [nome, tile] of STATIC_FACES) {
        const a = face(tile);
        const b = createTilePixelSource()(tile, 15, 22);
        assert.deepEqual(a[22][15], b, `${nome}: pixel variou entre chamadas`);
        for (let y = 0; y < TILE_PX; y++) {
            for (let x = 0; x < TILE_PX; x++) {
                const [r, g, b] = a[y][x];
                assert.ok(r >= 1 && r <= 254 && g >= 1 && g <= 254 && b >= 1 && b <= 254,
                    `${nome} (${x},${y}): canal fora de 1..254 -> ${r},${g},${b}`);
            }
        }
    }
});

test('frente vazia, carvão e madeira travam a moldura externa e mudam só a boca', () => {
    const empty = face(TILE.FURNACE_FRONT);
    const coal = face(TILE.FURNACE_FRONT_COAL);
    const wood = face(TILE.FURNACE_FRONT_WOOD);
    let coalDiff = 0;
    let woodDiff = 0;
    let woodWarm = 0;
    for (let y = 0; y < TILE_PX; y++) {
        for (let x = 0; x < TILE_PX; x++) {
            const insideMouth = x >= 9 && x <= 22 && y >= 19 && y <= 27;
            if (!insideMouth) {
                assert.deepEqual(coal[y][x], empty[y][x], `carvão alterou moldura em (${x},${y})`);
                assert.deepEqual(wood[y][x], empty[y][x], `madeira alterou moldura em (${x},${y})`);
            } else {
                if (coal[y][x].join(',') !== empty[y][x].join(',')) coalDiff++;
                if (wood[y][x].join(',') !== empty[y][x].join(',')) woodDiff++;
                if (wood[y][x][0] - wood[y][x][2] > 25) woodWarm++;
            }
        }
    }
    assert.ok(coalDiff >= 25, `carvão pouco visível na boca: ${coalDiff}`);
    assert.ok(woodDiff >= 30, `madeira pouco visível na boca: ${woodDiff}`);
    assert.ok(woodWarm >= 15, `madeira sem tom marrom quente: ${woodWarm}`);
});

test('animações de carvão e madeira têm 8 quadros distintos com moldura travada', () => {
    const empty = face(TILE.FURNACE_FRONT);
    assert.equal(FURNACE_COAL_ON_FRAMES.length, FURNACE_FIRE_FRAME_COUNT);
    assert.equal(FURNACE_WOOD_ON_FRAMES.length, FURNACE_FIRE_FRAME_COUNT);
    assert.equal(FURNACE_FIRE_FRAME_COUNT, 8);

    for (const [label, frames] of [['carvão', FURNACE_COAL_ON_FRAMES], ['madeira', FURNACE_WOOD_ON_FRAMES]]) {
        const signatures = new Set();
        for (let i = 0; i < frames.length; i++) {
            const fn = frames[i];
            let sig = '';
            let warm = 0;
            for (let y = 0; y < TILE_PX; y++) {
                for (let x = 0; x < TILE_PX; x++) {
                    const p = fn(x, y);
                    const insideRim = x >= 8 && x <= 23 && y >= 18 && y <= 28;
                    if (!insideRim) {
                        assert.deepEqual(p, empty[y][x], `${label} quadro ${i}: alterou pedra em (${x},${y})`);
                    }
                    if (insideRim && p[0] - p[2] > 60) warm++;
                    sig += p.join(',') + ';';
                }
            }
            signatures.add(sig);
            if (i >= 1) assert.ok(warm >= 12, `${label} quadro ${i}: poucos pixels quentes de fogo (${warm})`);
        }
        assert.equal(signatures.size, 8, `${label}: os 8 quadros devem ser todos distintos`);
    }
});

test('lateral, tampo e base seguem o novo molde de pedra', () => {
    const side = face(TILE.FURNACE_SIDE);
    const top = face(TILE.FURNACE_TOP);
    const bottom = face(TILE.FURNACE_BOTTOM);
    const cobble = face(TILE.COBBLE);

    const hole = top.slice(12, 20).flatMap(r => r.slice(12, 20));
    const holeAvg = hole.reduce((s, p) => s + lum(p), 0) / hole.length;
    const rim = [...top[6].slice(6, 26), ...top[25].slice(6, 26)];
    const rimAvg = rim.reduce((s, p) => s + lum(p), 0) / rim.length;
    assert.ok(holeAvg < rimAvg - 50, `chaminé sem contraste: ${holeAvg.toFixed(1)} vs ${rimAvg.toFixed(1)}`);

    let sameCobble = 0;
    for (let y = 0; y < TILE_PX; y++) for (let x = 0; x < TILE_PX; x++) {
        if (bottom[y][x].join(',') === cobble[y][x].join(',')) sameCobble++;
    }
    assert.ok(sameCobble < TILE_PX * TILE_PX * 0.2, `base ainda parece COBBLE (${sameCobble} px)`);

    // Lateral tem variação de argamassa vs tijolo.
    let minLum = 255, maxLum = 0;
    for (const row of side) for (const p of row) {
        const l = lum(p);
        if (l < minLum) minLum = l;
        if (l > maxLum) maxLum = l;
    }
    assert.ok(maxLum - minLum > 55, `lateral sem relevo: ${minLum.toFixed(1)}..${maxLum.toFixed(1)}`);
});

test('catálogo mapeia os novos tiles sem colisão com ícones de item', () => {
    const tiles = BLOCKS[ID.FURNACE].tiles;
    assert.equal(tiles.top, TILE.FURNACE_TOP);
    assert.equal(tiles.side, TILE.FURNACE_SIDE);
    assert.equal(tiles.front, TILE.FURNACE_FRONT);
    assert.equal(tiles.bottom, TILE.FURNACE_BOTTOM);
    assert.ok(ATLAS_ROWS * TILE_PX <= 2048);

    const tileValues = new Set(Object.values(TILE));
    for (const [id, item] of Object.entries(ITEMS)) {
        assert.ok(!tileValues.has(item.iconTile), `item ${id} (${item.name}) colidiu com tile ${item.iconTile}`);
        assert.ok(item.iconTile < ATLAS_COLUMNS * ATLAS_ROWS, `item ${id} fora do atlas`);
    }
});

test('regras de combustível e animação da fornalha distinguem carvão e madeira', () => {
    assert.equal(furnaceFuelKind(ID.COAL), 'coal');
    assert.equal(furnaceFuelKind(ID.CHARCOAL), 'coal');
    assert.equal(furnaceFuelKind(ID.LOG), 'wood');
    assert.equal(furnaceFuelKind(ID.PLANKS), 'wood');
    assert.equal(furnaceFuelKind(ID.STICK), 'wood');
    assert.equal(furnaceFuelKind(ID.IRON_ORE), null);

    // Forno apagado mostra combustível do slot 1.
    assert.equal(displayFurnaceFuel({ burn: 0, inv: { slots: [null, null, null] } }), null);
    assert.equal(displayFurnaceFuel({ burn: 0, inv: { slots: [null, { id: ID.COAL, count: 1 }, null] } }), 'coal');
    assert.equal(displayFurnaceFuel({ burn: 0, inv: { slots: [null, { id: ID.PLANKS, count: 2 }, null] } }), 'wood');
    // Save antigo com burn > 0 e sem fuelKind cai em carvão.
    assert.equal(displayFurnaceFuel({ burn: 10, inv: { slots: [null, null, null] } }), 'coal');

    const f = { inv: { slots: [{ id: ID.COBBLE, count: 1 }, { id: ID.LOG, count: 1 }, null] }, burn: 0, burnMax: 0, cook: 0 };
    const step = stepFurnace(f, 0.1);
    assert.equal(step.litChanged, true);
    assert.equal(f.fuelKind, 'wood');
    assert.equal(displayFurnaceFuel(f), 'wood');

    // Ignição percorre 0..3 e depois fica no loop vivo 4..7.
    assert.equal(furnaceAnimationFrame(0.0, 0.0), 0);
    assert.equal(furnaceAnimationFrame(0.15, 0.0), 1);
    assert.equal(furnaceAnimationFrame(0.28, 0.0), 2);
    assert.equal(furnaceAnimationFrame(0.40, 0.0), 3);
    for (let k = 0; k < 20; k++) {
        const frame = furnaceAnimationFrame(0.5 + k * 0.13, 0.0);
        assert.ok(FURNACE_FIRE_LOOP.includes(frame), `quadro fora do loop: ${frame}`);
    }
});

test('updateFurnaceAtlasFrames desenha somente as células animadas quando o quadro muda', () => {
    const puts = [];
    const ctx = {
        createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
        putImageData: (img, x, y) => puts.push({ img, x, y }),
    };
    const atlas = { image: { getContext: () => ctx }, needsUpdate: false };
    const coalRect = atlasTileRect(TILE.FURNACE_FRONT_ON);
    const woodRect = atlasTileRect(TILE.FURNACE_FRONT_ON_WOOD);

    assert.equal(updateFurnaceAtlasFrames(atlas, 0, 2), true);
    assert.equal(atlas.needsUpdate, true);
    assert.equal(puts.length, 2);
    assert.deepEqual([puts[0].x, puts[0].y], [coalRect.x, coalRect.y]);
    assert.deepEqual([puts[1].x, puts[1].y], [woodRect.x, woodRect.y]);

    atlas.needsUpdate = false;
    assert.equal(updateFurnaceAtlasFrames(atlas, 0, 2), false);
    assert.equal(atlas.needsUpdate, false);
    assert.equal(puts.length, 2);

    assert.equal(updateFurnaceAtlasFrames(atlas, 6, 2), true);
    assert.equal(puts.length, 3);
    assert.deepEqual([puts[2].x, puts[2].y], [coalRect.x, coalRect.y]);
});

test('snapshot do mesher empacota combustível e estado aceso sem perder orientação', () => {
    const data = new Uint8Array(CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT);
    const skyLight = new Uint8Array(data.length);
    const blockLight = new Uint8Array(data.length);
    const set = (x, y, z, id) => { data[x + z * CHUNK_SIZE + y * CHUNK_SIZE * CHUNK_SIZE] = id; };
    set(1, 5, 1, ID.FURNACE);
    set(2, 5, 1, ID.FURNACE);
    set(3, 5, 1, ID.FURNACE);
    set(4, 5, 1, ID.FURNACE);
    const chunk = { cx: 0, cz: 0, maxY: 5, data, skyLight, blockLight, meshVersion: 1 };
    const fuels = new Map([['1,5,1', null], ['2,5,1', 'coal'], ['3,5,1', 'wood'], ['4,5,1', 'wood']]);
    const lit = new Set(['4,5,1']);
    const snap = extractChunkMeshSnapshot(chunk, () => null, {
        getFacing: () => 'east',
        isBurning: (x, y, z) => lit.has(`${x},${y},${z}`),
        getFurnaceFuel: (x, y, z) => fuels.get(`${x},${y},${z}`) ?? null,
    });
    const st = (x) => snap.states[x + 1 * CHUNK_SIZE + 5 * CHUNK_SIZE * CHUNK_SIZE];
    assert.equal(st(1) & 48, 0);
    assert.equal(st(2) & 48, 16);
    assert.equal(st(3) & 48, 32);
    assert.equal(st(4) & 48, 32);
    assert.equal(st(4) & 4, 4);
    assert.equal(st(3) & 4, 0);
    assert.equal(st(4) & 3, st(1) & 3);
});

test('mesher usa snapshot.atlasRows para impedir sangramento de linha no atlas', () => {
    const data = new Uint8Array(CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT);
    const skyLight = new Uint8Array(data.length).fill(15);
    const blockLight = new Uint8Array(data.length);
    data[4 + 4 * CHUNK_SIZE + 5 * CHUNK_SIZE * CHUNK_SIZE] = ID.FURNACE;
    const chunk = { cx: 0, cz: 0, maxY: 6, data, skyLight, blockLight, meshVersion: 1 };
    const snap = extractChunkMeshSnapshot(chunk, () => null, {});
    assert.equal(snap.atlasRows, ATLAS_ROWS);

    const normal = buildChunkMeshBuffers(snap);
    // Simula um worker com ATLAS_ROWS diferente recebendo snapshot de 12 linhas.
    const remapped = buildChunkMeshBuffers({ ...snap, atlasRows: ATLAS_ROWS + 2 });
    let maxVNormal = 0, maxVRemapped = 0;
    for (let i = 1; i < normal.uvs.length; i += 2) {
        if (normal.uvs[i] > maxVNormal) maxVNormal = normal.uvs[i];
        if (remapped.uvs[i] > maxVRemapped) maxVRemapped = remapped.uvs[i];
    }
    const row0Pad = 0.5;
    assert.ok(Math.abs(maxVNormal - (1 - row0Pad / (ATLAS_ROWS * TILE_PX))) < 1e-6);
    assert.ok(Math.abs(maxVRemapped - (1 - row0Pad / ((ATLAS_ROWS + 2) * TILE_PX))) < 1e-6);
});

test('a arte da fornalha não usa Math.random', () => {
    const src = readFileSync(new URL('../world-textures.js', import.meta.url), 'utf8');
    const start = src.indexOf('export const FURNACE_PALETTE');
    const end = src.indexOf('export function createTilePixelSource');
    assert.ok(start > 0 && end > start, 'bloco da fornalha não encontrado');
    assert.doesNotMatch(src.slice(start, end), /Math\.random\(/);
});
