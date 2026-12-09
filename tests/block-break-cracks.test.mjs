// A rachadura de mineração: dez estágios determinísticos assados uma vez, uma
// curva contínua de opacidade que anda com `miningProgress`, pulso de golpe
// amortecido em ~90 ms, decalque do tamanho da hitbox real e cor que acompanha
// a luz do voxel mirado. Estes testes travam o contrato inteiro — inclusive o
// de não alocar nada por quadro (identidade dos objetos + contagem de escritas,
// o mesmo padrão do realce de seleção).
//
// As medidas de arte vêm do módulo (`CRACK_ART`, `CRACK_TUNING`,
// `crackStageStatsAll`): nada de constante decorada aqui.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from '../vendor/three/three.module.js';

import {
    CRACK_ART, CRACK_FRAME_PX, CRACK_SHEET_HEIGHT, CRACK_SHEET_WIDTH, CRACK_STAGES,
    bakeCrackSheet, buildCrackNetwork, crackPixel, crackSheet, crackStageStatsAll,
    getCrackTexture,
} from '../src/textures/crack-textures.js';
import {
    CRACK_FACE_NORMALS, CRACK_TUNING, crackFaceRotation, crackOpacity, crackShadeInto,
    crackShapeMode, crackStageFor, createBlockCrack,
} from '../src/world/world-block-crack.js';
import { BLOCKS, ID } from '../world-catalog.js';

const ler = caminho => readFileSync(new URL(`../${caminho}`, import.meta.url), 'utf8');

function tipoCom(campo) {
    const chave = Object.keys(BLOCKS).find(key => BLOCKS[key][campo] !== undefined);
    assert.ok(chave, `nenhum bloco com \`${campo}\` no catálogo`);
    return Number(chave);
}
const CAMA = tipoCom('bed');
const PORTA = tipoCom('door');

function montar({ readLight = null, ...resto } = {}) {
    const scene = new THREE.Scene();
    const lascas = [];
    const crack = createBlockCrack({
        THREE,
        getScene: () => scene,
        readLight,
        spawnChips: (origin, direction, type, count) => {
            lascas.push({ origin: [...origin], direction: [...direction], type, count });
        },
        ...resto,
    });
    return { scene, crack, lascas };
}
const ALVO = (x, y, z, type, nx = 0, ny = 1, nz = 0) => ({ x, y, z, type, nx, ny, nz });

// --------------------------------------------------------------- folha assada
test('a folha tem dez quadros de tile, e o assado é determinístico e singleton', () => {
    assert.equal(CRACK_STAGES, 10);
    assert.equal(CRACK_FRAME_PX, 32, 'o quadro tem o passo do atlas de blocos');
    assert.equal(CRACK_SHEET_WIDTH, CRACK_STAGES * CRACK_FRAME_PX);
    assert.equal(CRACK_SHEET_HEIGHT, CRACK_FRAME_PX);
    assert.equal(CRACK_SHEET_WIDTH % CRACK_FRAME_PX, 0, 'múltiplo exato do tile');

    const folha = crackSheet();
    assert.equal(folha, crackSheet(), 'cache singleton: a mesma folha volta');
    assert.equal(folha.data, crackSheet().data, 'os mesmos bytes, sem reassar');
    assert.equal(folha.data.length, CRACK_SHEET_WIDTH * CRACK_SHEET_HEIGHT * 4);

    // Dois assados independentes, com a mesma seed: bit a bit iguais.
    const um = bakeCrackSheet(buildCrackNetwork(folha.seed));
    const dois = bakeCrackSheet(buildCrackNetwork(folha.seed));
    assert.deepEqual(um, dois, 'seed fixa ⇒ folha idêntica');
    assert.notDeepEqual(um, bakeCrackSheet(buildCrackNetwork(folha.seed + 1)),
        'seed diferente ⇒ desenho diferente (a seed manda)');

    // Sem sorteio de sistema: a geração é toda PRNG com seed.
    assert.ok(!ler('src/textures/crack-textures.js').includes('Math.random'),
        'a textura não pode usar Math.random()');
});

test('a densidade de tinta cresce de 0 a 9: trincas finas, clivagem, bolsões', () => {
    const medidas = crackStageStatsAll();
    assert.equal(medidas.length, CRACK_STAGES);
    for (let estagio = 1; estagio < CRACK_STAGES; estagio += 1) {
        const antes = medidas[estagio - 1], depois = medidas[estagio];
        assert.ok(depois.ink >= antes.ink, `tinta regrediu de ${estagio - 1} para ${estagio}`);
        assert.ok(depois.coreInk >= antes.coreInk, `o núcleo regrediu em ${estagio}`);
        assert.ok(depois.alphaSum >= antes.alphaSum, `a soma de alfa regrediu em ${estagio}`);
    }
    // 0–2: trincas finas que não poluem o bloco.
    assert.ok(medidas[0].coverage < 0.05, 'o estágio 0 é quase invisível');
    assert.ok(medidas[2].coverage < 0.20, 'os estágios iniciais não sujam o bloco');
    // 7–9: rachadura profunda, com bolsões e fraturas nas arestas.
    assert.ok(medidas[9].coverage > 0.25, 'o estágio final é uma fratura de verdade');
    assert.ok(medidas[9].coreInk > medidas[4].coreInk * 1.4, 'o sulco abre no fim');
    // Nada visível toca a linha da aresta antes dos estágios finais; nos 8–9,
    // só pontas finas e esmaecidas — o corte guilhotinado morreu na margem.
    for (let estagio = 0; estagio <= 7; estagio += 1) {
        assert.equal(medidas[estagio].edgeLineInk, 0, `estágio ${estagio} ainda não toca a aresta`);
    }
    assert.ok(medidas[8].edgeLineInk > 0 && medidas[9].edgeLineInk > 0,
        'as fraturas finais encostam nas arestas com pontas visíveis');
    // O relevo de 1 px existe e nunca estoura o teto de arte do guia.
    for (const estagio of [2, 5, 9]) assert.ok(medidas[estagio].rimInk > 0, `sem reborde no estágio ${estagio}`);
    assert.ok(Math.max(...CRACK_ART.rim) <= 244, 'reborde abaixo do teto 245/255');
    assert.ok(medidas[9].brightest <= 244, 'nada de branco estourado na folha');
    // O núcleo é sombra, não um adesivo preto chapado: tem alfa intermediário.
    const meio = crackPixel(5, 16, 16);
    assert.ok(meio[3] > 0, 'o centro do impacto tem tinta no meio do caminho');
});

test('margem sem guilhotina: impacto centrado e pontas finas na linha do UV', () => {
    const folha = crackSheet();
    const { impactJitterPx, edgeTaper, edgeWidthMin, edgeDepthMin, coreAlpha } = CRACK_ART;
    // O impacto nasce no meio do quadro, com desvio mínimo: os ramos crescem
    // equilibrados para cima, para baixo e para os lados.
    assert.ok(Math.abs(folha.network.impact.x - CRACK_FRAME_PX / 2) <= impactJitterPx,
        'impacto descentrado no x');
    assert.ok(Math.abs(folha.network.impact.y - CRACK_FRAME_PX / 2) <= impactJitterPx,
        'impacto descentrado no y');
    const quadrantes = new Set();
    for (const ramo of folha.network.branches) {
        if (ramo.generation !== 0 || ramo.count < 2) continue;
        const a = folha.network.samples[ramo.start];
        const b = folha.network.samples[ramo.start + 1];
        quadrantes.add(`${b.x >= a.x},${b.y >= a.y}`);
    }
    assert.equal(quadrantes.size, 4, 'o leque primário cobre os quatro quadrantes');
    // A faixa de margem é a declarada (12–15% do tile) e afina quem chega nela.
    const faixa = CRACK_FRAME_PX * edgeTaper;
    assert.ok(faixa >= CRACK_FRAME_PX * 0.12 && faixa <= CRACK_FRAME_PX * 0.15,
        `faixa de margem ${faixa}px fora dos 12–15%`);
    assert.ok(edgeWidthMin < 0.5 && edgeDepthMin < 0.6, 'a ponta chega fina e esmaecida');
    // Na linha da aresta, em todos os estágios: nenhuma corrida grossa de núcleo
    // (o "corte reto abrupto") e alfa de ponta, nunca de sulco cheio.
    for (const medida of crackStageStatsAll()) {
        assert.ok(medida.edgeLineMaxRun <= 2,
            `estágio ${medida.stage}: corte de ${medida.edgeLineMaxRun} px de núcleo na aresta`);
        assert.ok(medida.edgeLineMaxAlpha / 255 <= coreAlpha * 0.65,
            `estágio ${medida.stage}: alfa ${medida.edgeLineMaxAlpha} de sulco cheio na linha da aresta`);
    }
});

test('cada quadro contém o anterior: a fratura estende, não recomeça', () => {
    const folha = crackSheet();
    // Alfa por pixel só pode crescer de um estágio para o seguinte — é o que
    // faz a progressão ler como dano acumulado.
    for (let y = 0; y < CRACK_FRAME_PX; y += 3) {
        for (let x = 0; x < CRACK_FRAME_PX; x += 3) {
            let anterior = 0;
            for (let estagio = 0; estagio < CRACK_STAGES; estagio += 1) {
                const o = (y * folha.width + estagio * CRACK_FRAME_PX + x) * 4;
                const alfa = folha.data[o + 3];
                assert.ok(alfa >= anterior - 2,
                    `pixel (${x},${y}) perdeu tinta do estágio ${estagio - 1} para ${estagio}`);
                anterior = alfa;
            }
        }
    }
});

// ------------------------------------------------------ curva contínua/pulso
test('estágio e opacidade: monotônicos em miningProgress, contínuos entre quadros', () => {
    assert.equal(crackStageFor(0), 0);
    assert.equal(crackStageFor(1), CRACK_STAGES - 1);
    let anterior = 0;
    for (let p = 0; p <= 1.0001; p += 0.01) {
        const esperado = Math.min(CRACK_STAGES - 1, Math.floor(Math.min(1, p) * CRACK_STAGES));
        assert.equal(crackStageFor(p), esperado);
        assert.ok(crackStageFor(p) >= anterior);
        anterior = crackStageFor(p);
    }
    const { opacityFloor, opacityCeiling, opacityBlend, pulseBoost } = CRACK_TUNING;
    assert.equal(crackOpacity(0, 0), opacityFloor);
    assert.equal(crackOpacity(1, 0), opacityCeiling);
    let opacidade = -1;
    for (let p = 0; p <= 1.0001; p += 0.005) {
        const valor = crackOpacity(p, 0);
        assert.ok(valor >= opacidade, `a opacidade regrediu em ${p.toFixed(3)}`);
        assert.ok(valor >= opacityFloor && valor <= opacityCeiling);
        opacidade = valor;
    }
    // A curva tem *ease*: sobe devagar no começo e alcança o linear no meio —
    // é isso que tira o degrau entre os estágios discretos.
    const em = p => opacityFloor + (opacityCeiling - opacityFloor) * p;
    assert.ok(crackOpacity(0.25, 0) < em(0.25), 'a curva entra suave (abaixo do linear)');
    assert.ok(crackOpacity(0.75, 0) > em(0.75), 'e fecha acima do linear');
    assert.ok(opacityBlend > 0 && opacityBlend < 1, 'o peso do ease está declarado');
    // Pulso: reforço transitório de opacidade, sempre dentro do teto.
    assert.ok(crackOpacity(0.4, 1) > crackOpacity(0.4, 0));
    assert.ok(crackOpacity(0.4, 1) <= opacityCeiling);
    assert.ok(pulseBoost > 0);
});

test('o pulso de golpe decai em ~90 ms e some; a micro-escala acompanha', () => {
    const { scene, crack } = montar();
    crack.setTarget(ALVO(4, 70, 8, ID.STONE));
    crack.setProgress(0.45);
    crack.update(1 / 60);
    assert.ok(crack.visible);
    const escalaQuieta = crack.mesh.scale.x;
    crack.strike(1);
    assert.ok(crack.pulse > 0.9, 'o golpe carrega o pulso');
    crack.update(1 / 60);
    assert.ok(crack.mesh.scale.x > escalaQuieta, 'o pulso dá micro-escala na caixa');
    assert.ok(crack.material.opacity > crackOpacity(0.45, 0), 'e reforça a opacidade');
    for (let quadro = 0; quadro < 60; quadro += 1) crack.update(1 / 60);
    assert.equal(crack.pulse, 0, 'depois de ~1 s o pulso zera (τ ≈ 90 ms)');
    assert.equal(crack.mesh.scale.x, escalaQuieta, 'e a caixa volta ao tamanho da hitbox');
    assert.equal(scene.children.length, 1);
});

// ------------------------------------------------------------- reset imediato
test('interromper, trocar de bloco ou zerar o progresso esconde na hora', () => {
    const { crack } = montar();
    crack.setTarget(ALVO(4, 70, 8, ID.STONE));
    crack.setProgress(0.6);
    crack.update(1 / 60);
    assert.ok(crack.visible && crack.material.opacity > 0);

    // Soltou o botão / quebrou: clear() zera já, sem esperar o próximo quadro.
    crack.clear();
    assert.equal(crack.visible, false);
    assert.equal(crack.material.opacity, 0);
    assert.equal(crack.progress, 0);

    // Trocou de bloco: a caixa acompanha a célula nova no mesmo quadro.
    crack.setTarget(ALVO(4, 70, 8, ID.STONE));
    crack.setProgress(0.3);
    crack.update(1 / 60);
    const antes = crack.mesh.position.x;
    crack.setTarget(ALVO(9, 71, 2, ID.STONE));
    crack.setProgress(0.3);
    crack.update(1 / 60);
    assert.equal(crack.mesh.position.x, 9.5);
    assert.notEqual(crack.mesh.position.x, antes);

    // Progresso zero (mineração que ainda não começou) não desenha nada.
    crack.setProgress(0);
    crack.update(1 / 60);
    assert.equal(crack.visible, false);

    // setTarget(null) também é reset.
    crack.setTarget(ALVO(4, 70, 8, ID.STONE));
    crack.setProgress(0.2);
    crack.update(1 / 60);
    crack.setTarget(null);
    assert.equal(crack.visible, false);
});

// ------------------------------------------------------------------ hitboxes
test('o decalque veste a hitbox real: cubo, cama, porta, cone — e some no que não tem volume', () => {
    assert.equal(crackShapeMode(ID.STONE), 'cube');
    assert.equal(crackShapeMode(ID.DIRT), 'cube');
    assert.equal(crackShapeMode(CAMA), 'shapes');
    assert.equal(crackShapeMode(PORTA), 'shapes');
    assert.equal(crackShapeMode(ID.STALACTITE), 'speleothem');
    assert.equal(crackShapeMode(ID.TORCH), 'hide');
    assert.equal(crackShapeMode(ID.WATER), 'hide');

    const { crack } = montar();
    // Cubo: um bloco inteiro, com o inset declarado.
    crack.setTarget(ALVO(1, 64, 2, ID.STONE));
    crack.setProgress(0.5);
    crack.update(1 / 60);
    assert.ok(Math.abs(crack.mesh.scale.y - (1 + CRACK_TUNING.overlayInset * 2)) < 1e-9);

    // Cama: baixa e comprida, não um cubo.
    crack.setTarget(ALVO(5, 64, 5, CAMA, 0, 1, 0));
    crack.update(1 / 60);
    const alturaCama = crack.mesh.scale.y;
    // A cama tem colchão, travesseiro e cabeceira: ~0,75 bloco de altura, e o
    // decalque cobre exatamente isso — nem o cubo cheio, nem uma tábua.
    assert.ok(alturaCama > 0.5 && alturaCama < 1 - CRACK_TUNING.overlayInset,
        `cama não é um cubo (scale.y=${alturaCama})`);
    assert.ok(crack.mesh.position.y < 64.5, 'o centro desce para a altura da cama');

    // Porta: fina no eixo da folha.
    crack.setTarget(ALVO(7, 64, 7, PORTA, 1, 0, 0));
    crack.update(1 / 60);
    const fina = Math.min(crack.mesh.scale.x, crack.mesh.scale.z);
    assert.ok(fina < 0.25, `porta é uma folha fina (menor eixo=${fina})`);
    assert.ok(Math.max(crack.mesh.scale.x, crack.mesh.scale.z) > 0.9, 'e cobre a célula toda no outro eixo');

    // Tocha: sem volume para rachar, nada desenha.
    crack.setTarget(ALVO(3, 64, 3, ID.TORCH));
    crack.setProgress(0.5);
    crack.update(1 / 60);
    assert.equal(crack.visible, false);
});

test('estalactite: o decalque usa o mesmo roll do render, do teto para baixo', () => {
    const template = {
        kind: 'stalactite',
        height: 1.0,
        boxes: [
            { min: [0.25, 0.0, 0.25], max: [0.75, 0.2, 0.75] },
            { min: [0.35, 0.2, 0.35], max: [0.65, 1.0, 0.65] },
        ],
    };
    const roll = { template, scale: [1.1, 0.9, 1.1], quadrant: 1 };
    const chamadas = [];
    const { crack } = montar({
        speleothemRoll: (x, y, z, type) => {
            chamadas.push([x, y, z, type]);
            return { roll, baseY: y };
        },
    });
    crack.setTarget(ALVO(12, 40, 12, ID.STALACTITE, 0, -1, 0));
    crack.setProgress(0.5);
    crack.update(1 / 60);
    assert.equal(chamadas.length, 1, 'o roll é consultado uma vez por alvo');
    // Vão em Y: a estalactite ocupa 1−altura..1 escalado por 0,9 — do teto p/ baixo.
    const y0 = (1 - 1.0) * 0.9, y1 = (1 - 0.0) * 0.9;
    assert.ok(Math.abs(crack.mesh.scale.y - (y1 - y0 + CRACK_TUNING.overlayInset * 2)) < 1e-9);
    assert.ok(Math.abs(crack.mesh.position.y - (40 + (y0 + y1) / 2)) < 1e-9);
    // Largura do anel mais largo (0,75−0,25) × micro-escala 1,1.
    assert.ok(Math.abs(crack.mesh.scale.x - ((0.75 - 0.25) * 1.1 + CRACK_TUNING.overlayInset * 2)) < 1e-9);
    // O segundo alvo na mesma célula não reconsulta o roll.
    crack.setTarget(ALVO(12, 40, 12, ID.STALACTITE, 1, 0, 0));
    assert.equal(chamadas.length, 1);
});

test('prioridade sobre a moldura de seleção: polygonOffset −3 e renderOrder próprio', () => {
    assert.equal(CRACK_TUNING.polygonOffset, -3, 'o viés de profundidade pedido');
    const { scene, crack } = montar();
    crack.setTarget(ALVO(2, 64, 2, ID.STONE));
    crack.setProgress(0.5);
    crack.update(1 / 60);
    assert.equal(crack.material.polygonOffset, true);
    assert.equal(crack.material.polygonOffsetFactor, CRACK_TUNING.polygonOffset);
    assert.equal(crack.material.polygonOffsetUnits, CRACK_TUNING.polygonOffset);
    assert.equal(crack.mesh.renderOrder, CRACK_TUNING.renderOrder);
    assert.ok(crack.mesh.renderOrder > 0,
        'dentro do passe transparente, compõe depois do terreno opaco da seleção');
    assert.equal(scene.children.length, 1);
});

// ---------------------------------------------------------------------- luz
test('a cor acompanha skyLight+blockLight: breu escurece, tocha esquenta sem estourar', () => {
    let luz = { sky: 0, block: 0 };
    const { crack } = montar({ readLight: (x, y, z, out) => { out.sky = luz.sky; out.block = luz.block; } });
    const alvo = ALVO(2, 20, 2, ID.STONE, 0, 1, 0);
    crack.setTarget(alvo);
    crack.setProgress(0.5);
    const converge = () => { for (let quadro = 0; quadro < 120; quadro += 1) crack.update(1 / 60); };

    // Caverna no breu: a sombra mínima do voxel — rachadura não brilha no escuro.
    converge();
    assert.ok(Math.abs(crack.material.color.g - 0.18) < 1e-3, `breu: ${crack.material.color.g}`);

    // Sol a pino: neutro cheio.
    luz = { sky: 1, block: 0 };
    converge();
    assert.ok(Math.abs(crack.material.color.g - 1) < 1e-3);

    // Noite: o fator solar entra só no céu.
    luz = { sky: 0.18, block: 0 };
    converge();
    assert.ok(Math.abs(crack.material.color.g - (0.18 + 0.18 * 0.82)) < 1e-3);

    // Tocha: calor no vermelho, frio no azul, e nada acima do teto de arte.
    luz = { sky: 0.05, block: 0.72 };
    converge();
    const { r, g, b } = crack.material.color;
    assert.ok(r > g && g > b, `tocha esquenta: ${r},${g},${b}`);
    assert.ok(Math.max(r, g, b) <= CRACK_TUNING.lightCeiling + 1e-9, 'sem branco estourado');

    // A fórmula é a dos blocos em queda, lida do módulo.
    const saida = {};
    crackShadeInto(0.05, 0.72, saida);
    assert.ok(Math.abs(saida.r - r) < 1e-9);
});

test('600 quadros não alocam: o laço só escreve nos objetos que já existem', () => {
    const luz = { sky: 0.6, block: 0.2 };
    const { scene, crack } = montar({ readLight: (x, y, z, out) => { out.sky = luz.sky; out.block = luz.block; } });
    const { mesh, material } = crack;
    const textura = material.map;
    const cor = material.color;
    const uv = mesh.geometry.attributes.uv;
    crack.setTarget(ALVO(6, 66, 6, ID.STONE));
    crack.setProgress(0.35);
    crack.update(1 / 60);

    const escritas = { cor: 0, posicao: 0, escala: 0 };
    const setRGB = cor.setRGB.bind(cor);
    cor.setRGB = (r, g, b) => { escritas.cor += 1; return setRGB(r, g, b); };
    const setPosition = mesh.position.set.bind(mesh.position);
    mesh.position.set = (x, y, z) => { escritas.posicao += 1; return setPosition(x, y, z); };
    const setScale = mesh.scale.set.bind(mesh.scale);
    mesh.scale.set = (x, y, z) => { escritas.escala += 1; return setScale(x, y, z); };

    for (let quadro = 0; quadro < 600; quadro += 1) {
        crack.setProgress(0.2 + (quadro % 50) / 100);
        if (quadro % 30 === 0) crack.strike(1);
        crack.update(1 / 60);
    }
    assert.equal(escritas.cor, 600, 'uma escrita de cor por quadro, no Color compartilhado');
    assert.equal(escritas.posicao, 600);
    assert.equal(escritas.escala, 600);
    assert.equal(crack.mesh, mesh, 'o mesh não foi trocado');
    assert.equal(crack.mesh.geometry.attributes.uv, uv, 'nem o atributo de UV');
    assert.equal(material.map, textura, 'nem a textura');
    assert.equal(mesh.material, material);
    assert.equal(scene.children.length, 1, 'nenhum objeto extra entrou na cena');
    // Trocar de alvo reescreve o UV no lugar (rotação por bloco+face), sem nova geometria.
    const girosDe = (x) => CRACK_FACE_NORMALS.map((normal, face) => crackFaceRotation(x, 66, 6, face));
    let vizinho = null;
    for (let dx = 1; dx <= 8 && vizinho === null; dx += 1) {
        if (girosDe(6 + dx).some((giro, face) => giro !== girosDe(6)[face])) vizinho = 6 + dx;
    }
    assert.ok(vizinho !== null, 'existe vizinho com rotação diferente');
    const uvAntes = Float32Array.from(uv.array);
    crack.setTarget(ALVO(vizinho, 66, 6, ID.STONE));
    assert.equal(crack.mesh.geometry.attributes.uv, uv);
    assert.notDeepEqual(Float32Array.from(uv.array), uvAntes, 'a rotação discreta mudou com o bloco');
});

test('rotação discreta de UV: determinística por (bloco, face), variada entre vizinhos', () => {
    for (const face of [0, 1, 2, 3, 4, 5]) {
        const giro = crackFaceRotation(3, 64, 9, face);
        assert.ok(giro >= 0 && giro <= 3);
        assert.equal(giro, crackFaceRotation(3, 64, 9, face), 'mesma entrada, mesma rotação');
    }
    const vistos = new Set();
    for (let x = 0; x < 8; x += 1) for (let z = 0; z < 8; z += 1) vistos.add(crackFaceRotation(x, 64, z, 0));
    assert.ok(vistos.size >= 3, 'blocos vizinhos não mostram a fratura carimbada');
    assert.equal(CRACK_FACE_NORMALS.length, 6);
});

// ------------------------------------------------------- lascas de cada golpe
test('cada golpe cospe 2–3 lascas da face atingida, alternando', () => {
    const { crack, lascas } = montar();
    crack.setTarget(ALVO(4, 70, 8, ID.STONE, 0, 1, 0));
    crack.setProgress(0.4);
    crack.update(1 / 60);
    crack.strike(1);
    crack.strike(1);
    crack.strike(1);
    assert.equal(lascas.length, 3);
    assert.deepEqual(lascas.map(l => l.count), [CRACK_TUNING.chipCount, CRACK_TUNING.chipCount + 1, CRACK_TUNING.chipCount]);
    for (const lasca of lascas) {
        assert.equal(lasca.type, ID.STONE);
        assert.deepEqual(lasca.direction, [0, 1, 0], 'a lasca sai pela normal da face');
        // Nasce meio voxel acima do centro + o deslocamento declarado.
        assert.ok(Math.abs(lasca.origin[1] - (70.5 + 0.5 + CRACK_TUNING.chipOffset)) < 1e-9);
    }
    // Sem progresso não há golpe que valha.
    crack.clear();
    crack.strike(1);
    assert.equal(lascas.length, 3);
});

// ---------------------------------------------------------------- empacotamento
test('módulos novos no importmap, no service worker e no jogo', () => {
    const html = ler('index.html');
    const inicio = html.indexOf('<script type="importmap">') + '<script type="importmap">'.length;
    const importmap = JSON.parse(html.slice(inicio, html.indexOf('</script>', inicio)));
    for (const arquivo of ['src/world/world-block-crack.js', 'src/textures/crack-textures.js']) {
        assert.ok(importmap.imports[`./${arquivo}`], `${arquivo} fora do importmap`);
    }
    const sw = ler('service-worker.js');
    for (const arquivo of ['src/world/world-block-crack.js', 'src/textures/crack-textures.js', 'tools/rachaduras-preview.html']) {
        assert.ok(sw.includes(arquivo), `${arquivo} fora do MINIMUM_SHELL`);
    }
    assert.match(sw, /const CACHE_VERSION = 'v\d+';/);
    const jogo = ler('src/core/game.js');
    assert.match(jogo, /createBlockCrack\(/, 'o jogo monta o decalque pelo módulo novo');
    assert.match(jogo, /blockCrack\?\.strike\(strikes\)/, 'o golpe do braço avisa a rachadura');
    assert.match(jogo, /updateCrackVisual\(dt\)/, 'o quadro avança pulso, luz e opacidade');
    // O guia de arte ganhou a seção das rachaduras.
    assert.match(ler('GUIA-DE-ARTE.md'), /rachadura/i);
});

test('a textura do jogo é DataTexture Nearest, sem mipmap e sem vazar entre quadros', () => {
    const textura = getCrackTexture(THREE);
    assert.equal(textura, getCrackTexture(THREE), 'singleton por THREE');
    assert.equal(textura.magFilter, THREE.NearestFilter);
    assert.equal(textura.minFilter, THREE.NearestFilter);
    assert.equal(textura.generateMipmaps, false);
    assert.equal(textura.flipY, false, 'a linha 0 dos bytes é o v=0');
    assert.equal(textura.wrapS, THREE.ClampToEdgeWrapping);
    assert.equal(textura.image.width, CRACK_SHEET_WIDTH);
});
