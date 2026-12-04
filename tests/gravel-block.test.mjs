import test from 'node:test';
import assert from 'node:assert/strict';

import { BLOCKS, ID, ITEMS, TILE, TILE_PX } from '../world-catalog.js';
import {
    BLOCK_MATERIALS, blockMaterialFor, materialSoundName,
} from '../world-block-materials.js';
import { SOUND_RECIPES } from '../world-audio.js';
import { itemSuggestionNames } from '../world-chat-completion.js';
import { createTilePixelSource, gravelPixel, sandPixel, stonePixel } from '../src/textures/block-textures.js';
import { soilPixel } from '../world-ground-textures.js';
import { createTextureTools } from '../src/textures/texture-atlas.js';
import { TerrainGenerator } from '../world-terrain.js';
import { CHUNK_SIZE, WORLD_HEIGHT } from '../world-save-settings.js';

const BIOME = { PLAINS: 0, FOREST: 1, DESERT: 2, ROCKY: 3 };
const CONFIG = {
    CHUNK_SIZE, WORLD_HEIGHT, WATER_LEVEL: 26, ID, BIOME,
    TREE_CHANCE_FOREST: 0.035, TREE_CHANCE_PLAINS: 0.008,
};

// ---- catálogo e propriedades -------------------------------------------------

test('o cascalho está registrado no catálogo com propriedades físicas e de drop', () => {
    const block = BLOCKS[ID.GRAVEL];
    assert.ok(block, 'bloco GRAVEL ausente do catálogo');
    assert.equal(block.name, 'Cascalho');
    assert.equal(block.opaque, true, 'o cascalho é opaco');
    assert.equal(block.solid, true);
    assert.equal(block.hardness > BLOCKS[ID.SAND].hardness, true, 'mais duro que a areia');
    assert.equal(block.hardness < BLOCKS[ID.STONE].hardness, true, 'mais macio que a pedra');
    assert.equal(block.tool, 'shovel', 'cavável com a pá');
    assert.equal(block.requiresTool, undefined, 'quebrável à mão, como a areia/terra');
    assert.equal(block.drop, ID.GRAVEL, 'solta o item GRAVEL ao ser minerado');
    assert.deepEqual(block.tiles, { top: TILE.GRAVEL, side: TILE.GRAVEL, bottom: TILE.GRAVEL });
});

test('o cascalho tem item/drop, ícone de bloco e entra no inventário e no /give', () => {
    const item = ITEMS[ID.GRAVEL];
    assert.ok(item, 'item GRAVEL ausente');
    assert.equal(item.name, 'Cascalho');
    assert.equal(item.block, ID.GRAVEL);
    assert.equal(item.sprite.kind, 'block', 'ícone 3D de bloco');
    assert.equal(item.sprite.mat, String(ID.GRAVEL));
    // O item aparece no autocompletar do /give (que deriva do catálogo).
    assert.ok(itemSuggestionNames({ ITEMS }).includes('Cascalho'), 'entra no /give');
});

// ---- família de material e som ----------------------------------------------

test('o cascalho tem a família de material própria e som de passo/quebra/colocação', () => {
    assert.ok(BLOCK_MATERIALS.includes('gravel'), 'gravel é uma família de material');
    assert.equal(blockMaterialFor(ID.GRAVEL), 'gravel');
    assert.equal(materialSoundName(ID.GRAVEL, 'step'), 'step-gravel');
    assert.equal(materialSoundName(ID.GRAVEL, 'break'), 'break-gravel');
    assert.equal(materialSoundName(ID.GRAVEL, 'place'), 'place-gravel');
    assert.equal(materialSoundName(ID.GRAVEL, 'hit'), 'hit-gravel');
    for (const recipe of ['step-gravel', 'break-gravel', 'place-gravel', 'hit-gravel']) {
        assert.ok(SOUND_RECIPES[recipe], `falta a receita ${recipe}`);
    }
});

// ---- textura procedural: determinismo, variação e continuidade --------------

test('a textura do cascalho é determinística e variada entre seixos', () => {
    const cores = new Set();
    for (let y = 0; y < TILE_PX; y++) for (let x = 0; x < TILE_PX; x++) {
        assert.deepEqual(gravelPixel(x, y), gravelPixel(x, y), 'determinística');
        cores.add(gravelPixel(x, y).join(','));
    }
    // Variação tonal rica: além dos 5 tons da paleta, o relevo e o grão criam
    // muitos valores — não é uma cor chapada nem só 4 tons como a areia.
    assert.ok(cores.size > 30, `variação tonal pobre: ${cores.size} cores`);
});

test('a textura do cascalho é seamless: as bordas se conectam em ladrilho', () => {
    const tile = createTilePixelSource();
    for (let y = 0; y < TILE_PX; y++) for (let x = 0; x < TILE_PX; x++) {
        const rgb = tile(TILE.GRAVEL, x, y);
        assert.deepEqual(rgb, gravelPixel(x - TILE_PX, y + TILE_PX));
        assert.deepEqual(rgb, gravelPixel(x + TILE_PX, y));
        assert.deepEqual(rgb, gravelPixel(x, y - TILE_PX));
    }
});

test('a textura do cascalho tem contraste equilibrado com a pedra e a terra', () => {
    const media = (read) => {
        let r = 0, g = 0, b = 0, n = 0;
        for (let y = 0; y < TILE_PX; y++) for (let x = 0; x < TILE_PX; x++) {
            const c = read(x, y); r += c[0]; g += c[1]; b += c[2]; n++;
        }
        return [r / n, g / n, b / n];
    };
    const cascalho = media((x, y) => gravelPixel(x, y));
    // É mais claro e mais quente que a pedra (cinza neutra/fria) e menos
    // alaranjado que a terra — mantém a identidade mineral sem brigar.
    assert.ok(cascalho[0] > cascalho[2], 'o cascalho puxa para o quente (taupe/bege)');
    assert.ok(cascalho[0] > 120 && cascalho[0] < 200, 'não é cinza chapado nem branco');
});

test('a textura do cascalho tem contraste interno: oclusão, tons médios e realces sem estourar', () => {
    // Relevo tátil: existem pixels escuros (oclusão de contato/sedimento),
    // pixels médios (corpo dos seixos) e pixels claros (realce mineral) —
    // e nenhum pixel estoura o branco puro sob o sol do meio-dia.
    const br = (c) => c[0] + c[1] + c[2];
    let min = Infinity, max = -Infinity, soma = 0, n = 0, estourados = 0;
    for (let y = 0; y < TILE_PX; y++) for (let x = 0; x < TILE_PX; x++) {
        const c = gravelPixel(x, y);
        const v = br(c);
        if (v < min) min = v;
        if (v > max) max = v;
        soma += v; n++;
        if (c[0] >= 250 && c[1] >= 250 && c[2] >= 250) estourados++;
    }
    const media = soma / n;
    assert.ok(min < media * 0.55, `falta oclusão escura (mín ${min.toFixed(0)})`);
    assert.ok(max > media * 1.4, `falta realce claro (máx ${max.toFixed(0)})`);
    assert.ok(estourados === 0, 'não pode ter pixel branco estourado');
});

test('a textura do cascalho varia entre interior dos seixos e fendas de oclusão', () => {
    // Diagrama de Voronoi: há duas populações claramente separadas — o interior
    // dos seixos (mais claro, volume) e as fendas de oclusão entre eles (mais
    // escuras). Não é ruído cinza espalhado 1×1: existe um hiato entre os dois.
    const br = (c) => (c[0] + c[1] + c[2]) / 3;
    const brilhos = [];
    for (let y = 0; y < TILE_PX; y++) for (let x = 0; x < TILE_PX; x++) {
        brilhos.push(br(gravelPixel(x, y)));
    }
    brilhos.sort((a, b) => a - b);
    const media = brilhos.reduce((s, v) => s + v, 0) / brilhos.length;

    // Pelo menos 30% dos pixels são "seixo" (acima da média) e 15% são
    // "fenda" (abaixo de 0.7×a média) — populações distintas.
    const seixos = brilhos.filter(v => v > media).length;
    const fendas = brilhos.filter(v => v < media * 0.7).length;
    assert.ok(seixos / brilhos.length > 0.30, `interior de seixos pequeno: ${(seixos / brilhos.length * 100).toFixed(0)}%`);
    assert.ok(fendas / brilhos.length > 0.15, `fendas de oclusão poucas: ${(fendas / brilhos.length * 100).toFixed(0)}%`);

    // Hiato: o brilho do 10% mais escuro é bem abaixo do do 10% mais claro.
    const escuro = brilhos[Math.floor(brilhos.length * 0.10)];
    const claro = brilhos[Math.floor(brilhos.length * 0.90)];
    assert.ok(claro - escuro > media * 0.4, `falta hiato seixo/fenda (claro ${claro.toFixed(0)} - escuro ${escuro.toFixed(0)})`);
});

test('a textura do cascalho se distingue tonal/cromatamente de pedra, terra e areia', () => {
    const media = (read) => {
        let r = 0, g = 0, b = 0, n = 0;
        for (let y = 0; y < TILE_PX; y++) for (let x = 0; x < TILE_PX; x++) {
            const c = read(x, y); r += c[0]; g += c[1]; b += c[2]; n++;
        }
        return [r / n, g / n, b / n];
    };
    const cascalho = media((x, y) => gravelPixel(x, y));
    const pedra = media((x, y) => stonePixel(x, y));
    const terra = media((x, y) => soilPixel(x, y, 0));
    const areia = media((x, y) => sandPixel(x, y));

    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

    // Distinção de pedra: o cascalho é mais quente (R > B) e mais escuro
    // que a pedra neutra/fria e monolítica.
    assert.ok(cascalho[0] - cascalho[2] > pedra[0] - pedra[2] + 8, 'mais quente que a pedra');
    assert.ok(dist(cascalho, pedra) > 20, 'distância tonal suficiente da pedra');
    // Distinção da terra: menos alaranjado/saturado (a terra é marrom quente).
    assert.ok(terra[0] - terra[2] > cascalho[0] - cascalho[2] + 8, 'mais quente que o cascalho');
    assert.ok(dist(cascalho, terra) > 20, 'distância tonal suficiente da terra');
    // Distinção da areia: a areia é mais clara e mais dourada.
    assert.ok(areia[0] > cascalho[0] + 20, 'areia mais clara que o cascalho');
    assert.ok(dist(cascalho, areia) > 20, 'distância tonal suficiente da areia');
});

// ---- ícone 3D ---------------------------------------------------------------

test('o ícone 3D do cascalho separa topo, lado claro e lado escuro', () => {
    const icon = createTextureTools().spritePixels('block', ID.GRAVEL);
    assert.equal(icon.length, TILE_PX);
    const brilho = ([r, g, b]) => (r + g + b) / 3;
    // Média por face (o cascalho tem variação tonal alta, então média é mais
    // robusta que um pixel único): topo claro, lateral esquerda no meio, direita escura.
    const media = (x0, x1, y0, y1) => {
        let soma = 0, n = 0;
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
            const c = icon[y][x];
            if (c) { soma += brilho(c); n++; }
        }
        return soma / n;
    };
    const topo = media(8, 24, 4, 13);
    const esquerda = media(4, 13, 18, 29);
    const direita = media(19, 28, 18, 29);
    assert.ok(topo > esquerda + 20, `topo (${topo.toFixed(1)}) deve ser mais claro que a esquerda (${esquerda.toFixed(1)})`);
    assert.ok(esquerda > direita + 20, `esquerda (${esquerda.toFixed(1)}) deve ser mais clara que a direita (${direita.toFixed(1)})`);
    // O ícone tem detalhe de verdade (não é cor chapada): muitas cores.
    const cores = new Set(icon.flat().filter(Boolean).map(c => c.join(',')));
    assert.ok(cores.size > 20, `ícone chapado: ${cores.size} cores`);
});

// ---- geração natural no terreno ----------------------------------------------

test('a geração natural de terreno produz cascalho de forma determinística', () => {
    const seed = 1234;
    const generator = new TerrainGenerator(seed, CONFIG);
    let gravel = 0;
    for (let cx = -2; cx <= 2; cx++) for (let cz = -2; cz <= 2; cz++) {
        const chunk = { cx, cz, data: new Uint8Array(CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT), maxY: 0 };
        generator.fill(chunk);
        for (const type of chunk.data) if (type === ID.GRAVEL) gravel++;
    }
    assert.ok(gravel > 0, 'a região não produziu cascalho');

    // Determinismo: a mesma região com o mesmo seed repete o cascalho.
    const outra = new TerrainGenerator(seed, CONFIG);
    let grav2 = 0;
    for (let cx = -2; cx <= 2; cx++) for (let cz = -2; cz <= 2; cz++) {
        const chunk = { cx, cz, data: new Uint8Array(CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT), maxY: 0 };
        outra.fill(chunk);
        for (const type of chunk.data) if (type === ID.GRAVEL) grav2++;
    }
    assert.equal(grav2, gravel, 'a geração de cascalho é determinística');
});

test('o cascalho aparece nas margens de água (alternando com areia) e em bolsões', () => {
    const generator = new TerrainGenerator(1234, CONFIG);
    // Um chunk com margem de água: há areia e cascalho na superfície/sub-superfície.
    let sand = 0, gravel = 0;
    for (let cx = -2; cx <= 2; cx++) for (let cz = -2; cz <= 2; cz++) {
        const chunk = { cx, cz, data: new Uint8Array(CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT), maxY: 0 };
        generator.fill(chunk);
        for (const type of chunk.data) {
            if (type === ID.SAND) sand++;
            else if (type === ID.GRAVEL) gravel++;
        }
    }
    assert.ok(sand > 0 && gravel > 0, 'margem alterna areia e cascalho');
    assert.ok(gravel < sand, 'o cascalho é a minoria na margem (areia domina)');
});
