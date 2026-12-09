// Luz das partículas de quebra e das lascas de batida.
//
// Até aqui o farelo do mundo era escurecido por um único fator neutro: a quebra
// saía com a cor do catálogo iluminada pelas luzes da cena (e ignorava o
// `skyLight`/`blockLight` do voxel), e as lascas assavam a luz no material ao
// nascer, ficando congeladas — uma lasca que saltava de uma parede escura para
// perto de uma tocha continuava escura até morrer.
//
// Este módulo compõe, **sem shader e sem alocar**, o vetor RGB de luz de uma
// partícula a partir de três canais independentes:
//
// 1. **Luz celeste** — `skyLight` do voxel × a curva dos objetos soltos do jogo
//    (`0.20 + 0.80·sky`, a mesma de [[world-lighting-effects.js]] ›
//    `setVoxelObjectLight`) × o fator solar/lunar (`daylightForObjects`) e
//    **tintada** pela cor do céu ([[world-sky.js]] › `skyLightTintInto`): branca
//    ao meio-dia, dourada no crepúsculo, azul-fria na noite. É o fim do
//    escurecimento cinza chapado;
// 2. **Luz artificial estática** — `blockLight` do voxel (tochas colocadas,
//    fornalhas acesas, blocos emissivos) pela curva quente âmbar do projeto
//    (`warmLightRGB`, a tradução JS de `voxelWarmLight`: #ffcf87 → #f2994a),
//    modulada pelo tremor sutil das chamas (`torchFlickerAt`);
// 3. **Tocha segurada** — a candela tremulante da PointLight da mão
//    ([[world-point-lights.js]]) atenuada pela distância até a partícula,
//    composta com o canal 2 pelo mesmo `screen` do avatar
//    ([[player-lighting.js]]): lascas voando à frente do jogador são iluminadas
//    pela própria tocha, mesmo numa caverna sem nenhuma tocha na parede.
//
// A soma é exatamente a que o shader de objetos do repo já faz
// (`albedo·(0.20+0.80·sky) + albedo·0.86·voxelWarmLight(block)`), com a tinta do
// céu no lugar do neutro e a mão entrando por distância — então estilhaço, drop,
// criatura e avatar continuam lendo como a mesma matéria sob a mesma luz.
//
// Regra da casa: nada aqui aloca. Todas as funções escrevem num `out` fornecido
// pelo chamador e o devolvem.

import { clamp01 } from './world-math.js';
import { daylightForObjects } from './src/world/world-lighting.js';
import { skyLightTintInto, skyTwilightAt } from './world-sky.js';
import { torchFlickerAt, warmLightRGB, WARM_LIGHT_WEIGHT } from './world-lighting-effects.js';
import { heldLightAttenuation, heldLightWarmth } from './world-point-lights.js';

/**
 * Números de projeto da luz das partículas. Tudo o que os testes conferem vem
 * daqui — nada decorado do outro lado.
 */
export const PARTICLE_LIGHT_TUNING = Object.freeze({
    /** Piso e vão do canal celeste: os mesmos de `setVoxelObjectLight`. */
    skyFloor: 0.20,
    skySpan: 0.80,
    /** Peso do emissivo quente: o `0.86` do shader de objetos. */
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

const tintScratch = { r: 1, g: 1, b: 1 };
const warmScratch = { r: 0, g: 0, b: 0 };
// Saída padrão de quem chama sem `out` — um objeto de módulo, não um literal no
// parâmetro: a regra da casa é zero alocação, inclusive no caminho de conveniência.
const defaultOut = { r: 1, g: 1, b: 1 };

/**
 * Calor 0..0,72 que a tocha segurada entrega a uma partícula em `(x, y, z)`.
 *
 * `held` é o retrato reutilizado da PointLight da mão
 * (`{ active, x, y, z, intensity, distance, decay }`): posição já no mundo,
 * candela já tremulante (a mesma que o avatar e a manga usam) e o corte suave do
 * item. A atenuação é a do three medida em [[world-point-lights.js]] ›
 * `heldLightAttenuation`, e o teto vem de `heldLightWarmth` — a luz da mão nunca
 * satura a partícula nem apaga de vez.
 */
export function heldTorchWarmthAt(held, x, y, z) {
    if (!held || !held.active) return 0;
    const dx = x - held.x, dy = y - held.y, dz = z - held.z;
    const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const candela = Number.isFinite(held.intensity) ? Math.max(0, held.intensity) : 0;
    if (candela === 0) return 0;
    return heldLightWarmth(candela * heldLightAttenuation(held.distance, held.decay, distance));
}

/**
 * Vetor de luz RGB de uma partícula.
 *
 * `input` é um objeto reutilizado pelo chamador, com:
 * - `sky`, `block`: luz do voxel normalizada 0..1 (`sampleVoxelLight`);
 * - `day`, `elevation`: estado do céu ([[world-sky.js]]);
 * - `time`: segundos, para o tremor das chamas;
 * - `held`: retrato da tocha da mão (ou `null`), e `x`, `y`, `z` da partícula.
 *
 * Devolve `out` com o multiplicador RGB — o chamador aplica sobre a cor base da
 * partícula (albedo puro), que é o que o pool guarda em `Float32Array`.
 */
export function particleLightInto(input, out = defaultOut) {
    const tuning = PARTICLE_LIGHT_TUNING;
    const day = clamp01(Number.isFinite(input?.day) ? input.day : 1);
    const elevation = Number.isFinite(input?.elevation) ? input.elevation : 1;
    // Canal 1 — celeste: intensidade pela curva dos objetos soltos, matiz pelo céu.
    const skyLevel = clamp01(Number(input?.sky) || 0) * daylightForObjects(day);
    const scalar = tuning.skyFloor + tuning.skySpan * skyLevel;
    skyLightTintInto(day, skyTwilightAt(elevation), tintScratch);
    // Canal 2 — artificial estática: âmbar do voxel, respirando com a chama.
    const blockLevel = clamp01(Number(input?.block) || 0) * torchFlickerAt(input?.time);
    // Canal 3 — tocha da mão, por distância. A composição com o canal 2 é o
    // `screen` do avatar: duas fontes quentes não somam energia sem limite.
    const held = heldTorchWarmthAt(input?.held, input?.x ?? 0, input?.y ?? 0, input?.z ?? 0);
    const warmLevel = 1 - (1 - clamp01(blockLevel)) * (1 - held);
    warmLightRGB(warmLevel, warmScratch);
    out.r = scalar * tintScratch.r + tuning.warmWeight * warmScratch.r;
    out.g = scalar * tintScratch.g + tuning.warmWeight * warmScratch.g;
    out.b = scalar * tintScratch.b + tuning.warmWeight * warmScratch.b;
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
 * os estilhaços nascessem dessa leitura, sairiam pretos no meio de um campo
 * ensolarado. Aqui a leitura do voxel é combinada com o **máximo** das seis
 * faces vizinhas expostas (as seladas não contribuem: a luz delas é a da pedra),
 * então a partícula já nasce com a luz que o olho espera ver ali.
 *
 * `readLight(x, y, z, out)` é a amostragem do jogo (`sampleVoxelLight` com o
 * `readObjectLight`); `isSolidAt` diz se a face está selada. Escreve em `out`
 * (nível `sky`/`block` normalizado) usando `scratch` como temporário — nenhuma
 * alocação.
 */
export function brightestExposedLight(readLight, isSolidAt, x, y, z, out, scratch) {
    if (typeof readLight !== 'function') { out.sky = 1; out.block = 0; return out; }
    readLight(x + 0.5, y + 0.5, z + 0.5, out);
    let sky = clamp01(out.sky), block = clamp01(out.block);
    for (let face = 0; face < 6; face++) {
        const nx = x + FACE_OFFSETS[face * 3];
        const ny = y + FACE_OFFSETS[face * 3 + 1];
        const nz = z + FACE_OFFSETS[face * 3 + 2];
        // Face selada por bloco sólido: a luz ali é a de dentro da pedra.
        if (isSolidAt?.(nx, ny, nz)) continue;
        readLight(nx + 0.5, ny + 0.5, nz + 0.5, scratch);
        sky = Math.max(sky, clamp01(scratch.sky));
        block = Math.max(block, clamp01(scratch.block));
    }
    out.sky = sky;
    out.block = block;
    return out;
}
