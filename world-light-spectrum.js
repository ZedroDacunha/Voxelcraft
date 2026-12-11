// Luz artificial **com cor**: o que a tocha não precisava e o cogumelo pede.
//
// Até a Etapa 1 a luz de bloco era um escalar 0..15 e o shader convertia o nível
// na curva quente âmbar (`voxelWarmLight`, em `world-lighting-effects.js`). A
// tocha, a fornalha e a lanterna de mofim continuam exatamente assim — nenhuma
// regressão visual no que já estava aprovado. O cogumelo luminoso da Etapa 2
// emite **vermelho** ou **azul**, e a parede vizinha tem de responder na cor
// certa: dois cogumelos (um de cada cor) lado a lado precisam dar magenta suave,
// nunca branco.
//
// Este módulo é a fonte única dessa conta, em JS puro, sem THREE/DOM — o mesmo
// código roda no jogo, nos testes e nas ferramentas de inspeção.
//
// ## Como os três canais viajam
//
// O nível `blockLight` (Uint8 0..15) continua sendo a **intensidade** e o mesmo
// BFS de sempre decide onde ela chega. A **cor** viaja em três bytes por célula
// (`blockLightR/G/B`, Uint8 0..254), com duas regras:
//
// - fonte quente (sem `lightSpectrum`): semeia os três canais no máximo — é o
//   `voxelWarmLight` do shader que dá a matiz âmbar, e ela só aparece onde há
//   nível. Assim tocha + tocha dá o mesmo âmbar de uma tocha só;
// - fonte colorida: semeia o próprio espectro (`LIGHT_SPECTRA`). A cor se espalha
//   **como cor** (média ponderada pela intensidade que chega), não como
//   intensidade: um vizinho com nível maior manda mais no matiz.
//
// No mesher a intensidade é lida pelo caminho de sempre (o canal `blockLight`,
// o atributo `torchInfluence` e o shader quente) e a cor entra por um atributo
// novo de 4 bytes por vértice (RGB + força), que o shader usa para trocar a
// matiz da emissão. Sem nenhuma fonte colorida na amostra, a força é 0 e o
// caminho quente é **byte a byte** o de antes.
import { BLOCKS, ID, LIGHT_SPECTRA, lightSpectrumOf } from './world-catalog.js';

/** Máximo dos canais de cor: 254, para o 255 do array zerado nunca se confundir
 * com uma cor branca de verdade (o "sem cor" é `0`). */
export const COLOR_FULL = 254;

/** Alias legível do array de cor: `[r, g, b]` em 0..`COLOR_FULL`. */
export const WARM_COLOR = Object.freeze([COLOR_FULL, COLOR_FULL, COLOR_FULL]);

/** Cor de um espectro em 0..`COLOR_FULL`, ou o branco quente se não houver. */
export function spectrumColor(spectrum, out = [0, 0, 0]) {
    // `null` significa fonte quente, não um espectro RGB a ser multiplicado.
    // Antes, WARM_COLOR passava pela conversão uma segunda vez e a tocha
    // aparecia como [64516, 64516, 64516] na tabela canônica.
    if (!spectrum) { out[0] = out[1] = out[2] = COLOR_FULL; return out; }
    const rgb = Array.isArray(spectrum) ? spectrum : (LIGHT_SPECTRA[spectrum] ?? WARM_COLOR);
    out[0] = Math.round(rgb[0] * COLOR_FULL);
    out[1] = Math.round(rgb[1] * COLOR_FULL);
    out[2] = Math.round(rgb[2] * COLOR_FULL);
    return out;
}

/**
 * A **matiz** de uma célula, 0..1 nos três canais: a cor média ao longo do raio
 * que chega, sem a intensidade.
 *
 * `weight` é a intensidade com que a amostra entra (o nível da célula); amostras
 * com peso 0 não votam. Sem nenhuma amostra, devolve branco neutro — quem chama
 * decide se isso vira "quente" (força 0) ou não.
 */
export function normalizeLightColor(r, g, b, out = [0, 0, 0]) {
    const peak = Math.max(r, g, b);
    if (!(peak > 0)) {
        out[0] = out[1] = out[2] = 1;
        return out;
    }
    out[0] = r / peak;
    out[1] = g / peak;
    out[2] = b / peak;
    return out;
}

/**
 * Saturação de uma matiz 0..1 (`max − min` sobre `max`). Serve para decidir se
 * uma amostra é **colorida** (`chroma > 0`) ou quente/neutra.
 */
export function colorChroma(rgb) {
    const peak = Math.max(rgb[0], rgb[1], rgb[2]);
    if (!(peak > 0)) return 0;
    return (peak - Math.min(rgb[0], rgb[1], rgb[2])) / peak;
}

/**
 * Combina a **matiz** de uma amostra colorida com a curva quente âmbar, na
 * proporção `strength` (0..1).
 *
 * É o miolo da transferência do shader e das partículas: `warm` é a cor âmbar já
 * calculada para a intensidade (o `voxelWarmLight` do fragmento, ou o
 * `warmLightRGB` em JS) e `tint` a matiz da célula (0..1). Em `strength = 0` a
 * saída é o âmbar puro; em `strength = 1` é o âmbar multiplicado pela matiz,
 * normalizado para o pico não estourar.
 *
 * A normalização pelo pico é o que impede o branco: vermelho + azul não somam
 * canais até 3, eles se **misturam** e o pico fica em 1 — o resultado é o magenta
 * suave, não o branco estourado.
 */
export function tintWarmLight(warm, tint, strength, out = { r: 0, g: 0, b: 0 }) {
    const t = strength > 0 ? (strength > 1 ? 1 : strength) : 0;
    const peak = Math.max(tint[0], tint[1], tint[2]) || 1;
    const tr = tint[0] / peak, tg = tint[1] / peak, tb = tint[2] / peak;
    // O âmbar carrega a intensidade; a matiz entra só no desvio da cor.
    out.r = warm.r * (1 - t) + warm.r * tr * t;
    out.g = warm.g * (1 - t) + warm.g * tg * t;
    out.b = warm.b * (1 - t) + warm.b * tb * t;
    return out;
}

/**
 * Soma de dois espectros com saturação **suave**: o pico não passa de
 * `ceiling` e a mistura preserva a matiz (é o "nunca branco" do requisito).
 *
 * Usada quando duas fontes de cores diferentes chegam ao mesmo vertex (o mesher
 * já chega aqui pela média ponderada; as partículas usam esta para compor a
 * tocha segurada com o cogumelo da mão).
 */
export function mixSpectra(a, b, weightB = 0.5, out = [0, 0, 0]) {
    const w = weightB > 0 ? (weightB > 1 ? 1 : weightB) : 0;
    const r = a[0] * (1 - w) + b[0] * w;
    const g = a[1] * (1 - w) + b[1] * w;
    const bl = a[2] * (1 - w) + b[2] * w;
    const peak = Math.max(r, g, bl);
    const scale = peak > 1 ? 1 / peak : 1;
    out[0] = r * scale;
    out[1] = g * scale;
    out[2] = bl * scale;
    return out;
}


/** Nível da fornalha acesa — o mesmo `ACTIVE_FURNACE_LIGHT` de
 * `src/world/world-constants.js`; repetido aqui para este módulo não depender
 * do pacote de constantes do jogo (ele é puro e roda nos testes e no worker). */
export const ACTIVE_FURNACE_LIGHT_SPECTRUM = 13;

/**
 * O que uma célula emite, para a propagação de cor — o **único** lugar que sabe
 * mapear bloco → luz.
 *
 * - Cogumelo vermelho/azul: o próprio nível do catálogo (6) e o espectro dele.
 *   A cor semeia o vizinho com a matiz saturada do bloco.
 * - Tocha (inclusive as variantes de parede), fornalha acesa e lanterna de
 *   mofim: o nível delas e o **branco quente** (`WARM_COLOR`). O shader aplica a
 *   curva âmbar por cima onde a cor é quente, e a luz delas fica idêntica.
 * - Tudo o mais: `null` (não ilumina).
 *
 * `burning` é o `isBurning(x, y, z)` do jogo: só a fornalha acesa emite, e a
 * emissão dela é 13 (o mesmo `ACTIVE_FURNACE_LIGHT` do laço de nível).
 */
export function blockLightSource(type, { burning = false } = {}) {
    if (!type) return null;
    if (type === ID.FURNACE) {
        return burning
            ? { light: ACTIVE_FURNACE_LIGHT_SPECTRUM, spectrum: null, rgb: WARM_COLOR }
            : null;
    }
    const block = BLOCKS[type];
    const light = block?.light ?? 0;
    if (!(light > 0)) return null;
    const spectrum = lightSpectrumOf(block);
    return { light, spectrum, rgb: spectrumColor(spectrum) };
}
