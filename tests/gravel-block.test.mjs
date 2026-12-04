import test from 'node:test';
import assert from 'node:assert/strict';

import { atlasUV, BLOCKS, ID, ITEMS, TILE, TILE_PX } from '../world-catalog.js';
import {
    BLOCK_MATERIALS, blockMaterialFor, materialSoundName,
} from '../world-block-materials.js';
import { SOUND_RECIPES } from '../world-audio.js';
import { itemSuggestionNames } from '../world-chat-completion.js';
import { createTilePixelSource, gravelPixel, sandPixel, stonePixel } from '../src/textures/block-textures.js';
import { soilPixel } from '../world-ground-textures.js';
import { createTextureTools } from '../src/textures/texture-atlas.js';
import * as THREE from '../vendor/three/three.module.js';
import { createBreakParticleSystem } from '../world-break-particles.js';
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

test('dois bakes independentes de cascalho concordam em todos os texels', async () => {
    const { gravelPixel: otherBake } = await import('../src/textures/block-textures.js?segundo-bake');
    const cores = new Set();
    for (let y = 0; y < TILE_PX; y++) for (let x = 0; x < TILE_PX; x++) {
        assert.deepEqual(gravelPixel(x, y), otherBake(x, y));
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

test('a emenda do atlas não cria uma faixa e os texels vizinhos formam seixos', () => {
    const light = (x, y) => gravelPixel(x, y).reduce((a, b) => a + b) / 3;
    for (const [dx, dy] of [[1, 0], [0, 1]]) {
        let seam = 0, interior = 0, distant = 0;
        for (let y = 0; y < TILE_PX; y++) for (let x = 0; x < TILE_PX; x++) {
            const here = light(x, y);
            const jump = Math.abs(here - light(x + dx, y + dy));
            if (x + dx === TILE_PX || y + dy === TILE_PX) seam += jump;
            else interior += jump;
            distant += Math.abs(here - light(x + 3 * dx, y + 3 * dy));
        }
        const step = interior / (TILE_PX * (TILE_PX - 1));
        assert.ok(seam / TILE_PX < 1.5 * step, 'contraste excessivo na junta');
        assert.ok(step < 0.7 * distant / TILE_PX ** 2, 'granulação domina a forma');
    }
});

test('o chanfro desce da face iluminada para a sombra de contato em três seixos', () => {
    const light = ([x, y]) => gravelPixel(x, y).reduce((a, b) => a + b) / 3;
    for (const points of [
        [[6, 3], [9, 5], [9, 6]],
        [[3, 15], [5, 17], [5, 18]],
        [[4, 20], [6, 22], [7, 23]],
    ]) {
        const [lit, flank, crack] = points.map(light);
        assert.ok(lit > flank + 20 && flank > crack + 20);
    }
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

    assert.ok(cascalho[0] > 120 && cascalho[0] < 200, 'luminosidade do agregado');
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

test('as lascas de cascalho reutilizam o material do mundo com recortes do tile', () => {
    const scene = new THREE.Scene();
    const terrain = new THREE.MeshLambertMaterial({ map: new THREE.Texture() });
    const particles = createBreakParticleSystem({
        THREE, getScene: () => scene, getBlockColor: () => 0xffffff,
        getTerrainMaterial: () => terrain, getImmersionAt: () => 0,
    });
    particles.spawn(0, 0, 0, ID.GRAVEL, { count: 2 });
    const [a, b] = scene.children;
    assert.equal(a.material, terrain);
    assert.equal(b.geometry, a.geometry);
    const uv = a.geometry.attributes.uv;
    const tile = atlasUV(TILE.GRAVEL);
    const origins = new Set();
    for (let i = 0; i < uv.count; i += 4) {
        const xs = [], ys = [];
        for (let j = i; j < i + 4; j++) {
            xs.push((uv.getX(j) - tile.u0) * TILE_PX / tile.uWidth);
            ys.push((uv.getY(j) - tile.v0) * TILE_PX / tile.vHeight);
        }
        for (const axis of [xs, ys]) {
            assert.ok(Math.min(...axis) > 0 && Math.max(...axis) < TILE_PX);
            assert.ok(Math.abs(Math.max(...axis) - Math.min(...axis) - 3) < 1e-4);
        }
        origins.add([Math.min(...xs), Math.min(...ys)].join(','));
    }
    assert.equal(origins.size, 6);
    particles.spawn(1, 0, 0, ID.STONE, { count: 1 });
    assert.equal(scene.children.at(-1).material.map, null);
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
