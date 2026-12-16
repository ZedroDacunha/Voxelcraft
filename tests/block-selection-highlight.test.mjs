import test from 'node:test';
import assert from 'node:assert/strict';

import * as THREE from '../vendor/three/three.module.js';
import { configureTorchFlicker } from '../world-lighting-effects.js';
import { createBlockCrack, CRACK_TUNING } from '../src/world/world-block-crack.js';
import {
    configureBlockSelection, createSelectionGlow, selectionGlowAt, selectionWeightsAt, updateBlockSelection,
    BLOCK_SELECTION_FILL, BLOCK_SELECTION_FILL_DARK, BLOCK_SELECTION_EDGE, BLOCK_SELECTION_EDGE_DARK,
    BLOCK_SELECTION_EDGE_WIDTH, BLOCK_SELECTION_CEILING, BLOCK_SELECTION_TINT_DARK, BLOCK_SELECTION_TINT_BRIGHT,
    BLOCK_SELECTION_GRASS_GAIN, BLOCK_SELECTION_GLOW_DEFAULT,
} from '../world-block-selection.js';

// ---------------------------------------------------------------- referência
// O destaque do bloco mirado não é uma caixa desenhada por cima do terreno: é um
// passe de shader no material do próprio chunk (`world-block-selection.js`), que
// véu só os fragmentos do voxel apontado. Por isso os critérios de "sem draw call
// extra" e "sem alocação no loop" valem para o patch inteiro, e
// `depthWrite`/`transparent`/`polygonOffset` de um material de overlay não se
// aplicam — não existe overlay. O que garante a ausência de Z-fighting é a
// amostra deslocada 0,0001 na direção da normal (`position - normal * 0.0001`),
// que decide de quem é a face na divisa sem inflar a caixa do voxel.
//
// Números de projeto depois de [[MELHORIA-20261209-selecao-bloco-discreta]]: o
// miolo da face leva um véu de `BLOCK_SELECTION_FILL_DARK`..`BLOCK_SELECTION_FILL`
// (0,015–0,025, faixa pedida 0,015–0,03) e a faixa de `BLOCK_SELECTION_EDGE_WIDTH`
// (0,04 bloco ≈ 2–4 px) que acompanha as arestas leva
// `BLOCK_SELECTION_EDGE_DARK`..`BLOCK_SELECTION_EDGE` (0,13–0,18, faixa pedida
// 0,12–0,18). Onde fica cada ponta depende do brilho do lugar (`selectionGlowAt`),
// e a tinta da mistura vai do cinza-ardósia `BLOCK_SELECTION_TINT_DARK` no breu ao
// branco `BLOCK_SELECTION_TINT_BRIGHT` sob sol — nada acima do teto de arte
// `BLOCK_SELECTION_CEILING` (245/255, GUIA-DE-ARTE §13.2).
const ALBEDO = {
    pedraCaverna: [0.10, 0.10, 0.10],   // pedra no breu, sombra de voxel 0,18
    pedraNoite: [0.25, 0.25, 0.25],
    gramaBloco: [0.35, 0.48, 0.30],
    areiaSol: [0.90, 0.88, 0.80],       // albedo 0,672 sob sol a pino
    laBranca: [0.95, 0.95, 0.95],
    tetoArte: [BLOCK_SELECTION_CEILING, BLOCK_SELECTION_CEILING, BLOCK_SELECTION_CEILING],
};

const CHUNK_SIZE = 16;
const MIOLO = [0, 0, 0.4999];
const ARESTA = [0, 0.4999, 0.4999];
const CANTO = [0.4999, 0.4999, 0.4999];
// Literais gravados no GLSL com quatro casas: a comparação é com folga, não exata.
const CASAS = 1e-4;
// Peso amostrado em 0,4999 (dentro da máscara, mas antes do fim da faixa): a
// rampa do contorno fica a meio por cento do valor saturado.
const PESO = 1e-3;
// `selectionWeightsAt` reutiliza um objeto de saída (é o contrato de zero
// alocação), então quem guarda dois brilhos ao mesmo tempo precisa copiar.
const copiar = (peso) => ({ ...peso });

const canal = (hex, shift) => ((hex >> shift) & 255) / 255;
const TINTA_ESCURA = [canal(BLOCK_SELECTION_TINT_DARK, 16), canal(BLOCK_SELECTION_TINT_DARK, 8), canal(BLOCK_SELECTION_TINT_DARK, 0)];
const TINTA_CLARA = [canal(BLOCK_SELECTION_TINT_BRIGHT, 16), canal(BLOCK_SELECTION_TINT_BRIGHT, 8), canal(BLOCK_SELECTION_TINT_BRIGHT, 0)];

// Stub com os includes que os patches do terreno substituem (mesmo formato dos
// testes de areia e de luz do capim).
function stubShader() {
    return {
        uniforms: {},
        vertexShader: '#include <common>\n#include <uv_vertex>\n#include <color_vertex>\n#include <begin_vertex>',
        fragmentShader: '#include <common>\n#include <map_fragment>\n#include <color_fragment>\n#include <colorspace_fragment>',
    };
}

function patchedMaterial(center, options = {}) {
    const material = new THREE.MeshLambertMaterial({ map: new THREE.Texture(), vertexColors: true });
    if (options.torch) configureTorchFlicker(material, null);
    configureBlockSelection(material, center, options.transformed ?? false, options.preserveTint ?? false, options.glow);
    const shader = stubShader();
    material.onBeforeCompile(shader, null);
    return { material, shader };
}

// Espelho das duas linhas de GLSL injetadas no vertex shader. Cada caso devolve o
// deslocamento do fragmento em relação ao centro do voxel apontado, no espaço de
// mundo — que é o que a máscara `all(lessThan(abs(...), vec3(0.5)))` compara.
function selectionOffset(kind, { center, meshPosition, instancePosition, position, normal, modelMatrix }) {
    if (kind === 'instanced') {
        // vSelectionOffset = modelMatrix[3].xyz - uSelectionCenter + instanceMatrix[3].xyz + vec3(0.0, 0.5, 0.0)
        return meshPosition.clone().sub(center).add(instancePosition).add(new THREE.Vector3(0, 0.5, 0));
    }
    const local = position.clone().sub(normal.clone().multiplyScalar(0.0001));
    if (kind === 'model') {
        // vSelectionOffset = (modelMatrix[3].xyz - uSelectionCenter) + mat3(modelMatrix) * (position - normal * 0.0001)
        return new THREE.Vector3().setFromMatrixPosition(modelMatrix).sub(center)
            .add(local.applyMatrix3(new THREE.Matrix3().setFromMatrix4(modelMatrix)));
    }
    // vSelectionOffset = (modelMatrix[3].xyz - uSelectionCenter) + position - normal * 0.0001
    return meshPosition.clone().sub(center).add(local);
}

const inside = (offset) => Math.abs(offset.x) < 0.5 && Math.abs(offset.y) < 0.5 && Math.abs(offset.z) < 0.5;

// Os literais são lidos do GLSL gerado: se alguém mexer numa constante sem mexer
// no shader (ou vice-versa), estes testes falham junto.
function shaderNumbers(fragmentShader) {
    const margin = Number(/abs\(selOffset\) - vec3\(([0-9.]+)\)/.exec(fragmentShader)[1]);
    const [fillDark, fillBright] = /float selFill = mix\(([0-9.]+), ([0-9.]+), selK\);/
        .exec(fragmentShader).slice(1).map(Number);
    const [edgeDark, edgeBright] = /float selEdge = mix\(([0-9.]+), ([0-9.]+), selK\);/
        .exec(fragmentShader).slice(1).map(Number);
    const width = Number(/selBand \* selEdge \/ ([0-9.]+)/.exec(fragmentShader)[1]);
    const ceiling = Number(/\(([0-9.]+) - selBright\) \/ selSpan/.exec(fragmentShader)[1]);
    const [tintDark, tintBright] = /return mix\(vec3\(([^)]+)\), vec3\(([^)]+)\), selK\);/
        .exec(fragmentShader).slice(1).map(group => group.split(',').map(Number));
    const lerp = (a, b, k) => a + (b - a) * k;
    return {
        margin, width, ceiling,
        tintAt: (k) => tintDark.map((dark, i) => lerp(dark, tintBright[i], k)),
        weightAt: (offset, color, k) => {
            const excess = offset.map(value => Math.max(Math.abs(value) - margin, 0));
            const band = excess[0] + excess[1] + excess[2] - Math.max(...excess);
            const fill = lerp(fillDark, fillBright, k);
            const edge = lerp(edgeDark, edgeBright, k);
            const wash = Math.max(fill, Math.min(edge, band * edge / width));
            const tint = tintDark.map((dark, i) => lerp(dark, tintBright[i], k));
            const top = Math.max(...tint), bright = Math.max(...color), span = top - bright;
            return span <= 0 ? wash : Math.min(wash, Math.max(0, (ceiling - bright) / span));
        },
    };
}

const misturar = (color, tint, weight) => color.map((channel, i) => channel * (1 - weight) + tint[i] * weight);
const to255 = (color) => color.map((channel) => Math.round(channel * 255));
// O passe anterior a esta revisão: branco constante, 7% no miolo e 34% na aresta.
const antes = (color, weight) => misturar(color, [1, 1, 1], weight);

// Retrato de tocha segurada: o mesmo formato que `readParticleHeldLight` devolve.
const TOCHA_SPEC = { distance: 13.5, decay: 0.82 };
function tochaNaMao(distancia, candela = 1.95) {
    return { active: true, x: 10 + distancia, y: 70, z: 4, intensity: candela, ...TOCHA_SPEC };
}
const ALVO = [10.5, 70.5, 4.5];

// ------------------------------------------------------------------- centro
test('alvo vira o centro do voxel e some do mundo sem hit', () => {
    const center = new THREE.Vector3();
    assert.equal(updateBlockSelection(center, { x: 20, y: 64, z: 35 }), undefined);
    assert.deepEqual(center.toArray(), [20.5, 64.5, 35.5], 'centro do voxel, não o canto');
    updateBlockSelection(center, null);
    assert.deepEqual(center.toArray(), [0, -2, 0], 'y negativo fica fora do mundo');
    updateBlockSelection(center, { x: -3, y: 8, z: -7 });
    assert.deepEqual(center.toArray(), [-2.5, 8.5, -6.5], 'coordenadas negativas também');
});

// ------------------------------------------------------------- faixas de projeto
test('opacidade ultra-baixa do preenchimento e do contorno, nas faixas de projeto', () => {
    // Aceite do pedido: preenchimento <= 0,04 e contorno <= 0,22.
    assert.ok(BLOCK_SELECTION_FILL <= 0.04, `miolo ${BLOCK_SELECTION_FILL} acima de 0,04`);
    assert.ok(BLOCK_SELECTION_EDGE <= 0.22, `contorno ${BLOCK_SELECTION_EDGE} acima de 0,22`);
    // Faixa de projeto: 0,015–0,03 no miolo, 0,12–0,18 no contorno.
    for (const fill of [BLOCK_SELECTION_FILL_DARK, BLOCK_SELECTION_FILL]) {
        assert.ok(fill >= 0.015 && fill <= 0.03, `miolo ${fill} fora de 0,015–0,03`);
    }
    for (const edge of [BLOCK_SELECTION_EDGE_DARK, BLOCK_SELECTION_EDGE]) {
        assert.ok(edge >= 0.12 && edge <= 0.18, `contorno ${edge} fora de 0,12–0,18`);
    }
    // Pontas da atenuação: o breu fica no piso pedido e o sol no teto pedido.
    assert.ok(BLOCK_SELECTION_FILL_DARK <= 0.015, 'no breu o miolo não passa de 0,015');
    assert.ok(BLOCK_SELECTION_EDGE_DARK <= 0.14, 'no breu o contorno não passa de 0,14');
    assert.ok(BLOCK_SELECTION_FILL <= 0.025, 'sob sol o miolo não passa de 0,025');
    assert.ok(BLOCK_SELECTION_EDGE <= 0.18, 'sob sol o contorno não passa de 0,18');
    assert.ok(BLOCK_SELECTION_FILL_DARK < BLOCK_SELECTION_FILL, 'o miolo atenua no escuro');
    assert.ok(BLOCK_SELECTION_EDGE_DARK < BLOCK_SELECTION_EDGE, 'o contorno atenua no escuro');
    // O contorno continua sendo o que segura a leitura do alvo.
    assert.ok(BLOCK_SELECTION_EDGE_DARK > BLOCK_SELECTION_FILL * 2,
        'mesmo no breu o contorno precisa se separar do miolo');
    assert.ok(BLOCK_SELECTION_EDGE_WIDTH > 0 && BLOCK_SELECTION_EDGE_WIDTH <= 0.08,
        `contorno de ${BLOCK_SELECTION_EDGE_WIDTH} bloco não é uma borda fina`);
    assert.ok(BLOCK_SELECTION_CEILING <= 245 / 255 + 1e-12, 'teto de arte do GUIA-DE-ARTE §13.2');

    // Tinta: branco só sob sol; no breu, cinza-ardósia da faixa pedida
    // (#68707c–#7a8390) — nunca um branco que "acende" a pedra.
    assert.equal(BLOCK_SELECTION_TINT_BRIGHT, 0xffffff);
    const [r, g, b] = [16, 8, 0].map(shift => (BLOCK_SELECTION_TINT_DARK >> shift) & 255);
    assert.ok(r >= 0x68 && r <= 0x7a, `canal vermelho ${r} fora do cinza-ardósia pedido`);
    assert.ok(g >= 0x70 && g <= 0x83, `canal verde ${g} fora do cinza-ardósia pedido`);
    assert.ok(b >= 0x7c && b <= 0x90, `canal azul ${b} fora do cinza-ardósia pedido`);
    assert.ok(b > r, 'ardósia é fria: o azul acima do vermelho');
    assert.ok(Math.max(...TINTA_ESCURA) < 0.6, 'a tinta do breu é bem mais escura que o branco');
    assert.ok(BLOCK_SELECTION_GRASS_GAIN > 1, 'o capim segue com ganho de brilho, sem tinta por cima');
    assert.equal(BLOCK_SELECTION_GLOW_DEFAULT, 1, 'quem não injeta brilho vê o destaque de dia');
});

// ------------------------------------------------------- brilho do lugar (glow)
test('o brilho do destaque acompanha a luz do voxel, o ciclo do dia e a tocha', () => {
    const breu = { sky: 0, block: 0 };
    const campo = { sky: 1, block: 0 };
    const tochaParede = { sky: 0, block: 14 / 15 };

    // Caverna fechada sem tocha: piso escuro, em qualquer hora do dia. É o caso
    // que fazia o voxel mirado parecer aceso.
    for (const day of [0, 0.216, 0.5, 1]) {
        assert.equal(selectionGlowAt(breu, day), 0, `caverna fechada com day ${day}`);
    }
    assert.equal(selectionGlowAt(campo, 1), 1, 'campo aberto ao meio-dia');
    assert.equal(selectionGlowAt(campo, 0), 0, 'campo aberto à noite é escuro: o skyLight é estático');
    // O ciclo entra monotônico, com o crepúsculo no meio do caminho.
    const ciclo = [0, 0.1, 0.216, 0.5, 0.842, 1].map(day => selectionGlowAt(campo, day));
    for (let i = 1; i < ciclo.length; i += 1) {
        assert.ok(ciclo[i] > ciclo[i - 1], `ciclo não é monotônico: ${ciclo.join(' < ')}`);
    }
    assert.ok(Math.abs(ciclo[2] - 0.216) < 1e-9, 'o fator do céu entra sem segunda conta');
    // Tocha na parede ilumina o alvo mesmo com o céu zerado.
    const parede = selectionGlowAt(tochaParede, 0);
    assert.ok(parede > 0.9, `tocha na parede dá ${parede}`);
    assert.ok(selectionGlowAt({ sky: 0, block: 1 / 15 }, 0) < parede, 'mais longe da tocha, menos brilho');
    // Céu e calor se compõem como no avatar (screen): não passam de 1.
    assert.ok(selectionGlowAt({ sky: 1, block: 1 }, 1) <= 1, 'a composição tem teto');
    // Metade do caminho: nem breu, nem sol.
    const meiaLuz = selectionGlowAt({ sky: 0.5, block: 0 }, 1);
    assert.ok(meiaLuz > 0 && meiaLuz < 1, `luz parcial dá ${meiaLuz}`);
});

test('a tocha segurada só ilumina acesa, ativa e perto', () => {
    const breu = { sky: 0, block: 0 };
    const perto = selectionGlowAt(breu, 0, tochaNaMao(1), ...ALVO);
    const longe = selectionGlowAt(breu, 0, tochaNaMao(6), ...ALVO);
    assert.ok(perto > 0.5, `tocha na mão a um bloco dá ${perto}`);
    assert.ok(longe > 0 && longe < perto, `a seis blocos cai para ${longe}`);
    assert.equal(selectionGlowAt(breu, 0, tochaNaMao(40), ...ALVO), 0, 'além do corte, nada');
    // Guarda estrita: os mesmos retratos que `readParticleHeldLight` devolve quando
    // o item não é tocha, a tocha está guardada ou a mão está debaixo d'água.
    for (const held of [null, undefined, {}, { active: false, intensity: 1.95, ...TOCHA_SPEC },
        { active: true, intensity: 0, ...TOCHA_SPEC }, { active: 1, intensity: 1.95, ...TOCHA_SPEC },
        { active: 'sim', intensity: 1.95, ...TOCHA_SPEC }]) {
        assert.equal(selectionGlowAt(breu, 0, held, ...ALVO), 0, `guarda da tocha falhou com ${JSON.stringify(held)}`);
    }
    // Candela inválida também não acende nada.
    assert.equal(selectionGlowAt(breu, 0, { active: true, intensity: NaN, ...TOCHA_SPEC }, ...ALVO), 0);
    assert.equal(selectionGlowAt(breu, 0, { active: true, intensity: -3, ...TOCHA_SPEC }, ...ALVO), 0);
});

test('leitura de luz inválida apaga o destaque em vez de acendê-lo', () => {
    // O contrato de `sampleVoxelLight` é nível normalizado 0..1. O que sai dele —
    // nível cru de chunk, célula ausente, luz ainda não propagada, save corrompido
    // — vira 0: o destaque falha para o escuro, nunca para o sol.
    const lixo = [null, undefined, {}, { sky: NaN }, { sky: Infinity }, { sky: -Infinity },
        { sky: 15 }, { sky: -3 }, { sky: '15' }, { sky: {} }, { block: 15, sky: 15 }];
    for (const light of lixo) {
        assert.equal(selectionGlowAt(light, 1), 0, `leitura ${JSON.stringify(light)} acendeu o destaque`);
    }
    // `day` fora do lugar também: o céu manda, e o que não é número finito é noite.
    for (const day of [NaN, Infinity, -Infinity, null, undefined, {}]) {
        assert.equal(selectionGlowAt({ sky: 1, block: 0 }, day), 0, `day ${String(day)} acendeu o destaque`);
    }
    // Sem leitura nenhuma, o piso escuro — nunca um fallback diurno.
    assert.equal(selectionGlowAt(), 0);
});

test('o brilho vira véu, contorno e tinta — sempre dentro do pedido', () => {
    const breu = copiar(selectionWeightsAt(0));
    const sol = copiar(selectionWeightsAt(1));
    assert.ok(Math.abs(breu.fill - BLOCK_SELECTION_FILL_DARK) < 1e-12);
    assert.ok(Math.abs(breu.edge - BLOCK_SELECTION_EDGE_DARK) < 1e-12);
    assert.ok(Math.abs(sol.fill - BLOCK_SELECTION_FILL) < 1e-12);
    assert.ok(Math.abs(sol.edge - BLOCK_SELECTION_EDGE) < 1e-12);
    assert.deepEqual([breu.r, breu.g, breu.b], TINTA_ESCURA, 'no breu a tinta é o cinza-ardósia');
    assert.deepEqual([sol.r, sol.g, sol.b], TINTA_CLARA, 'sob sol a tinta é branca');
    // Monotônico e dentro dos limites pedidos em todo o vão.
    let anterior = copiar(selectionWeightsAt(0));
    for (let k = 0.05; k <= 1.0001; k += 0.05) {
        const peso = copiar(selectionWeightsAt(Math.min(1, k)));
        assert.ok(peso.fill >= anterior.fill && peso.edge >= anterior.edge, `não é monotônico em ${k}`);
        assert.ok(peso.fill >= 0.015 && peso.fill <= 0.025, `miolo ${peso.fill} fora do vão`);
        assert.ok(peso.edge >= 0.12 && peso.edge <= 0.18, `contorno ${peso.edge} fora do vão`);
        for (const [canalP, piso] of [[peso.r, TINTA_ESCURA[0]], [peso.g, TINTA_ESCURA[1]], [peso.b, TINTA_ESCURA[2]]]) {
            assert.ok(canalP >= piso - 1e-12 && canalP <= 1, 'a tinta fica entre a ardósia e o branco');
        }
        anterior = peso;
    }
    // Lixo vira breu (o destaque nunca acende por falta de dado) e o objeto de
    // saída é reutilizado: nada é alocado por quadro.
    for (const glow of [NaN, Infinity, undefined, null, 'meio', -1, {}]) {
        const peso = selectionWeightsAt(glow);
        if (typeof glow === 'number' && Number.isFinite(glow) && glow < 0) {
            assert.equal(peso.fill, BLOCK_SELECTION_FILL_DARK, `${glow} é cortado no piso`);
            continue;
        }
        assert.equal(peso.glow, 0, `${String(glow)} deveria ir para o breu`);
    }
    const saida = selectionWeightsAt(0.4);
    assert.equal(selectionWeightsAt(0.7), saida, 'o mesmo objeto de saída, reutilizado');
    assert.equal(saida.glow, 0.7, 'e ele traz o último brilho que o gerou');
});

// -------------------------------------------------------------------- GLSL
test('o shader usa as constantes, a tinta atenuada, máscara estrita e nenhum overlay', () => {
    const center = new THREE.Vector3();
    const glow = createSelectionGlow();
    const { material, shader } = patchedMaterial(center, { glow });
    const numeros = shaderNumbers(shader.fragmentShader);

    // Os literais do GLSL são as constantes exportadas (com quatro casas).
    assert.ok(Math.abs(numeros.margin - (0.5 - BLOCK_SELECTION_EDGE_WIDTH)) < CASAS, 'espessura do contorno');
    assert.ok(Math.abs(numeros.width - BLOCK_SELECTION_EDGE_WIDTH) < CASAS, 'a rampa do contorno vem da espessura');
    assert.ok(Math.abs(numeros.ceiling - BLOCK_SELECTION_CEILING) < CASAS, 'teto de arte no shader');
    assert.deepEqual(numeros.tintAt(0).map(v => Math.round(v * 255)),
        [16, 8, 0].map(shift => (BLOCK_SELECTION_TINT_DARK >> shift) & 255), 'ardósia gravada no shader');
    assert.deepEqual(numeros.tintAt(1), [1, 1, 1], 'branco gravado no shader');
    assert.ok(Math.abs(numeros.weightAt(MIOLO, ALBEDO.pedraNoite, 0) - BLOCK_SELECTION_FILL_DARK) < CASAS);
    assert.ok(Math.abs(numeros.weightAt(MIOLO, ALBEDO.pedraNoite, 1) - BLOCK_SELECTION_FILL) < CASAS);
    assert.ok(Math.abs(numeros.weightAt(ARESTA, ALBEDO.pedraNoite, 0) - BLOCK_SELECTION_EDGE_DARK) < PESO);
    assert.ok(Math.abs(numeros.weightAt(ARESTA, ALBEDO.pedraNoite, 1) - BLOCK_SELECTION_EDGE) < PESO);
    // No canto as duas faixas se somam e o contorno satura exatamente.
    assert.ok(Math.abs(numeros.weightAt(CANTO, ALBEDO.pedraNoite, 0) - BLOCK_SELECTION_EDGE_DARK) < CASAS);
    assert.ok(Math.abs(numeros.weightAt(CANTO, ALBEDO.pedraNoite, 1) - BLOCK_SELECTION_EDGE) < CASAS);

    // Estrutura do passe: máscara estrita nos três eixos, mistura depois do
    // espaço de saída, brilho lido do uniform e clampado.
    assert.match(shader.fragmentShader, /uniform float uSelectionGlow;/, 'o brilho chega por uniform');
    assert.match(shader.fragmentShader, /float selK = clamp\(uSelectionGlow, 0\.0, 1\.0\);/, 'e é clampado no shader');
    assert.match(shader.fragmentShader, /vec3 selTint = blockSelectionTint\(selK\);/, 'a tinta vem do brilho');
    assert.match(shader.fragmentShader,
        /mix\(gl_FragColor\.rgb, selTint, blockSelectionWeight\(vSelectionOffset, gl_FragColor\.rgb, selTint, selK\)\)/);
    assert.match(shader.fragmentShader, /all\(lessThan\(abs\(vSelectionOffset\), vec3\(0\.5\)\)\)/,
        'só o voxel apontado é pintado — os três eixos dentro da célula');
    assert.doesNotMatch(shader.fragmentShader, /mix\(gl_FragColor\.rgb, vec3\(1\.0\)/,
        'o branco constante de antes não voltou');
    assert.match(shader.vertexShader, /modelMatrix\[3\]\.xyz - uSelectionCenter/,
        'a tradução do chunk entra no deslocamento: a geometria do mesher é local');
    assert.match(shader.vertexShader, /position - normal \* 0\.0001/,
        'a face na divisa pertence ao bloco atrás da normal, sem inflar a caixa');
    assert.match(shader.vertexShader, /instanceMatrix\[3\]\.xyz \+ vec3\(0\.0, 0\.5, 0\.0\)/,
        'a raiz da instância identifica o tufo inteiro, inclusive a ponta levada pelo vento');

    // Uniformes: o centro e o brilho são os **mesmos objetos** do dono do mundo.
    assert.equal(shader.uniforms.uSelectionCenter.value, center, 'o uniform é o centro compartilhado');
    assert.equal(shader.uniforms.uSelectionGlow, glow, 'o uniform é o estado compartilhado de brilho');
    assert.match(material.customProgramCacheKey(), /-block-selection-v4$/, 'fonte nova, chave nova');

    // Dois materiais patched dividem o mesmo estado: uma escrita por quadro vale
    // para o chunk, o recorte, a tocha colocada e o capim.
    const outro = patchedMaterial(center, { glow }).shader;
    assert.equal(outro.uniforms.uSelectionGlow, shader.uniforms.uSelectionGlow, 'estado único entre materiais');

    // Nada de malha/material de contorno: o patch só reescreve o shader, então o
    // terreno continua opaco e dono do próprio depth buffer — não existe overlay
    // para ter `depthWrite: false`, e o Z-fighting é resolvido no deslocamento da
    // normal, não com polygonOffset.
    assert.equal(material.transparent, false, 'o terreno continua opaco');
    assert.equal(material.depthWrite, true, 'quem escreve profundidade é o próprio terreno');
    assert.equal(material.polygonOffset, false, 'o terreno não desloca profundidade');
    assert.equal(material.side, THREE.FrontSide, 'nenhuma face extra foi ligada');
    // Quem não injeta brilho recebe o padrão de dia, sem compartilhar estado.
    const semGlow = patchedMaterial(center).shader;
    assert.equal(semGlow.uniforms.uSelectionGlow.value, BLOCK_SELECTION_GLOW_DEFAULT);
});

test('capim preserva o tint: ganho de brilho, sem tinta por cima', () => {
    const center = new THREE.Vector3();
    const { material, shader } = patchedMaterial(center, { preserveTint: true, glow: createSelectionGlow() });
    assert.match(shader.fragmentShader, new RegExp(`gl_FragColor\\.rgb \\*= ${BLOCK_SELECTION_GRASS_GAIN.toFixed(2)}`));
    assert.doesNotMatch(shader.fragmentShader, /mix\(gl_FragColor\.rgb, selTint/,
        'o verde do tufo não pode ser lavado');
    assert.doesNotMatch(shader.fragmentShader, /blockSelectionWeight/);
    assert.ok(shader.uniforms.uSelectionGlow, 'o estado de brilho chega ao capim também');
    assert.match(material.customProgramCacheKey(), /-block-selection-v4-tint$/);
});

test('encadeia com a luz de tocha sem comer o patch anterior', () => {
    const center = new THREE.Vector3();
    const { material, shader } = patchedMaterial(center, { torch: true });
    assert.ok(shader.uniforms.uTorchTime, 'a cintilação sobrevive');
    assert.ok(shader.uniforms.uSelectionCenter);
    assert.ok(shader.uniforms.uSelectionGlow);
    assert.match(shader.fragmentShader, /voxelWarmLight/, 'o include da luz continua lá');
    assert.match(material.customProgramCacheKey(), /voxel-torch-flicker/);
    assert.match(material.customProgramCacheKey(), /-block-selection-v4$/);
});

test('o decalque de rachadura compõe depois do destaque, sem disputa de profundidade', () => {
    // O destaque mora no passe opaco do terreno (renderOrder 0, sem malha própria);
    // o decalque é transparente, com viés de profundidade e ordem maior, então as
    // rachaduras continuam na frente do véu — e o véu de 2,5% não compete com elas.
    const { material } = patchedMaterial(new THREE.Vector3());
    assert.equal(material.transparent, false, 'o terreno com o destaque é opaco');
    assert.ok(CRACK_TUNING.renderOrder > 0, `decalque em renderOrder ${CRACK_TUNING.renderOrder}, acima do terreno`);
    assert.ok(CRACK_TUNING.polygonOffset < 0, 'o decalque puxa a profundidade para si');
    assert.equal(material.polygonOffset, false, 'o destaque não desloca nada: não há o que disputar');

    // O decalque de verdade, criado pelo próprio módulo: é ele que compõe por
    // cima do véu, com ordem maior que a do terreno destacado (passe opaco, 0).
    const cena = new THREE.Scene();
    createBlockCrack({ THREE, getScene: () => cena });
    const decalque = cena.children.find(child => child.name === 'BlockCrackOverlay');
    assert.ok(decalque, 'o decalque entra na cena');
    assert.equal(decalque.material.transparent, true, 'o decalque é transparente');
    assert.equal(decalque.material.depthWrite, false, 'e não escreve profundidade');
    assert.equal(decalque.material.polygonOffsetFactor, CRACK_TUNING.polygonOffset, 'viés de profundidade do tuning');
    assert.equal(decalque.renderOrder, CRACK_TUNING.renderOrder, 'ordem do tuning aplicada à malha');
    const terreno = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
    assert.ok(decalque.renderOrder > terreno.renderOrder,
        `decalque em ${decalque.renderOrder}, terreno destacado em ${terreno.renderOrder}`);
    terreno.geometry.dispose();
    material.dispose();
});

// ------------------------------------------------- atenuação entre breu e sol
test('no breu o destaque é um contorno de ardósia; sob sol, um véu branco fino', () => {
    const { shader } = patchedMaterial(new THREE.Vector3());
    const { weightAt, tintAt } = shaderNumbers(shader.fragmentShader);
    const caverna = ALBEDO.pedraCaverna;

    // Os dois extremos batem com as constantes, lidas do shader e do módulo.
    for (const k of [0, 0.25, 0.5, 0.75, 1]) {
        const peso = selectionWeightsAt(k);
        assert.ok(Math.abs(weightAt(MIOLO, caverna, k) - peso.fill) < CASAS, `miolo em k=${k}`);
        assert.ok(Math.abs(weightAt(ARESTA, caverna, k) - peso.edge) < PESO, `aresta em k=${k}`);
        assert.ok(Math.abs(weightAt(CANTO, caverna, k) - peso.edge) < CASAS, `canto satura no contorno em k=${k}`);
    }

    // Números na tela (sRGB de 8 bits, como o jogador vê).
    const tela = (surface, offset, k) => to255(misturar(surface, tintAt(k), weightAt(offset, surface, k)));
    const breuMiolo = tela(caverna, MIOLO, 0);
    const breuAresta = tela(caverna, ARESTA, 0);
    const solMiolo = tela(ALBEDO.gramaBloco, MIOLO, 1);
    const solAresta = tela(ALBEDO.gramaBloco, ARESTA, 1);

    // Caverna fechada: o miolo quase não sai da pedra (26/255) e o contorno é uma
    // linha fria e fina — não o cubo cinza aceso de antes (104/255 na aresta).
    assert.ok(breuMiolo[0] <= 28, `miolo no breu ${breuMiolo}`);
    assert.ok(breuAresta[0] >= 30 && breuAresta[0] <= 40, `aresta no breu ${breuAresta}`);
    assert.ok(breuAresta[2] > breuAresta[0], 'o contorno no breu é frio, não branco');
    // Comparado com o passe anterior (branco constante em 0,07/0,34), o que o
    // destaque **soma** à pedra no breu cai mais de 6× no miolo e 3× na aresta.
    const pedra = to255(caverna)[0];
    const antesMiolo = to255(antes(caverna, 0.07))[0], antesAresta = to255(antes(caverna, 0.34))[0];
    assert.ok(breuAresta[0] - pedra < (antesAresta - pedra) * 0.35,
        `o contorno no breu somava ${antesAresta - pedra} e agora soma ${breuAresta[0] - pedra}`);
    assert.ok(breuMiolo[0] - pedra < (antesMiolo - pedra) * 0.15,
        `o miolo no breu somava ${antesMiolo - pedra} e agora soma ${breuMiolo[0] - pedra}`);

    // Sob sol o alvo continua visível, com o véu pedido e nada de estouro.
    assert.ok(solMiolo[0] > to255(ALBEDO.gramaBloco)[0], 'o miolo aparece no claro');
    assert.ok(solAresta[1] > solMiolo[1] + 15, `o contorno separa o alvo do fundo (${solMiolo} → ${solAresta})`);
    const antigaAresta = to255(antes(ALBEDO.gramaBloco, 0.34));
    assert.ok(solAresta[1] < antigaAresta[1], `mais discreto que o passe antigo (${antigaAresta[1]} → ${solAresta[1]})`);

    // Atenuação: o contraste do destaque no breu é menor que sob sol, nos dois
    // níveis (miolo e contorno) — a regressão pedida pelo enunciado.
    for (const surface of [ALBEDO.pedraCaverna, ALBEDO.pedraNoite, ALBEDO.gramaBloco]) {
        for (const offset of [MIOLO, ARESTA]) {
            const contraste = (k) => Math.max(...tela(surface, offset, k)) - Math.max(...to255(surface));
            assert.ok(contraste(0) < contraste(1),
                `o destaque não atenua no escuro para ${surface} (breu ${contraste(0)}, sol ${contraste(1)})`);
        }
    }
    // E a tinta desloca do branco para a ardósia conforme o brilho cai.
    assert.deepEqual(tintAt(1), [1, 1, 1]);
    assert.ok(Math.max(...tintAt(0)) < 0.55, 'no breu a tinta é escura');
    for (let k = 0.1; k <= 1; k += 0.1) {
        assert.ok(Math.max(...tintAt(k)) >= Math.max(...tintAt(k - 0.1)), 'a tinta clareia monotonicamente');
    }
});

test('a faixa das arestas é fina e o miolo não vaza para fora da célula', () => {
    const { shader } = patchedMaterial(new THREE.Vector3());
    const { weightAt } = shaderNumbers(shader.fragmentShader);
    const surface = ALBEDO.pedraNoite;
    const foraDaFaixa = 0.5 - BLOCK_SELECTION_EDGE_WIDTH * 1.5;

    // Dentro da célula: miolo puro, rampa na faixa e saturação no contorno.
    assert.ok(Math.abs(weightAt([0, foraDaFaixa, 0.4999], surface, 1) - BLOCK_SELECTION_FILL) < CASAS,
        'longe da aresta o contorno ainda não começou');
    const meioDaFaixa = weightAt([0, 0.5 - BLOCK_SELECTION_EDGE_WIDTH * 0.5, 0.4999], surface, 1);
    assert.ok(meioDaFaixa > BLOCK_SELECTION_FILL && meioDaFaixa < BLOCK_SELECTION_EDGE,
        `a rampa sobe dentro da faixa (${meioDaFaixa})`);
    assert.ok(Math.abs(weightAt(ARESTA, surface, 1) - BLOCK_SELECTION_EDGE) < PESO, 'quase satura na aresta');
    assert.ok(Math.abs(weightAt(CANTO, surface, 1) - BLOCK_SELECTION_EDGE) < CASAS, 'satura no contorno');

    // A máscara é a mesma de antes: nenhum vizinho é pintado, e o peso fora dela
    // não importa porque o `if` dos três eixos não deixa executar.
    for (const offset of [[0.5, 0, 0], [0, 0.5, 0], [0, 0, 0.5], [0.75, 0.25, 0]]) {
        assert.ok(!inside({ x: offset[0], y: offset[1], z: offset[2] }), `${offset} está fora da célula`);
    }
    assert.ok(inside({ x: 0.4999, y: 0.4999, z: 0.4999 }), 'o canto da célula ainda pertence ao alvo');
});

// ------------------------------------------------------------------- números
test('nenhum canal acima do teto de arte, no claro e no breu', () => {
    const { shader } = patchedMaterial(new THREE.Vector3());
    const { weightAt, tintAt } = shaderNumbers(shader.fragmentShader);
    for (const [name, color] of Object.entries(ALBEDO)) {
        for (const k of [0, 0.216, 0.5, 0.933, 1]) {
            const tint = tintAt(k);
            for (const offset of [MIOLO, ARESTA, CANTO]) {
                const lit = to255(misturar(color, tint, weightAt(offset, color, k)));
                for (const channel of lit) {
                    assert.ok(channel <= 245, `${name} em k=${k} estourou o teto de arte: ${lit.join('/')}`);
                }
            }
            // O contorno sempre separa o alvo do miolo em pelo menos um canal —
            // inclusive quando a superfície é mais clara que a tinta (bloco
            // emissivo num lugar escuro), caso em que o destaque escurece.
            const edgeLit = to255(misturar(color, tint, weightAt(ARESTA, color, k)));
            const faceLit = to255(misturar(color, tint, weightAt(MIOLO, color, k)));
            const separa = Math.max(...edgeLit.map((channel, i) => Math.abs(channel - faceLit[i])));
            assert.ok(separa >= 1 || name === 'tetoArte',
                `${name} em k=${k}: o contorno precisa separar o alvo do fundo (${faceLit} → ${edgeLit})`);
        }
    }
    // Referências claras medidas na GPU ([[MELHORIA-20261208-opacidade-selecao-bloco]]):
    // areia no sol, lã branca e uma superfície já no teto de arte. A conta passa
    // pelo peso do shader, que é quem aplica o headroom até o teto.
    for (const surface of [[230, 224, 204], [242, 242, 242], [245, 245, 245]]) {
        const color = surface.map(channel => channel / 255);
        for (const k of [0, 0.5, 1]) {
            const tint = tintAt(k);
            for (const offset of [MIOLO, ARESTA, CANTO]) {
                const lit = to255(misturar(color, tint, weightAt(offset, color, k)));
                for (const channel of lit) {
                    assert.ok(channel <= 245, `${surface} em k=${k} estourou o teto: ${lit.join('/')}`);
                }
            }
        }
    }
});

// ------------------------------------------------------- hitbox customizada
test('o destaque acompanha chunk, porta, cama, tocha e capim no espaço de mundo', () => {
    const hit = { x: 20, y: 64, z: 35 };
    const center = new THREE.Vector3();
    updateBlockSelection(center, hit);
    const chunkOrigin = new THREE.Vector3(
        Math.floor(hit.x / CHUNK_SIZE) * CHUNK_SIZE, 0, Math.floor(hit.z / CHUNK_SIZE) * CHUNK_SIZE);

    // Chunk: a geometria do mesher é local e a malha é traduzida pela origem.
    const cubeFace = selectionOffset('chunk', {
        center, meshPosition: chunkOrigin,
        position: new THREE.Vector3(hit.x - chunkOrigin.x + 0.5, hit.y + 1, hit.z - chunkOrigin.z + 0.5),
        normal: new THREE.Vector3(0, 1, 0),
    });
    assert.ok(inside(cubeFace), `face de cima do bloco mirado: ${cubeFace.toArray()}`);
    for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, 0, 1], [15, 0, 0]]) {
        const vizinho = selectionOffset('chunk', {
            center, meshPosition: chunkOrigin,
            position: new THREE.Vector3(hit.x + dx - chunkOrigin.x + 0.5, hit.y + dy + 1, hit.z + dz - chunkOrigin.z + 0.5),
            normal: new THREE.Vector3(0, 1, 0),
        });
        assert.ok(!inside(vizinho), `vizinho (${dx},${dy},${dz}) não pode ser pintado`);
    }
    // O chunk do lado tem outra origem: o mesmo bloco continua no lugar certo.
    const outroChunk = selectionOffset('chunk', {
        center, meshPosition: chunkOrigin.clone().add(new THREE.Vector3(CHUNK_SIZE, 0, 0)),
        position: new THREE.Vector3(hit.x - chunkOrigin.x - CHUNK_SIZE + 0.5, hit.y + 1, hit.z - chunkOrigin.z + 0.5),
        normal: new THREE.Vector3(0, 1, 0),
    });
    assert.ok(inside(outroChunk), 'a tradução da malha entra na conta');

    // Porta e cama: a caixa não preenche o voxel, mas o painel da célula mirada
    // continua inteiro dentro da máscara (e o da célula vizinha, fora).
    const doorPanel = selectionOffset('chunk', {
        center, meshPosition: chunkOrigin,
        position: new THREE.Vector3(hit.x - chunkOrigin.x + 0.5, hit.y + 0.9, hit.z - chunkOrigin.z + 0.3125),
        normal: new THREE.Vector3(0, 0, -1),
    });
    assert.ok(inside(doorPanel), `painel da porta: ${doorPanel.toArray()}`);
    const doorNeighbour = selectionOffset('chunk', {
        center, meshPosition: chunkOrigin,
        position: new THREE.Vector3(hit.x - chunkOrigin.x + 1.5, hit.y + 0.9, hit.z - chunkOrigin.z + 0.3125),
        normal: new THREE.Vector3(0, 0, -1),
    });
    assert.ok(!inside(doorNeighbour), 'a segunda folha da porta/cama fica de fora');

    // Tocha colocada: modelo com rotação e escala, origem no apoio da célula.
    for (const direction of [[0, 0], [1, 0], [0, 1], [-1, 0]]) {
        const [dx, dz] = direction;
        const pivot = new THREE.Vector3(hit.x + 0.5 - dx * 0.48, hit.y, hit.z + 0.5 - dz * 0.48);
        const wallAngle = Math.atan(0.35);
        const modelMatrix = new THREE.Matrix4().compose(pivot,
            new THREE.Quaternion().setFromEuler(new THREE.Euler(dz * wallAngle, 0, -dx * wallAngle)),
            new THREE.Vector3(1, 1, 1));
        for (const local of [[0, 0.02, 0], [0.05, 0.55, 0], [0, 0.62, 0.04]]) {
            const torch = selectionOffset('model', {
                center, modelMatrix,
                position: new THREE.Vector3(...local), normal: new THREE.Vector3(0, 1, 0),
            });
            assert.ok(inside(torch), `tocha ${direction} em ${local}: ${torch.toArray()}`);
        }
    }
    // A tocha da célula vizinha não é pintada.
    const torchVizinha = selectionOffset('model', {
        center, modelMatrix: new THREE.Matrix4().compose(
            new THREE.Vector3(hit.x + 1.5, hit.y, hit.z + 0.5), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1)),
        position: new THREE.Vector3(0, 0.3, 0), normal: new THREE.Vector3(0, 1, 0),
    });
    assert.ok(!inside(torchVizinha));

    // Capim/folhagem instanciada: a raiz decide, então o vento não faz o realce
    // piscar na ponta do tufo. É o mesmo caminho das formações de caverna.
    const tuft = selectionOffset('instanced', {
        center, meshPosition: new THREE.Vector3(0, 0, 0),
        instancePosition: new THREE.Vector3(hit.x + 0.5, hit.y, hit.z + 0.5),
    });
    assert.deepEqual(tuft.toArray(), [0, 0, 0], 'tufo apontado fica no centro da célula');
    for (const [dx, dy, dz] of [[1, 0, 0], [0, 1, 0], [0, 0, -1]]) {
        const outro = selectionOffset('instanced', {
            center, meshPosition: new THREE.Vector3(0, 0, 0),
            instancePosition: new THREE.Vector3(hit.x + dx + 0.5, hit.y + dy, hit.z + dz + 0.5),
        });
        assert.ok(!inside(outro), `tufo vizinho (${dx},${dy},${dz}) não pode ser pintado`);
    }
});

// ------------------------------------------------- draw calls e alocação
test('zero draw call e zero alocação por quadro: 600 quadros só escrevem no estado', () => {
    const scene = new THREE.Scene();
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const material = new THREE.MeshLambertMaterial({ vertexColors: true });
    const mesh = new THREE.Mesh(geometry, material);
    scene.add(mesh);
    const countDrawables = () => {
        const found = [];
        scene.traverse((object) => {
            if (object.isMesh || object.isLineSegments || object.isPoints || object.isSprite) found.push(object);
        });
        return found;
    };

    const center = new THREE.Vector3();
    const glow = createSelectionGlow();
    configureBlockSelection(material, center, false, false, glow);
    assert.equal(mesh.material, material, 'o patch não troca o material');
    assert.equal(mesh.geometry, geometry, 'nem a geometria');
    assert.equal(scene.children.length, 1, 'nenhum objeto de destaque entrou na cena');
    assert.deepEqual(countDrawables(), [mesh], 'um draw call a mais seria um overlay');

    let writes = 0;
    const set = center.set.bind(center);
    center.set = (x, y, z) => { writes += 1; return set(x, y, z); };
    let glowWrites = 0;
    const glowSeguido = new Proxy(glow, {
        get: (target, key) => target[key],
        set: (target, key, value) => { glowWrites += 1; target[key] = value; return true; },
    });
    // O caminho do jogo por quadro: centro do voxel + brilho do lugar. Nenhum dos
    // dois cria objeto — o brilho é um número e o centro/estado são compartilhados.
    const light = { sky: 0, block: 0 };
    for (let frame = 0; frame < 600; frame += 1) {
        const hit = frame % 60 === 0 ? null : { x: frame % 8, y: 64, z: 3 };
        updateBlockSelection(center, hit);
        light.sky = hit ? (frame % 3) / 2 : 0;
        light.block = hit ? (frame % 5) / 4 : 0;
        glowSeguido.value = selectionGlowAt(hit ? light : null, (frame % 7) / 6, null, 0, 0, 0);
        assert.equal(typeof glowSeguido.value, 'number', 'o brilho é um número, não um objeto');
    }
    assert.equal(writes, 600, 'uma escrita por quadro no Vector3 compartilhado');
    assert.equal(glowWrites, 600, 'uma escrita por quadro no estado de brilho compartilhado');
    assert.deepEqual(center.toArray(), [7.5, 64.5, 3.5], 'o último quadro mandou');
    assert.ok(glow.value >= 0 && glow.value <= 1, `o brilho ficou em ${glow.value}`);

    const shader = stubShader();
    material.onBeforeCompile(shader, null);
    assert.equal(shader.uniforms.uSelectionCenter.value, center,
        'o uniform aponta para o mesmo objeto: nada é criado por quadro');
    assert.equal(shader.uniforms.uSelectionGlow.value, glow.value, 'o brilho também');
    assert.deepEqual(countDrawables(), [mesh], 'nenhuma instância nova apareceu nos 600 quadros');
    geometry.dispose();
    material.dispose();
});

