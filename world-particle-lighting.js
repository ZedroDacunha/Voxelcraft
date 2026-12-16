// Luz das partículas de quebra e das lascas de batida.
//
// O farelo do mundo é desenhado com `MeshBasicMaterial` — um programa sem luzes:
// nem a `HemisphereLight`/`DirectionalLight` da cena ([[world-sky.js]]) nem a
// `PointLight` da tocha da mão ([[world-point-lights.js]]) chegam nele. Isso é de
// propósito (nenhuma luz global vaza para dentro de uma caverna fechada), mas
// cobra um preço: **toda** a iluminação tem de ser calculada aqui e escrita na
// cor do fragmento.
//
// A conta espelha o que o terreno faz, termo a termo, para o estilhaço ler como
// um pedaço daquele bloco e não como um brilho solto:
//
// 1. **Canal celeste** — `world-mesher.js` grava em cada vértice
//    `vColor = ao * (0.18 + skyLight * 0.82)` e o material é Lambert, então a
//    parede termina em `albedo × vColor × irradiância / π` (`BRDF_Lambert` do
//    three r160 é `RECIPROCAL_PI * diffuseColor`). Um fragmento solto não tem AO
//    de canto (ao = 1) e gira no ar, então a irradiância é a média das
//    orientações: hemisférica no meio do caminho entre chão e céu, e o sol/lua
//    com o peso do hemisfério visível. `sceneAmbientInto` lê as **luzes reais da
//    cena** — nada de segunda paleta: chuva, mergulho, tempestade e o ciclo
//    inteiro já estão nos valores que o céu escreveu nelas;
// 2. **Canal quente** — `blockLight` do voxel (tochas colocadas, fornalhas,
//    blocos emissivos) pela curva âmbar do projeto (`warmLightRGB`, a tradução JS
//    de `voxelWarmLight`: #ffcf87 → #f2994a), modulada pelo tremor sutil das
//    chamas (`torchFlickerAt`). É o mesmo emissivo que o terreno soma em
//    `totalEmissiveRadiance += albedo * (0.86 * voxelWarmLight(...))` — por isso
//    entra **somado**, não multiplicado, e independe do sol;
// 3. **Tocha segurada** — a candela tremulante da PointLight da mão atenuada pela
//    distância até o fragmento, composta com o canal 2 pelo mesmo `screen` do
//    avatar ([[player-lighting.js]]): lascas voando à frente do jogador são
//    iluminadas pela própria tocha, mesmo numa caverna sem tocha na parede.
//
// Regra da casa: nada aqui aloca. Todas as funções escrevem num `out` fornecido
// pelo chamador e o devolvem. E nada aqui inventa luz: sem leitura de voxel e sem
// luzes da cena, a resposta é escuridão — nunca um fallback diurno.

import { clamp01 } from './world-math.js';
import { torchFlickerAt, warmLightRGB, WARM_LIGHT_WEIGHT } from './world-lighting-effects.js';
import { tintWarmLight } from './world-light-spectrum.js';
import { heldLightAttenuation, heldLightWarmth } from './world-point-lights.js';

/** `BRDF_Lambert` do three r160: `RECIPROCAL_PI * diffuseColor`. */
const RECIPROCAL_PI = 1 / Math.PI;

/**
 * Números de projeto da luz das partículas. Tudo o que os testes conferem vem
 * daqui — nada decorado do outro lado.
 */
export const PARTICLE_LIGHT_TUNING = Object.freeze({
    /** Piso e vão do canal celeste: **os mesmos do mesher** (`world-mesher.js`:
     * `base = ao * (0.18 + sky * 0.82)`) e do decalque (`crackShadeInto`). Um
     * fragmento solto não tem canto para ocluir, então `ao = 1`. */
    skyFloor: 0.18,
    skySpan: 0.82,
    /** Irradiância média de um cubo que gira no ar: a hemisférica fica no meio do
     * caminho entre o chão e o céu (a média de `0.5·dotNL + 0.5` nas seis faces é
     * exatamente 0.5) e o sol/lua entra com o peso do hemisfério visível. */
    hemiMix: 0.5,
    sunWeight: 0.5,
    /** Peso do emissivo quente: o `0.86` do shader de objetos e do terreno. */
    warmWeight: WARM_LIGHT_WEIGHT,
    /** Teto de brilho. Acima dele os três canais escalam juntos: a matiz
     * (o calor da tocha) se preserva em vez de estourar em branco — a mesma
     * saída de `CRACK_TUNING.lightCeiling` no decalque. */
    ceiling: 1.0,
    /** Intervalo de reamostragem do voxel, em segundos. A cor final é refeita a
     * cada quadro; o que fica em cache é a leitura dos 8 cantos do voxel, que só
     * precisa repetir quando a partícula muda de voxel ou o mundo reluz de novo
     * (tocha colocada/quebrada, propagação regional depois da quebra). */
    resampleInterval: 1 / 12,
});

// As seis faces do voxel, para a amostragem de nascimento. `Int8Array` de módulo:
// o laço não cria array nenhum.
const FACE_OFFSETS = new Int8Array([1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1]);

/** Número utilizável: finito e não negativo. Tudo o mais (NaN, Infinity, `null`,
 * leitura ainda não propagada) vira 0 — a luz nunca nasce de um fallback. */
function positiveOrZero(value) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? n : 0;
}

const warmScratch = { r: 0, g: 0, b: 0 };
const hueScratch = { r: 0, g: 0, b: 0 };
const WARM_NEUTRAL = Object.freeze([1, 1, 1]);
// Saída padrão de quem chama sem `out` — um objeto de módulo, não um literal no
// parâmetro: a regra da casa é zero alocação, inclusive no caminho de conveniência.
const defaultOut = { r: 0, g: 0, b: 0 };

/**
 * Irradiância média que as luzes da cena entregam a um fragmento que gira no ar,
 * já no espaço de um material sem luzes (com o `/π` do `BRDF_Lambert`).
 *
 * `lights` é `{ hemi, sun }` com as **luzes reais do jogo** (`HemisphereLight` e
 * `DirectionalLight` que [[world-sky.js]] pilota a cada quadro): cor já em linear,
 * intensidade já com chuva, mergulho e ciclo do dia aplicados. Sem luzes, devolve
 * escuridão — o material básico não recebe nada da cena, então não há o que
 * somar, e um fallback diurno aqui é exatamente o que fazia o farelo brilhar no
 * breu ([[BUG-20261209-particulas-claras-caverna-fechada]]).
 */
export function sceneAmbientInto(lights, out = defaultOut) {
    const tuning = PARTICLE_LIGHT_TUNING;
    const hemi = lights?.hemi;
    const sun = lights?.sun;
    let r = 0, g = 0, b = 0;
    if (hemi) {
        const intensity = positiveOrZero(hemi.intensity);
        const ground = hemi.groundColor ?? hemi.color;
        const w = tuning.hemiMix;
        // Cada canal passa por `positiveOrZero`: um `groundColor` parcial (sem
        // `.b`, comum em objetos de teste e ferramentas) deixa um canal
        // `undefined`, e `undefined` numa soma vira **NaN** — que atravessa
        // `particleLightInto` inteiro (o `positiveOrZero` de lá não vê o NaN
        // porque ele já nasceu aqui) e pinta a partícula de preto para sempre.
        r += (positiveOrZero(ground.r) + (positiveOrZero(hemi.color.r) - positiveOrZero(ground.r)) * w) * intensity;
        g += (positiveOrZero(ground.g) + (positiveOrZero(hemi.color.g) - positiveOrZero(ground.g)) * w) * intensity;
        b += (positiveOrZero(ground.b) + (positiveOrZero(hemi.color.b) - positiveOrZero(ground.b)) * w) * intensity;
    }
    if (sun) {
        const intensity = positiveOrZero(sun.intensity);
        const weight = intensity * tuning.sunWeight;
        r += positiveOrZero(sun.color?.r) * weight;
        g += positiveOrZero(sun.color?.g) * weight;
        b += positiveOrZero(sun.color?.b) * weight;
    }
    out.r = r * RECIPROCAL_PI;
    out.g = g * RECIPROCAL_PI;
    out.b = b * RECIPROCAL_PI;
    return out;
}

/**
 * Nível de luz utilizável (0..1). O que não é número finito — `NaN`, `Infinity`,
 * `null`, célula ausente, luz ainda não propagada — **e** o que sai da escala
 * 0..1 (nível cru de chunk, save corrompido) vira **0**: nunca 1, que é o mesmo
 * que acender um sol onde não há leitura
 * ([[BUG-20261209-particulas-claras-caverna-fechada]]).
 */
export function lightLevelOrZero(value) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0 || n > 1.000001) return 0;
    return n > 1 ? 1 : n;
}

/** Branco linear, para as luzes neutras abaixo. */
const NEUTRAL_WHITE = Object.freeze({ r: 1, g: 1, b: 1 });

/**
 * Luzes de cena neutras para **testes e ferramentas de inspeção**: uma
 * hemisférica branca cuja intensidade `π` cancela o `1/π` do `BRDF_Lambert`, de
 * modo que `sceneAmbientInto` devolve exatamente `1` nos três canais — o canal
 * celeste fica sendo só a curva do mesher, sem hora do dia.
 *
 * O jogo nunca usa isto: ele passa as luzes reais que [[world-sky.js]] pilota.
 * Objeto congelado de módulo — crie o sistema uma vez, não o chame por quadro.
 */
export const NEUTRAL_SCENE_LIGHTS = Object.freeze({
    hemi: Object.freeze({ color: NEUTRAL_WHITE, groundColor: NEUTRAL_WHITE, intensity: Math.PI }),
    sun: null,
});

/**
 * Calor 0..0,72 que a tocha segurada entrega a uma partícula em `(x, y, z)`.
 *
 * `held` é o retrato reutilizado da PointLight da mão
 * (`{ active, x, y, z, intensity, distance, decay }`): posição já no mundo,
 * candela já tremulante (a mesma que o avatar e a manga usam) e o corte suave do
 * item. A atenuação é a do three medida em [[world-point-lights.js]] ›
 * `heldLightAttenuation`, e o teto vem de `heldLightWarmth` — a luz da mão nunca
 * satura a partícula nem apaga de vez.
 *
 * Guarda estrita: sem tocha **acesa e ativa** na mão (`active` falso, candela 0,
 * mergulhada ou guardada), a contribuição é exatamente zero.
 */
export function heldTorchWarmthAt(held, x, y, z) {
    if (!held || held.active !== true) return 0;
    const candela = positiveOrZero(held.intensity);
    if (!(candela > 0)) return 0;
    const dx = x - held.x, dy = y - held.y, dz = z - held.z;
    const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
    return heldLightWarmth(candela * heldLightAttenuation(held.distance, held.decay, distance));
}

/**
 * Vetor de luz RGB de uma partícula.
 *
 * `input` é um objeto reutilizado pelo chamador, com:
 * - `sky`, `block`: luz do voxel normalizada 0..1 (`sampleVoxelLight`);
 * - `ambient`: irradiância da cena (`sceneAmbientInto`), uma vez por quadro;
 * - `time`: segundos, para o tremor das chamas;
 * - `held`: retrato da tocha da mão (ou `null`), e `x`, `y`, `z` da partícula.
 *
 * Devolve `out` com o multiplicador RGB — o chamador aplica sobre a cor base da
 * partícula (albedo puro em **linear**), que é o que o pool guarda em
 * `Float32Array`.
 */
export function particleLightInto(input, out = defaultOut) {
    const tuning = PARTICLE_LIGHT_TUNING;
    const ambient = input?.ambient;
    // Canal 1 — celeste: a curva do mesher vezes a irradiância real da cena.
    const skyLevel = lightLevelOrZero(input?.sky);
    const shade = tuning.skyFloor + tuning.skySpan * skyLevel;
    // Irradiância não é cor: não se corta canal a canal (distorceria a matiz do
    // céu). Só o que não é número ou é negativo vira 0; o excesso de brilho quem
    // resolve é o teto proporcional, lá embaixo.
    const ar = positiveOrZero(ambient?.r);
    const ag = positiveOrZero(ambient?.g);
    const ab = positiveOrZero(ambient?.b);
    // Canal 2 — artificial estática: âmbar do voxel, respirando com a chama.
    const blockLevel = lightLevelOrZero(input?.block) * torchFlickerAt(input?.time);
    // Canal 3 — tocha da mão, por distância. A composição com o canal 2 é o
    // `screen` do avatar: duas fontes quentes não somam energia sem limite.
    const held = heldTorchWarmthAt(input?.held, input?.x ?? 0, input?.y ?? 0, input?.z ?? 0);
    const warmLevel = 1 - (1 - clamp01(blockLevel)) * (1 - held);
    // Matiz do cogumelo (Etapa 2): o `hue` vem da cor do voxel (três canais
    // 0..1) e `hueStrength` diz quanto dela entra. Sem cogumelo o campo é
    // ausente, a força é 0 e a composição é o âmbar de sempre — byte a byte.
    warmLightRGB(warmLevel, warmScratch);
    // A matiz entra **na cor quente** (não no canal celeste): o farelo de um
    // bloco ao lado de um cogumelo vermelho lê rubi, perto do azul lê cobalto.
    // A normalização pelo pico (`tintWarmLight`) impede a soma de canais de
    // chegar ao branco.
    const strength = input?.hueStrength > 0 ? clamp01(input.hueStrength) : 0;
    let hue = warmScratch;
    if (strength > 0) {
        const tint = input.hue ?? WARM_NEUTRAL;
        const peak = Math.max(warmScratch.r, warmScratch.g, warmScratch.b);
        hueScratch.r = warmScratch.r * (1 - strength) + peak * tint[0] * strength;
        hueScratch.g = warmScratch.g * (1 - strength) + peak * tint[1] * strength;
        hueScratch.b = warmScratch.b * (1 - strength) + peak * tint[2] * strength;
        hue = hueScratch;
    }
    out.r = shade * ar + tuning.warmWeight * hue.r;
    out.g = shade * ag + tuning.warmWeight * hue.g;
    out.b = shade * ab + tuning.warmWeight * hue.b;
    const peak = Math.max(out.r, out.g, out.b);
    if (peak > tuning.ceiling) {
        const scale = tuning.ceiling / peak;
        out.r *= scale; out.g *= scale; out.b *= scale;
    }
    return out;
}

/**
 * Luz de nascimento da **quebra completa** de um bloco.
 *
 * O voxel recém-liberado ainda pode estar com `skyLight`/`blockLight` zerados: a
 * célula virou ar neste quadro e a propagação regional só chega nos próximos. Se
 * os estilhaços nascessem dessa leitura, sairiam escuros demais no meio de um
 * campo ensolarado. Aqui a leitura do voxel é combinada com o **máximo** das seis
 * faces vizinhas expostas (as seladas não contribuem: a luz delas é a da pedra),
 * então a partícula já nasce com a luz que o olho espera ver ali.
 *
 * `readLight(x, y, z, out)` é a amostragem do jogo (`sampleVoxelLight` com o
 * `readObjectLight`); `isSolidAt` diz se a face está selada. Escreve em `out`
 * (nível `sky`/`block` normalizado) usando `scratch` como temporário — nenhuma
 * alocação. Leituras ausentes, fora de 0..1 ou ainda não propagadas viram `0`:
 * nunca um fallback diurno.
 */
export function brightestExposedLight(readLight, isSolidAt, x, y, z, out, scratch) {
    out.sky = 0;
    out.block = 0;
    if (typeof readLight !== 'function') return out;
    readLight(x + 0.5, y + 0.5, z + 0.5, out);
    let sky = lightLevelOrZero(out.sky);
    let block = lightLevelOrZero(out.block);
    for (let face = 0; face < 6; face++) {
        const nx = x + FACE_OFFSETS[face * 3];
        const ny = y + FACE_OFFSETS[face * 3 + 1];
        const nz = z + FACE_OFFSETS[face * 3 + 2];
        // Face selada por bloco sólido: a luz ali é a de dentro da pedra.
        if (isSolidAt?.(nx, ny, nz)) continue;
        readLight(nx + 0.5, ny + 0.5, nz + 0.5, scratch);
        sky = Math.max(sky, lightLevelOrZero(scratch.sky));
        block = Math.max(block, lightLevelOrZero(scratch.block));
    }
    out.sky = sky;
    out.block = block;
    return out;
}
