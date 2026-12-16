// Destaque do bloco mirado: um passe no shader do próprio terreno.
//
// Não existe caixa, não existe `LineSegments` de contorno e não existe material
// transparente por cima do mundo — o destaque é um patch instalado por
// `configureBlockSelection` nos materiais que já desenham o terreno (chunk,
// recorte, modelo da tocha colocada e, sem branco por cima, o capim). Por quadro
// o jogo só escreve num `Vector3` compartilhado (`updateBlockSelection`) e num
// número (`selectionGlowAt`): zero draw call, zero material, zero alocação.
//
// Revisão de 9 de dezembro ([[MELHORIA-20261209-selecao-bloco-discreta]]): o véu
// era **branco e constante** (7% no miolo, 34% na aresta). Como `MeshBasicMaterial`
// e companhia ignoram as luzes da cena — e o `mix` acontece já no espaço de saída,
// depois de `#include <colorspace_fragment>` —, esse branco somava o mesmo tanto
// de 8 bits numa parede ensolarada e numa pedra no breu: na caverna fechada a
// face de 26/255 virava 103/255 na aresta, um cubo cinza aceso onde o mundo não
// tem luz nenhuma. Agora o peso é um **véu de 1,5–2,5%** no miolo e um **contorno
// capilar de 13–18%** na faixa das arestas, e os dois — junto com a cor alvo do
// `mix` — são atenuados pelo brilho real do lugar onde o bloco está
// (`selectionGlowAt`): no breu o alvo da mistura é um **cinza-ardósia** neutro,
// não branco, então o destaque delimita a célula sem acendê-la.

import { clamp01 } from './world-math.js';
import { heldTorchWarmthAt, lightLevelOrZero } from './world-particle-lighting.js';

// Coordenada do centro do voxel apontado. Y negativo fica fora do mundo.
export function updateBlockSelection(center, hit) {
    if (hit) center.set(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
    else center.set(0, -2, 0);
}

/**
 * Véu do miolo da face, sob sol (faixa de projeto **0,015–0,03** pedida para o
 * preenchimento): 2,5% de tinta sobre a textura deixam ~97,5% da cor, da cor de
 * vértice e da luz do bloco intactas. É o valor que o destaque atinge no lugar
 * mais claro do mundo; no breu ele cai para `BLOCK_SELECTION_FILL_DARK`.
 */
export const BLOCK_SELECTION_FILL = 0.025;

/** Piso do véu no escuro (caverna fechada, noite sem tocha): 1,5%. */
export const BLOCK_SELECTION_FILL_DARK = 0.015;

/**
 * Contorno traçado na faixa colada às arestas do voxel, sob sol (faixa de projeto
 * **0,12–0,18**): é ele que segura a leitura do alvo, e mesmo assim é uma linha
 * capilar — metade do que era antes desta revisão, quando a moldura branca
 * dominava a silhueta do bloco.
 */
export const BLOCK_SELECTION_EDGE = 0.18;

/** Piso do contorno no escuro: 13%, abaixo dos 14% do teto pedido para o breu. */
export const BLOCK_SELECTION_EDGE_DARK = 0.13;

/**
 * Espessura do contorno em fração de bloco: 4% da face, o que dá ~4 px a quatro
 * blocos e ~2 px no limite do alcance — fino de perto, visível de longe, sem
 * engrossar a caixa nem inflar a geometria do voxel. Inalterada: o que esta
 * revisão corta é a opacidade, não a largura.
 */
export const BLOCK_SELECTION_EDGE_WIDTH = 0.04;

/**
 * Teto de arte do GUIA-DE-ARTE §13.2 (245/255) já no espaço de saída: a tinta do
 * destaque cede lugar ao detalhe em vez de estourar areia no sol, lã branca e
 * vidro. O limite é calculado contra o canal mais forte **da tinta**, não contra
 * o branco — no breu a tinta é mais escura que a superfície e o headroom não
 * corta nada (misturar para baixo não estoura).
 */
export const BLOCK_SELECTION_CEILING = 245 / 255;

/**
 * Cor do destaque no **breu**: cinza-ardósia neutro e frio (faixa pedida
 * `#68707c`–`#7a8390`). Substitui o branco puro onde não há luz, que era o que
 * fazia o voxel mirado parecer aceso dentro da caverna.
 */
export const BLOCK_SELECTION_TINT_DARK = 0x717a86;

/** Cor do destaque sob sol: branco, mas só com o brilho do lugar em 1. */
export const BLOCK_SELECTION_TINT_BRIGHT = 0xffffff;

/**
 * Capim e folhagem (`preserveTint`) não recebem tinta por cima — o branco mata a
 * saturação do verde ([[BUG-20261205-iluminacao-grama-e-capim]]). O ramo segue
 * com o ganho de brilho de [[MELHORIA-20261208-opacidade-selecao-bloco]]: à noite
 * ele incide sobre um tufo que renderiza perto de 10/255, então move 1–2 níveis e
 * não há o que atenuar.
 */
export const BLOCK_SELECTION_GRASS_GAIN = 1.10;

/**
 * Brilho assumido por quem não injeta o próprio estado (ferramentas de inspeção e
 * testes antigos): dia pleno, o caso em que o teto de arte mais trabalha. O jogo
 * cria o seu com `createSelectionGlow` e o escreve a cada quadro.
 */
export const BLOCK_SELECTION_GLOW_DEFAULT = 1;

// Estado compartilhado do brilho do destaque. É o `value` de um uniform: todos os
// materiais patched apontam para o **mesmo** objeto, então uma escrita por quadro
// vale para o chunk, o recorte, a tocha colocada e o capim.
const defaultGlow = Object.freeze({ value: BLOCK_SELECTION_GLOW_DEFAULT });

/** Cria o estado de brilho do destaque para o dono do mundo (um por jogo). */
export function createSelectionGlow(value = BLOCK_SELECTION_GLOW_DEFAULT) {
    return { value: unitOrZero(value) };
}

/** Número em 0..1; o que não é finito vira 0 — o destaque falha para o escuro. */
function unitOrZero(value) {
    const n = Number(value);
    return Number.isFinite(n) ? clamp01(n) : 0;
}

// Canais 0..1 da tinta escura, já no espaço de saída (o `mix` do shader acontece
// depois de `#include <colorspace_fragment>`, então hex/255 é a conta certa — a
// mesma do teto de arte).
const TINT_DARK_RGB = Object.freeze({
    r: ((BLOCK_SELECTION_TINT_DARK >> 16) & 255) / 255,
    g: ((BLOCK_SELECTION_TINT_DARK >> 8) & 255) / 255,
    b: (BLOCK_SELECTION_TINT_DARK & 255) / 255,
});
const TINT_BRIGHT_RGB = Object.freeze({
    r: ((BLOCK_SELECTION_TINT_BRIGHT >> 16) & 255) / 255,
    g: ((BLOCK_SELECTION_TINT_BRIGHT >> 8) & 255) / 255,
    b: (BLOCK_SELECTION_TINT_BRIGHT & 255) / 255,
});

/**
 * Brilho 0..1 do lugar onde está o bloco mirado — o fator que atenua a cor e a
 * opacidade do destaque.
 *
 * - `light` são os níveis **normalizados** do voxel de ar encostado na face mirada
 *   (`sampleVoxelLight` com o `readObjectLight` do jogo). A célula sólida em si
 *   quase sempre guarda 0, então quem responde é o ar do lado de fora da face, que
 *   é exatamente o que o olho vê iluminando o alvo;
 * - `day` é o fator solar do céu (`worldSky.day`, de [[world-sky.js]]): o
 *   `skyLight` do voxel é estático, e sem ele um campo aberto à noite contaria
 *   como dia — a mesma armadilha de
 *   [[BUG-20261209-particulas-claras-caverna-fechada]];
 * - `held` é o retrato da tocha segurada (`readParticleHeldLight`) e `x/y/z` o
 *   centro do voxel mirado: a tocha da mão entra pela atenuação calibrada de
 *   [[world-point-lights.js]], com a guarda estrita (sem tocha acesa e ativa, 0).
 *
 * A composição dos dois canais é o `screen` do avatar
 * ([[player-lighting.js]]): céu e calor não somam energia sem limite. Leitura
 * ausente, fora de 0..1 ou ainda não propagada vira 0 (`lightLevelOrZero`) — o
 * destaque nunca acende por falta de dado.
 */
export function selectionGlowAt(light, day, held = null, x = 0, y = 0, z = 0) {
    const sky = lightLevelOrZero(light?.sky) * unitOrZero(day);
    const warm = Math.max(lightLevelOrZero(light?.block), heldTorchWarmthAt(held, x, y, z));
    return clamp01(1 - (1 - sky) * (1 - warm));
}

// Saída reutilizada de `selectionWeightsAt`: o laço de inspeção não aloca.
const weightScratch = { glow: 0, fill: 0, edge: 0, r: 1, g: 1, b: 1, gain: 1 };

/**
 * Números que o shader usa para um dado brilho: véu do miolo, peso do contorno,
 * tinta (canais 0..1 no espaço de saída) e o ganho do capim. São as **mesmas**
 * constantes que viram literais no GLSL, então testes e ferramentas leem o valor
 * efetivo em vez de decorar o próprio.
 */
export function selectionWeightsAt(glow, out = weightScratch) {
    const k = unitOrZero(glow);
    out.glow = k;
    out.fill = BLOCK_SELECTION_FILL_DARK + (BLOCK_SELECTION_FILL - BLOCK_SELECTION_FILL_DARK) * k;
    out.edge = BLOCK_SELECTION_EDGE_DARK + (BLOCK_SELECTION_EDGE - BLOCK_SELECTION_EDGE_DARK) * k;
    out.r = TINT_DARK_RGB.r + (TINT_BRIGHT_RGB.r - TINT_DARK_RGB.r) * k;
    out.g = TINT_DARK_RGB.g + (TINT_BRIGHT_RGB.g - TINT_DARK_RGB.g) * k;
    out.b = TINT_DARK_RGB.b + (TINT_BRIGHT_RGB.b - TINT_DARK_RGB.b) * k;
    out.gain = BLOCK_SELECTION_GRASS_GAIN;
    return out;
}

/**
 * Instala o passe do destaque num material do terreno.
 *
 * `glow` é o estado compartilhado de brilho (`createSelectionGlow`); sem ele vale
 * o padrão de dia pleno. `transformed` marca modelos com rotação/escala (a tocha
 * colocada) e `preserveTint` o capim, que recebe ganho de brilho em vez de tinta.
 */
export function configureBlockSelection(material, center, transformed = false, preserveTint = false, glow = defaultGlow) {
    const compile = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    material.customProgramCacheKey = () => key + (transformed ? '-block-selection-model-v4' : '-block-selection-v4') + (preserveTint ? '-tint' : '');
    // Literais com casas fixas para o GLSL bater com as constantes exportadas.
    const fillDark = BLOCK_SELECTION_FILL_DARK.toFixed(4), fill = BLOCK_SELECTION_FILL.toFixed(4);
    const edgeDark = BLOCK_SELECTION_EDGE_DARK.toFixed(4), edge = BLOCK_SELECTION_EDGE.toFixed(4);
    const margin = (0.5 - BLOCK_SELECTION_EDGE_WIDTH).toFixed(4);
    const width = BLOCK_SELECTION_EDGE_WIDTH.toFixed(4);
    const ceiling = BLOCK_SELECTION_CEILING.toFixed(4);
    const tintDark = `vec3(${TINT_DARK_RGB.r.toFixed(4)}, ${TINT_DARK_RGB.g.toFixed(4)}, ${TINT_DARK_RGB.b.toFixed(4)})`;
    const tintBright = `vec3(${TINT_BRIGHT_RGB.r.toFixed(4)}, ${TINT_BRIGHT_RGB.g.toFixed(4)}, ${TINT_BRIGHT_RGB.b.toFixed(4)})`;
    // Peso e tinta por fragmento, atenuados pelo brilho do lugar. O maior eixo de
    // |offset| é o da normal da face visível (ela mora na divisa da célula);
    // descontá-lo faz o contorno correr só ao longo das arestas, em vez de pintar
    // a face inteira. O headroom é medido contra a tinta: misturar para baixo
    // (superfície mais clara que o cinza-ardósia) não tem o que limitar.
    const weightFn = `vec3 blockSelectionTint(float selK) {
    return mix(${tintDark}, ${tintBright}, selK);
}
float blockSelectionWeight(vec3 selOffset, vec3 selColor, vec3 selTint, float selK) {
    vec3 selExcess = max(abs(selOffset) - vec3(${margin}), 0.0);
    float selBand = selExcess.x + selExcess.y + selExcess.z - max(selExcess.x, max(selExcess.y, selExcess.z));
    float selFill = mix(${fillDark}, ${fill}, selK);
    float selEdge = mix(${edgeDark}, ${edge}, selK);
    float selWash = max(selFill, min(selEdge, selBand * selEdge / ${width}));
    float selTop = max(selTint.r, max(selTint.g, selTint.b));
    float selBright = max(selColor.r, max(selColor.g, selColor.b));
    float selSpan = selTop - selBright;
    if (selSpan <= 0.0) return selWash;
    return min(selWash, max(0.0, (${ceiling} - selBright) / selSpan));
}`;
    material.onBeforeCompile = function (shader, renderer) {
        compile.call(this, shader, renderer);
        shader.uniforms.uSelectionCenter = { value: center };
        shader.uniforms.uSelectionGlow = glow;
        shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
uniform vec3 uSelectionCenter;
varying vec3 vSelectionOffset;`).replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
    // A raiz identifica o tufo inteiro, inclusive a ponta deslocada pelo vento.
    vSelectionOffset = modelMatrix[3].xyz - uSelectionCenter + instanceMatrix[3].xyz + vec3(0.0, 0.5, 0.0);
#else
    // Uma face na divisa pertence ao bloco atrás da sua normal.
    vSelectionOffset = (modelMatrix[3].xyz - uSelectionCenter) + ${transformed ? 'mat3(modelMatrix) * (position - normal * 0.0001)' : 'position - normal * 0.0001'};
#endif`);
        // O destaque é um passe no shader do próprio terreno: nada é desenhado por
        // cima, então não há malha, material transparente nem draw call extra.
        const note = preserveTint
            ? '    // Capim e folhagem: só um ganho de brilho, sem tinta por cima —\n    // o verde natural do tufo não pode ser lavado pelo destaque.'
            : `    // Véu de ${fillDark}–${fill} no miolo da face, subindo a ${edgeDark}–${edge}\n    // só na faixa das arestas, e tinta que vai do cinza-ardósia (${BLOCK_SELECTION_TINT_DARK.toString(16)})\n    // no breu ao branco sob sol: a textura, a cor de vértice e a luz do bloco\n    // continuam legíveis, e o alvo não parece aceso onde não há luz.`;
        const body = preserveTint
            ? `gl_FragColor.rgb *= ${BLOCK_SELECTION_GRASS_GAIN.toFixed(2)};`
            : `float selK = clamp(uSelectionGlow, 0.0, 1.0);
        vec3 selTint = blockSelectionTint(selK);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, selTint, blockSelectionWeight(vSelectionOffset, gl_FragColor.rgb, selTint, selK));`;
        shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
uniform float uSelectionGlow;
varying vec3 vSelectionOffset;${preserveTint ? '' : '\n' + weightFn}`).replace('#include <colorspace_fragment>', `#include <colorspace_fragment>
${note}
    if (all(lessThan(abs(vSelectionOffset), vec3(0.5)))) {
        ${body}
    }`);
    };
}
