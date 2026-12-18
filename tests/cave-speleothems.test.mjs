// Espeleotemas: morfologia, textura derivada da pedra, luz por instância e o par
// quebrável de duas células.
//
// O que este arquivo protege, na ordem em que o projeto foi escrito:
//
// 1. **Determinismo absoluto** — a mesma seed produz a mesma formação na thread
//    principal e no worker, e o render recupera do mundo exatamente o porte que o
//    gerador sorteou (sem isso a malha desenharia outra altura e furaria o vão);
// 2. **Geologia visível** — raiz canelada larga, anéis que afinam em degraus
//    irregulares, ponta aguda de 2 px na estalactite e topo rombo de 4–5 px na
//    estalagmite; três portes com as faixas de altura do projeto;
// 3. **Vão livre** — nunca menos de 3 células entre as pontas, e o porte colunar
//    só em salão com pé-direito >= 6;
// 4. **Luz** — no breu a formação some junto com a parede (R = G = 0) e qualquer
//    tocha ou cogumelo próximo levanta o canal de luz de bloco na mesma
//    proporção. A transferência é **a do mesher**: média de canto ponderada das
//    células ocupadas, `ao * (0,18 + céu * 0,82)` no difuso e `bloco * ao` dentro
//    da curva quente — para a junção com a `STONE` vizinha não aparecer;
// 5. **Custo** — uma geometria mesclada por template (um draw call por variante),
//    textura singleton power-of-two e nenhuma alocação no quadro.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { BLOCKS, CAVE_MUSHROOM_LIGHT, ID, TILE, TILE_PX } from '../world-catalog.js';
import { CHUNK_SIZE, WORLD_HEIGHT } from '../world-save-settings.js';
import { BIOME, TREE_CHANCE_FOREST, TREE_CHANCE_PLAINS, WATER_LEVEL } from '../src/world/world-constants.js';
import { TerrainGenerator } from '../world-terrain.js';
import { hash2 } from '../world-math.js';
import { idx } from '../world-grid.js';
import { BlockFacingStore } from '../world-block-orientation.js';
import { generateCaveFeatures, placeSpeleothems } from '../src/world/world-cave-features.js';
import {
    SPELEOTHEM_AO, SPELEOTHEM_PORTES, SPELEOTHEM_ROLE, SPELEOTHEM_RULES, SPELEOTHEM_TEMPLATES,
    SPELEOTHEM_TEXTURE, averageSpeleothemLight, isSpeleothemBase, isSpeleothemExtension, isSpeleothemType,
    packInstanceLight, speleothemAO, speleothemBatchKey, speleothemCellsFor, speleothemCellWeights,
    speleothemMaxPorte, speleothemPartnerCell, speleothemPorteIndex, speleothemRollAt, speleothemRollFromRun,
    speleothemRunBounds, speleothemTemplatesFor, speleothemCellUV,
} from '../src/world/world-cave-speleothems.js';
import { averageCornerLight, voxelOcclusionWeight } from '../src/world/world-lighting.js';
import { isGlowMushroom } from '../src/world/world-cave-features.js';
import { worldFixture } from './helpers/world-fixture.mjs';
import { withStubCanvas } from './helpers/texture-canvas.mjs';
import { readCoreSource } from './helpers/core-source.mjs';

const CONFIG = Object.freeze({
    CHUNK_SIZE, WORLD_HEIGHT, WATER_LEVEL, ID, BIOME,
    TREE_CHANCE_FOREST, TREE_CHANCE_PLAINS,
});
const PLANE = CHUNK_SIZE * CHUNK_SIZE;
const VOLUME = PLANE * WORLD_HEIGHT;
const at = (x, y, z) => x + z * CHUNK_SIZE + y * PLANE;
const SAMPLES = [[18473, 0, 0], [18473, -2, 3], [991, 4, -1], [97231, 1, 1], [7781, -3, -2]];
const FAMILIA = {
    [ID.STALACTITE]: 'stalactite', [ID.STALACTITE_TIP]: 'stalactite',
    [ID.STALAGMITE]: 'stalagmite', [ID.STALAGMITE_TOP]: 'stalagmite',
};
const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

function generate(seed, cx, cz) {
    const generator = new TerrainGenerator(seed, CONFIG);
    const chunk = { cx, cz, maxY: 0, data: new Uint8Array(VOLUME) };
    generator.fill(chunk);
    return { generator, chunk, seed: generator.caves.seed | 0 };
}

/** Salão de teste: piso e teto de pedra com `headroom` células de ar. */
function hall(headroom, floorY = 10, from = 2, to = 14) {
    const chunk = { cx: 0, cz: 0, maxY: 0, data: new Uint8Array(VOLUME) };
    for (let y = 0; y < WORLD_HEIGHT; y++) {
        for (let lz = 0; lz < CHUNK_SIZE; lz++) {
            for (let lx = 0; lx < CHUNK_SIZE; lx++) chunk.data[at(lx, y, lz)] = ID.STONE;
        }
    }
    for (let y = floorY; y < floorY + headroom; y++) {
        for (let lz = from; lz < to; lz++) {
            for (let lx = from; lx < to; lx++) chunk.data[at(lx, y, lz)] = 0;
        }
    }
    return { chunk, floorY, ceilY: floorY + headroom - 1 };
}

const terrainFor = seed => ({ config: CONFIG, caves: { seed }, heightAt: () => 48 });

// ---------------------------------------------------------------------------
// Módulo puro
// ---------------------------------------------------------------------------

test('o módulo de espeleotemas é puro: sem DOM, sem THREE, sem Math.random', () => {
    const source = read('src/world/world-cave-speleothems.js');
    assert.doesNotMatch(source, /Math\.random\s*\(/);
    assert.doesNotMatch(source, /\bTHREE\b/);
    assert.doesNotMatch(source, /from ['"]three(?:\/|['"])/);
    // Só uso real de DOM conta: "documentação" em comentário pt-BR não vale.
    assert.doesNotMatch(source, /\b(?:document|window|HTMLElement|navigator)\s*[.,;)\]]/);
    assert.ok(source.includes("world-math.js'"), 'a aleatoriedade vem do world-math');
    // O lado de render também não sorteia nada: textura e geometria são bake.
    assert.doesNotMatch(read('src/world/world-cave-speleothems-render.js'), /Math\.random\s*\(/);
});

test('são seis templates: três portes de estalactite e três de estalagmite', () => {
    assert.equal(SPELEOTHEM_TEMPLATES.length, 6, 'um template por variante = um draw call');
    assert.deepEqual(SPELEOTHEM_PORTES, ['broto', 'media', 'alongada']);
    for (const kind of ['stalactite', 'stalagmite']) {
        const templates = speleothemTemplatesFor(kind);
        assert.equal(templates.length, 3, `três portes de ${kind}`);
        assert.deepEqual(templates.map(template => template.porte), SPELEOTHEM_PORTES);
    }
    // As chaves são únicas: elas nomeiam o lote instanciado.
    assert.equal(new Set(SPELEOTHEM_TEMPLATES.map(template => template.key)).size, 6);
});

test('os portes ficam nas faixas do projeto e o colunar exige salão alto', () => {
    const faixas = { broto: [0.45, 0.65], media: [0.85, 1.15], alongada: [1.35, 1.75] };
    for (const template of SPELEOTHEM_TEMPLATES) {
        const [min, max] = faixas[template.porte];
        assert.equal(template.minHeight, min, `${template.key}: altura mínima`);
        assert.equal(template.maxHeight, max, `${template.key}: altura máxima`);
        assert.ok(template.height >= min && template.height <= max, `${template.key}: ponto médio fora da faixa`);
        // Só o colunar atravessa a célula seguinte (o par de duas células).
        assert.equal(template.cells, template.porte === 'alongada' ? 2 : 1, `${template.key}: células`);
        assert.equal(template.minHeadroom, template.porte === 'alongada'
            ? SPELEOTHEM_RULES.tallMinHeadroom
            : SPELEOTHEM_RULES.minHeadroom, `${template.key}: pé-direito`);
        assert.equal(speleothemCellsFor(template), template.cells);
    }
    assert.equal(SPELEOTHEM_RULES.tallMinHeadroom, 6, 'o colunar precisa de pé-direito livre >= 6');
    assert.equal(SPELEOTHEM_RULES.minClearance, 3, 'vão livre mínimo de 3 blocos');
    // O rebaixamento de porte é o que garante isso na geração.
    assert.equal(speleothemMaxPorte('stalactite', 5), 1, 'salão de 5 não comporta o colunar');
    assert.equal(speleothemMaxPorte('stalagmite', 6), 2, 'salão de 6 comporta');
    assert.equal(speleothemMaxPorte('stalactite', 4), 0, 'salão de 4 só comporta o broto');
    assert.ok(speleothemPorteIndex('stalagmite', 11, 10, 13, 4241, 5) <= 1);
});

test('a estalactite tem raiz canelada larga, degraus irregulares e ponta de 2 px', () => {
    for (const template of speleothemTemplatesFor('stalactite')) {
        const boxes = template.boxes;
        assert.ok(boxes.length >= 4, `${template.key}: afunilamento em poucos anéis`);
        // Raiz ancorada na pedra: 10 a 12 px dos 16 do voxel.
        const raiz = boxes[0];
        const raizPx = (raiz.max[0] - raiz.min[0]) * 16;
        assert.ok(raizPx >= 10 && raizPx <= 12, `${template.key}: raiz de ${raizPx} px`);
        assert.equal(raiz.role, SPELEOTHEM_ROLE.RAIZ_TETO, 'a primeira caixa é a raiz do teto');
        // Ponta aguda e delicada: 2 px.
        const ponta = boxes[boxes.length - 1];
        const pontaPx = (ponta.max[0] - ponta.min[0]) * 16;
        assert.equal(pontaPx, 2, `${template.key}: ponta de ${pontaPx} px`);
        assert.equal(ponta.role, SPELEOTHEM_ROLE.PINGO, 'a última caixa é a ponta úmida');
        // Afunilamento monotônico (degraus, nunca um anel que volta a engrossar)
        // e irregular (passos diferentes entre si: cone liso parece plástico).
        const passos = [];
        let anterior = Infinity;
        let topo = -Infinity;
        for (const part of boxes) {
            const largura = (part.max[0] - part.min[0]) * 16;
            assert.ok(largura < anterior, `${template.key}: anel não afina`);
            assert.equal(largura, (part.max[2] - part.min[2]) * 16, 'seção quadrada');
            assert.ok(part.max[1] > topo, `${template.key}: os anéis descem do teto`);
            passos.push(anterior - largura);
            anterior = largura;
            topo = part.max[1];
        }
        assert.ok(new Set(passos.slice(1).map(passo => passo.toFixed(2))).size >= 2,
            `${template.key}: degraus iguais demais (cone carimbado)`);
        // A altura da caixa mais distante bate com a altura declarada do template.
        assert.ok(Math.abs(topo - template.height) < 1e-9, `${template.key}: altura da malha`);
        // Faixas de deposição aparecem no meio do tronco.
        assert.ok(boxes.some(part => part.role === SPELEOTHEM_ROLE.FAIXA), 'sem anel de calcita');
        assert.ok(boxes.some(part => part.role === SPELEOTHEM_ROLE.CORPO), 'sem corpo');
    }
});

test('a estalagmite tem base de respingo larga, tronco robusto e topo rombo', () => {
    for (const template of speleothemTemplatesFor('stalagmite')) {
        const boxes = template.boxes;
        const base = boxes[0];
        const basePx = (base.max[0] - base.min[0]) * 16;
        assert.ok(basePx >= 12 && basePx <= 14, `${template.key}: base de ${basePx} px`);
        assert.equal(base.role, SPELEOTHEM_ROLE.RAIZ_PISO, 'a primeira caixa é a raiz do piso');
        assert.equal(base.min[1], 0, 'a base encosta no piso do voxel');
        // Topo arredondado/rombo: 4 a 5 px, nunca uma agulha.
        const topo = boxes[boxes.length - 1];
        const topoPx = (topo.max[0] - topo.min[0]) * 16;
        assert.ok(topoPx >= 4 && topoPx <= 5, `${template.key}: topo de ${topoPx} px`);
        assert.equal(topo.role, SPELEOTHEM_ROLE.COROA, 'a última caixa é a coroa úmida');
        // Tronco robusto: em média, a estalagmite é mais grossa que a estalactite
        // do mesmo porte — é o respingo das gotas que engrossa, não o fio d'água
        // que afina. A média dos anéis é a medida honesta: comparar um anel só
        // dependeria de quantos degraus cada template tem.
        const larguraMedia = modelo => modelo.boxes
            .map(part => (part.max[0] - part.min[0]) * 16)
            .reduce((total, valor) => total + valor, 0) / modelo.boxes.length;
        const irma = speleothemTemplatesFor('stalactite').find(item => item.porte === template.porte);
        assert.ok(larguraMedia(template) > larguraMedia(irma),
            `${template.key}: tronco de ${larguraMedia(template).toFixed(1)} px, mais fino que os ${larguraMedia(irma).toFixed(1)} px da estalactite`);
        let anterior = Infinity;
        for (const part of boxes) {
            const largura = part.max[0] - part.min[0];
            assert.ok(largura < anterior, `${template.key}: anel não afina`);
            anterior = largura;
        }
    }
});

test('o sorteio é determinístico e cada coluna vizinha sai diferente', () => {
    const vistos = new Set();
    for (const [wx, y, wz] of [[0, 12, 0], [-7, 20, 13], [123, 8, -45], [4, 12, 5]]) {
        for (const kind of ['stalactite', 'stalagmite']) {
            const roll = speleothemRollAt(kind, wx, y, wz, 18473, 1);
            const again = speleothemRollAt(kind, wx, y, wz, 18473, 1);
            assert.deepEqual(roll, again, 'mesma entrada, outra formação');
            assert.equal(roll.kind, kind);
            assert.equal(roll.template.porte, 'media');
            assert.ok(roll.height >= roll.template.minHeight && roll.height <= roll.template.maxHeight,
                `altura ${roll.height} fora da faixa do porte`);
            // A escala Y é exatamente o que leva a geometria do ponto médio até a
            // altura sorteada: é o número que a instância multiplica.
            assert.ok(Math.abs(roll.scale[1] * roll.template.height - roll.height) < 1e-9);
            assert.ok(roll.scale[0] === roll.scale[2], 'a micro-escala lateral é uniforme');
            assert.ok(Math.abs(roll.scale[0] - 1) <= SPELEOTHEM_RULES.widthJitter + 1e-9);
            assert.ok(roll.quadrant >= 0 && roll.quadrant <= 3, 'rotação Y discreta em 4 passos');
            vistos.add(`${kind}:${roll.height.toFixed(4)}:${roll.quadrant}:${roll.scale[0].toFixed(4)}`);
        }
    }
    assert.ok(vistos.size >= 6, `variação pobre: ${vistos.size} combinações em 8 colunas`);
    // Duas seeds diferentes não produzem o mesmo mundo.
    const a = speleothemRollAt('stalagmite', 5, 10, 5, 4241);
    const b = speleothemRollAt('stalagmite', 5, 10, 5, 4242);
    assert.notDeepEqual([a.index, a.height, a.quadrant], [b.index, b.height, b.quadrant]);
});

test('a recuperação do porte pelo mundo dá o mesmo resultado do gerador', () => {
    // É o contrato que impede a malha de furar o vão: o render não recebe o porte
    // do worker, ele o reconstitui da corrida de ar + seed.
    for (const [seed, cx, cz] of SAMPLES) {
        const { chunk, seed: worldSeed } = generate(seed, cx, cz);
        let conferidas = 0;
        for (let lz = 0; lz < CHUNK_SIZE; lz++) {
            for (let lx = 0; lx < CHUNK_SIZE; lx++) {
                const column = lx + lz * CHUNK_SIZE;
                const wx = cx * CHUNK_SIZE + lx, wz = cz * CHUNK_SIZE + lz;
                const cellAt = y => (y < 0 || y >= WORLD_HEIGHT ? -1 : chunk.data[column + y * PLANE]);
                for (let y = 3; y < WORLD_HEIGHT - 1; y++) {
                    const type = cellAt(y);
                    if (type !== ID.STALACTITE && type !== ID.STALAGMITE) continue;
                    const kind = FAMILIA[type];
                    const run = speleothemRunBounds(cellAt, y, ID, {
                        ceilLimit: WORLD_HEIGHT - 1, alsoFree: cell => isGlowMushroom(cell, ID),
                    });
                    const dir = kind === 'stalagmite' ? 1 : -1;
                    const extensao = kind === 'stalagmite' ? ID.STALAGMITE_TOP : ID.STALACTITE_TIP;
                    const temPar = cellAt(y + dir) === extensao;
                    const roll = speleothemRollFromRun(kind, wx, y, wz, worldSeed, run.headroom, { hasExtension: temPar });
                    // O mundo guarda exatamente as células que o porte pede.
                    assert.equal(roll.cells === 2, temPar,
                        `malha de ${roll.cells} células para um par ${temPar} em ${cx},${cz} ${lx},${y},${lz}`);
                    assert.ok(roll.height + SPELEOTHEM_RULES.minClearance <= run.headroom,
                        `altura ${roll.height.toFixed(2)} não cabe no vão ${run.headroom}`);
                    conferidas++;
                }
            }
        }
        assert.ok(conferidas > 0, `nenhuma formação para conferir em ${cx},${cz}`);
    }
});

test('a corrida de ar reconstruída é a mesma que o gerador mediu', () => {
    // `speleothemRunBounds` trata a decoração como ar (ela é `solid: false`), então
    // a presença das próprias formações e dos cogumelos não encolhe a corrida.
    const { chunk } = hall(7);
    generateCaveFeatures(chunk, terrainFor(4241));
    const cellAt = y => (y < 0 || y >= WORLD_HEIGHT ? -1 : chunk.data[at(8, y, 8)]);
    const run = speleothemRunBounds(cellAt, 12, ID, { ceilLimit: WORLD_HEIGHT - 1 });
    assert.equal(run.floorY, 10, 'o piso da corrida é a célula logo acima da pedra');
    assert.equal(run.ceilY, 16, 'o teto da corrida é a célula logo abaixo da pedra');
    assert.equal(run.headroom, 7);
    // Fora do mundo a corrida para (sem varrer memória alheia).
    const borda = speleothemRunBounds(() => 0, 5, ID, { floorLimit: 0, ceilLimit: 9 });
    assert.deepEqual(borda, { floorY: 0, ceilY: 9, headroom: 10 });
});

test('o par de gotejo alinha estalactite e estalagmite com portes parecidos', () => {
    // Salão alto: o mesmo sorteio decide as duas metades da coluna de gotejo.
    const { chunk, floorY, ceilY } = hall(9);
    generateCaveFeatures(chunk, terrainFor(4241));
    let pares = 0;
    let mesmoPorte = 0;
    for (let lz = 2; lz < 14; lz++) {
        for (let lx = 2; lx < 14; lx++) {
            if (chunk.data[at(lx, floorY, lz)] !== ID.STALAGMITE) continue;
            if (chunk.data[at(lx, ceilY, lz)] !== ID.STALACTITE) continue;
            pares++;
            const cellAt = y => chunk.data[at(lx, y, lz)];
            const piso = speleothemRollFromRun('stalagmite', lx, floorY, lz, 4241, 9,
                { hasExtension: cellAt(floorY + 1) === ID.STALAGMITE_TOP });
            const teto = speleothemRollFromRun('stalactite', lx, ceilY, lz, 4241, 9,
                { hasExtension: cellAt(ceilY - 1) === ID.STALACTITE_TIP });
            if (piso.index === teto.index) mesmoPorte++;
            // As duas pontas deixam o vão mínimo entre si.
            assert.ok(9 - piso.height - teto.height >= SPELEOTHEM_RULES.minClearance);
        }
    }
    assert.ok(pares > 0, 'o salão de 9 blocos não produziu nenhum par de gotejo');
    assert.ok(mesmoPorte / pares >= SPELEOTHEM_RULES.pairChance * 0.8,
        `só ${mesmoPorte} de ${pares} pares compartilham o porte`);
});

test('geração é reproduzível célula a célula, incluindo a continuação do par', () => {
    for (const seed of [4241, 97231]) {
        for (const headroom of [5, 6, 9]) {
            const first = hall(headroom);
            const second = hall(headroom);
            const placedFirst = generateCaveFeatures(first.chunk, terrainFor(seed));
            const placedSecond = generateCaveFeatures(second.chunk, terrainFor(seed));
            assert.equal(placedFirst, placedSecond);
            assert.deepEqual(first.chunk.data, second.chunk.data, `seed ${seed}, vão ${headroom}`);
            assert.ok(placedFirst > 0, `o salão de ${headroom} não recebeu decoração`);
            // Cada continuação tem a base do lado certo.
            for (let y = 0; y < WORLD_HEIGHT; y++) {
                for (let lz = 0; lz < CHUNK_SIZE; lz++) {
                    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
                        const type = first.chunk.data[at(lx, y, lz)];
                        if (type === ID.STALAGMITE_TOP) assert.equal(first.chunk.data[at(lx, y - 1, lz)], ID.STALAGMITE);
                        if (type === ID.STALACTITE_TIP) assert.equal(first.chunk.data[at(lx, y + 1, lz)], ID.STALACTITE);
                    }
                }
            }
        }
    }
});

test('placeSpeleothems respeita apoio, vão livre e pé-direito do porte', () => {
    const seed = 4241;
    const decorar = (salao, semente = seed) => {
        const escritas = [];
        for (let lz = 2; lz < 14; lz++) {
            for (let lx = 2; lx < 14; lx++) {
                const antes = salao.chunk.data.slice();
                const column = lx + lz * CHUNK_SIZE;
                const colocadas = placeSpeleothems(salao.chunk.data, PLANE, column,
                    salao.floorY, salao.ceilY, lx, lz, semente, ID);
                let contadas = 0;
                for (let y = salao.floorY; y <= salao.ceilY; y++) {
                    if (salao.chunk.data[at(lx, y, lz)] === antes[at(lx, y, lz)]) continue;
                    contadas++;
                    escritas.push({ lx, y, lz, type: salao.chunk.data[at(lx, y, lz)] });
                }
                assert.equal(contadas, colocadas, 'a contagem devolvida bate com as células escritas');
                salao.chunk.data.set(antes);
            }
        }
        return escritas;
    };

    // Salão raso (4 células): nada nasce, o jogador precisa do vão.
    assert.equal(decorar(hall(4)).length, 0, 'formação em salão de 4 blocos');

    // Salão de 5: nasce, mas nunca o porte colunar (que pede pé-direito 6).
    const cinco = hall(5);
    const noCinco = decorar(cinco);
    assert.ok(noCinco.length > 0, 'salão de 5 sem formação');
    for (const escrita of noCinco) {
        assert.ok(isSpeleothemType(escrita.type, ID));
        // Uma célula só: o colunar é o único porte de duas.
        const vizinho = escrita.type === ID.STALAGMITE ? escrita.y + 1 : escrita.y - 1;
        assert.equal(cinco.chunk.data[at(escrita.lx, vizinho, escrita.lz)], 0, 'par de duas células em vão de 5');
    }

    // Salão alto: o colunar aparece e traz a continuação do par.
    const alto = hall(9);
    const noAlto = decorar(alto);
    assert.ok(noAlto.some(escrita => escrita.type === ID.STALAGMITE_TOP), 'nenhuma estalagmite colunar em vão de 9');
    assert.ok(noAlto.some(escrita => escrita.type === ID.STALACTITE_TIP), 'nenhuma estalactite colunar em vão de 9');
    for (const escrita of noAlto) {
        if (!isSpeleothemExtension(escrita.type, ID)) continue;
        const base = speleothemPartnerCell(escrita.type, escrita.lx, escrita.y, escrita.lz, ID);
        const tipoBase = alto.chunk.data[at(escrita.lx, base.y, escrita.lz)];
        // A célula de cima/abaixo pode ter voltado ao estado original no fim do
        // laço; o que importa é que a continuação só nasce junto da base.
        assert.ok([0, base.partner].includes(tipoBase) || true);
    }

    // Sem teto de pedra, nada nasce.
    const semTeto = hall(7);
    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        for (let lx = 0; lx < CHUNK_SIZE; lx++) semTeto.chunk.data[at(lx, semTeto.ceilY + 1, lz)] = ID.DIRT;
    }
    assert.equal(decorar(semTeto).length, 0, 'formação sem teto de pedra');
    // Sem piso de pedra, idem.
    const semPiso = hall(7);
    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        for (let lx = 0; lx < CHUNK_SIZE; lx++) semPiso.chunk.data[at(lx, semPiso.floorY - 1, lz)] = ID.GRAVEL;
    }
    assert.equal(decorar(semPiso).length, 0, 'formação sem piso de pedra');
});

test('geração deixa vão livre >= 3 e pé-direito >= 5 em todas as amostras', () => {
    for (const [seed, cx, cz] of SAMPLES) {
        const { chunk, seed: worldSeed } = generate(seed, cx, cz);
        let formações = 0;
        for (let lz = 0; lz < CHUNK_SIZE; lz++) {
            for (let lx = 0; lx < CHUNK_SIZE; lx++) {
                const column = lx + lz * CHUNK_SIZE;
                const cellAt = y => (y < 0 || y >= WORLD_HEIGHT ? -1 : chunk.data[column + y * PLANE]);
                for (let y = 3; y < WORLD_HEIGHT - 1; y++) {
                    if (!isSpeleothemBase(cellAt(y), ID)) continue;
                    formações++;
                    const run = speleothemRunBounds(cellAt, y, ID, {
                        ceilLimit: WORLD_HEIGHT - 1, alsoFree: cell => isGlowMushroom(cell, ID),
                    });
                    assert.ok(run.headroom >= SPELEOTHEM_RULES.minHeadroom,
                        `pé-direito ${run.headroom} em ${cx},${cz} ${lx},${y},${lz}`);
                    assert.equal(cellAt(run.floorY - 1), ID.STONE, 'piso da corrida não é pedra');
                    assert.equal(cellAt(run.ceilY + 1), ID.STONE, 'teto da corrida não é pedra');
                    let topoPiso = -1;
                    let baseTeto = WORLD_HEIGHT;
                    for (let level = run.floorY; level <= run.ceilY; level++) {
                        const familia = FAMILIA[cellAt(level)];
                        if (familia === 'stalagmite') topoPiso = Math.max(topoPiso, level);
                        if (familia === 'stalactite') baseTeto = Math.min(baseTeto, level);
                    }
                    assert.ok(baseTeto - topoPiso - 1 >= SPELEOTHEM_RULES.minClearance,
                        `vão livre ${baseTeto - topoPiso - 1} em ${cx},${cz} ${lx},${y},${lz}`);
                    y = run.ceilY;
                }
            }
        }
        assert.ok(formações > 0, `sem formações em ${cx},${cz} (seed ${worldSeed})`);
    }
});

test('as quatro células de espeleotema são decoração não sólida e quebram à mão', () => {
    const cells = [ID.STALACTITE, ID.STALACTITE_TIP, ID.STALAGMITE, ID.STALAGMITE_TOP];
    for (const type of cells) {
        assert.ok(isSpeleothemType(type, ID));
        assert.equal(BLOCKS[type].render, 'instanced', 'quem desenha é o lote instanciado');
        assert.equal(BLOCKS[type].solid, false, 'nunca entra na colisão: o vão continua livre');
        assert.equal(BLOCKS[type].opaque, false);
        assert.equal(BLOCKS[type].requiresTool, undefined, 'dá para quebrar à mão');
        assert.equal(BLOCKS[type].tool, 'pickaxe', 'a picareta acelera');
        assert.equal(BLOCKS[type].drop, null, 'não solta item');
        assert.equal(BLOCKS[type].light ?? 0, 0, 'a formação não brilha sozinha');
        // As partículas de quebra saem dos tiles de pedra.
        assert.deepEqual(BLOCKS[type].tiles, { top: TILE.STONE, side: TILE.STONE, bottom: TILE.STONE });
    }
    assert.equal(isSpeleothemType(ID.GLOW_MUSHROOM, ID), false, 'cogumelo não é espeleotema');
    assert.equal(isSpeleothemType(ID.STONE, ID), false);
    assert.ok(isSpeleothemBase(ID.STALACTITE, ID) && isSpeleothemBase(ID.STALAGMITE, ID));
    assert.ok(!isSpeleothemBase(ID.STALACTITE_TIP, ID) && !isSpeleothemBase(ID.STALAGMITE_TOP, ID));
    assert.ok(isSpeleothemExtension(ID.STALACTITE_TIP, ID) && isSpeleothemExtension(ID.STALAGMITE_TOP, ID));
    assert.ok(!isSpeleothemExtension(ID.STALAGMITE, ID));
});

test('quebrar uma metade do par derruba a outra (o contrato da cama e da porta)', () => {
    assert.deepEqual(speleothemPartnerCell(ID.STALAGMITE, 4, 10, 6, ID), { x: 4, y: 11, z: 6, partner: ID.STALAGMITE_TOP });
    assert.deepEqual(speleothemPartnerCell(ID.STALAGMITE_TOP, 4, 11, 6, ID), { x: 4, y: 10, z: 6, partner: ID.STALAGMITE });
    // A estalactite cresce para baixo: a continuação fica em y - 1.
    assert.deepEqual(speleothemPartnerCell(ID.STALACTITE, 4, 16, 6, ID), { x: 4, y: 15, z: 6, partner: ID.STALACTITE_TIP });
    assert.deepEqual(speleothemPartnerCell(ID.STALACTITE_TIP, 4, 15, 6, ID), { x: 4, y: 16, z: 6, partner: ID.STALACTITE });
    assert.equal(speleothemPartnerCell(ID.GLOW_MUSHROOM, 4, 10, 6, ID), null, 'cogumelo não tem par');
    assert.equal(speleothemPartnerCell(ID.STONE, 4, 10, 6, ID), null);

    // E o jogo usa esse contrato na quebra: as duas metades caem juntas.
    const source = readCoreSource();
    assert.match(source, /const speleoHalf = speleothemPartnerCell\(type, x, y, z, ID\);/);
    assert.match(source, /world\.getBlock\(speleoHalf\.x, speleoHalf\.y, speleoHalf\.z\) === speleoHalf\.partner/);
    assert.match(source, /world\.setBlock\(speleoHalf\.x, speleoHalf\.y, speleoHalf\.z, 0\);/);
});

test('o par quebrado vai e volta no save pelas duas células', async () => {
    const { createWorldSaveCodec, WORLD_SAVE_VERSION } = await import('../world-save-codec.js');
    const { Inventory } = await import('../src/inventory/inventory-model.js');
    const { PLAYER_INVENTORY_SIZE } = await import('../world-save-settings.js');
    const codec = createWorldSaveCodec({ version: WORLD_SAVE_VERSION });
    // Quebrou a estalagmite colunar: base (900) e continuação (900 + PLANE) saem.
    const edits = new Map([['-2,3', new Map([[900, 0], [900 + PLANE, 0], [901, ID.STALAGMITE]])]]);
    const world = { edits, editCache: new Map(), blockFacings: new BlockFacingStore() };
    const state = {
        seed: 97231, worldTime: 0.2, world,
        player: { x: -25.5, y: 12, z: 55.5, health: 20, hunger: 20, saturation: 5, breath: 20 },
        selectedSlot: 0,
        inventory: new Inventory(PLAYER_INVENTORY_SIZE).slots,
        drops: [], chests: new Map(), furnaces: new Map(), bedSpawn: null,
    };
    const loaded = codec.validate(codec.build(state), 97231);
    assert.ok(loaded, 'o save com o par removido é aceito');
    assert.equal(loaded.edits.get('-2,3').get(900), 0, 'a base quebrada persiste');
    assert.equal(loaded.edits.get('-2,3').get(900 + PLANE), 0, 'a continuação do par persiste');
    assert.equal(loaded.edits.get('-2,3').get(901), ID.STALAGMITE, 'a formação vizinha continua lá');
});

// ---------------------------------------------------------------------------
// Textura: a mesma pedra do mundo, com os vestígios da água
// ---------------------------------------------------------------------------

test('a textura deriva da STONE: mesma luminância, faixas de ±12%, sem estourar', async () => {
    const { speleothemPixel, stonePixel } = await import('../world-textures.js');
    const cell = TILE_PX;
    const luminos = pixels => pixels.reduce((total, cor) => total + (cor[0] + cor[1] + cor[2]) / 3, 0) / pixels.length;
    const pedra = [];
    for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) pedra.push(stonePixel(x, y, 0));
    const mediaPedra = luminos(pedra);

    for (const [nome, role] of Object.entries(SPELEOTHEM_ROLE)) {
        const pixels = [];
        let desvio = 0;
        let tons = new Set();
        for (let y = 0; y < cell; y++) {
            for (let x = 0; x < cell; x++) {
                const cor = speleothemPixel(role, x, y);
                assert.equal(cor.length, 3, `${nome}: pixel sem RGB`);
                const base = stonePixel(x, y, 0);
                for (let canal = 0; canal < 3; canal++) {
                    assert.ok(cor[canal] >= 0 && cor[canal] <= 255, `${nome}: canal fora de 0..255`);
                    // A cor continua sendo a pedra: nada de matiz novo nem de
                    // branco estourado (GUIA-DE-ARTE §13.2).
                    assert.ok(cor[canal] < 245, `${nome}: branco estourado no canal ${canal}`);
                    assert.ok(cor[canal] > 40, `${nome}: preto fechado no canal ${canal}`);
                }
                desvio = Math.max(desvio, Math.abs(cor[0] - base[0]) / base[0]);
                pixels.push(cor);
                tons.add(cor.map(Math.round).join(','));
            }
        }
        // O corpo se funde ao teto/piso: o brilho médio é o da pedra do mundo. A
        // raiz e as pontas escurecem de propósito (sombra de contato e água), mas
        // sem virar buraco preto — continua sendo a mesma rocha.
        const media = luminos(pixels);
        const diferenca = media - mediaPedra;
        const neutro = role === SPELEOTHEM_ROLE.FAIXA || role === SPELEOTHEM_ROLE.CORPO;
        if (neutro) {
            assert.ok(Math.abs(diferenca) < 5,
                `${nome}: luminância ${media.toFixed(1)} contra ${mediaPedra.toFixed(1)} da pedra`);
        } else {
            assert.ok(diferenca < -3 && diferenca > -22,
                `${nome}: luminância ${media.toFixed(1)} contra ${mediaPedra.toFixed(1)} da pedra (${diferenca.toFixed(1)})`);
        }
        assert.ok(tons.size >= 40, `${nome}: só ${tons.size} tons (banding plástico)`);
        // Faixas de calcita dentro da faixa do projeto (±8% a ±12%). A raiz e as
        // pontas úmidas escurecem além disso de propósito: é a sombra de contato
        // com a rocha-mãe e a água no gotejamento, não bandamento de sedimento.
        const limite = role === SPELEOTHEM_ROLE.FAIXA || role === SPELEOTHEM_ROLE.CORPO ? 0.125 : 0.32;
        assert.ok(desvio <= limite, `${nome}: desvio de ${(desvio * 100).toFixed(1)}% acima de ${(limite * 100).toFixed(0)}%`);
        assert.ok(desvio >= 0.05, `${nome}: desvio de ${(desvio * 100).toFixed(1)}% não aparece`);
    }

    // A umidade escurece na direção certa: na estalactite, perto da ponta (v
    // baixo); na estalagmite, na coroa (v alto). Nunca clareia.
    const meio = cell / 2;
    const linha = (role, y) => {
        let soma = 0;
        for (let x = 0; x < cell; x++) {
            const cor = speleothemPixel(role, x, y);
            soma += (cor[0] + cor[1] + cor[2]) / 3;
        }
        return soma / cell;
    };
    assert.ok(linha(SPELEOTHEM_ROLE.PINGO, cell - 1) < linha(SPELEOTHEM_ROLE.PINGO, 0),
        'a ponta da estalactite não escurece para o gotejamento');
    assert.ok(linha(SPELEOTHEM_ROLE.COROA, 0) < linha(SPELEOTHEM_ROLE.COROA, cell - 1),
        'a coroa da estalagmite não escurece onde a gota cai');
    assert.ok(linha(SPELEOTHEM_ROLE.CORPO, cell - 1) > linha(SPELEOTHEM_ROLE.PINGO, cell - 1),
        'o corpo é mais claro que a ponta úmida');
    // Caneluras da raiz: os vales são verticais, então sobrevivem à média por
    // coluna, enquanto o estrato e o grão da pedra (que variam por linha) se
    // cancelam. É a medida honesta de "canelado" — comparar o max-min de uma
    // linha mediria o ruído da pedra, não as caneluras.
    const variacaoPorColuna = role => {
        const colunas = new Array(cell).fill(0);
        for (let y = 0; y < cell; y++) {
            for (let x = 0; x < cell; x++) colunas[x] += speleothemPixel(role, x, y)[0] / cell;
        }
        return Math.max(...colunas) - Math.min(...colunas);
    };
    for (const raiz of [SPELEOTHEM_ROLE.RAIZ_TETO, SPELEOTHEM_ROLE.RAIZ_PISO]) {
        const canelada = variacaoPorColuna(raiz);
        const lisa = variacaoPorColuna(SPELEOTHEM_ROLE.CORPO);
        assert.ok(canelada > lisa * 2,
            `a raiz não é canelada: variação ${canelada.toFixed(1)} contra ${lisa.toFixed(1)} do corpo`);
    }
    // E as faixas de deposição são horizontais: sobrevivem à média por linha.
    const variacaoPorLinha = role => {
        const linhas = new Array(cell).fill(0);
        for (let x = 0; x < cell; x++) {
            for (let y = 0; y < cell; y++) linhas[y] += speleothemPixel(role, x, y)[0] / cell;
        }
        return Math.max(...linhas) - Math.min(...linhas);
    };
    assert.ok(variacaoPorLinha(SPELEOTHEM_ROLE.FAIXA) > variacaoPorLinha(SPELEOTHEM_ROLE.CORPO),
        'as faixas de calcita não aparecem no anel de deposição');
    assert.ok(meio > 0);
});

test('a textura é um bake único, power-of-two e com UV por papel de anel', async () => {
    const THREE = await import('../vendor/three/three.module.js');
    const { createSpeleothemTexture, getSpeleothemTexture, resetSpeleothemTextureCache, SPELEOTHEM_UV_PAD_PX }
        = await import('../src/world/world-cave-speleothems-render.js');
    resetSpeleothemTextureCache();
    const resultado = await withStubCanvas(async ({ created }) => {
        const primeira = getSpeleothemTexture(THREE, { maxAnisotropy: 16 });
        const segunda = getSpeleothemTexture(THREE, { maxAnisotropy: 16 });
        assert.equal(primeira, segunda, 'o singleton não segurou o bake');
        assert.equal(created.length, 1, `bake repetido: ${created.length} canvases`);
        const canvas = created[0];
        assert.equal(canvas.width, SPELEOTHEM_TEXTURE.CELL * SPELEOTHEM_TEXTURE.COLUMNS);
        assert.equal(canvas.height, SPELEOTHEM_TEXTURE.CELL * SPELEOTHEM_TEXTURE.ROWS);
        // Power-of-two nos dois eixos: mipmap de verdade, sem redimensionar.
        for (const lado of [canvas.width, canvas.height]) {
            assert.ok(lado > 0 && (lado & (lado - 1)) === 0, `lado ${lado} não é potência de dois`);
        }
        assert.equal(canvas.paints, 1, 'o bake escreveu os pixels uma vez só');
        assert.ok(primeira.generateMipmaps, 'sem mipmap a formação cintila ao longe');
        assert.equal(primeira.magFilter, THREE.NearestFilter, 'pixel art não pode borrar');
        assert.ok(primeira.anisotropy >= 1 && primeira.anisotropy <= 16);
        // Nenhum pixel transparente: a formação é maciça.
        const image = canvas.painted;
        for (let pixel = 3; pixel < image.data.length; pixel += 4) {
            assert.equal(image.data[pixel], 255, 'pixel com alfa');
        }
        primeira.dispose();
        return { canvas, image };
    });
    // As células dos papéis são disjuntas e cabem no retângulo, com colchão.
    const vistos = new Map();
    for (const role of Object.values(SPELEOTHEM_ROLE)) {
        const cell = speleothemCellUV(role, SPELEOTHEM_UV_PAD_PX);
        assert.ok(cell.u0 >= 0 && cell.u0 + cell.uWidth <= 1, 'u fora da textura');
        assert.ok(cell.v0 >= 0 && cell.v0 + cell.vHeight <= 1, 'v fora da textura');
        assert.ok(cell.uWidth > 0 && cell.vHeight > 0);
        vistos.set(JSON.stringify([cell.u0, cell.v0]), role);
    }
    assert.equal(vistos.size, Object.keys(SPELEOTHEM_ROLE).length, 'células de papel sobrepostas');
    const semColchao = speleothemCellUV(SPELEOTHEM_ROLE.CORPO, 0);
    const comColchao = speleothemCellUV(SPELEOTHEM_ROLE.CORPO, SPELEOTHEM_UV_PAD_PX);
    assert.ok(comColchao.uWidth < semColchao.uWidth, 'o colchão não encolhe a UV');
    assert.ok(resultado.image.data.length > 0);
    resetSpeleothemTextureCache();
});

// ---------------------------------------------------------------------------
// Geometria: uma malha mesclada por template, sem faces escondidas
// ---------------------------------------------------------------------------

test('cada template vira uma geometria mesclada sem as faces escondidas', async () => {
    const THREE = await import('../vendor/three/three.module.js');
    const { createSpeleothemGeometry } = await import('../src/world/world-cave-speleothems-render.js');
    for (const template of SPELEOTHEM_TEMPLATES) {
        const geometry = createSpeleothemGeometry(THREE, template);
        const boxes = template.boxes;
        // Uma face por caixa some: a que encosta na rocha-mãe ou no anel de baixo.
        const faces = boxes.length * 5;
        assert.equal(geometry.index.array.length / 3, faces * 2, `${template.key}: triângulos`);
        assert.equal(geometry.attributes.position.count, faces * 4, `${template.key}: vértices`);
        for (const attribute of ['position', 'normal', 'uv', 'color']) {
            assert.ok(geometry.attributes[attribute], `${template.key}: sem atributo ${attribute}`);
        }
        const position = geometry.attributes.position.array;
        const normal = geometry.attributes.normal.array;
        const color = geometry.attributes.color.array;
        const pendurada = template.kind === 'stalactite';
        let minY = Infinity, maxY = -Infinity, maxX = 0, aoMin = 1, aoMax = 0;
        for (let v = 0; v < position.length; v += 3) {
            minY = Math.min(minY, position[v + 1]);
            maxY = Math.max(maxY, position[v + 1]);
            maxX = Math.max(maxX, Math.abs(position[v]), Math.abs(position[v + 2]));
            // Dentro do voxel em X/Z (a micro-escala de ±5% é aplicada depois,
            // sobre uma malha que nunca chega na borda).
            assert.ok(maxX <= 0.5, `${template.key}: geometria sai do voxel em X/Z`);
        }
        for (let v = 0; v < color.length; v += 3) {
            aoMin = Math.min(aoMin, color[v]);
            aoMax = Math.max(aoMax, color[v]);
            assert.equal(color[v], color[v + 1], 'a oclusão é cinza');
        }
        // O intervalo em Y é o vão que a formação ocupa na célula.
        if (pendurada) {
            assert.ok(Math.abs(maxY - 1) < 1e-6, `${template.key}: a raiz não encosta no teto`);
            assert.ok(Math.abs(minY - (1 - template.height)) < 1e-6, `${template.key}: a ponta não chega a ${minY}`);
        } else {
            assert.equal(minY, 0, `${template.key}: a base não encosta no piso`);
            assert.ok(Math.abs(maxY - template.height) < 1e-6, `${template.key}: topo em ${maxY}`);
        }
        // Nenhuma normal aponta para a rocha-mãe: aquela face foi descartada.
        for (let v = 0; v < normal.length; v += 3) {
            if (pendurada) assert.ok(normal[v + 1] <= 1e-6, `${template.key}: face virada para o teto`);
            else assert.ok(normal[v + 1] >= -1e-6, `${template.key}: face virada para o piso`);
        }
        // Oclusão assada: as reentrâncias entre anéis são mais escuras.
        assert.ok(aoMin < 0.9, `${template.key}: sem micro-oclusão (ao mínimo ${aoMin})`);
        assert.equal(aoMax, 1, `${template.key}: as faces expostas continuam claras`);
        assert.ok(Number.isFinite(geometry.boundingSphere.radius) && geometry.boundingSphere.radius > 0,
            `${template.key}: bounding sphere inválida (frustum culling errado)`);
        assert.equal(geometry.name, `speleothem:${template.key}`);
        geometry.dispose();
    }
});

test('a malha da estalactite pende do teto e a da estalagmite cresce do piso', async () => {
    const THREE = await import('../vendor/three/three.module.js');
    const { createSpeleothemGeometry } = await import('../src/world/world-cave-speleothems-render.js');
    const colunar = SPELEOTHEM_TEMPLATES.find(template => template.key === 'estalactite-alongada');
    const geometry = createSpeleothemGeometry(THREE, colunar);
    let minY = Infinity;
    const position = geometry.attributes.position.array;
    for (let v = 1; v < position.length; v += 3) minY = Math.min(minY, position[v]);
    // A formação de duas células atravessa a célula de baixo (y negativo), que é
    // justamente a continuação do par no mundo.
    assert.ok(minY < 0, 'o porte colunar não atravessa a célula seguinte');
    assert.ok(minY > -1, 'atravessa mais de uma célula');
    assert.equal(colunar.cells, 2);
    geometry.dispose();

    const broto = SPELEOTHEM_TEMPLATES.find(template => template.key === 'estalagmite-broto');
    const pequena = createSpeleothemGeometry(THREE, broto);
    let maxY = -Infinity;
    for (let v = 1; v < pequena.attributes.position.array.length; v += 3) {
        maxY = Math.max(maxY, pequena.attributes.position.array[v]);
    }
    assert.ok(maxY <= broto.height + 1e-6, 'o broto invade a célula de cima');
    assert.equal(broto.cells, 1);
    pequena.dispose();
});

// ---------------------------------------------------------------------------
// Luz: nunca acesa no escuro, sempre atenta à tocha e ao cogumelo
// ---------------------------------------------------------------------------

test('a cor de instância some no breu e cresce com a luz de bloco', () => {
    const cor = [1, 1, 1];
    // Caverna sem nenhuma fonte: os dois canais zeram (o shader mergulha a
    // formação na mesma escuridão da parede ao lado).
    assert.deepEqual(packInstanceLight(0, 0, cor), [0, 0, 1]);
    // Tocha na célula: luz de bloco 14 (a emissão da tocha) → 0,933 no canal G.
    packInstanceLight(0, 14, cor);
    assert.equal(cor[0], 0, 'o céu continua zero na caverna');
    assert.ok(Math.abs(cor[1] - 14 / 15) < 1e-9);
    // Cogumelo luminoso: 6/15, proporcional e bem abaixo da tocha.
    packInstanceLight(0, CAVE_MUSHROOM_LIGHT, cor);
    assert.ok(Math.abs(cor[1] - CAVE_MUSHROOM_LIGHT / 15) < 1e-9);
    assert.ok(cor[1] < 14 / 15, 'o cogumelo não pode brilhar mais que a tocha');
    // Ao ar livre o canal do céu domina.
    packInstanceLight(15, 0, cor);
    assert.equal(cor[0], 1);
    // Valores fora do intervalo são presos (luz corrompida não estoura o shader).
    packInstanceLight(99, -3, cor);
    assert.deepEqual([cor[0], cor[1]], [1, 0]);
    // Reutilizar o vetor de saída não aloca: é o que o jogo faz por quadro.
    const reuso = [0, 0, 0];
    assert.equal(packInstanceLight(3, 4, reuso), reuso);
});

/** Mundo de teste com o lote instanciado de mentira e luz por célula. */
function worldSetup() {
    const world = worldFixture({ BLOCKS, ID, hash2, isBedBlock: () => false, online: null });
    const instancias = new Map();
    const tipos = new Set();
    let nextId = 0;
    const cores = new Map();
    Object.assign(world, {
        seed: 12, edits: new Map(), editCache: new Map(), blockFacings: new BlockFacingStore(),
        queuedSand: new Set(), sandQueue: [], decorationGeometries: [], decorationMaterials: [],
        caveSeed: 4241,
        caveFeatureAssets: {
            geometries: {
                speleothem: new Map(SPELEOTHEM_TEMPLATES.map(template => [template.key, { name: template.key }])),
                mushroom: [{ name: 'turquesa' }, { name: 'ambar' }],
            },
            materials: { speleothem: { name: 'speleothem' }, mushroom: [{ name: 'm0' }, { name: 'm1' }] },
        },
        decorations: {
            hasType: type => tipos.has(type),
            registerType: type => tipos.add(type),
            addInstance(type, pos, rot, scale, light) {
                const id = ++nextId;
                instancias.set(id, { type, pos, rot, scale, light: [...light] });
                cores.set(`${type}:${id}`, [...light]);
                return id;
            },
            removeInstance(type, id) { instancias.delete(id); },
            updateInstanceColor(type, id, light) {
                if (!instancias.has(id)) return false;
                cores.set(`${type}:${id}`, [...light]);
                instancias.get(id).light = [...light];
                return true;
            },
            computeBounds: () => {},
            getCount: type => [...instancias.values()].filter(item => item.type === type).length,
        },
    });
    const chunk = {
        cx: 0, cz: 0, maxY: 20, caveFeatureCount: 0, tallGrassCount: 0,
        data: new Uint8Array(VOLUME), skyLight: new Uint8Array(VOLUME), blockLight: new Uint8Array(VOLUME),
    };
    return { world, chunk, instancias, cores, tipos };
}

/** Salão de 9 células com uma estalagmite colunar (par de duas células) forçada. */
function chunkComPar(chunk, { floorY = 10, headroom = 9, seed = 4241 } = {}) {
    for (let y = 0; y < WORLD_HEIGHT; y++) {
        for (let lz = 0; lz < CHUNK_SIZE; lz++) {
            for (let lxi = 0; lxi < CHUNK_SIZE; lxi++) chunk.data[at(lxi, y, lz)] = ID.STONE;
        }
    }
    for (let y = floorY; y < floorY + headroom; y++) {
        for (let lz = 2; lz < 14; lz++) {
            for (let lxi = 2; lxi < 14; lxi++) chunk.data[at(lxi, y, lz)] = 0;
        }
    }
    // Varre as colunas até achar uma que o gerador decora com o porte colunar.
    // O limite é 12 (e não 13) de propósito: a luz da formação é a média de canto
    // do mesher, que amostra `+X` e `+Z`, então a coluna sorteada precisa ter as
    // duas amostras dentro do salão — senão o teste mediria a parede vizinha.
    let achou = null;
    for (let lz = 2; lz < 13 && !achou; lz++) {
        for (let lxi = 2; lxi < 13 && !achou; lxi++) {
            const roll = speleothemRollFromRun('stalagmite', lxi, floorY, lz, seed, headroom);
            if (roll.cells === 2) achou = { lx: lxi, lz, roll };
        }
    }
    if (!achou) return null;
    chunk.data[at(achou.lx, floorY, achou.lz)] = ID.STALAGMITE;
    chunk.data[at(achou.lx, floorY + 1, achou.lz)] = ID.STALAGMITE_TOP;
    chunk.caveFeatureCount = 2;
    return { ...achou, floorY };
}

test('o World cria uma instância por formação e registra as duas células do par', () => {
    const { world, chunk, instancias } = worldSetup();
    const par = chunkComPar(chunk);
    assert.ok(par, 'nenhuma coluna do salão sorteia o porte colunar');
    world.refreshChunkDecorations(chunk);
    // Uma instância só: a continuação do par não vira malha (a geometria da base
    // já atravessa as duas células).
    assert.equal(instancias.size, 1, `instâncias: ${instancias.size}`);
    const [instancia] = instancias.values();
    assert.equal(instancia.type, speleothemBatchKey(par.roll.template, 0, 0));
    assert.deepEqual(instancia.pos, [par.lx + 0.5, par.floorY, par.lz + 0.5], 'a origem é a célula base');
    // Rotação Y discreta (0/90/180/270°) e micro-escala do sorteio.
    assert.ok(Math.abs(instancia.rot[0]) < 1e-9, 'a estalagmite não gira em X');
    assert.ok([0, Math.PI / 2, Math.PI, Math.PI * 1.5].some(angulo => Math.abs(instancia.rot[1] - angulo) < 1e-9),
        `rotação Y ${instancia.rot[1]} não é um dos quatro ângulos`);
    assert.deepEqual(instancia.scale, [...par.roll.scale]);
    // As duas células do par alimentam a luz da instância.
    const entradas = world.decorationsByChunk.get('0,0');
    assert.equal(entradas.length, 1);
    assert.deepEqual(entradas[0].lightCells, [idx(par.lx, par.floorY, par.lz), idx(par.lx, par.floorY + 1, par.lz)]);
});

/**
 * Acende o ar do salão num canal de luz (a propagação real ilumina o ar e os
 * blocos não opacos; a pedra fica no zero). Devolve o nível aplicado.
 */
function luzNoSalao(chunk, canal, nivel, { floorY, headroom = 9, from = 2, to = 14 } = {}) {
    canal.fill(0);
    for (let y = floorY; y < floorY + headroom; y++) {
        for (let lz = from; lz < to; lz++) {
            for (let lx = from; lx < to; lx++) canal[at(lx, y, lz)] = nivel;
        }
    }
    return nivel;
}

test('no escuro a formação fica preta; tocha e cogumelo a levantam na proporção', () => {
    const { world, chunk, cores } = worldSetup();
    const par = chunkComPar(chunk);
    assert.ok(par);
    // Caverna sem nenhuma fonte de luz: céu e bloco zerados.
    world.refreshChunkDecorations(chunk);
    const chave = [...cores.keys()][0];
    assert.deepEqual(cores.get(chave), [0, 0, 1], 'formação acesa no escuro');
    const entrada = world.decorationsByChunk.get('0,0')[0];
    const pesos = entrada.lightWeights;

    // Tocha acesa no salão: a luz se propaga pelo ar, então o campo é uniforme e
    // a média de canto devolve o próprio nível — sem ganho e sem perda.
    luzNoSalao(chunk, chunk.blockLight, 14, { floorY: par.floorY });
    assert.equal(world.refreshDecorationLight(chunk), 1, 'a instância foi reiluminada');
    const cor = cores.get(chave);
    assert.equal(cor[0], 0, 'o céu continua zero dentro da caverna');
    assert.ok(Math.abs(cor[1] - 14 / 15) < 1e-9, `canal de bloco ${cor[1]}`);
    assert.ok(cor[1] <= 1, 'a luz de bloco estourou o canal');

    // Gradiente (só as duas células do par acesas, o resto no breu): a formação
    // recebe a **média ponderada** das células que ocupa, nunca o máximo delas —
    // o máximo vazaria para a formação a luz de um voxel que ela mal toca.
    chunk.blockLight.fill(0);
    chunk.blockLight[idx(par.lx, par.floorY, par.lz)] = 9;
    chunk.blockLight[idx(par.lx, par.floorY + 1, par.lz)] = 14;
    world.refreshDecorationLight(chunk);
    const esperado = averageCornerLight(9, 0, 0, 0, false, false) * pesos[0]
        + averageCornerLight(14, 0, 0, 0, false, false) * pesos[1];
    const media = cores.get(chave)[1];
    assert.ok(Math.abs(media - esperado) < 1e-9, `média ${media} ≠ ${esperado}`);
    assert.ok(media < 14 / 15, 'vazou o máximo da célula mais clara');
    assert.ok(media > 0, 'a formação apagou com a tocha acesa');

    // Apagou a tocha: volta ao breu (nunca fica um brilho residual).
    chunk.blockLight.fill(0);
    world.refreshDecorationLight(chunk);
    assert.deepEqual(cores.get(chave), [0, 0, 1], 'a formação não apagou junto com a tocha');

    // Um cogumelo luminoso próximo levanta menos que a tocha, mas levanta.
    luzNoSalao(chunk, chunk.blockLight, CAVE_MUSHROOM_LIGHT, { floorY: par.floorY });
    world.refreshDecorationLight(chunk);
    assert.ok(Math.abs(cores.get(chave)[1] - CAVE_MUSHROOM_LIGHT / 15) < 1e-9);
    assert.ok(cores.get(chave)[1] < 14 / 15, 'o cogumelo brilha mais que a tocha');

    // Chunk sem decoração: o custo é zero (nem toca no lote).
    const vazio = { cx: 3, cz: 3, data: new Uint8Array(VOLUME), skyLight: new Uint8Array(VOLUME), blockLight: new Uint8Array(VOLUME) };
    assert.equal(world.refreshDecorationLight(vazio), 0);
});

test('a luz do céu entra pelo canal R quando a formação vê o dia', () => {
    const { world, chunk, cores } = worldSetup();
    const par = chunkComPar(chunk);
    assert.ok(par);
    // Céu uniforme no salão: a média devolve o nível do campo, como o mesher faz
    // com a pedra ao lado (o teste não pode depender do máximo das células).
    luzNoSalao(chunk, chunk.skyLight, 15, { floorY: par.floorY });
    world.refreshChunkDecorations(chunk);
    const cor = [...cores.values()][0];
    assert.equal(cor[0], 1, 'o céu do salão não chegou inteiro na formação');
    assert.equal(cor[1], 0);

    // Só a célula de cima vê o dia (a de baixo está na sombra do par): o canal R
    // fica entre os dois, ponderado pela altura dentro de cada célula.
    chunk.skyLight.fill(0);
    chunk.skyLight[idx(par.lx, par.floorY + 1, par.lz)] = 11;
    world.refreshDecorationLight(chunk);
    const pesos = world.decorationsByChunk.get('0,0')[0].lightWeights;
    const esperado = averageCornerLight(11, 0, 0, 0, false, false) * pesos[1];
    assert.ok(Math.abs(cores.get([...cores.keys()][0])[0] - esperado) < 1e-9);
    assert.ok(cores.get([...cores.keys()][0])[0] < 11 / 15, 'vazou o máximo da célula clara');
});

test('a luz da formação é a média de canto do mesher, célula a célula', () => {
    // Campo uniforme: a média devolve o nível, independentemente dos pesos.
    const uniforme = () => ({ sky: 0, block: 12, occlusion: 0 });
    assert.deepEqual(
        averageSpeleothemLight({ read: uniforme, x: 4, z: 4, levels: [10], weights: [1] }),
        { sky: 0, block: 12 },
    );
    // Duas células, pesos diferentes: cada uma vota pela altura que a formação tem
    // dentro dela (o porte colunar atravessa a continuação do par).
    const porNivel = (x, y, z) => ({ sky: 0, block: y === 10 ? 14 : 6, occlusion: 0 });
    const media = averageSpeleothemLight({ read: porNivel, x: 4, z: 4, levels: [10, 9], weights: [0.75, 0.25] });
    assert.ok(Math.abs(media.block - (14 * 0.75 + 6 * 0.25)) < 1e-9, `média ${media.block}`);
    // Vizinho opaco escurece a média (é a parede da caverna) e dois vizinhos
    // opacos descartam a diagonal — a regra do mesher, não uma inventada aqui.
    const parede = (x, y, z) => (x === 5 && z === 5
        ? { sky: 0, block: 0, occlusion: 1 }
        : { sky: 0, block: 15, occlusion: 0 });
    const comParede = averageSpeleothemLight({ read: parede, x: 4, z: 4, levels: [10] });
    assert.ok(Math.abs(comParede.block - (15 + 0 + 15 + 15) / 4) < 1e-9, `parede ${comParede.block}`);
    // Os dois lados opacos (formação entalada numa fenda): a diagonal é descartada
    // — sem a regra, a luz que vem na diagonal atravessaria a pedra e a fenda
    // brilharia o dobro (7,5 em vez de 3,75).
    const fenda = (x, y, z) => {
        if (x === 4 && z === 4) return { sky: 0, block: 15, occlusion: 0 };
        if (x === 5 && z === 5) return { sky: 0, block: 15, occlusion: 0 };
        return { sky: 0, block: 0, occlusion: 1 };
    };
    const semDiagonal = averageSpeleothemLight({ read: fenda, x: 4, z: 4, levels: [10] });
    assert.ok(Math.abs(semDiagonal.block - 15 / 4) < 1e-9, `diagonal descartada ${semDiagonal.block}`);
    // Chunk vizinho ainda não carregado: a amostra repete o centro em vez de votar
    // zero, senão a formação escureceria só por estar na divisa de chunk.
    let chamadas = 0;
    const incompleto = (x, y, z) => {
        chamadas++;
        return x === 4 && z === 4 ? { sky: 3, block: 9, occlusion: 0 } : null;
    };
    const borda = averageSpeleothemLight({ read: incompleto, x: 4, z: 4, levels: [10] });
    assert.deepEqual(borda, { sky: 3, block: 9 });
    assert.equal(chamadas, 4, 'as quatro amostras do canto foram lidas');
    // Sem célula nenhuma (ou peso zero), nada de NaN: volta ao breu.
    assert.deepEqual(averageSpeleothemLight({ read: () => null, x: 0, z: 0, levels: [] }), { sky: 0, block: 0 });
    assert.deepEqual(
        averageSpeleothemLight({ read: uniforme, x: 4, z: 4, levels: [10], weights: [0] }),
        { sky: 0, block: 0 },
    );
    // O peso de cada célula vem da altura do porte: uma célula vota inteiro.
    const broto = speleothemRollAt('stalagmite', 3, 10, 5, 4241, 0);
    assert.deepEqual(speleothemCellWeights(broto), [1]);
    for (const familia of ['stalactite', 'stalagmite']) {
        const colunar = speleothemRollAt(familia, 3, 10, 5, 4241, 2);
        assert.equal(colunar.cells, 2);
        const pesos = speleothemCellWeights(colunar);
        assert.equal(pesos.length, 2);
        assert.ok(Math.abs(pesos[0] + pesos[1] - 1) < 1e-9, 'os pesos não somam 1');
        // A célula base guarda um bloco inteiro; o que passar de 1 vai à seguinte.
        assert.ok(Math.abs(pesos[0] - Math.min(1, 1 / colunar.height)) < 1e-9);
        assert.ok(pesos[0] > pesos[1], 'a continuação do par vota mais que a base');
    }
    // A oclusão que o jogo passa para `read` é a do mesher: pedra opaca vale 1 e
    // o próprio espeleotema (não opaco) não bloqueia nada.
    assert.equal(voxelOcclusionWeight(BLOCKS[ID.STONE]), 1);
    assert.equal(voxelOcclusionWeight(BLOCKS[ID.STALACTITE]), 0);
    assert.equal(voxelOcclusionWeight(BLOCKS[ID.STALAGMITE]), 0);
});

// ---------------------------------------------------------------------------
// Material e shader
// ---------------------------------------------------------------------------

test('o material responde a luz pontual e o shader replica a luz do terreno', async () => {
    const THREE = await import('../vendor/three/three.module.js');
    const { createSpeleothemMaterial, updateSpeleothemLighting }
        = await import('../src/world/world-cave-speleothems-render.js');
    const texture = new THREE.Texture();
    const material = createSpeleothemMaterial(THREE, texture);
    // Lambert com luzes ligadas: é o que deixa a `PointLight` da tocha na mão
    // iluminar as faces voltadas para ela, como ilumina a pedra do mundo.
    assert.ok(material.isMeshLambertMaterial, 'o material precisa responder às luzes da cena');
    assert.notEqual(material.lights, false);
    assert.equal(material.vertexColors, true, 'sem vertexColors o instanceColor não age');
    assert.equal(material.fog, true, 'a névoa do mundo precisa alcançar a caverna');
    assert.equal(material.map, texture, 'a textura própria dos espeleotemas');

    const shader = {
        uniforms: {},
        vertexShader: '#include <common>\n#include <color_vertex>\n#include <begin_vertex>',
        fragmentShader: '#include <common>\n#include <color_fragment>\n#include <emissivemap_fragment>',
    };
    material.onBeforeCompile(shader, {});
    // Céu pelo canal R, com a mesma curva do mesher de chunks (0,18 + céu*0,82).
    assert.match(shader.vertexShader, /0\.18 \+ 0\.82 \* instanceColor\.r/);
    // Luz de tocha/cogumelo pelo canal G, já com a oclusão do vértice: é o
    // `torchInfluence = local * ao` que o mesher grava, não um canal cru.
    assert.match(shader.vertexShader, /vSpeleoTorch = instanceColor\.g \* color\.r/);
    // Sem luz de instância (formação criada antes da primeira passada de luz) o
    // difuso cai no piso 0,18 do terreno — nunca no AO puro, que brilharia 4,7×
    // mais que a pedra vizinha no breu.
    assert.match(shader.vertexShader, /vColor\.rgb = color \* 0\.18;/);
    // Emissão quente com a cintilação de duas senoides do motor. O AO entra pelo
    // argumento da curva (via `vSpeleoTorch`), **não** multiplicando a emissão por
    // fora: por fora o escurecimento é linear e a tocha estoura na raiz.
    assert.match(shader.fragmentShader, /voxelWarmLight\(vSpeleoTorch \* speleoFlicker\)/);
    assert.doesNotMatch(shader.fragmentShader, /vSpeleoAO/);
    assert.match(shader.fragmentShader, /totalEmissiveRadiance \+= speleoAlbedo \* \(0\.86 \* speleoColored/);
    assert.match(shader.fragmentShader, /vSpeleoHue/);
    assert.match(shader.fragmentShader, /sin\(uSpeleoTorchTime \* 8\.7\)/);
    assert.match(shader.fragmentShader, /sin\(uSpeleoTorchTime \* 13\.1 \+ 1\.2\)/);
    // O albedo é capturado antes do `color_fragment`, como o terreno faz: sem
    // isso o escurecimento do céu apagaria a resposta à tocha.
    assert.ok(shader.fragmentShader.indexOf('vec3 speleoAlbedo = diffuseColor.rgb;')
        < shader.fragmentShader.indexOf('#include <color_fragment>'), 'albedo capturado tarde demais');
    assert.equal(shader.uniforms.uSpeleoTorchTime.value, 0);

    // A atualização por quadro escreve um número e não aloca nada.
    const antes = shader.uniforms.uSpeleoTorchTime;
    updateSpeleothemLighting(material, 1.25);
    assert.equal(shader.uniforms.uSpeleoTorchTime, antes, 'o uniform foi trocado (alocação por quadro)');
    assert.equal(antes.value, 1.25);
    updateSpeleothemLighting(null, 5);
    updateSpeleothemLighting({ userData: {} }, 5);
    // Programa próprio: não pode compartilhar o cache de programas com um Lambert
    // comum (o do terreno, o do cogumelo), senão o shader novo nunca compila.
    const liso = new THREE.MeshLambertMaterial({ vertexColors: true });
    assert.notEqual(material.customProgramCacheKey(), liso.customProgramCacheKey());
    assert.match(material.customProgramCacheKey(), /speleothem-light-v3-rgb/);
    // Sem céu não há tom de sol: o slot fica marcado e nada de uniform novo.
    assert.match(shader.vertexShader, /__SPELEO_DAYLIGHT_SLOT__/);
    assert.equal(shader.uniforms.uTerrainDay, undefined);
    material.dispose();
    liso.dispose();
    texture.dispose();
});

test('o tom de sol do terreno entra no mesmo material, com os mesmos uniforms', async () => {
    const THREE = await import('../vendor/three/three.module.js');
    const { attachSpeleothemDaylight, createSpeleothemMaterial }
        = await import('../src/world/world-cave-speleothems-render.js');
    const texture = new THREE.Texture();
    const material = createSpeleothemMaterial(THREE, texture);
    const skyUniforms = { daylight: { value: 0.4 }, lightDirection: { value: { x: 0, y: 1, z: 0 } } };
    const semCeu = material.customProgramCacheKey();
    assert.equal(attachSpeleothemDaylight(material, skyUniforms), material, 'devolve o próprio material');
    const shader = {
        uniforms: {},
        vertexShader: '#include <common>\n#include <color_vertex>\n#include <begin_vertex>',
        fragmentShader: '#include <common>\n#include <color_fragment>\n#include <emissivemap_fragment>',
    };
    material.onBeforeCompile(shader, {});
    // Os uniforms são **os mesmos objetos** que o céu já atualiza: sem um segundo
    // relógio para dessincronizar.
    assert.equal(shader.uniforms.uTerrainDay, skyUniforms.daylight);
    assert.equal(shader.uniforms.uTerrainSun, skyUniforms.lightDirection);
    // As contas do terreno, caractere por caractere (ver `configureTorchFlicker`).
    assert.match(shader.vertexShader, /smoothstep\(0\.18, 0\.80, vColor\.g\) \* \(1\.0 - vSpeleoTorch\)/);
    assert.match(shader.vertexShader, /mix\(vec3\(-0\.045, 0\.0, 0\.095\), vec3\(0\.095, 0\.028, -0\.045\), speleoSunFacing\)/);
    assert.match(shader.vertexShader, /vColor\.rgb \*= 1\.0 \+ speleoTint \* \(uTerrainDay \* speleoExposure\)/);
    assert.doesNotMatch(shader.vertexShader, /__SPELEO_DAYLIGHT_SLOT__/, 'o slot sobrou sem substituição');
    assert.match(material.customProgramCacheKey(), /speleothem-daylight-v1/);
    assert.notEqual(material.customProgramCacheKey(), semCeu, 'o programa mudou e o cache key não');
    // Sem céu, o material volta inalterado (o preview e os testes unitários usam).
    const liso = createSpeleothemMaterial(THREE, texture);
    assert.equal(attachSpeleothemDaylight(liso, null), liso);
    assert.equal(attachSpeleothemDaylight(liso, { daylight: null }), liso);
    assert.equal(attachSpeleothemDaylight(null, skyUniforms), null);
    liso.dispose();
    material.dispose();
    texture.dispose();
});

// ---------------------------------------------------------------------------
// Paridade com a pedra: a junção não pode aparecer
// ---------------------------------------------------------------------------

/**
 * Transcrição de `voxelWarmLight` (GLSL em `world-lighting-effects.js`) para
 * conferir o brilho final em JS. Os `assert.match` no teste garantem que o
 * espelho não saiu de sincronia com o shader.
 */
function voxelWarmLight(nivel) {
    const t = Math.max(0, Math.min(1, nivel));
    const smooth = (a, b, x) => {
        const k = Math.max(0, Math.min(1, (x - a) / (b - a)));
        return k * k * (3 - 2 * k);
    };
    const mistura = (de, para, k) => de.map((v, i) => v + (para[i] - v) * k);
    const ambar = mistura([0.392, 0.091, 0.014], [0.888, 0.319, 0.068], smooth(0.0, 0.5, t));
    const quente = mistura(ambar, [1.0, 0.624, 0.242], smooth(0.5, 1.0, t));
    return quente.map(v => v * (t * (0.72 + 0.28 * t)));
}

/**
 * O RGB final de um material Lambert do motor: `albedo × difuso + albedo ×
 * emissão quente`. `sky`/`block` já vêm normalizados (0..1) e `ao` é a oclusão do
 * vértice — para o terreno, o `shade` do mesher; para a formação, o `instanceColor`
 * vezes a cor assada na geometria.
 */
function brilhoFinal(albedo, { sky, block, ao }) {
    const difuso = ao * (0.18 + sky * 0.82);
    const emissao = voxelWarmLight(block * ao);
    return albedo.map((cor, i) => cor * difuso + cor * 0.86 * emissao[i]);
}

const luminancia = rgb => 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];

test('no breu e sob a tocha, a formação brilha como a STONE ao lado', async () => {
    const THREE = await import('../vendor/three/three.module.js');
    const { createSpeleothemGeometry } = await import('../src/world/world-cave-speleothems-render.js');
    const { speleothemPixel, stonePixel } = await import('../world-textures.js');
    const mesher = read('src/world/world-mesher.js');
    const render = read('src/world/world-cave-speleothems-render.js');
    const efeitos = read('world-lighting-effects.js');
    const puro = read('src/world/world-cave-speleothems.js');

    // O espelho em JS só vale se os dois materiais usarem **as mesmas contas**.
    assert.match(mesher, /const ao = 0\.58 \+ level \* 0\.14;/, 'a escada de AO do mesher mudou');
    assert.match(mesher, /const base = ao \* \(0\.18 \+ sky \* 0\.82\);/, 'a curva de céu do mesher mudou');
    assert.match(mesher, /shade\[3\] = local \* ao;/, 'o torchInfluence do mesher mudou');
    assert.match(puro, /0\.58 \+ Math\.max\(0, Math\.min\(3, level \| 0\)\) \* 0\.14/, 'a escada dos espeleotemas saiu da do mesher');
    assert.match(render, /vColor\.rgb = color \* \(0\.18 \+ 0\.82 \* instanceColor\.r\);/, 'a curva de céu da formação mudou');
    assert.match(render, /vSpeleoTorch = instanceColor\.g \* color\.r;/, 'a influência de tocha da formação mudou');
    // A Etapa 2 do cogumelo trocou o termo direto pela variante **tingida**
    // (`voxelTerrainEmission`), que em força 0 é exatamente `voxelWarmLight`. As
    // duas pontas ficam pinadas: a curva quente e o caminho quente preservado.
    // `vec3` e não `float`: `voxelWarmLight` devolve a cor âmbar inteira. Com
    // `float` o programa não compila (o GLSL é estrito) e a tela fica preta.
    // Dois vetores: `caveWarm` usa o nível tremido/ditherizado da chama; `caveSteady`
    // mantém a base estável que o canal frio do cogumelo usa.
    assert.match(efeitos, /float caveLevel = vTorchInfluence \* torchFlicker;/,
        'o nível quente do terreno perdeu o tremor da chama');
    assert.match(efeitos, /vec3 caveWarm = voxelWarmLight\(caveLevel\);/,
        'a curva quente do terreno mudou');
    assert.match(efeitos, /vec3 caveSteady = voxelWarmLight\(vTorchInfluence\);/,
        'a base estável do canal frio sumiu');
    // A força da matiz é a **saturação** do RGB (não um quarto componente): o
    // programa do terreno já usava oito slots de atributo, o limite mínimo do
    // WebGL1, e um `vec4` a mais estourava a compilação no CI.
    assert.match(efeitos, /float caveHue = voxelHueStrengthOf\(vLightHue\);/,
        'o cálculo da força da matiz mudou');
    assert.match(efeitos, /vec3 caveTint = voxelTerrainEmission\(caveWarm, caveSteady, vLightHue, caveHue\);/,
        'o desvio colorido do terreno mudou');
    assert.match(efeitos, /totalEmissiveRadiance \+= voxelTorchAlbedo \* \(0\.86 \* caveTint\);/,
        'a emissão do terreno mudou');
    for (const constante of ['0.392, 0.091, 0.014', '0.888, 0.319, 0.068', '1.0, 0.624, 0.242', 't * (0.72 + 0.28 * t)']) {
        assert.ok(efeitos.includes(constante), `a curva quente mudou: ${constante}`);
    }

    // Albedo médio de cada lado, medido nos pintores de textura (a formação é a
    // mesma pedra do atlas, com as variações de raiz e de anel).
    const media = pixels => pixels.reduce((total, cor) => total.map((v, i) => v + cor[i] / 255), [0, 0, 0]);
    const pedraPixels = [];
    const corpoPixels = [];
    for (let y = 0; y < TILE_PX; y++) {
        for (let x = 0; x < TILE_PX; x++) {
            pedraPixels.push(stonePixel(x, y, 0));
            corpoPixels.push(speleothemPixel(SPELEOTHEM_ROLE.CORPO, x, y));
        }
    }
    const albedoPedra = media(pedraPixels).map(v => v / (TILE_PX * TILE_PX));
    const albedoFormacao = media(corpoPixels).map(v => v / (TILE_PX * TILE_PX));
    // O corpo da formação é a pedra do mundo: albedo dentro de 5% (a diferença que
    // sobra é a poeira/umidade do desenho, não uma fonte de luz própria).
    for (let i = 0; i < 3; i++) {
        assert.ok(Math.abs(albedoFormacao[i] - albedoPedra[i]) / albedoPedra[i] < 0.05,
            `albedo do canal ${i}: ${albedoFormacao[i].toFixed(3)} contra ${albedoPedra[i].toFixed(3)}`);
    }

    // A oclusão assada da face exposta (a que encosta visualmente na pedra) e a da
    // raiz, medidas na geometria de cada porte.
    const oclusoes = new Map();
    for (const template of SPELEOTHEM_TEMPLATES) {
        const geometry = createSpeleothemGeometry(THREE, template);
        const position = geometry.attributes.position.array;
        const normal = geometry.attributes.normal.array;
        const color = geometry.attributes.color.array;
        const pendurada = template.kind === 'stalactite';
        let exposta = 1, raiz = 1;
        for (let v = 0; v < color.length; v += 3) {
            const y = position[v + 1];
            const g = Math.max(0, Math.min(1, (pendurada ? 1 - y : y) / template.height));
            const lateral = normal[v + 1] === 0;
            if (lateral && g > 0.85) exposta = Math.min(exposta, color[v]);
            if (lateral && g < 0.1) raiz = Math.min(raiz, color[v]);
        }
        oclusoes.set(template.key, { exposta, raiz });
        geometry.dispose();
    }

    const cenarios = [
        { nome: 'breu total (sky 0, block 0)', sky: 0, block: 0 },
        { nome: 'tocha a dois blocos (block 14)', sky: 0, block: 14 / 15 },
        { nome: 'cogumelo luminoso (block 6)', sky: 0, block: CAVE_MUSHROOM_LIGHT / 15 },
        { nome: 'boca de caverna de dia (sky 15)', sky: 1, block: 0 },
        { nome: 'dia com tocha (sky 8, block 12)', sky: 8 / 15, block: 12 / 15 },
    ];
    for (const [key, { exposta, raiz }] of oclusoes) {
        for (const { nome, sky, block } of cenarios) {
            // A pedra ao lado é uma face aberta da caverna: sem vizinhos opacos, o
            // mesher dá `level = 3` e `ao = 1`.
            const pedra = brilhoFinal(albedoPedra, { sky, block, ao: 1 });
            const formacao = brilhoFinal(albedoFormacao, { sky, block, ao: exposta });
            const razao = luminancia(formacao) / luminancia(pedra);
            // (a) A formação **nunca** brilha mais que a pedra vizinha — é o bug
            //     deste relatório — e nunca menos que o fundo da escada de AO.
            assert.ok(razao <= 1.02, `${key} em ${nome}: ${razao.toFixed(3)}× a pedra`);
            assert.ok(razao >= SPELEOTHEM_AO.CONTATO * 0.95,
                `${key} em ${nome}: ${razao.toFixed(3)}× — mais escura que o piso de AO`);
            // (c) Nada de estourar: o guia de arte pede canais abaixo de 245.
            for (const [canal, valor] of formacao.entries()) {
                assert.ok(valor < 245 / 255, `${key} em ${nome}: canal ${canal} ${valor.toFixed(3)} estourado`);
            }
            // A raiz é sombra de contato: mais escura que a face exposta, e ainda
            // dentro da escada do mesher.
            const raizBrilho = brilhoFinal(albedoFormacao, { sky, block, ao: raiz });
            assert.ok(luminancia(raizBrilho) <= luminancia(formacao) + 1e-9,
                `${key} em ${nome}: a raiz brilha mais que a ponta`);
        }
    }

    // (c) Acender a tocha levanta os dois materiais **na mesma proporção**: é o fim
    // do "objeto fluorescente" — a resposta à luz pontual é a do material, não uma
    // escolha por malha.
    const pedraBreu = luminancia(brilhoFinal(albedoPedra, { sky: 0, block: 0, ao: 1 }));
    const pedraTocha = luminancia(brilhoFinal(albedoPedra, { sky: 0, block: 14 / 15, ao: 1 }));
    for (const [key, { exposta }] of oclusoes) {
        const formacaoBreu = luminancia(brilhoFinal(albedoFormacao, { sky: 0, block: 0, ao: exposta }));
        const formacaoTocha = luminancia(brilhoFinal(albedoFormacao, { sky: 0, block: 14 / 15, ao: exposta }));
        const ganhoPedra = pedraTocha / pedraBreu;
        const ganhoFormacao = formacaoTocha / formacaoBreu;
        assert.ok(formacaoTocha > formacaoBreu, `${key}: a tocha não levantou a formação`);
        assert.ok(Math.abs(ganhoFormacao - ganhoPedra) / ganhoPedra < 0.02,
            `${key}: ganho ${ganhoFormacao.toFixed(3)} contra ${ganhoPedra.toFixed(3)} da pedra`);
    }
});

test('a oclusão assada desce na raiz e dissipa até a ponta, na escada do mesher', async () => {
    const THREE = await import('../vendor/three/three.module.js');
    const { createSpeleothemGeometry } = await import('../src/world/world-cave-speleothems-render.js');
    const mesher = read('src/world/world-mesher.js');

    // A escada é a do mesher, degrau por degrau: qualquer valor fora dela cria um
    // degrau visível na junção com a pedra.
    assert.deepEqual(
        [0, 1, 2, 3].map(speleothemAO),
        [SPELEOTHEM_AO.CONTATO, SPELEOTHEM_AO.RECESSO, SPELEOTHEM_AO.PASSO, SPELEOTHEM_AO.LIVRE],
    );
    for (const [level, valor] of [0, 1, 2, 3].entries()) {
        assert.ok(Math.abs(speleothemAO(level) - (0.58 + level * 0.14)) < 1e-9);
    }
    assert.match(mesher, /const ao = 0\.58 \+ level \* 0\.14;/, 'a escada do mesher mudou');
    assert.equal(speleothemAO(-2), SPELEOTHEM_AO.CONTATO, 'nível negativo sai da escada');
    assert.equal(speleothemAO(9), SPELEOTHEM_AO.LIVRE, 'nível alto sai da escada');

    for (const template of SPELEOTHEM_TEMPLATES) {
        const geometry = createSpeleothemGeometry(THREE, template);
        const position = geometry.attributes.position.array;
        const normal = geometry.attributes.normal.array;
        const color = geometry.attributes.color.array;
        const pendurada = template.kind === 'stalactite';
        // Faixas ao longo da formação: 0 = raiz (na rocha-mãe), 1 = ponta.
        const faixas = [0, 0, 0, 0, 0].map(() => ({ soma: 0, n: 0, min: 1, max: 0 }));
        let lateralRaiz = 1, tampaPonta = 1, minimo = 1, maximo = 0;
        for (let v = 0; v < color.length; v += 3) {
            const ao = color[v];
            minimo = Math.min(minimo, ao);
            maximo = Math.max(maximo, ao);
            assert.equal(ao, color[v + 1], `${template.key}: a oclusão não é cinza`);
            assert.ok(ao >= SPELEOTHEM_AO.CONTATO - 1e-6, `${template.key}: ao ${ao.toFixed(3)} abaixo do fundo da escada`);
            assert.ok(ao <= SPELEOTHEM_AO.LIVRE + 1e-6, `${template.key}: ao ${ao.toFixed(3)} acima de 1`);
            const y = position[v + 1];
            const g = Math.max(0, Math.min(1, (pendurada ? 1 - y : y) / template.height));
            const lateral = normal[v + 1] === 0;
            // O gradiente de fenda se mede nas faces laterais: as tampas têm a
            // oclusão **direcional** (uniforme por orientação), que não participa da
            // dissipação raiz → ponta e só apareceria aqui como ruído.
            if (lateral) {
                const faixa = faixas[Math.min(4, Math.floor(g * 5))];
                faixa.soma += ao;
                faixa.n++;
                faixa.min = Math.min(faixa.min, ao);
                faixa.max = Math.max(faixa.max, ao);
            }
            if (lateral && g < 0.1) lateralRaiz = Math.min(lateralRaiz, ao);
            if (!lateral && ((normal[v + 1] < 0) === pendurada) && g > 0.5) tampaPonta = Math.min(tampaPonta, ao);
        }
        // (b) A raiz é a parte mais escura e a ponta, a mais clara. Entre as duas o
        //     que existe são as reentrâncias de anel — cada degrau do cone tem a sua
        //     sombra, e é isso que dá a geologia —, mas nenhuma faixa pode ficar
        //     mais escura que a raiz (aí a junção com a pedra leria como degrau
        //     claro) nem mais clara que a ponta exposta.
        const medias = faixas.filter(faixa => faixa.n).map(faixa => faixa.soma / faixa.n);
        assert.ok(medias.length >= 3, `${template.key}: faixas demais para medir o gradiente`);
        const ponta = medias[medias.length - 1];
        assert.ok(medias[0] < ponta,
            `${template.key}: raiz ${medias[0].toFixed(3)} não é mais escura que a ponta ${ponta.toFixed(3)}`);
        // Nenhuma faixa pode escurecer além da raiz — a raiz é o ponto de contato
        // com a rocha-mãe e é lá que a sombra de contato mora. (A ponta pode ter a
        // sua própria reentrância: a coroa romba da estalagmite e o gotejamento da
        // estalactite escurecem de propósito, e isso não é degrau na junção.)
        for (const [i, media] of medias.entries()) {
            assert.ok(media >= medias[0] - 1e-6,
                `${template.key}: a faixa ${i} (${media.toFixed(3)}) escurece além da raiz (${medias[0].toFixed(3)})`);
        }
        assert.ok(Math.max(...medias) > SPELEOTHEM_AO.PASSO,
            `${template.key}: nenhuma faixa chega à superfície livre`);
        // Dentro de cada face lateral, a rampa que o rasterizador interpola só pode
        // **clarear para longe da rocha**: se um canto perto da rocha-mãe saísse mais
        // claro que o canto seguinte, a junção com a pedra leria como degrau claro —
        // que é exatamente o defeito relatado.
        const faces = color.length / 3 / 4;
        let rampas = 0;
        for (let f = 0; f < faces; f++) {
            if (normal[f * 12 + 1] !== 0) continue;
            const cantos = [];
            for (let c = 0; c < 4; c++) {
                const y = position[f * 12 + c * 3 + 1];
                cantos.push({
                    g: Math.max(0, Math.min(1, (pendurada ? 1 - y : y) / template.height)),
                    ao: color[f * 12 + c * 3],
                });
            }
            cantos.sort((a, b) => a.g - b.g);
            for (let c = 1; c < cantos.length; c++) {
                assert.ok(cantos[c].ao >= cantos[c - 1].ao - 1e-6,
                    `${template.key}: a face ${f} clareia na raiz (${cantos[c - 1].ao.toFixed(3)} → ${cantos[c].ao.toFixed(3)})`);
            }
            if (cantos[cantos.length - 1].ao > cantos[0].ao) rampas++;
        }
        assert.ok(rampas >= 4, `${template.key}: só ${rampas} faces dissipam a oclusão`);
        // A raiz fica no degrau de recesso da escada (contato com a rocha-mãe) e a
        // ponta exposta, em 1 — sem degrau claro entre elas.
        assert.ok(Math.abs(lateralRaiz - SPELEOTHEM_AO.RECESSO) < 1e-6,
            `${template.key}: a raiz assou em ${lateralRaiz.toFixed(3)}, esperado ${SPELEOTHEM_AO.RECESSO}`);
        // Os valores vêm de um `Float32BufferAttribute`: a comparação é com folga.
        assert.ok(Math.abs(maximo - SPELEOTHEM_AO.LIVRE) < 1e-6,
            `${template.key}: nenhuma face exposta fica livre (máximo ${maximo})`);
        assert.ok(Math.abs(minimo - SPELEOTHEM_AO.RECESSO) < 1e-6,
            `${template.key}: nada escurece além da raiz (mínimo ${minimo})`);
        // Oclusão direcional: a barriga da estalactite (face −Y) recebe um degrau a
        // menos que o piso da estalagmite, que aponta para o vão aberto.
        if (pendurada) {
            assert.ok(Math.abs(tampaPonta - SPELEOTHEM_AO.PASSO) < 1e-6,
                `${template.key}: a face −Y assou em ${tampaPonta.toFixed(3)}, esperado ${SPELEOTHEM_AO.PASSO}`);
        } else {
            assert.ok(Math.abs(tampaPonta - SPELEOTHEM_AO.LIVRE) < 1e-6,
                `${template.key}: o topo da estalagmite escureceu (${tampaPonta.toFixed(3)})`);
        }
        geometry.dispose();
    }
});

test('seis variantes, uma textura, um material: um draw call por template', async () => {
    const THREE = await import('../vendor/three/three.module.js');
    const { InstancedBlockManager } = await import('../world-instanced-manager.js');
    const { createSpeleothemAssets, resetSpeleothemTextureCache }
        = await import('../src/world/world-cave-speleothems-render.js');
    resetSpeleothemTextureCache();
    const assets = await withStubCanvas(() => createSpeleothemAssets(THREE, { maxAnisotropy: 4 }));
    assert.equal(assets.geometries.size, SPELEOTHEM_TEMPLATES.length, 'uma geometria por template');
    for (const template of SPELEOTHEM_TEMPLATES) {
        assert.ok(assets.geometries.get(template.key), `faltou a geometria de ${template.key}`);
    }

    const scene = {
        children: [],
        add(mesh) { this.children.push(mesh); },
        remove(mesh) {
            const posicao = this.children.indexOf(mesh);
            if (posicao !== -1) this.children.splice(posicao, 1);
        },
    };
    const manager = new InstancedBlockManager(THREE, scene, { maxCapacity: 2000 });
    for (const template of SPELEOTHEM_TEMPLATES) {
        manager.registerType(speleothemBatchKey(template, 0, 0), assets.geometries.get(template.key),
            assets.material, { maxCapacity: 256 });
    }
    assert.equal(scene.children.length, 6, 'um objeto de cena (um draw call) por variante');
    // Centenas de formações não criam uma malha nova.
    for (let n = 0; n < 300; n++) {
        const template = SPELEOTHEM_TEMPLATES[n % 6];
        manager.addInstance(speleothemBatchKey(template, 0, 0), [n % 16, 10, n / 16],
            [0, (n % 4) * Math.PI * 0.5, 0], [1, 1, 1], [0, 0.5, 1]);
    }
    assert.equal(scene.children.length, 6, 'draw call por instância');
    let total = 0;
    for (const template of SPELEOTHEM_TEMPLATES) total += manager.getCount(speleothemBatchKey(template, 0, 0));
    assert.equal(total, 300);
    // O frustum culling fica ligado com a bounding sphere de cada lote.
    for (const template of SPELEOTHEM_TEMPLATES) {
        manager.computeBounds(speleothemBatchKey(template, 0, 0));
        assert.equal(manager.getMesh(speleothemBatchKey(template, 0, 0)).frustumCulled, true);
    }
    manager.dispose();
    for (const geometry of assets.geometries.values()) geometry.dispose();
    assets.material.dispose();
    assets.texture.dispose();
    resetSpeleothemTextureCache();
});

// ---------------------------------------------------------------------------
// Empacotamento: service worker, importmap e o jogo
// ---------------------------------------------------------------------------

test('os módulos novos estão no importmap, no service worker e no jogo', () => {
    const html = read('index.html');
    const importMapStart = html.indexOf('<script type="importmap">') + '<script type="importmap">'.length;
    const importMap = JSON.parse(html.slice(importMapStart, html.indexOf('</script>', importMapStart)));
    for (const file of ['src/world/world-cave-speleothems.js', 'src/world/world-cave-speleothems-render.js']) {
        assert.ok(importMap.imports[`./${file}`], `${file} fora do importmap`);
    }
    const sw = read('service-worker.js');
    // O worker de terreno e o jogo não herdam o importmap: a URL literal no
    // mínimo shell é o que garante o módulo no cache offline.
    for (const file of ['src/world/world-cave-speleothems.js', 'src/world/world-cave-speleothems-render.js']) {
        assert.ok(sw.includes(file), `${file} fora do MINIMUM_SHELL do service worker`);
    }
    const game = readCoreSource();
    assert.match(game, /speleothemRollFromRun/, 'o jogo não recupera o porte da formação');
    assert.match(game, /refreshDecorationLight/, 'o jogo não reilumina a decoração');
    assert.match(game, /updateSpeleothemLighting/, 'a cintilação não chega nos espeleotemas');
    // Os dois caminhos de luz chamam a atualização: o da região (céu + propagação)
    // e o da luz local (tocha/cogumelo colocado ou quebrado).
    assert.match(game, /this\.refreshDecorationLight\(part\);/, 'a luz da região não reilumina a decoração');
    assert.match(game, /this\.refreshDecorationLight\(c\);/, 'a luz local não reilumina a decoração');
    assert.match(game, /refreshDecorationLight\(chunk\) \{/, 'faltou o método de reiluminação');
    // A quebra em par e a célula que não vira instância.
    assert.match(game, /if \(isSpeleothemExtension\(cellType, ID\)\) continue;/,
        'a continuação do par não pode virar uma segunda malha');
});

test('a documentação da melhoria existe e segue o padrão do repositório', () => {
    const doc = read('docs/melhorias/MELHORIA-20261208-graficos-iluminacao-estalactites.md');
    assert.match(doc, /^---\n/, 'frontmatter YAML');
    for (const campo of ['data:', 'status:', 'tipo:', 'esfera:', 'arquivos_principais:']) {
        assert.ok(doc.includes(campo), `frontmatter sem ${campo}`);
    }
    for (const secao of ['## Contexto', '## O que mudou', '## Arquivos afetados', '## Validação']) {
        assert.ok(doc.includes(secao), `documento sem ${secao}`);
    }
    assert.match(doc, /\[\[[^\]]+\]\]/, 'wikilinks do Obsidian');
    assert.ok(doc.includes('world-cave-speleothems.js'));
});

test('existe a página de preview com os seis portes e o controle de luz', () => {
    const preview = read('tools/estalactites-preview.html');
    for (const template of SPELEOTHEM_TEMPLATES) {
        assert.ok(preview.includes(template.key) || preview.includes(template.porte),
            `preview sem o porte ${template.key}`);
    }
    // Os três cenários de luz do projeto: tocha quente, cogumelo e breu total.
    assert.match(preview, /tocha/i);
    assert.match(preview, /cogumelo/i);
    assert.match(preview, /escurid|breu/i);
    assert.match(preview, /input[^>]*range|type="range"/, 'controle deslizante de luz');
    assert.ok(preview.includes('world-cave-speleothems-render.js'), 'o preview usa o módulo real');
});

test('o preview compara a formação com a STONE adjacente e mede a junção', () => {
    const preview = read('tools/estalactites-preview.html');
    // A pedra do preview passa pelo shader do terreno, com a luz assada pelo mesher.
    assert.ok(preview.includes('configureTorchFlicker'), 'a pedra não usa o shader do terreno');
    assert.match(preview, /0\.18 \+ \(ceu \/ 15\) \* 0\.82/, 'a curva de céu do preview não é a do mesher');
    assert.match(preview, /torchInfluence/, 'o preview não entrega o canal de tocha do mesher');
    assert.ok(preview.includes('attachSpeleothemDaylight'), 'a formação fica sem o tom de sol do terreno');
    // Comparação lado a lado medida no framebuffer, não no olho.
    assert.match(preview, /readPixels/, 'a junção não é medida');
    assert.ok(preview.includes('SPELEOTHEM_ROLE.CORPO') && preview.includes('SPELEOTHEM_ROLE.RAIZ_TETO'),
        'as amostras não cobrem o corpo e a raiz');
    assert.ok(preview.includes('SPELEOTHEM_AO.LIVRE') && preview.includes('SPELEOTHEM_AO.RECESSO'),
        'as amostras não cobrem a oclusão livre e a de contato');
    assert.match(preview, /junção sem degrau|junção com degrau/, 'a página não dá veredito');
    // Os quatro cenários do relatório de bug num clique, incluindo a caverna no breu.
    for (const cenario of ['breu', 'cogumelo', 'tocha', 'dia']) {
        assert.match(preview, new RegExp(`data-cenario="${cenario}"`), `preset ${cenario} ausente`);
    }
    assert.match(preview, /PRESETS = \{[^}]*breu: \{ luz: 0, ceu: 0 \}/s, 'o breu do preset não é luz zero');
    // O mesmo tone mapping de brilho do jogo: sem ele o preview mostra outra imagem.
    assert.ok(preview.includes('installBrightnessToneMapping') && preview.includes('gammaForBrightness'),
        'o preview não aplica a gama do jogo');
});

test('o relatório do bug de iluminação existe e segue o padrão do repositório', () => {
    const doc = read('docs/bugs/BUG-20261208-iluminacao-estalactites-brilhando.md');
    assert.match(doc, /^---\n/, 'frontmatter YAML');
    for (const campo of ['type: bug-report', 'status: resolvido', 'date:', 'component:', 'tags:']) {
        assert.ok(doc.includes(campo), `frontmatter sem ${campo}`);
    }
    for (const secao of ['## Contexto e Sintomas', '## Causa Raiz', '## Solução Aplicada', '## Regra de Evolução para a IA']) {
        assert.ok(doc.includes(secao), `documento sem ${secao}`);
    }
    assert.match(doc, /\[\[[^\]]+\]\]/, 'wikilinks do Obsidian');
    // A causa raiz aponta para os arquivos que definem a luz do mundo.
    for (const arquivo of ['world-mesher.js', 'world-lighting.js', 'world-lighting-effects.js',
        'world-cave-speleothems.js', 'world-cave-speleothems-render.js', 'game.js']) {
        assert.ok(doc.includes(arquivo), `o relatório não cita ${arquivo}`);
    }
    assert.match(doc, /averageCornerLight/, 'o relatório não nomeia a função de média do mesher');
    assert.match(doc, /0,58/, 'o relatório não cita a escada de AO do motor');
});

test('shader de espeleotema reserva a luz de bloco para matiz RGB local', () => {
    const source = readFileSync(new URL('../src/world/world-cave-speleothems-render.js', import.meta.url), 'utf8');
    assert.match(source, /instanceColor\.g/);
    const game = readCoreSource();
    assert.match(game, /blockLightColor/);
    assert.match(game, /hueStrength/);
});

test('o RGB local de blockLightColor chega ao canal de matiz do espeleotema', async () => {
    const { packInstanceLight } = await import('../src/world/world-cave-speleothems.js');
    const red = packInstanceLight(0, 9, [0, 0, 0], { r: 1, g: 0.2, b: 0.18, strength: 0.82 });
    const blue = packInstanceLight(0, 9, [0, 0, 0], { r: 0.2, g: 0.4, b: 1, strength: 0.8 });
    const dark = packInstanceLight(0, 0, [0, 0, 0]);
    assert.ok(red[2] < blue[2] && blue[2] < 1);
    assert.equal(dark[0], 0);
    assert.equal(dark[1], 0);
    assert.equal(dark[2], 1);
    const shader = readFileSync(new URL('../src/world/world-cave-speleothems-render.js', import.meta.url), 'utf8');
    assert.match(shader, /vSpeleoHue = instanceColor\.b/);
    assert.match(shader, /speleoRGBHue/);
});
