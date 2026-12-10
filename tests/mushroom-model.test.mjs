// Cogumelos luminosos vermelho e azul: **forma 3D e textura**.
//
// O modelo deixou de ser "haste + três discos" e passou a ser anatomia: raiz
// alargada, haste, lamelas recuadas sob a aba e um chapéu de níveis chanfrados —
// uma silhueta por cor (vermelho robusto, azul esguio e, em parte das
// coordenadas, com um broto). As texturas cobrem **projeções** do modelo inteiro
// (planta do chapéu, elevação, lamelas, haste) para os níveis lerem como uma
// cúpula só.
//
// Este arquivo trava o que o pedido exige — e o que NÃO pode ter mudado: a luz
// colorida (nível 6, espectros, o brilho próprio do chapéu calibrado por
// `mushroomGlowGain`), que continua provada em `mushroom-lighting.test.mjs` e
// `glow-mushrooms.test.mjs`. Aqui ela só aparece onde o modelo novo a atravessa:
// a marca de fonte por peça, o ganho com a paleta nova e a luz por célula da
// instância (inclusive no lote do broto).

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import * as THREE from '../vendor/three/three.module.js';
import {
    ATLAS_COLUMNS, ATLAS_ROWS, BLOCKS, CAVE_MUSHROOM_LIGHT, ID, ITEMS, LIGHT_SPECTRA, TILE, TILE_PX,
} from '../world-catalog.js';
import { CHUNK_SIZE, WORLD_HEIGHT } from '../world-save-settings.js';
import { chunkKey } from '../world-grid.js';
import { hash2 } from '../world-math.js';
import {
    GLOW_MUSHROOM_BUD_CHANCE, GLOW_MUSHROOM_SHAPES, GLOW_MUSHROOM_VARIANTS, glowMushroomBoxes,
    glowMushroomPlacement,
} from '../src/world/world-cave-features.js';
import {
    buildCaveBoxesGeometry, createCaveFeatureAssets, createGlowMushroomGeometry, mushroomGlowGain,
} from '../src/world/world-cave-features-render.js';
import { GLOW_MUSHROOM_CAP_TOP, createTilePixelSource, createTextureTools } from '../world-textures.js';
import { MUSHROOM_CAP_PALETTES, MUSHROOM_CAP_TOPS, MUSHROOM_STEM_PALETTE } from '../src/textures/mushroom-textures.js';
import { chipPaletteFor } from '../world-break-particles.js';
import { InstancedBlockManager } from '../world-instanced-manager.js';
import { rebuildSkyLightColumn } from '../src/world/world-lighting.js';
import { worldFixture } from './helpers/world-fixture.mjs';
import { withStubCanvas } from './helpers/texture-canvas.mjs';

const RED = 0, BLUE = 1;
const NOMES = ['vermelho', 'azul'];
const PLANE = CHUNK_SIZE * CHUNK_SIZE;
const at = (lx, y, lz) => lx + lz * CHUNK_SIZE + y * PLANE;
const largura = box => box.max[0] - box.min[0];
const fontes = (variant, options) => glowMushroomBoxes(variant, options).filter(b => b.ownLight === true);
const lamelas = (variant, options) => glowMushroomBoxes(variant, options).filter(b => typeof b.ownLight === 'number');
const haste = (variant, options) => glowMushroomBoxes(variant, options).filter(b => !b.ownLight);

/** Níveis do chapéu, pelo índice que cada peça carrega (`level`): a cruz de uma
 * camada tem dois braços de alturas diferentes. `base` e `topo` são os do braço
 * nominal (o que não desce nem sobe) e `meia` a maior meia largura da camada. */
function niveis(variant, options) {
    const porNivel = new Map();
    for (const box of fontes(variant, options)) porNivel.set(box.level, [...(porNivel.get(box.level) ?? []), box]);
    return [...porNivel.entries()].sort((a, b) => a[0] - b[0]).map(([, boxes]) => ({
        base: Math.max(...boxes.map(b => b.min[1])),
        topo: Math.min(...boxes.map(b => b.max[1])),
        alto: Math.max(...boxes.map(b => b.max[1])),
        meia: Math.max(...boxes.map(b => largura(b) / 2)),
        boxes,
    }));
}

// ---------------------------------------------------------------------------
// 1. Anatomia: raiz, haste, lamelas e chapéu escalonado
// ---------------------------------------------------------------------------

test('anatomia: raiz alargada, haste, lamelas recuadas e chapéu de níveis chanfrados', () => {
    for (const variant of [RED, BLUE]) {
        const nome = NOMES[variant];
        const corpo = haste(variant);
        const [raiz, coluna] = corpo;
        // Raiz: no chão, mais larga que a coluna que sai dela, sem fresta entre as duas.
        assert.equal(raiz.min[1], 0, `${nome}: a raiz tem de estar no chão`);
        assert.ok(largura(raiz) >= largura(coluna) + 1 / 16 - 1e-9, `${nome}: a base não alarga`);
        assert.ok(Math.abs(raiz.max[1] - coluna.min[1]) < 1e-9, `${nome}: fresta entre a raiz e a haste`);
        // Coluna centrada na célula (a variação por coordenada vem depois, na instância).
        for (const box of [raiz, coluna]) {
            assert.ok(Math.abs((box.min[0] + box.max[0]) / 2 - 0.5) < 1e-9 && Math.abs((box.min[2] + box.max[2]) / 2 - 0.5) < 1e-9);
        }

        // Lamelas: recuadas em relação à aba (o chapéu fica em balanço sobre elas).
        const [gills] = lamelas(variant);
        const camadas = niveis(variant);
        assert.ok(gills, `${nome}: sem lamelas`);
        assert.ok(largura(gills) < 2 * camadas[0].meia - 1 / 16, `${nome}: as lamelas não ficam recuadas sob a aba`);
        assert.ok(largura(gills) > largura(coluna), `${nome}: as lamelas são mais estreitas que a haste`);
        // A haste entra nas lamelas (encaixe limpo, sem fresta) e as lamelas assentam sob o chapéu.
        assert.ok(coluna.max[1] >= gills.max[1] - 1e-9 && coluna.max[1] <= gills.max[1] + 1 / 16, `${nome}: a haste não encaixa sob o chapéu`);
        assert.ok(Math.abs(gills.max[1] - camadas[0].base) < 1e-9, `${nome}: o chapéu não assenta sobre as lamelas`);

        // Chapéu: 3 a 4 níveis, empilhados sem vão, cada um mais estreito que o de baixo.
        assert.ok(camadas.length >= 3, `${nome}: chapéu com menos de três níveis`);
        for (let i = 1; i < camadas.length; i++) {
            assert.ok(camadas[i].meia < camadas[i - 1].meia, `${nome}: o nível ${i} não afina`);
            // O nível assenta no topo nominal do de baixo (sem vão); o braço alto do de baixo o atravessa.
            assert.ok(Math.abs(camadas[i].base - camadas[i - 1].topo) < 1e-9, `${nome}: vão entre os níveis ${i - 1} e ${i}`);
            assert.ok(camadas[i - 1].alto - camadas[i - 1].topo <= 1 / 16, `${nome}: o relevo da aba passa de 1/16`);
        }
        // Chanfro: a camada larga é uma cruz de duas caixas, não um quadrado (vista de
        // cima falta o canto), e o círculo do chapéu não é um bloco maciço.
        assert.equal(camadas[0].boxes.length, 2, `${nome}: a aba não é chanfrada`);
    }
});

test('silhuetas distintas: vermelho robusto e em cúpula, azul esguio e acampanhado', () => {
    const forma = variant => ({
        aba: niveis(variant)[0].meia * 2,
        hasteLarga: Math.max(...haste(variant).slice(1).map(largura)),
        niveis: niveis(variant).length,
        topo: Math.max(...glowMushroomBoxes(variant).map(b => b.max[1])),
        coroa: niveis(variant).at(-1).meia * 2,
    });
    const vermelho = forma(RED), azul = forma(BLUE);
    assert.ok(vermelho.aba > azul.aba, 'a aba do vermelho tem de ser mais larga');
    assert.ok(vermelho.hasteLarga > azul.hasteLarga * 1.4, 'a haste do vermelho tem de ser bem mais grossa');
    assert.ok(azul.niveis > vermelho.niveis, 'o azul afina em mais níveis (sino)');
    // Esbeltez: relação entre a altura e a largura da aba — o azul é mais alto para a largura.
    assert.ok(azul.topo / azul.aba > vermelho.topo / vermelho.aba, 'o azul não é mais esguio que o vermelho');
    // Cúpula contra sino: o chapéu do azul afina até uma ponta, o do vermelho fica largo no alto.
    assert.ok(azul.coroa / azul.aba < vermelho.coroa / vermelho.aba, 'a coroa do azul tem de ser mais fina que a do vermelho');
    // Nenhum dos dois fecha o vão (3/4 de bloco no máximo).
    assert.ok(vermelho.topo <= 0.75 && azul.topo <= 0.75);
});

test('broto: só o azul, mais baixo que o chapéu e preso à mesma raiz', () => {
    assert.equal(GLOW_MUSHROOM_SHAPES[RED].bud, null, 'o vermelho não tem broto');
    assert.deepEqual(glowMushroomBoxes(RED, { bud: true }), glowMushroomBoxes(RED), 'pedir broto no vermelho não pode mudar nada');
    const sem = glowMushroomBoxes(BLUE), com = glowMushroomBoxes(BLUE, { bud: true });
    assert.ok(com.length > sem.length + 4, 'o broto é um cogumelo inteiro, com raiz, haste e chapéu');
    // O modelo principal vem primeiro e continua idêntico: o broto só acrescenta.
    assert.deepEqual(com.slice(0, sem.length), sem);
    const broto = com.slice(sem.length);
    const abaPrincipal = niveis(BLUE)[0];
    assert.ok(Math.max(...broto.map(b => b.max[1])) < abaPrincipal.base, 'o broto tem de ficar abaixo da aba do azul grande');
    assert.ok(Math.max(...broto.map(b => b.max[1])) < 0.5, 'broto pequeno');
    // Raiz do broto encosta no chão e se sobrepõe à raiz principal em planta: mesma base.
    const raizPrincipal = sem[0], raizBroto = broto[0];
    assert.equal(raizBroto.min[1], 0);
    assert.ok(raizBroto.min[0] < raizPrincipal.max[0] && raizBroto.max[0] > raizPrincipal.min[0], 'o broto não encosta na raiz principal em X');
    assert.ok(raizBroto.min[2] < raizPrincipal.max[2] && raizBroto.max[2] > raizPrincipal.min[2], 'o broto não encosta na raiz principal em Z');
    // O broto também tem o chapéu como fonte e as lamelas atenuadas.
    assert.ok(broto.some(b => b.ownLight === true) && broto.some(b => typeof b.ownLight === 'number'));
});

// ---------------------------------------------------------------------------
// 2. Micro-variação determinística por coordenada
// ---------------------------------------------------------------------------

const AMOSTRAS = Array.from({ length: 4000 }, (_, i) => [(i * 37) % 211 - 100, 3 + (i % 25), (i * 91) % 197 - 90]);

test('variação por coordenada: determinística, dentro de ±0,14, escala 0,92–1,08 e giro livre', () => {
    const seed = 20261210;
    let maiorDesvio = 0;
    const giros = [], escalas = [];
    for (const [x, y, z] of AMOSTRAS) {
        const a = glowMushroomPlacement(x, y, z, seed, BLUE), b = glowMushroomPlacement(x, y, z, seed, BLUE);
        assert.deepEqual(a, b, `(${x},${y},${z}): o sorteio não é puro`);
        assert.ok(Math.abs(a.dx) <= 0.14 + 1e-9 && Math.abs(a.dz) <= 0.14 + 1e-9, `deslocamento fora de ±0,14 em (${x},${y},${z})`);
        assert.ok(a.scale >= 0.92 - 1e-9 && a.scale <= 1.08 + 1e-9, `escala ${a.scale}`);
        assert.ok(a.rotation >= 0 && a.rotation < Math.PI * 2, `giro ${a.rotation}`);
        maiorDesvio = Math.max(maiorDesvio, Math.abs(a.dx), Math.abs(a.dz));
        giros.push(a.rotation); escalas.push(a.scale);
    }
    // A faixa é de fato usada: o desvio chega perto de 0,14 e a escala percorre quase os dois extremos.
    assert.ok(maiorDesvio > 0.125, `o deslocamento nunca passa de ${maiorDesvio.toFixed(3)}`);
    assert.ok(Math.min(...escalas) < 0.93 && Math.max(...escalas) > 1.07, 'a escala não percorre a faixa');
    // Giro uniforme: nenhum quadrante vazio nem concentrado.
    for (let q = 0; q < 4; q++) {
        const n = giros.filter(g => g >= q * Math.PI / 2 && g < (q + 1) * Math.PI / 2).length / giros.length;
        assert.ok(n > 0.2 && n < 0.3, `quadrante ${q} do giro com ${(n * 100).toFixed(0)}%`);
    }
    // A seed muda o sorteio, e o sorteio não é uma tabela fixa.
    assert.notDeepEqual(glowMushroomPlacement(5, 9, 5, 1, BLUE), glowMushroomPlacement(5, 9, 5, 2, BLUE));
});

test('variação por coordenada: y entra no hash e vizinhos não viram clones alinhados', () => {
    const seed = 777;
    // Mesma coluna, alturas diferentes: não saem iguais.
    const coluna = new Set(Array.from({ length: 20 }, (_, y) => JSON.stringify(glowMushroomPlacement(10, 4 + y, 10, seed, RED))));
    assert.equal(coluna.size, 20, 'a altura não entra no sorteio');
    // Oito cogumelos vizinhos em linha: giros e deslocamentos todos diferentes, e o
    // deslocamento não segue um padrão periódico (eles não formam uma grade).
    const linha = Array.from({ length: 8 }, (_, i) => glowMushroomPlacement(40 + i, 12, 7, seed, RED));
    assert.equal(new Set(linha.map(l => l.rotation.toFixed(4))).size, 8);
    assert.equal(new Set(linha.map(l => l.dx.toFixed(4))).size, 8);
    assert.equal(new Set(linha.map(l => l.dz.toFixed(4))).size, 8);
    const passos = linha.slice(1).map((l, i) => (l.dx - linha[i].dx).toFixed(3));
    assert.ok(new Set(passos).size > 4, 'o deslocamento é periódico (grade)');
});

test('broto: ~42% das coordenadas do azul, nunca no vermelho, e estável por coordenada', () => {
    let azul = 0, vermelho = 0;
    for (const [x, y, z] of AMOSTRAS) {
        const a = glowMushroomPlacement(x, y, z, 4242, BLUE), v = glowMushroomPlacement(x, y, z, 4242, RED);
        azul += a.bud ? 1 : 0;
        vermelho += v.bud ? 1 : 0;
        assert.equal(glowMushroomPlacement(x, y, z, 4242, BLUE).bud, a.bud, 'o broto muda entre chamadas');
    }
    assert.equal(vermelho, 0);
    const fracao = azul / AMOSTRAS.length;
    assert.ok(Math.abs(fracao - GLOW_MUSHROOM_BUD_CHANCE) < 0.03, `fração de brotos ${fracao.toFixed(3)} longe de ${GLOW_MUSHROOM_BUD_CHANCE}`);
});

test('pegada: depois de deslocar, girar e escalar, o cogumelo continua (quase) dentro da célula', () => {
    for (const [variant, bud] of [[RED, false], [BLUE, false], [BLUE, true]]) {
        const caixas = glowMushroomBoxes(variant, { bud });
        let pior = 0;
        for (const [x, y, z] of AMOSTRAS) {
            const p = glowMushroomPlacement(x, y, z, 99, variant);
            const c = Math.cos(p.rotation), s = Math.sin(p.rotation);
            for (const box of caixas) for (const X of [box.min[0], box.max[0]]) for (const Z of [box.min[2], box.max[2]]) {
                const lx = (X - 0.5) * p.scale, lz = (Z - 0.5) * p.scale;
                pior = Math.max(pior, Math.abs(lx * c + lz * s + p.dx), Math.abs(-lx * s + lz * c + p.dz));
            }
        }
        // 0,5 é a borda da célula; os 0,05 a mais são a ponta da aba do pior sorteio
        // (giro de 45°, escala máxima, deslocamento máximo), que só raspa o vizinho.
        assert.ok(pior <= 0.55, `${NOMES[variant]}${bud ? ' + broto' : ''}: a pegada chega a ${pior.toFixed(3)} do centro`);
    }
});

// ---------------------------------------------------------------------------
// 3. Geometria: projeção planar, faces embutidas, custo
// ---------------------------------------------------------------------------

function quadrados(geometry) {
    const p = geometry.attributes.position.array, n = geometry.attributes.normal.array, uv = geometry.attributes.uv.array;
    const own = geometry.attributes.caveOwnLight.array, idx = geometry.index.array;
    const faces = [];
    for (let i = 0; i < idx.length; i += 6) {
        const verts = [idx[i], idx[i + 1], idx[i + 2], idx[i + 5]];
        const pts = verts.map(v => ({ x: p[v * 3], y: p[v * 3 + 1], z: p[v * 3 + 2], u: uv[v * 2], v: uv[v * 2 + 1], own: own[v] }));
        faces.push({ normal: [n[verts[0] * 3], n[verts[0] * 3 + 1], n[verts[0] * 3 + 2]], pts });
    }
    return faces;
}

test('geometria: leve, sem faces coplanares sobrepostas e sem faces dentro de outra caixa', () => {
    const limite = { '0': 130, '1': 140, '1+': 220 };
    for (const [variant, bud, chave] of [[RED, false, '0'], [BLUE, false, '1'], [BLUE, true, '1+']]) {
        const geometry = createGlowMushroomGeometry(THREE, variant, { bud });
        const faces = quadrados(geometry);
        assert.ok(geometry.index.count / 3 <= limite[chave], `${NOMES[variant]}${bud ? '+broto' : ''}: ${geometry.index.count / 3} triângulos`);
        assert.ok(geometry.index.count / 3 >= 60, 'geometria pobre demais para ser um cogumelo');
        // Duas faces no mesmo plano, no mesmo sentido, sobrepostas em área, brigam pelo pixel (z-fighting).
        for (let a = 0; a < faces.length; a++) for (let b = a + 1; b < faces.length; b++) {
            const A = faces[a], B = faces[b];
            if (A.normal.some((v, i) => v !== B.normal[i])) continue;
            const eixo = A.normal[0] !== 0 ? 0 : A.normal[1] !== 0 ? 1 : 2;
            const coord = f => [f.pts[0].x, f.pts[0].y, f.pts[0].z][eixo];
            if (Math.abs(coord(A) - coord(B)) > 1e-6) continue;
            const outros = [0, 1, 2].filter(i => i !== eixo);
            const caixa = f => outros.map(i => {
                const valores = f.pts.map(pt => [pt.x, pt.y, pt.z][i]);
                return [Math.min(...valores), Math.max(...valores)];
            });
            const ca = caixa(A), cb = caixa(B);
            const sobra = ca.every(([lo, hi], i) => Math.min(hi, cb[i][1]) - Math.max(lo, cb[i][0]) > 1e-6);
            assert.ok(!sobra, `${NOMES[variant]}: duas faces coplanares sobrepostas (eixo ${eixo}, plano ${coord(A).toFixed(4)})`);
        }
    }
});

test('construtor: descarta a face que cabe inteira dentro de outra caixa e guarda a que aparece', () => {
    const tiles = Object.freeze({ top: TILE.STONE, side: TILE.STONE, bottom: TILE.STONE });
    const caixa = (min, max) => ({ min, max, tiles });
    const faces = boxes => buildCaveBoxesGeometry(THREE, boxes).index.count / 6;
    const grande = caixa([0.2, 0.2, 0.2], [0.8, 0.8, 0.8]);
    assert.equal(faces([grande]), 6, 'uma caixa solta mostra as seis faces');
    // Uma caixa inteira dentro da outra não mostra face nenhuma.
    assert.equal(faces([grande, caixa([0.4, 0.4, 0.4], [0.6, 0.6, 0.6])]), 6);
    // Duas caixas coladas: as duas faces do encontro somem (5 + 5).
    assert.equal(faces([caixa([0.2, 0.2, 0.2], [0.5, 0.8, 0.8]), caixa([0.5, 0.2, 0.2], [0.8, 0.8, 0.8])]), 10);
    // Colada, mas maior que a vizinha: a face da maior que sobra para fora continua
    // (só a da menor, que cabe inteira na outra, é descartada) — 5 + 6.
    assert.equal(faces([caixa([0.2, 0.3, 0.3], [0.5, 0.7, 0.7]), caixa([0.5, 0.2, 0.2], [0.8, 0.8, 0.8])]), 11);
    // Faces só encostadas num ponto ou nada embutidas ficam todas.
    assert.equal(faces([caixa([0.1, 0.2, 0.2], [0.3, 0.4, 0.4]), caixa([0.6, 0.5, 0.5], [0.9, 0.9, 0.9])]), 12);
    // Cruz de duas caixas que se atravessam (a camada do chapéu): nada some por engano.
    const cruz = [caixa([0.1, 0.3, 0.35], [0.9, 0.5, 0.65]), caixa([0.35, 0.3, 0.1], [0.65, 0.5, 0.9])];
    assert.equal(faces(cruz), 12, 'as faces que se atravessam, mas aparecem, não podem ser descartadas');
});

test('projeção planar: os níveis do chapéu compartilham uma UV contínua (uma cúpula, não bolos)', () => {
    for (const variant of [RED, BLUE]) {
        const geometry = createGlowMushroomGeometry(THREE, variant);
        const { cap: lado, capTop: cima } = GLOW_MUSHROOM_VARIANTS[variant];
        const cell = tile => { const c = TILE_RECTS(tile); return c; };
        const topo = quadrados(geometry).filter(f => f.normal[1] === 1 && f.pts.every(pt => inTile(pt, cell(cima))));
        assert.ok(topo.length >= 3, `${NOMES[variant]}: faltam faces de topo do chapéu`);
        // As faces de topo de todos os níveis seguem **uma** mesma função afim de (x, z).
        const pts = topo.flatMap(f => f.pts);
        const [p0] = pts;
        const p1 = pts.find(pt => Math.abs(pt.x - p0.x) > 1e-3);
        const p2 = pts.find(pt => Math.abs((pt.x - p0.x) * (p1.z - p0.z) - (pt.z - p0.z) * (p1.x - p0.x)) > 1e-6);
        const det = (p1.x - p0.x) * (p2.z - p0.z) - (p2.x - p0.x) * (p1.z - p0.z);
        const resolve = (campo) => {
            const du1 = p1[campo] - p0[campo], du2 = p2[campo] - p0[campo];
            const a = (du1 * (p2.z - p0.z) - du2 * (p1.z - p0.z)) / det;
            const b = (du2 * (p1.x - p0.x) - du1 * (p2.x - p0.x)) / det;
            return { a, b, c: p0[campo] - a * p0.x - b * p0.z };
        };
        for (const campo of ['u', 'v']) {
            const { a, b, c } = resolve(campo);
            for (const pt of pts) {
                assert.ok(Math.abs(a * pt.x + b * pt.z + c - pt[campo]) < 1e-6, `${NOMES[variant]}: a UV de topo não é planar (${campo})`);
            }
        }
        // A coroa fica no meio da planta: sua UV cai no centro do tile do chapéu visto de cima.
        const coroa = quadrados(geometry).filter(f => f.normal[1] === 1 && f.pts.every(pt => inTile(pt, cell(cima))))
            .sort((a, b) => b.pts[0].y - a.pts[0].y)[0];
        const rect = TILE_RECTS(cima);
        const cx = coroa.pts.reduce((s, pt) => s + pt.u, 0) / 4, cy = coroa.pts.reduce((s, pt) => s + pt.v, 0) / 4;
        assert.ok(Math.abs(cx - (rect.u0 + rect.uWidth / 2)) < rect.uWidth * 0.06, `${NOMES[variant]}: coroa fora do centro do tile (u)`);
        assert.ok(Math.abs(cy - (rect.v0 + rect.vHeight / 2)) < rect.vHeight * 0.06, `${NOMES[variant]}: coroa fora do centro do tile (v)`);
        // Os lados leem a elevação: quanto mais alto, mais alto no tile (v cresce com y).
        const lados = quadrados(geometry).filter(f => f.normal[1] === 0 && f.pts.every(pt => inTile(pt, TILE_RECTS(lado))));
        assert.ok(lados.length >= 6);
        for (const f of lados) {
            const [a, b] = [f.pts[0], f.pts[2]].sort((m, n) => m.y - n.y);
            if (Math.abs(a.y - b.y) > 1e-6) assert.ok(b.v > a.v, `${NOMES[variant]}: a elevação do chapéu está de cabeça para baixo`);
        }
    }
});

function TILE_RECTS(tile) {
    const col = tile % ATLAS_COLUMNS, row = Math.floor(tile / ATLAS_COLUMNS);
    const pad = 0.5;
    const width = ATLAS_COLUMNS * TILE_PX, height = ATLAS_ROWS * TILE_PX;
    return {
        u0: (col * TILE_PX + pad) / width, uWidth: (TILE_PX - 2 * pad) / width,
        v0: ((ATLAS_ROWS - 1 - row) * TILE_PX + pad) / height, vHeight: (TILE_PX - 2 * pad) / height,
    };
}
const inTile = (pt, r) => pt.u >= r.u0 - 1e-6 && pt.u <= r.u0 + r.uWidth + 1e-6 && pt.v >= r.v0 - 1e-6 && pt.v <= r.v0 + r.vHeight + 1e-6;

test('marca de fonte por peça: chapéu 1, lamelas atenuadas, haste 0 — o contrato do shader', () => {
    for (const [variant, bud] of [[RED, false], [BLUE, false], [BLUE, true]]) {
        const geometry = createGlowMushroomGeometry(THREE, variant, { bud });
        const valores = new Map();
        for (const f of quadrados(geometry)) for (const pt of f.pts) valores.set(pt.own, (valores.get(pt.own) ?? 0) + 1);
        const chaves = [...valores.keys()].sort((a, b) => a - b);
        assert.equal(chaves.length, 3, `${NOMES[variant]}: três famílias de brilho (haste, lamelas, chapéu)`);
        assert.equal(chaves[0], 0);
        assert.ok(chaves[1] > 0 && chaves[1] < 1, 'as lamelas brilham menos que o chapéu');
        assert.equal(chaves[2], 1);
    }
});

// ---------------------------------------------------------------------------
// 4. Texturas procedurais
// ---------------------------------------------------------------------------

const pixel = createTilePixelSource();
const NOMES_TILES = {
    [TILE.GLOW_MUSHROOM_CAP_RED]: 'chapéu vermelho (lado)', [TILE.GLOW_MUSHROOM_CAP_RED_TOP]: 'chapéu vermelho (cima)',
    [TILE.GLOW_MUSHROOM_CAP_BLUE]: 'chapéu azul (lado)', [TILE.GLOW_MUSHROOM_CAP_BLUE_TOP]: 'chapéu azul (cima)',
    [TILE.GLOW_MUSHROOM_GILLS]: 'lamelas (baixo)', [TILE.GLOW_MUSHROOM_GILLS_SIDE]: 'lamelas (perfil)',
    [TILE.GLOW_MUSHROOM_STEM]: 'haste',
};
const todos = tile => Array.from({ length: TILE_PX * TILE_PX }, (_, i) => pixel(tile, i % TILE_PX, Math.floor(i / TILE_PX)));
const luz = c => (c[0] + c[1] + c[2]) / 3;
const sat = c => { const m = Math.max(...c); return m ? (m - Math.min(...c)) / m : 0; };

test('tiles: ids novos contíguos depois do 49, dentro do atlas, e os antigos não se moveram', () => {
    assert.equal(TILE.GLOW_MUSHROOM_CAP_RED, 47);
    assert.equal(TILE.GLOW_MUSHROOM_CAP_BLUE, 48);
    assert.equal(TILE.GLOW_MUSHROOM_STEM, 49);
    const novos = [TILE.GLOW_MUSHROOM_CAP_RED_TOP, TILE.GLOW_MUSHROOM_CAP_BLUE_TOP, TILE.GLOW_MUSHROOM_GILLS, TILE.GLOW_MUSHROOM_GILLS_SIDE];
    assert.deepEqual(novos, [50, 51, 52, 53]);
    for (const tile of novos) assert.ok(tile < ATLAS_COLUMNS * ATLAS_ROWS, `tile ${tile} fora do atlas`);
    // O bloco continua apontando para os tiles de sempre (o catálogo não mudou).
    assert.equal(BLOCKS[ID.RED_GLOW_MUSHROOM].tiles.side, TILE.GLOW_MUSHROOM_CAP_RED);
    assert.equal(BLOCKS[ID.BLUE_GLOW_MUSHROOM].tiles.side, TILE.GLOW_MUSHROOM_CAP_BLUE);
});

test('texturas: determinísticas, sem Math.random, sem cor estourada nem tile preto', () => {
    const fonte = readFileSync(new URL('../src/textures/mushroom-textures.js', import.meta.url), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    assert.ok(!/Math\.random/.test(fonte), 'Math.random numa textura procedural (GUIA §13.1)');
    assert.ok(/hash2/.test(fonte), 'a textura não usa o PRNG determinístico do projeto');

    const segundo = createTilePixelSource();
    for (const [tile, nome] of Object.entries(NOMES_TILES)) {
        const a = todos(Number(tile)), tons = new Set();
        for (let i = 0; i < a.length; i++) {
            const c = a[i];
            assert.deepEqual(c, segundo(Number(tile), i % TILE_PX, Math.floor(i / TILE_PX)), `${nome}: não é determinístico`);
            assert.equal(c.length, 3);
            for (const canal of c) assert.ok(Number.isInteger(canal) && canal >= 0 && canal <= 255, `${nome}: canal ${canal}`);
            // Nada de branco/primária estourada (§13.2): nenhum canal chega perto de 255.
            assert.ok(Math.max(...c) <= 245, `${nome}: canal estourado ${c}`);
            assert.ok(sat(c) < 0.9, `${nome}: saturação ${sat(c).toFixed(2)} de primária`);
            assert.ok(!(c[0] > 240 && c[1] < 20 && c[2] > 240), `${nome}: magenta de fallback`);
            tons.add(c.join());
        }
        const media = a.reduce((s, c) => s + luz(c), 0) / a.length;
        assert.ok(media > 60 && media < 235, `${nome}: brilho médio ${media.toFixed(0)}`);
        assert.ok(Math.min(...a.map(luz)) >= 40, `${nome}: tem pixel quase preto`);
        assert.ok(tons.size >= 100, `${nome}: só ${tons.size} tons (banding)`);
    }
});

test('paleta: creme-marfim na haste e nas lamelas, carmesim e terracota no vermelho, cobalto e gelo no azul', () => {
    const hex = c => '#' + c.map(v => v.toString(16).padStart(2, '0')).join('');
    assert.deepEqual(MUSHROOM_STEM_PALETTE.map(hex), ['#b09f82', '#cfc0a5', '#e4dac6']);
    assert.ok(MUSHROOM_CAP_PALETTES[RED].map(hex).includes('#b82822'), 'o carmesim #b82822 sumiu da paleta do vermelho');
    // A matiz de cada pixel do chapéu é a da cor: vermelho domina o R, azul domina o B.
    for (const tile of [TILE.GLOW_MUSHROOM_CAP_RED, TILE.GLOW_MUSHROOM_CAP_RED_TOP]) {
        const pixels = todos(tile);
        assert.ok(pixels.filter(c => c[0] > c[1] && c[0] > c[2]).length / pixels.length > 0.9, 'chapéu vermelho sem vermelho');
    }
    for (const tile of [TILE.GLOW_MUSHROOM_CAP_BLUE, TILE.GLOW_MUSHROOM_CAP_BLUE_TOP]) {
        const pixels = todos(tile);
        assert.ok(pixels.filter(c => c[2] > c[0] && c[2] > c[1]).length / pixels.length > 0.9, 'chapéu azul sem azul');
    }
    // Haste e lamelas: creme (o R acima do B, pouco saturado), nunca cinza nem colorido.
    for (const tile of [TILE.GLOW_MUSHROOM_STEM, TILE.GLOW_MUSHROOM_GILLS, TILE.GLOW_MUSHROOM_GILLS_SIDE]) {
        for (const c of todos(tile)) assert.ok(c[0] >= c[2] && sat(c) < 0.32, `${NOMES_TILES[tile]}: não é creme (${c})`);
    }
    // A haste é a mais clara das peças (lê como mineral contra o chapéu colorido).
    const media = tile => todos(tile).reduce((s, c) => s + luz(c), 0) / (TILE_PX * TILE_PX);
    for (const tile of [TILE.GLOW_MUSHROOM_CAP_RED, TILE.GLOW_MUSHROOM_CAP_RED_TOP, TILE.GLOW_MUSHROOM_CAP_BLUE, TILE.GLOW_MUSHROOM_CAP_BLUE_TOP]) {
        assert.ok(media(TILE.GLOW_MUSHROOM_STEM) > media(tile), `a haste tem de ser mais clara que ${NOMES_TILES[tile]}`);
    }
});

test('haste: fibras longitudinais (variam mais na horizontal que ao longo do caule) e escura nas pontas', () => {
    const delta = (dx, dy) => {
        let soma = 0, n = 0;
        for (let y = 0; y < TILE_PX - dy; y++) for (let x = 0; x < TILE_PX - dx; x++) {
            soma += Math.abs(pixel(TILE.GLOW_MUSHROOM_STEM, x, y)[0] - pixel(TILE.GLOW_MUSHROOM_STEM, x + dx, y + dy)[0]); n++;
        }
        return soma / n;
    };
    assert.ok(delta(0, 1) < delta(1, 0) * 0.6, `as fibras não são longitudinais (${delta(0, 1).toFixed(2)} contra ${delta(1, 0).toFixed(2)})`);
    // Escurecimento sob o chapéu (alto do tile) e na raiz (embaixo), contra o miolo.
    const faixa = (y0, y1) => {
        let s = 0, n = 0;
        for (let y = y0; y < y1; y++) for (let x = 0; x < TILE_PX; x++) { s += luz(pixel(TILE.GLOW_MUSHROOM_STEM, x, y)); n++; }
        return s / n;
    };
    const meio = faixa(12, 20);
    assert.ok(faixa(0, 3) < meio - 8, 'a junção sob o chapéu não escurece');
    assert.ok(faixa(29, 32) < meio - 8, 'a raiz não escurece');
});

test('lamelas: estrias radiais a partir do centro, que escurece junto da haste', () => {
    const amostra = (r, theta) => pixel(TILE.GLOW_MUSHROOM_GILLS, Math.round(15.5 + r * Math.cos(theta)), Math.round(15.5 + r * Math.sin(theta)))[0];
    let tangencial = 0, radial = 0, n = 0;
    for (let a = 0; a < 360; a += 3) for (let r = 8; r < 14; r++) {
        const theta = a * Math.PI / 180;
        tangencial += Math.abs(amostra(r, theta) - amostra(r, theta + 0.12));
        radial += Math.abs(amostra(r, theta) - amostra(r + 1, theta));
        n++;
    }
    assert.ok(tangencial / n > radial / n * 1.2, `sem estrias radiais (tangencial ${(tangencial / n).toFixed(2)}, radial ${(radial / n).toFixed(2)})`);
    const anel = (r0, r1) => {
        let s = 0, k = 0;
        for (let a = 0; a < 360; a += 5) for (let r = r0; r < r1; r++) { s += amostra(r, a * Math.PI / 180); k++; }
        return s / k;
    };
    assert.ok(anel(0, 3) < anel(7, 11) - 8, 'o centro das lamelas (junto da haste) não escurece');
    // O perfil das lamelas é feito de riscos verticais: varia mais em x que em y.
    const perfil = (dx, dy) => {
        let s = 0, k = 0;
        for (let y = 0; y < TILE_PX - dy; y++) for (let x = 0; x < TILE_PX - dx; x++) {
            s += Math.abs(pixel(TILE.GLOW_MUSHROOM_GILLS_SIDE, x, y)[0] - pixel(TILE.GLOW_MUSHROOM_GILLS_SIDE, x + dx, y + dy)[0]); k++;
        }
        return s / k;
    };
    assert.ok(perfil(0, 1) < perfil(1, 0), 'o perfil das lamelas não é vertical');
});

test('chapéu: o vermelho leva verrugas claras e o azul, poros — nunca brancos', () => {
    const marcas = tile => todos(tile).filter((c, i) => {
        const x = i % TILE_PX, y = Math.floor(i / TILE_PX);
        return Math.hypot(x - 15.5, y - 15.5) < 14 && Math.max(...c) > 180 && sat(c) < 0.42;
    }).length;
    assert.ok(marcas(TILE.GLOW_MUSHROOM_CAP_RED_TOP) >= 20, 'o vermelho não tem verrugas');
    assert.ok(marcas(TILE.GLOW_MUSHROOM_CAP_BLUE_TOP) >= 8, 'o azul não tem poros');
    assert.ok(marcas(TILE.GLOW_MUSHROOM_CAP_RED_TOP) > marcas(TILE.GLOW_MUSHROOM_CAP_BLUE_TOP), 'as Amanitas são mais pintadas que o azul');
    // Cúpula: o miolo é mais claro que a beirada (a luz bate no alto).
    for (const tile of [TILE.GLOW_MUSHROOM_CAP_RED_TOP, TILE.GLOW_MUSHROOM_CAP_BLUE_TOP]) {
        const anel = (r0, r1) => {
            let s = 0, k = 0;
            for (let i = 0; i < TILE_PX * TILE_PX; i++) {
                const x = i % TILE_PX, y = Math.floor(i / TILE_PX), r = Math.hypot(x - 15.5, y - 15.5);
                if (r >= r0 && r < r1) { s += luz(pixel(tile, x, y)); k++; }
            }
            return s / k;
        };
        assert.ok(anel(0, 6) > anel(11, 14) + 15, `${NOMES_TILES[tile]}: sem cúpula (miolo ${anel(0, 6).toFixed(0)}, beira ${anel(11, 14).toFixed(0)})`);
    }
    // Aba escura embaixo, coroa clara em cima, na vista de lado.
    for (const tile of [TILE.GLOW_MUSHROOM_CAP_RED, TILE.GLOW_MUSHROOM_CAP_BLUE]) {
        const faixa = (y0, y1) => {
            let s = 0, k = 0;
            for (let y = y0; y < y1; y++) for (let x = 0; x < TILE_PX; x++) { s += luz(pixel(tile, x, y)); k++; }
            return s / k;
        };
        assert.ok(faixa(28, 32) < faixa(0, 4) - 20, `${NOMES_TILES[tile]}: a aba não é mais escura que a coroa`);
    }
});

// ---------------------------------------------------------------------------
// 5. A luz colorida continua calibrada com a paleta nova (o contrato não mudou)
// ---------------------------------------------------------------------------

const paraLinear = c => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const luminanciaLinear = rgb => 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];

/** O brilho próprio do chapéu num pixel de tile: albedo × matiz × glow × ganho. */
function emissivo(variant, rgb) {
    const espectro = LIGHT_SPECTRA[variant === RED ? 'red' : 'blue'];
    const pico = Math.max(...espectro);
    const ganho = mushroomGlowGain(espectro, GLOW_MUSHROOM_CAP_TOP[variant === RED ? 'red' : 'blue']);
    return rgb.map((c, i) => paraLinear(c / 255) * (espectro[i] / pico) * (CAVE_MUSHROOM_LIGHT / 15) * ganho);
}

test('brilho próprio: o tom mais claro do chapéu continua sendo a referência e nada estoura nem some', () => {
    assert.deepEqual(MUSHROOM_CAP_TOPS[RED], MUSHROOM_CAP_PALETTES[RED].at(-1));
    assert.deepEqual([...GLOW_MUSHROOM_CAP_TOP.red], MUSHROOM_CAP_TOPS[RED].map(c => c / 255));
    assert.deepEqual([...GLOW_MUSHROOM_CAP_TOP.blue], MUSHROOM_CAP_TOPS[BLUE].map(c => c / 255));
    // As duas cores entregam a mesma luminância no tom de referência (calibração do ganho).
    const ref = [RED, BLUE].map(v => luminanciaLinear(emissivo(v, MUSHROOM_CAP_TOPS[v])));
    assert.ok(Math.abs(ref[0] - ref[1]) / ref[0] < 0.01, `luminâncias diferentes: ${ref}`);
    // Em nenhum pixel dos tiles do chapéu (nem na verruga mais clara) o emissivo passa de
    // 0,6 antes da saída — a margem do clamp do shader — nem o chapéu vira um buraco preto.
    for (const [variant, tiles] of [[RED, [TILE.GLOW_MUSHROOM_CAP_RED, TILE.GLOW_MUSHROOM_CAP_RED_TOP]], [BLUE, [TILE.GLOW_MUSHROOM_CAP_BLUE, TILE.GLOW_MUSHROOM_CAP_BLUE_TOP]]]) {
        for (const tile of tiles) {
            const luminancias = todos(tile).map(c => emissivo(variant, c)).map(e => { assert.ok(Math.max(...e) < 0.6, `${NOMES_TILES[tile]}: emissivo ${e}`); return luminanciaLinear(e); });
            const media = luminancias.reduce((s, v) => s + v, 0) / luminancias.length;
            assert.ok(media > 0.01 && media < 0.25, `${NOMES_TILES[tile]}: emissivo médio ${media.toFixed(3)}`);
        }
    }
});

// ---------------------------------------------------------------------------
// 6. Ícone e partículas leem o mesmo modelo
// ---------------------------------------------------------------------------

async function comCanvasFalso(fn) {
    const anterior = globalThis.document;
    globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ({ fillRect() {}, drawImage() {}, getImageData: () => ({ data: new Uint8ClampedArray(4) }) }) }) };
    try { return await fn(); } finally { if (anterior === undefined) delete globalThis.document; else globalThis.document = anterior; }
}

test('ícone: o modelo novo, com a silhueta e a cor de cada cogumelo, dentro da célula', async () => {
    await comCanvasFalso(() => {
        const stub = { CanvasTexture: class {}, NearestFilter: 1006, ClampToEdgeWrapping: 1001, SRGBColorSpace: 'srgb' };
        const ferramentas = createTextureTools(stub);
        const icones = ['red', 'blue'].map(cor => ferramentas.spritePixels('cave-mushroom', cor));
        icones.forEach((sprite, i) => {
            let cheios = 0, soma = [0, 0, 0], xs = [], ys = [];
            sprite.forEach((linha, y) => linha.forEach((c, x) => { if (!c) return; cheios++; xs.push(x); ys.push(y); soma = soma.map((v, k) => v + c[k]); }));
            assert.equal(sprite.length, TILE_PX);
            assert.ok(cheios > 130 && cheios < TILE_PX * TILE_PX * 0.6, `ícone ${NOMES[i]} com ${cheios} pixels`);
            assert.ok(Math.min(...xs) >= 1 && Math.max(...xs) <= TILE_PX - 2 && Math.min(...ys) >= 1 && Math.max(...ys) <= TILE_PX - 2, `ícone ${NOMES[i]} encosta na borda`);
            const [r, g, b] = soma.map(v => v / cheios);
            if (i === RED) assert.ok(r > g * 1.35 && r > b * 1.35, `o ícone vermelho não lê vermelho (${[r, g, b].map(Math.round)})`);
            else assert.ok(b > r * 1.2 && b > g * 1.05, `o ícone azul não lê azul (${[r, g, b].map(Math.round)})`);
            // O ícone tem a haste clara (creme) além do chapéu: pixels pouco saturados e claros.
            assert.ok(sprite.flat().filter(c => c && sat(c) < 0.3 && luz(c) > 130).length > 12, `ícone ${NOMES[i]} sem haste clara`);
        });
        const forma = s => s.map(l => l.map(c => (c ? 1 : 0)).join('')).join('');
        assert.notEqual(forma(icones[0]), forma(icones[1]), 'os dois ícones têm a mesma silhueta');
    });
});

test('partículas de quebra: a paleta de cada cogumelo é a da própria cor', () => {
    for (const [id, variant] of [[ID.RED_GLOW_MUSHROOM, RED], [ID.BLUE_GLOW_MUSHROOM, BLUE]]) {
        for (const face of ['side', 'top']) {
            const paleta = chipPaletteFor(id, face);
            assert.ok(paleta.length >= 1);
            for (const [r, g, b] of paleta) {
                if (variant === RED) assert.ok(r > g && r > b, `lasca vermelha com a cor errada (${[r, g, b]}) na face ${face}`);
                else assert.ok(b > r && b > g, `lasca azul com a cor errada (${[r, g, b]}) na face ${face}`);
            }
        }
    }
    // O item (e, portanto, a cor média que a quebra usa) continua o mesmo.
    assert.equal(ITEMS[ID.RED_GLOW_MUSHROOM].block, ID.RED_GLOW_MUSHROOM);
    assert.equal(ITEMS[ID.BLUE_GLOW_MUSHROOM].block, ID.BLUE_GLOW_MUSHROOM);
});

// ---------------------------------------------------------------------------
// 7. No mundo: lotes instanciados, luz por célula e o broto no lote próprio
// ---------------------------------------------------------------------------

async function mundoComCogumelos() {
    const atlas = new THREE.Texture();
    const assets = await withStubCanvas(() => createCaveFeatureAssets(THREE, atlas, { mushroomLight: CAVE_MUSHROOM_LIGHT }));
    const scene = { children: [], add(m) { this.children.push(m); }, remove(m) { const i = this.children.indexOf(m); if (i >= 0) this.children.splice(i, 1); } };
    const world = worldFixture({
        BLOCKS, ID, hash2, isBedBlock: () => false, online: null, onlineGuest: false,
        rebuildSkyLightColumn, WaterSystem: { isBlock: () => false, waterIds: null },
        isHorizontalFacing: () => false, isGravityBlock: () => false, chests: new Map(), furnaces: new Map(),
    });
    world.caveSeed = 31337; world.seed = 31337;
    world.caveFeatureAssets = assets;
    world.decorations = new InstancedBlockManager(THREE, scene, { maxCapacity: 4000 });
    world.setBlock = () => {};
    const chunk = {
        cx: 0, cz: 0, maxY: 12, tallGrassCount: 0, caveFeatureCount: 0,
        data: new Uint8Array(PLANE * WORLD_HEIGHT), skyLight: new Uint8Array(PLANE * WORLD_HEIGHT),
        blockLight: new Uint8Array(PLANE * WORLD_HEIGHT), blockLightColor: new Uint8Array(PLANE * WORLD_HEIGHT * 3),
    };
    for (let lz = 0; lz < CHUNK_SIZE; lz++) for (let lx = 0; lx < CHUNK_SIZE; lx++) chunk.data[at(lx, 10, lz)] = ID.STONE;
    // Azul nas linhas pares de z, vermelho nas ímpares: 128 de cada.
    for (let lz = 0; lz < CHUNK_SIZE; lz++) for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        chunk.data[at(lx, 11, lz)] = lz % 2 === 0 ? ID.BLUE_GLOW_MUSHROOM : ID.RED_GLOW_MUSHROOM;
        chunk.blockLight[at(lx, 11, lz)] = CAVE_MUSHROOM_LIGHT;
        chunk.caveFeatureCount++;
    }
    world.chunks.set(chunkKey(0, 0), chunk);
    world.getChunk = (cx, cz) => (cx === 0 && cz === 0 ? chunk : null);
    return { world, chunk, assets, manager: world.decorations };
}

test('no mundo: cada cogumelo vira uma instância deslocada/girada/escalada, o broto num lote próprio', async () => {
    const { world, chunk, manager } = await mundoComCogumelos();
    world.refreshChunkDecorations(chunk);
    const entries = world.decorationsByChunk.get(chunkKey(0, 0));
    assert.equal(entries.length, 256, 'um cogumelo, uma instância');
    const tipos = new Map();
    for (const e of entries) tipos.set(e.type, (tipos.get(e.type) ?? 0) + 1);
    assert.deepEqual([...tipos.keys()].sort(), ['cave-mushroom-0@0,0', 'cave-mushroom-1@0,0', 'cave-mushroom-1b@0,0'], 'lotes: vermelho, azul e azul com broto (nada de broto vermelho)');
    assert.equal(tipos.get('cave-mushroom-0@0,0'), 128);
    assert.equal(tipos.get('cave-mushroom-1@0,0') + tipos.get('cave-mushroom-1b@0,0'), 128);
    const fracao = tipos.get('cave-mushroom-1b@0,0') / 128;
    assert.ok(fracao > 0.25 && fracao < 0.6, `fração de brotos ${fracao.toFixed(2)}`);
    // Nenhuma malha por bloco: um objeto de cena por lote.
    assert.equal(manager.scene.children.length, 3);

    // Cada instância está onde `glowMushroomPlacement` manda: posição, escala e giro.
    const m = new THREE.Matrix4(), pos = new THREE.Vector3(), quat = new THREE.Quaternion(), esc = new THREE.Vector3();
    let conferidas = 0;
    for (const [tipo, variant] of [['cave-mushroom-0@0,0', RED], ['cave-mushroom-1@0,0', BLUE], ['cave-mushroom-1b@0,0', BLUE]]) {
        const mesh = manager.getMesh(tipo);
        for (let i = 0; i < manager.getCount(tipo); i++) {
            mesh.getMatrixAt(i, m); m.decompose(pos, quat, esc);
            const wx = Math.floor(pos.x), wz = Math.floor(pos.z), y = Math.round(pos.y);
            const look = glowMushroomPlacement(wx, y, wz, 31337, variant);
            assert.equal(look.bud, tipo.endsWith('b@0,0'), `(${wx},${y},${wz}) no lote errado`);
            assert.ok(Math.abs(pos.x - (wx + 0.5 + look.dx)) < 1e-5 && Math.abs(pos.z - (wz + 0.5 + look.dz)) < 1e-5, 'posição fora do sorteio');
            assert.ok(Math.abs(pos.y - y) < 1e-6, 'a base do cogumelo tem de ficar no piso da célula');
            assert.ok(Math.abs(esc.x - look.scale) < 1e-5 && Math.abs(esc.y - look.scale) < 1e-5);
            const alvo = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), look.rotation);
            assert.ok(Math.abs(quat.dot(alvo)) > 1 - 1e-6, 'giro fora do sorteio');
            conferidas++;
        }
    }
    assert.equal(conferidas, 256);
});

test('no mundo: a luz por célula continua igual — também no lote do broto — e acompanha a tocha', async () => {
    const { world, chunk, manager } = await mundoComCogumelos();
    world.refreshChunkDecorations(chunk);
    const entries = world.decorationsByChunk.get(chunkKey(0, 0));
    const cor = (tipo, id) => {
        // O slot de uma instância é achado pela cor que ela carrega: aqui todas iniciam iguais.
        const mesh = manager.getMesh(tipo);
        const dump = [];
        for (let i = 0; i < manager.getCount(tipo); i++) dump.push([mesh.instanceColor.getX(i), mesh.instanceColor.getY(i), mesh.instanceColor.getZ(i)]);
        return dump;
    };
    // Cada cogumelo carrega a luz da própria célula (céu 0, bloco 6/15), em todos os lotes.
    for (const tipo of ['cave-mushroom-0@0,0', 'cave-mushroom-1@0,0', 'cave-mushroom-1b@0,0']) {
        for (const [r, g] of cor(tipo)) {
            assert.ok(Math.abs(r - 0) < 1e-6 && Math.abs(g - CAVE_MUSHROOM_LIGHT / 15) < 1e-6, `${tipo}: luz da instância ${[r, g]}`);
        }
    }
    // Uma tocha acende o vizinho: a luz de bloco sobe e `refreshDecorationLight` a leva a todos os lotes.
    for (let lz = 0; lz < CHUNK_SIZE; lz++) for (let lx = 0; lx < CHUNK_SIZE; lx++) chunk.blockLight[at(lx, 11, lz)] = 14;
    const atualizadas = world.refreshDecorationLight(chunk);
    assert.equal(atualizadas, entries.length, 'nem toda instância foi reiluminada');
    for (const tipo of ['cave-mushroom-0@0,0', 'cave-mushroom-1@0,0', 'cave-mushroom-1b@0,0']) {
        for (const [, g] of cor(tipo)) assert.ok(Math.abs(g - 14 / 15) < 1e-6, `${tipo}: a tocha não chegou (${g})`);
    }
    // E o cogumelo cuja luz foi apagada (quebrar a tocha) volta ao nível próprio.
    for (let lz = 0; lz < CHUNK_SIZE; lz++) for (let lx = 0; lx < CHUNK_SIZE; lx++) chunk.blockLight[at(lx, 11, lz)] = CAVE_MUSHROOM_LIGHT;
    world.refreshDecorationLight(chunk);
    for (const tipo of ['cave-mushroom-1b@0,0']) for (const [, g] of cor(tipo)) assert.ok(Math.abs(g - CAVE_MUSHROOM_LIGHT / 15) < 1e-6);
});

test('quebrar um cogumelo remove só a instância dele, no lote certo', async () => {
    const { world, chunk, manager } = await mundoComCogumelos();
    world.refreshChunkDecorations(chunk);
    const antes = Object.fromEntries(['cave-mushroom-0@0,0', 'cave-mushroom-1@0,0', 'cave-mushroom-1b@0,0'].map(t => [t, manager.getCount(t)]));
    // Quebra um azul COM broto: acha uma coordenada sorteada com broto.
    let alvo = null;
    for (let lx = 0; lx < CHUNK_SIZE && !alvo; lx++) if (glowMushroomPlacement(lx, 11, 0, 31337, BLUE).bud) alvo = lx;
    assert.notEqual(alvo, null, 'nenhum azul com broto na linha');
    chunk.data[at(alvo, 11, 0)] = 0; chunk.caveFeatureCount--;
    world.refreshChunkDecorations(chunk);
    assert.equal(manager.getCount('cave-mushroom-1b@0,0'), antes['cave-mushroom-1b@0,0'] - 1);
    assert.equal(manager.getCount('cave-mushroom-1@0,0'), antes['cave-mushroom-1@0,0']);
    assert.equal(manager.getCount('cave-mushroom-0@0,0'), antes['cave-mushroom-0@0,0']);
});
