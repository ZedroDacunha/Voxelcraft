// Cogumelos luminosos — Etapa 2: **duas cores**, uma luz cada.
//
// A Etapa 1 colocou um cogumelo só (ID 150) com uma cor sorteada por célula. A
// Etapa 2 troca isso por **dois blocos** de verdade (153 vermelho, 154 azul), com
// espectro próprio no catálogo, cor por bolsão 8×8 no gerador e a matiz
// propagada até o vértice da malha e a luz da mão. O save antigo continua
// abrindo: o 150 é migrado para o vermelho.
//
// Este arquivo é a prova de ponta a ponta dessa etapa: catálogo → bolsão →
// geração → luz/cor → mesher → render → save → mão. Os pins antigos de
// `tests/cave-features.test.mjs` cobrem a geometria e a câmara; aqui ficam as
// regras **novas**.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { BLOCKS, CAVE_MUSHROOM_LIGHT, ID, ITEMS, LIGHT_SPECTRA, TILE } from '../world-catalog.js';
import { CHUNK_SIZE, WORLD_HEIGHT } from '../world-save-settings.js';
import { BIOME, TREE_CHANCE_FOREST, TREE_CHANCE_PLAINS, WATER_LEVEL } from '../src/world/world-constants.js';
import { TerrainGenerator } from '../world-terrain.js';
import {
    GLOW_MUSHROOM_VARIANTS, glowMushroomVariantOfBlock, isGlowMushroom, isMushroomAnchorAt, mushroomPocketAt,
} from '../src/world/world-cave-features.js';
import { COLOR_FULL, blockLightSource, mixSpectra, spectrumColor, tintWarmLight, WARM_COLOR } from '../world-light-spectrum.js';
import { propagateBlockLightSpectrum, rebuildLocalBlockLight } from '../world-light-region.js';

const CONFIG = Object.freeze({
    CHUNK_SIZE, WORLD_HEIGHT, WATER_LEVEL, ID, BIOME,
    TREE_CHANCE_FOREST, TREE_CHANCE_PLAINS,
});
const PLANE = CHUNK_SIZE * CHUNK_SIZE;
const at = (lx, y, lz) => lx + lz * CHUNK_SIZE + y * PLANE;

const RED = ID.RED_GLOW_MUSHROOM;
const BLUE = ID.BLUE_GLOW_MUSHROOM;
const SAMPLES = [[18473, 0, 0], [18473, 5, -3], [991, -7, 4], [20251209, 2, 2]];

// ---------------------------------------------------------------------------
// Catálogo: dois blocos, dois espectros, dois itens
// ---------------------------------------------------------------------------

test('catálogo: dois cogumelos de verdade, cada um com o seu espectro', () => {
    assert.equal(RED, 153);
    assert.equal(BLUE, 154);
    for (const variant of GLOW_MUSHROOM_VARIANTS) {
        const block = BLOCKS[variant.block];
        assert.ok(block, `bloco ${variant.name} ausente do catálogo`);
        assert.equal(block.light, CAVE_MUSHROOM_LIGHT, 'luz igual nos dois: só a cor muda');
        assert.equal(block.lightSpectrum, variant.spectrum);
        assert.ok(LIGHT_SPECTRA[variant.spectrum], `espectro ${variant.spectrum} ausente`);
        assert.equal(block.solid, false, 'não fecha o vão da caverna');
        assert.equal(block.opaque, false, 'não oclui luz');
        assert.equal(block.render, 'instanced', 'renderizado pelo caminho instanciado');
        assert.equal(block.collectible, false, 'quem solta item é o `drop`/item, não o bloco');
        assert.equal(block.drop, variant.block, 'dropa a si mesmo');
        assert.equal(ITEMS[variant.block].block, variant.block, 'item replanta o mesmo bloco');
    }
    // Os dois chapéus são tiles distintos e nenhum reaproveita o outro.
    assert.notEqual(TILE.GLOW_MUSHROOM_CAP_RED, TILE.GLOW_MUSHROOM_CAP_BLUE);
    assert.equal(TILE.GLOW_MUSHROOM_CAP_RED, 47);
    assert.equal(TILE.GLOW_MUSHROOM_CAP_BLUE, 48);
    assert.equal(TILE.GLOW_MUSHROOM_STEM, 49);
});

test('catálogo: o 150 é legado (não é bloco) e a migração aponta para o vermelho', () => {
    assert.equal(ID.GLOW_MUSHROOM, 150, 'o número histórico não muda de significado no `ID`');
    assert.equal(BLOCKS[ID.GLOW_MUSHROOM], undefined, 'o 150 não pode ser colocado no mundo');
    assert.equal(ITEMS[ID.GLOW_MUSHROOM].block, RED, 'o item legado replanta vermelho');
    assert.equal(glowMushroomVariantOfBlock(ID.GLOW_MUSHROOM), -1, 'o 150 não é um bloco de cogumelo');
    assert.equal(glowMushroomVariantOfBlock(RED), 0);
    assert.equal(glowMushroomVariantOfBlock(BLUE), 1);
    assert.equal(glowMushroomVariantOfBlock(ID.STONE), -1);
});

test('catálogo: `isGlowMushroom` cobre os dois e nada mais', () => {
    assert.ok(isGlowMushroom(RED, ID));
    assert.ok(isGlowMushroom(BLUE, ID));
    for (const type of [0, ID.STONE, ID.TORCH, ID.STALAGMITE, ID.STALACTITE, ID.GLASS, ID.WATER]) {
        assert.ok(!isGlowMushroom(type, ID), `${type} não é cogumelo`);
    }
});

test('espectro: vermelho e azul são cores diferentes e nenhuma é branca', () => {
    const red = LIGHT_SPECTRA.red, blue = LIGHT_SPECTRA.blue;
    assert.ok(red[0] > red[1] && red[0] > red[2], 'vermelho puxa o canal R');
    assert.ok(blue[2] > blue[0] && blue[2] > blue[1], 'azul puxa o canal B');
    for (const cor of [red, blue]) {
        for (const canal of cor) assert.ok(canal >= 0 && canal <= 1, 'espectro fora de 0..1');
        assert.ok(!(cor[0] === cor[1] && cor[1] === cor[2]), 'espectro cinza não identifica a cor');
        assert.equal(Math.max(...cor), 1, 'normalizado pelo pico');
    }
    // A tocha continua âmbar: o `WARM_COLOR` da casa é o branco quente dos três.
    assert.deepEqual([...WARM_COLOR], [COLOR_FULL, COLOR_FULL, COLOR_FULL]);
    const torch = blockLightSource(ID.TORCH);
    assert.equal(torch.spectrum, null, 'a tocha não tem espectro (é o caminho quente)');
    assert.equal(torch.light, BLOCKS[ID.TORCH].light);
    const mushroom = blockLightSource(RED);
    assert.deepEqual([...mushroom.spectrum], [...LIGHT_SPECTRA.red], 'o espectro semeia a cor do próprio bloco');
    assert.equal(mushroom.light, CAVE_MUSHROOM_LIGHT);
    // O `rgb` sai na escala de **byte** do canal de cor, não em 0..1.
    assert.deepEqual([...mushroom.rgb], spectrumColor('red'));
});

test('tintWarmLight troca a matiz sem trocar a luminância', () => {
    const warm = { r: 0.9, g: 0.7, b: 0.4 };
    const out = tintWarmLight(warm, LIGHT_SPECTRA.red, 1, { r: 0, g: 0, b: 0 });
    assert.ok(out.r > out.g && out.r > out.b, 'o resultado puxa para o rubi');
    // O pico é preservado (o `mix` é normalizado), então não há clarão.
    assert.ok(Math.abs(Math.max(out.r, out.g, out.b) - Math.max(warm.r, warm.g, warm.b)) < 1e-9,
        'tint não muda a luminância do pico');
    // Força 0 devolve exatamente o âmbar de entrada.
    const zero = tintWarmLight(warm, LIGHT_SPECTRA.red, 0, { r: 0, g: 0, b: 0 });
    assert.equal(zero.r, warm.r);
    assert.equal(zero.g, warm.g);
    assert.equal(zero.b, warm.b);
});

test('mixSpectra mistura duas cores por peso e normaliza pelo pico', () => {
    const meio = mixSpectra(LIGHT_SPECTRA.red, LIGHT_SPECTRA.blue, 0.5, [0, 0, 0]);
    assert.ok(Math.max(...meio) <= 1, 'normalizado');
    assert.ok(meio[0] > 0.3 && meio[2] > 0.3, 'a mistura carrega os dois extremos');
    assert.ok(!(meio[0] === meio[2]), 'mistura de vermelho e azul não vira branco');
    // Um só lado devolve a cor daquele lado.
    assert.deepEqual([...mixSpectra(LIGHT_SPECTRA.red, LIGHT_SPECTRA.blue, 0, [0, 0, 0])], [...LIGHT_SPECTRA.red]);
    assert.deepEqual([...mixSpectra(LIGHT_SPECTRA.red, LIGHT_SPECTRA.blue, 1, [0, 0, 0])], [...LIGHT_SPECTRA.blue]);
});

test('spectrumColor converte o espectro para a escala de byte do canal de cor', () => {
    for (const cor of [LIGHT_SPECTRA.red, LIGHT_SPECTRA.blue]) {
        const bytes = spectrumColor(cor);
        assert.equal(bytes.length, 3);
        assert.equal(Math.max(...bytes), COLOR_FULL, 'pico no teto do canal');
        for (const b of bytes) assert.ok(Number.isInteger(b) && b >= 0 && b <= COLOR_FULL);
    }
});

// ---------------------------------------------------------------------------
// Bolsão de cor: 8×8 colunas, o aglomerado inteiro da mesma cor
// ---------------------------------------------------------------------------

test('o bolsão de cor é determinístico e só depende da seed', () => {
    for (const [wx, wz] of [[0, 0], [7, 7], [8, 8], [-1, -9], [123, -45]]) {
        const a = mushroomPocketAt(wx, wz, 18473);
        const b = mushroomPocketAt(wx, wz, 18473);
        assert.equal(a, b, 'mesma entrada, mesmo bolsão');
        assert.ok(a === 0 || a === 1, `bolsão inválido ${a}`);
    }
});

test('o bolsão é constante dentro de cada bloco de 8×8 colunas', () => {
    for (let pz = -4; pz <= 4; pz++) {
        for (let px = -4; px <= 4; px++) {
            const esperado = mushroomPocketAt(px * 8, pz * 8, 991);
            for (let dz = 0; dz < 8; dz++) {
                for (let dx = 0; dx < 8; dx++) {
                    assert.equal(mushroomPocketAt(px * 8 + dx, pz * 8 + dz, 991), esperado,
                        `colisão de bolsão em ${px * 8 + dx},${pz * 8 + dz}`);
                }
            }
        }
    }
});

test('as duas cores têm bolsões no mapa (nenhuma fica sem uso)', () => {
    const vistos = new Set();
    for (let pz = -16; pz < 16; pz++) for (let px = -16; px < 16; px++) {
        vistos.add(mushroomPocketAt(px * 8, pz * 8, 18473));
    }
    assert.deepEqual([...vistos].sort(), [0, 1], 'as duas cores aparecem em 256×256 colunas');
    // A proporção é grosseiramente metade/metade (não é 99%/1%).
    let red = 0, total = 0;
    for (let pz = -16; pz < 16; pz++) for (let px = -16; px < 16; px++) {
        total++;
        if (mushroomPocketAt(px * 8, pz * 8, 18473) === 0) red++;
    }
    const fracao = red / total;
    assert.ok(fracao > 0.35 && fracao < 0.65, `proporção ${fracao.toFixed(2)} fora de 35–65%`);
});

// ---------------------------------------------------------------------------
// Geração: o bloco colocado combina com o bolsão da âncora
// ---------------------------------------------------------------------------

test('cada aglomerado herda a cor do bolsão da âncora e não mistura cores', () => {
    let cogumelos = 0, aglomerados = 0;
    for (const [seed, cx, cz] of SAMPLES) {
        const generator = new TerrainGenerator(seed, CONFIG);
        const chunk = { cx, cz, maxY: 0, data: new Uint8Array(PLANE * WORLD_HEIGHT) };
        generator.fill(chunk);
        // Agrupa as células de cogumelo por (coluna âncora, y): as 1–3 células de
        // um aglomerado cabem no raio de 1 coluna em volta da âncora.
        const grupos = new Map();
        for (let y = 3; y < WORLD_HEIGHT; y++) {
            for (let lz = 0; lz < CHUNK_SIZE; lz++) {
                for (let lx = 0; lx < CHUNK_SIZE; lx++) {
                    const type = chunk.data[at(lx, y, lz)];
                    if (!isGlowMushroom(type, ID)) continue;
                    cogumelos++;
                    const wx = cx * CHUNK_SIZE + lx, wz = cz * CHUNK_SIZE + lz;
                    // Acha a âncora do aglomerado (uma coluna vizinha sorteada).
                    let chave = null, bolsao = null;
                    for (let dz = -1; dz <= 1 && chave === null; dz++) {
                        for (let dx = -1; dx <= 1; dx++) {
                            if (!isMushroomAnchorAt(wx + dx, wz + dz, seed)) continue;
                            chave = `${wx + dx},${wz + dz},${y}`;
                            bolsao = mushroomPocketAt(wx + dx, wz + dz, seed);
                            break;
                        }
                    }
                    assert.ok(chave, `cogumelo órfão em ${wx},${y},${wz}`);
                    const grupo = grupos.get(chave) ?? new Set();
                    grupo.add(type);
                    grupos.set(chave, grupo);
                    // A cor da célula é a do bolsão da **âncora**, não o bolsão da
                    // própria célula: uma célula na borda do bloco de 8×8 herda a
                    // cor do aglomerado a que pertence.
                    assert.equal(type, GLOW_MUSHROOM_VARIANTS[bolsao].block,
                        `cogumelo ${type} em ${wx},${wz} não bate com a âncora (${bolsao})`);
                }
            }
        }
        for (const grupo of grupos.values()) {
            assert.equal(grupo.size, 1, 'um aglomerado com as duas cores');
            aglomerados++;
        }
    }
    assert.ok(cogumelos > 0, 'amostra sem nenhum cogumelo não prova nada');
    assert.ok(aglomerados > 0, 'nenhum aglomerado encontrado');
    assert.ok(cogumelos > aglomerados, 'aglomerados de uma célula só não exercitam o caso');
});

test('os dois blocos aparecem num mundo gerado de verdade', () => {
    const vistos = new Set();
    for (const [seed, cx, cz] of SAMPLES) {
        const generator = new TerrainGenerator(seed, CONFIG);
        const chunk = { cx, cz, maxY: 0, data: new Uint8Array(PLANE * WORLD_HEIGHT) };
        generator.fill(chunk);
        for (let i = 0; i < chunk.data.length; i++) {
            const variant = glowMushroomVariantOfBlock(chunk.data[i]);
            if (variant >= 0) vistos.add(variant);
        }
    }
    assert.deepEqual([...vistos].sort(), [0, 1], 'o mundo gerado mostra as duas cores');
});

// ---------------------------------------------------------------------------
// Luz: a cor propaga junto com o nível e a mão usa a cor do bloco segurado
// ---------------------------------------------------------------------------

// Região mínima (1 chunk) para a propagação de cor. O kernel quer `blocks`,
// `chunkSize`, `leavesId` e `sourcesOf`; o nível já está no chunk.
function spectrumRegion(placements) {
    const chunk = {
        cx: 0, cz: 0,
        data: new Uint8Array(PLANE * WORLD_HEIGHT),
        skyLight: new Uint8Array(PLANE * WORLD_HEIGHT),
        blockLight: new Uint8Array(PLANE * WORLD_HEIGHT),
        blockLightColor: new Uint8Array(PLANE * WORLD_HEIGHT * 3),
    };
    // Piso de pedra para nada flutuar e parede fechando a caverna.
    for (let lz = 0; lz < CHUNK_SIZE; lz++) for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        chunk.data[at(lx, 10, lz)] = ID.STONE;
        chunk.data[at(lx, 17, lz)] = ID.STONE;
        for (let y = 11; y < 17; y++) chunk.blockLight[at(lx, y, lz)] = 0;
    }
    for (const [lx, y, lz, type] of placements) chunk.data[at(lx, y, lz)] = type;
    return chunk;
}

function buildSpectrum(chunk) {
    const read = (x, y, z) => {
        if (x < 0 || x >= CHUNK_SIZE || z < 0 || z >= CHUNK_SIZE || y < 0 || y >= WORLD_HEIGHT) return null;
        const i = at(x, y, z);
        return { type: chunk.data[i], light: chunk.blockLight[i] };
    };
    rebuildLocalBlockLight({
        x: 8, y: 13, z: 8, scratch: {},
        read,
        emission: type => BLOCKS[type]?.light ?? 0,
        attenuation: type => (type === 0 || BLOCKS[type]?.solid === false ? 1 : 0),
        write: (x, y, z, value) => {
            if (x < 0 || x >= CHUNK_SIZE || z < 0 || z >= CHUNK_SIZE || y < 0 || y >= WORLD_HEIGHT) return;
            chunk.blockLight[at(x, y, z)] = value;
        },
    });
    return chunk;
}

test('a cor da luz acompanha o nível e some longe do cogumelo', () => {
    // `propagateBlockLightSpectrum` mora em `world-light-region.js`; o kernel
    // devolve quantas células coloriu. Aqui uma região de um chunk já basta.
    for (const [type, nome] of [[RED, 'vermelho'], [BLUE, 'azul']]) {
        const chunk = buildSpectrum(spectrumRegion([[8, 11, 8, type]]));
        const region = [chunk];
        const out = [chunk.blockLightColor];
        const coloridos = propagateBlockLightSpectrum(region, out, {
            blocks: BLOCKS, chunkSize: CHUNK_SIZE, leavesId: ID.LEAVES,
            emission: (t) => blockLightSource(t),
            sourcesOf: (c) => {
                const list = [];
                for (let i = 0; i < c.data.length; i++) if (BLOCKS[c.data[i]]?.light > 0) list.push(i);
                return list.length ? list : null;
            },
            scratch: {},
        });
        assert.ok(coloridos > 0, `${nome}: nenhuma célula recebeu cor`);
        // A célula do cogumelo tem o pico do espectro; longe, a cor some (zero).
        const own = at(8, 11, 8) * 3;
        const cor = [chunk.blockLightColor[own], chunk.blockLightColor[own + 1], chunk.blockLightColor[own + 2]];
        assert.equal(Math.max(...cor), COLOR_FULL, `${nome}: fonte sem pico`);
        if (type === RED) assert.ok(cor[0] > cor[2], `${nome}: canal errado`);
        else assert.ok(cor[2] > cor[0], `${nome}: canal errado`);
        // A 5 células na horizontal o nível do cogumelo (6) já caiu a 1 — a cor
        // não pode chegar onde não há luz.
        const far = at(3, 11, 8) * 3;
        if (chunk.blockLight[at(3, 11, 8)] === 0) {
            assert.equal(chunk.blockLightColor[far] + chunk.blockLightColor[far + 1] + chunk.blockLightColor[far + 2], 0,
                `${nome}: cor vazou para célula sem nível`);
        }
    }
});

test('a luz da mão usa a cor do bloco segurado (vermelho rubi, azul cobalto)', async () => {
    const { HELD_LIGHTS } = await import('../world-point-lights.js');
    const red = HELD_LIGHTS.get(RED), blue = HELD_LIGHTS.get(BLUE);
    assert.ok(red && blue, 'os dois cogumelos têm luz de mão');
    assert.equal(red.color, 0xff4a52, 'rubi');
    assert.equal(blue.color, 0x4aa8ff, 'cobalto');
    // A mão do cogumelo é fraca por projeto: ~11–15% da tocha, sem competir
    // com ela — o cogumelo é decoração, não fonte portátil.
    const torch = HELD_LIGHTS.get(ID.TORCH);
    for (const held of [red, blue]) {
        assert.ok(held.base < torch.base * 0.2, 'cogumelo não pode competir com a tocha');
        assert.ok(held.base > 0.15, 'ainda tem de fazer alguma luz');
        assert.ok(held.distance < torch.distance, 'alcance menor que o da tocha');
        assert.ok(held.flicker <= torch.flicker, 'sem tremor mais nervoso que a chama');
    }
    assert.equal(red.base, blue.base, 'só a cor muda entre os dois');
    assert.equal(red.distance, blue.distance);
});

// ---------------------------------------------------------------------------
// Mesher e render: o atributo de matiz chega ao vértice e o shader o usa
// ---------------------------------------------------------------------------

test('o mesher emite `lightHue` (3 floats por vértice) sem estourar os atributos', () => {
    const source = readFileSync(new URL('../world-mesh-buffers.js', import.meta.url), 'utf8');
    assert.ok(/\[['"]lightHue['"],\s*['"]lightHue['"],\s*3\]/.test(source),
        'GEOMETRY_ATTRIBUTES precisa declarar lightHue com 3 componentes');
    assert.ok(source.includes("if (key === 'lightHue') return capacity * 3;"), 'rascunho com 3 floats');
    const mesher = readFileSync(new URL('../src/world/world-mesher.js', import.meta.url), 'utf8');
    assert.ok(mesher.includes("'lightHue'"), 'RESULT_KEYS/laço do mesher sem lightHue');
    // A força é derivada da saturação no shader: não há quarto componente.
    assert.ok(!/lightHue\[hueSlot \+ 3\]/.test(mesher), 'lightHue não pode ter quarto componente');
    const precompile = readFileSync(new URL('../world-shader-precompile.js', import.meta.url), 'utf8');
    assert.ok(precompile.includes("setAttribute('lightHue'"), 'dummy do precompile sem lightHue');
    // O orçamento de atributos do programa do terreno: o WebGL1 garante só 8.
    // position, normal, uv, color (do three) + torchInfluence (vec2, fundiu o
    // fogo da fornalha), sandConnection, lightHue = 7.
    const attributes = source.match(/const GEOMETRY_ATTRIBUTES\s*=\s*Object\.freeze\(\[([\s\S]*?)\]\);/)[1];
    assert.equal((attributes.match(/\[/g) || []).length, 7, 'GEOMETRY_ATTRIBUTES passou de 7 atributos');
    assert.ok(!/furnaceFlame/.test(attributes), 'o fogo da fornalha virou o y do torchInfluence');
});

test('o shader do terreno lê `lightHue` e mistura no emissivo quente', () => {
    const shader = readFileSync(new URL('../world-lighting-effects.js', import.meta.url), 'utf8');
    assert.ok(shader.includes("attribute vec3 lightHue"), 'atributo não declarado no vertex shader');
    assert.ok(shader.includes("attribute vec2 torchInfluence"), 'tocha e fornalha deviam ser um vec2');
    assert.ok(shader.includes('voxelHueStrengthOf'), 'a força da matiz não é derivada');
    assert.ok(shader.includes('voxelTerrainEmission'), 'não há mistura de matiz');
    assert.ok(shader.includes('0.86'), 'peso do emissivo mudou de valor');
});

test('o render da decoração tem material por variante com a cor do espectro', () => {
    const render = readFileSync(new URL('../src/world/world-cave-features-render.js', import.meta.url), 'utf8');
    assert.ok(render.includes('LIGHT_SPECTRA[variant.spectrum]'), 'material não usa o espectro da variante');
    assert.ok(render.includes('uCaveTint') && render.includes('uCaveTintMix'), 'tint não chega ao material');
    assert.ok(render.includes('cave-feature-light-v2'), 'cache key não versiona o tint');
    // Silhueta compartilhada: as duas cores usam a mesma geometria.
    assert.ok(render.includes('glowMushroomBoxes(variant)'), 'geometria não comparece a variante');
});

test('os espeleotemas leem a matiz da célula para tingir a própria luz', () => {
    const speleothems = readFileSync(new URL('../src/world/world-cave-speleothems.js', import.meta.url), 'utf8');
    assert.ok(speleothems.includes('packInstanceLightTinted'), 'sem empacotamento com matiz');
    assert.ok(speleothems.includes('hueStrength'), 'sem força de matiz na média');
    assert.ok(speleothems.includes('.tint'), 'a média não lê o canal de cor');
});

// ---------------------------------------------------------------------------
// Save: o mundo antigo abre e continua com a mesma cor migrada
// ---------------------------------------------------------------------------

test('o save v1 abre, migra o 150 para o vermelho e preserva os dois novos', async () => {
    const codec = await import('../world-save-codec.js');
    for (const fn of ['migrateLegacyBlock', 'migrateLegacyItem']) {
        assert.equal(typeof codec[fn], 'function', `${fn} ausente`);
    }
    assert.equal(codec.migrateLegacyBlock(ID.GLOW_MUSHROOM), RED, 'bloco legado vira vermelho');
    assert.equal(codec.migrateLegacyItem(ID.GLOW_MUSHROOM), RED, 'item legado vira vermelho');
    for (const type of [RED, BLUE, ID.STONE, ID.TORCH, 0]) {
        assert.equal(codec.migrateLegacyBlock(type), type, `${type} não devia mudar`);
    }
});

// ---------------------------------------------------------------------------
// Tipos do GLSL: o `check` só olha sintaxe de JS, então um `vec3` atribuído a
// `float` passava por todos os 1884 testes e derrubava a compilação no
// SwiftShader do CI — o canvas ficava preto e o teste de pixel só via "preto".
// ---------------------------------------------------------------------------

test('a emissão do terreno separa o canal quente do bioluminescente', async () => {
    const { readFileSync: read } = await import('node:fs');
    const fonte = read(new URL('../world-lighting-effects.js', import.meta.url), 'utf8');

    // Assinatura: (vec3 warm, vec3 steady, vec3 hue, float strength). O "steady"
    // é a base sem tremor — sem ele o cogumelo herdava a cintilação da chama.
    const assinatura = fonte.match(/vec3 voxelTerrainEmission\(([^)]*)\)/);
    assert.ok(assinatura, 'voxelTerrainEmission sumiu');
    const tipos = assinatura[1].split(',').map(p => p.trim().split(/\s+/)[0]);
    assert.deepEqual(tipos, ['vec3', 'vec3', 'vec3', 'float']);

    // A chamada do terreno: o canal quente leva o tremor, o estável não.
    assert.match(fonte, /vec3 caveWarm = voxelWarmLight\(vTorchInfluence \* torchFlicker\);/,
        'o canal quente perdeu o tremor da chama');
    assert.match(fonte, /vec3 caveSteady = voxelWarmLight\(vTorchInfluence\);/,
        'o canal estável ganhou o tremor — o cogumelo voltaria a cintilar');
    assert.match(fonte, /vec3 caveTint = voxelTerrainEmission\(caveWarm, caveSteady, vLightHue, caveHue\);/,
        'os dois canais não chegam na emissão');

    // Toda função GLSL usada tem de estar definida no bloco incluído, e na
    // ordem certa (o GLSL exige declaração antes do uso).
    const bloco = fonte.slice(fonte.indexOf('export const WARM_LIGHT_GLSL'),
        fonte.indexOf('export function warmLightRGB'));
    const definidas = [...bloco.matchAll(/(?:vec[234]|float)\s+(\w+)\s*\(/g)].map(m => m[1]);
    for (const nome of ['voxelWarmLight', 'voxelHueStrengthOf', 'voxelTerrainEmission']) {
        assert.ok(definidas.includes(nome), `${nome} é usada mas não definida no GLSL`);
    }
    assert.ok(bloco.indexOf('vec3 voxelWarmLight') < bloco.indexOf('vec3 voxelTerrainEmission'),
        'voxelWarmLight precisa vir antes de voxelTerrainEmission');
    // A crase fecharia o template literal do módulo: fora dela o GLSL não compila
    // e o programa inteiro cai (a tela preta de novo).
    const glsl = bloco.slice(bloco.indexOf('export const HUE_LIGHT_GLSL'));
    assert.ok(!glsl.slice(glsl.indexOf('`') + 1).split('`')[0].includes('`'), 'crase solta no GLSL');
});

// ---------------------------------------------------------------------------
// Regressões da Etapa 2 (branch `fix/iluminacao-cogumelos-etapa-1-core-rgb`)
// ---------------------------------------------------------------------------

/** Kernel de cor com o mesmo contrato do jogo (`sourcesOf`/`emission`). */
const KERNEL = Object.freeze({
    blocks: BLOCKS, chunkSize: CHUNK_SIZE, leavesId: ID.LEAVES,
    emission: (t) => blockLightSource(t),
    sourcesOf: (c) => {
        const list = [];
        for (let i = 0; i < c.data.length; i++) if (BLOCKS[c.data[i]]?.light > 0) list.push(i);
        return list.length ? list : null;
    },
});
const corEm = (chunk, lx, y, lz) => {
    const i = at(lx, y, lz) * 3;
    return [chunk.blockLightColor[i], chunk.blockLightColor[i + 1], chunk.blockLightColor[i + 2]];
};
const saturacao = (cor) => {
    const pico = Math.max(...cor);
    return pico ? (pico - Math.min(...cor)) / pico : 0;
};

test('a tocha ao lado não lava a cor do cogumelo (cada canal é independente)', () => {
    // O bug: a média entre fontes fazia a tocha votar branco com nível 14; o
    // azul do cogumelo (nível 6) virava cinza — saturação 0.
    const sozinho = buildSpectrum(spectrumRegion([[8, 11, 8, BLUE]]));
    propagateBlockLightSpectrum([sozinho], [sozinho.blockLightColor], KERNEL);
    const comTocha = buildSpectrum(spectrumRegion([[8, 11, 8, BLUE], [7, 11, 8, ID.TORCH]]));
    propagateBlockLightSpectrum([comTocha], [comTocha.blockLightColor], KERNEL);

    const puro = corEm(sozinho, 8, 11, 8);
    const perto = corEm(comTocha, 8, 11, 8);
    assert.ok(saturacao(puro) > 0.7, `azul sozinho já não é azul: ${puro}`);
    assert.ok(saturacao(perto) > 0.7, `o azul foi lavado pela tocha: ${perto}`);
    assert.ok(perto[2] > perto[0], `o canal azul devia dominar: ${perto}`);
    // A cor sai do BFS de cor, que não tem fonte quente votando: a tocha não
    // participa, então o azul chega inteiro.
    assert.deepEqual(perto, puro, 'a tocha não pode alterar a matiz do cogumelo');
});

test('dois cogumelos vizinhos de cores opostas somam magenta, nunca branco', () => {
    const chunk = buildSpectrum(spectrumRegion([[8, 11, 8, RED], [9, 11, 8, BLUE]]));
    propagateBlockLightSpectrum([chunk], [chunk.blockLightColor], KERNEL);
    const noVermelho = corEm(chunk, 8, 11, 8);
    // No próprio cogumelo vermelho a matiz tem de continuar vermelha...
    assert.ok(noVermelho[0] > noVermelho[1] && noVermelho[0] > noVermelho[2], `vermelho: ${noVermelho}`);
    // ...e no azul, azul. A cor de cada fonte sobrevive à vizinhança.
    const noAzul = corEm(chunk, 9, 11, 8);
    assert.ok(noAzul[2] > noAzul[0], `azul: ${noAzul}`);
    // No meio as duas se encontram: os três canais acendem (magenta) e o pico
    // fica limitado a COLOR_FULL — a soma não estoura para branco.
    const meio = corEm(chunk, 8, 11, 9);
    assert.ok(meio[0] > 0 && meio[2] > 0, `meio sem as duas cores: ${meio}`);
    assert.ok(Math.max(...meio) <= COLOR_FULL, `canal estourou: ${meio}`);
    assert.ok(Math.min(...meio) < Math.max(...meio), 'o meio virou branco puro');
});

test('quebrar o cogumelo limpa a cor sem deixar rastro (região e kernel local)', () => {
    const chunk = buildSpectrum(spectrumRegion([[8, 11, 8, RED]]));
    // Passada de região (como `rebuildSkyLight`), com o scratch dela.
    const regiao = {};
    propagateBlockLightSpectrum([chunk], [chunk.blockLightColor], { ...KERNEL, scratch: regiao });
    const antes = corEm(chunk, 8, 11, 8);
    assert.ok(antes[0] > 0, 'o vermelho devia estar propagado antes da quebra');

    // A quebra vai pelo caminho local: outro scratch, outro layout de índice.
    chunk.data[at(8, 11, 8)] = 0;
    buildSpectrum(chunk);
    propagateBlockLightSpectrum([chunk], [chunk.blockLightColor], { ...KERNEL, scratch: {} });

    assert.deepEqual(corEm(chunk, 8, 11, 8), [0, 0, 0], 'luz fantasma no lugar do cogumelo');
    for (let y = 11; y < 17; y++) for (let lz = 1; lz < 15; lz++) for (let lx = 1; lx < 15; lx++) {
        assert.deepEqual(corEm(chunk, lx, y, lz), [0, 0, 0], `luz fantasma em (${lx},${y},${lz})`);
    }
    // O scratch da região ainda guarda o rastro antigo: reutilizá-lo também limpa.
    propagateBlockLightSpectrum([chunk], [chunk.blockLightColor], { ...KERNEL, scratch: regiao });
    assert.deepEqual(corEm(chunk, 8, 11, 8), [0, 0, 0], 'luz fantasma ao reusar o scratch da região');
});

test('o nível da cor é o da fonte: cogumelo na luz de uma tocha não acende mais longe', () => {
    // O kernel filtravam fontes por `chunk.blockLight[fonte] >= 2`; dentro da
    // luz de uma tocha o cogumelo teria nível 14 e acenderia 14 células de azul.
    const chunk = buildSpectrum(spectrumRegion([[8, 11, 8, BLUE], [7, 11, 8, ID.TORCH]]));
    propagateBlockLightSpectrum([chunk], [chunk.blockLightColor], KERNEL);
    // A 6 células do cogumelo (o alcance dele é o próprio nível, 6) a cor some.
    for (const [lx, lz] of [[8, 16 - 1], [2, 11]]) {
        const longe = corEm(chunk, lx, 11, lz);
        assert.deepEqual(longe, [0, 0, 0], `azul além do alcance em (${lx},${lz}): ${longe}`);
    }
    // E perto continua azul, mesmo com a tocha do lado.
    const perto = corEm(chunk, 9, 11, 8);
    assert.ok(perto[2] > perto[0], `azul perto da tocha: ${perto}`);
});

test('o worker recebe os três canais RGB e o halo, com a cor já no primeiro snapshot', async () => {
    const { extractChunkMeshSnapshot, buildChunkMeshBuffers } = await import('../src/world/world-mesher.js');
    const { createMesherWorkerHandler } = await import('../src/world/world-mesher-worker.js');

    // Dois chunks vizinhos: o halo de um é o miolo rico do outro, e a cor tem de
    // atravessar a fronteira (o mesher interpola oito cantos, quatro no vizinho).
    const makeChunk = (cx) => {
        const c = {
            cx, cz: 0, maxY: 5, revision: 0, meshVersion: 0,
            data: new Uint8Array(PLANE * WORLD_HEIGHT),
            skyLight: new Uint8Array(PLANE * WORLD_HEIGHT),
            blockLight: new Uint8Array(PLANE * WORLD_HEIGHT),
            blockLightColor: new Uint8Array(PLANE * WORLD_HEIGHT * 3),
        };
        for (let y = 0; y <= 5; y++) for (let lz = 0; lz < CHUNK_SIZE; lz++) for (let lx = 0; lx < CHUNK_SIZE; lx++) {
            c.data[at(lx, y, lz)] = ID.STONE;
        }
        return c;
    };
    const left = makeChunk(0), right = makeChunk(1);
    // Ar em volta da célula e da célula vizinha: sem face exposta o mesher não
    // gera vértice nenhum para ler a cor.
    for (const [lx, lz] of [[CHUNK_SIZE - 1, 5], [CHUNK_SIZE - 1, 4], [CHUNK_SIZE - 2, 5]]) {
        left.data[at(lx, 3, lz)] = 0;
        right.data[at(lx === CHUNK_SIZE - 1 ? 0 : lx, 3, lz)] = 0;
    }
    // Cor viva na última coluna do chunk da esquerda: é o halo do da direita.
    const edge = at(CHUNK_SIZE - 1, 3, 5);
    left.blockLight[edge] = 9;
    left.blockLightColor[edge * 3] = 51;
    left.blockLightColor[edge * 3 + 1] = 127;
    left.blockLightColor[edge * 3 + 2] = 254;

    const getChunk = (cx) => (cx === 0 ? left : cx === 1 ? right : null);
    const snapshot = extractChunkMeshSnapshot(right, getChunk, { scratch: null });
    // O snapshot do halo: a célula de borda do vizinho fica em x = -1, que na
    // grade lateral é a coluna 0. Layout: x + (z+1)·lado + y·lado².
    const side = CHUNK_SIZE + 2;
    const haloIndex = 0 + (5 + 1) * side + 3 * side * side;
    assert.equal(snapshot.hue[haloIndex * 3], 51, 'canal R do halo não chegou ao snapshot');
    assert.equal(snapshot.hue[haloIndex * 3 + 1], 127, 'canal G do halo não chegou ao snapshot');
    assert.equal(snapshot.hue[haloIndex * 3 + 2], 254, 'canal B do halo não chegou ao snapshot');
    assert.equal(snapshot.light[haloIndex], 9, 'o nível do halo não chegou ao snapshot');

    // O worker devolve os mesmos três canais no resultado (a malha da GPU).
    const result = buildChunkMeshBuffers(snapshot, {}, false);
    assert.equal(result.lightHue.length, result.vertexCount * 3, 'resultado sem RGB por vértice');
    // Algum vértice na fronteira herdou o azul (o canto da face que olha o vizinho).
    let azul = 0;
    for (let i = 0; i < result.lightHue.length; i += 3) {
        if (result.lightHue[i + 2] > result.lightHue[i] + 0.05) azul++;
    }
    assert.ok(azul > 0, 'nenhum vértice recebeu o azul do halo');

    // Paridade: o handler do worker e a chamada direta produzem os mesmos bytes.
    const handler = createMesherWorkerHandler(() => {});
    let delivered = null;
    const captured = createMesherWorkerHandler((message) => { delivered = message; });
    captured({ data: { kind: 'build', jobId: 1, meshVersion: snapshot.meshVersion,
        snapshot: structuredClone(snapshot) } });
    assert.ok(delivered?.result, 'o worker não devolveu a malha');
    assert.deepEqual([...delivered.result.lightHue], [...result.lightHue], 'worker e thread principal divergem');
    assert.deepEqual([...delivered.result.torchInfluence], [...result.torchInfluence]);
    assert.ok(typeof handler === 'function');
});

test('todo chunk gerado registra as fontes e já nasce com luz e cor', async () => {
    const { worldFixture } = await import('./helpers/world-fixture.mjs');
    const { rebuildSkyLightColumn } = await import('../src/world/world-lighting.js');
    const world = worldFixture({
        BLOCKS, ID, hash2: (x, y, z) => (x * 31 + y * 17 + z * 7) >>> 0,
        isBedBlock: () => false, online: null,
        rebuildSkyLightColumn, WaterSystem: { isBlock: () => false, waterIds: null },
    });
    world.seed = 4242;
    world.furnaces = { get: () => null };
    world.getBlockFacing = () => 'south';
    world.remeshIfReady = () => {};
    world.markChunkDirty = () => {};
    world.refreshDecorationLight = () => {};
    world.rain = null; world.gravity = null; world.meshQueue = null;
    const chunk = {
        cx: 0, cz: 0, maxY: 17,
        data: new Uint8Array(PLANE * WORLD_HEIGHT), skyLight: new Uint8Array(PLANE * WORLD_HEIGHT),
        blockLight: new Uint8Array(PLANE * WORLD_HEIGHT), blockLightColor: new Uint8Array(PLANE * WORLD_HEIGHT * 3),
        lightChanged: false, revision: 0, meshVersion: 0,
    };
    // Caverna fechada com um cogumelo azul — a assinatura da Etapa 2.
    for (let lz = 0; lz < CHUNK_SIZE; lz++) for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        chunk.data[at(lx, 10, lz)] = ID.STONE;
        chunk.data[at(lx, 17, lz)] = ID.STONE;
    }
    chunk.data[at(8, 12, 8)] = BLUE;
    world.generator = { fill: () => {} };
    world.getChunk = (cx, cz) => (cx === 0 && cz === 0 ? chunk : null);
    world.finishGeneratedChunk(chunk);

    // Sem a marca, `rebuildSkyLight` pula a propagação inteira (hasBlockEmitter).
    assert.ok(world.lightSourceChunks.has('0,0'), 'chunk gerado sem marca de fonte de luz');

    world.rebuildSkyLight(chunk);
    assert.ok(chunk.blockLight[at(8, 12, 8)] > 0, 'o cogumelo nasceu apagado');
    assert.ok(chunk.blockLight[at(9, 12, 8)] > 0, 'a parede vizinha nasceu apagada');
    const cor = corEm(chunk, 8, 12, 8);
    assert.ok(saturacao(cor) > 0.7, `a primeira malha sairia sem cor: ${cor}`);
    assert.ok(cor[2] > cor[0], `a primeira malha sairia sem azul: ${cor}`);
});

test('a cor do cogumelo atravessa a conversão de espaço de cor certa', async () => {
    const THREE = await import('../vendor/three/three.module.js');
    // O canal de cor viaja em **byte sRGB-like** (0..254) e o shader o normaliza
    // para 0..1 — esse valor entra no emissivo, que o three trata como **linear**.
    // A saída converte para sRGB uma única vez (outputColorSpace padrão do
    // renderer). A conta só está certa se as três pontas concordarem:
    //   1. a textura do atlas é sRGB (o three decodifica na amostragem);
    //   2. o canal de cor é dividido por 254 no mesher/shader (não por 255);
    //   3. o renderer escreve sRGB na tela.
    const buffer = await import('node:fs').then(fs => fs.readFileSync(
        new URL('../world-lighting-effects.js', import.meta.url), 'utf8'));
    const mesher = await import('node:fs').then(fs => fs.readFileSync(
        new URL('../src/world/world-mesher.js', import.meta.url), 'utf8'));
    assert.equal(THREE.SRGBColorSpace, 'srgb');
    assert.equal(THREE.LinearSRGBColorSpace, 'srgb-linear');
    assert.equal(THREE.ColorManagement.enabled, true);
    assert.equal(THREE.ColorManagement.workingColorSpace, THREE.LinearSRGBColorSpace,
        'o espaço de trabalho saiu do linear');
    // A normalização do canal é por COLOR_FULL (254), não por 255 — o 255 é o
    // "sem cor" do array zerado.
    assert.match(mesher, /snapshot\.hue\[base\]\s*\/\s*254/, 'o mesher não divide por 254');
    // O atlas continua decodificado como sRGB (a fonte única é o world-textures).
    const textures = await import('node:fs').then(fs => fs.readFileSync(
        new URL('../world-textures.js', import.meta.url), 'utf8'));
    assert.match(textures, /colorSpace\s*=\s*THREE\.SRGBColorSpace/, 'o atlas perdeu o sRGB');
    // E a emissão do terreno é linear (soma de vetores, sem `pow` na matiz).
    assert.doesNotMatch(buffer, /voxelHueStrengthOf[\s\S]{0,400}pow\(/, 'a matiz ganhou uma gama própria');
});
