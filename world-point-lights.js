// A única PointLight do mundo pertence ao item segurado.
//
// Calibração medida em
// docs/melhorias/MELHORIA-20261208-calibracao-luz-tocha-equipada.md: a
// referência é a tocha colocada — nível 14 que caminha 13 blocos no octaedro
// Manhattan de `rebuildLocalBlockLight` (12,45 blocos de alcance perceptível na
// pedra). A luz da mão fica em 68–72% disso: decaimento suave (0,82) no lugar do
// físico (2), corte em 13,5 blocos e candela calibrada para o campo próximo não
// estourar a 1–2 blocos.
import { ID } from './world-catalog.js';

/** Luz do item na mão. A tocha tremula (fogo), a lanterna é firme e alcança mais;
 * `offset` é onde a luz fica no espaço da câmera (na ponta do que se segura).
 * `color` é sRGB e `0xffcf87` é o núcleo quente de `voxelWarmLight(1.0)`: a
 * mesma temperatura da tocha colocada. `base` é candela, `decay` o expoente do
 * decaimento e `distance` o raio do corte suave. */
export const HELD_LIGHTS = new Map([
    [ID.TORCH, { color: 0xffcf87, base: 1.95, flicker: 0.18, distance: 13.5, decay: 0.82, offset: { x: 0.40, y: -0.32, z: -0.85 } }],
    [ID.MOFIM_LANTERN, { color: 0xffdc9a, base: 1.95, flicker: 0.06, distance: 16, decay: 0.85, offset: { x: 0.36, y: -0.35, z: -0.75 } }],
    // Cogumelo na mão: um brilho curto e **fraco** da cor dele, bem abaixo da
    // tocha (candela ~0,22 contra 1,95 = 11%) e com alcance de 4,5 blocos: dá
    // para enxergar a parede a um passo, sem substituir uma tocha de verdade.
    // A cor é a do espectro do bloco (`LIGHT_SPECTRA`), não o âmbar: segurar o
    // vermelho tinge a mão e a manga de rubi, o azul de cobalto.
    [ID.RED_GLOW_MUSHROOM, { color: 0xff4a52, base: 0.22, flicker: 0.02, distance: 4.5, decay: 0.9, offset: { x: 0.34, y: -0.30, z: -0.62 } }],
    [ID.BLUE_GLOW_MUSHROOM, { color: 0x4aa8ff, base: 0.22, flicker: 0.02, distance: 4.5, decay: 0.9, offset: { x: 0.34, y: -0.30, z: -0.62 } }],
]);

/** Especificação da luz do item segurado, ou `null` se ele não ilumina. */
export function heldLightFor(blockType) {
    return HELD_LIGHTS.get(blockType) ?? null;
}

// A labareda de [[world-held-torch.js]] respira em 8/14/22 rad/s (`fireFlick`,
// com `now` em milissegundos). Aqui vão as mesmas três senoides, normalizadas
// pela amplitude do fogo: a luz oscila junto com a chama em vez de bater contra
// ela — a correlação com o carvão em brasa passa de 0,00 para 0,80.
const FLICKER_RATIO = 0.12 / 0.45;

/** Amplitude teórica do envelope do tremor (o pico amostrado é ±0,93). */
export const HELD_LIGHT_FLICKER_PEAK = 1 + FLICKER_RATIO;

/** Envelope do tremor, em rad/s, na forma da labareda. */
export function heldLightFlicker(time) {
    const t = Number.isFinite(time) ? time : 0;
    return Math.sin(t * 8 + 1.1) * Math.sin(t * 14 + 0.7) + FLICKER_RATIO * Math.sin(t * 22 + 2.3);
}

/** Candela da luz do item segurado no instante `time` (segundos). */
export function heldLightIntensity(spec, time) {
    if (!spec) return 0;
    return spec.base + spec.flicker * heldLightFlicker(time);
}

// --- Medições puras ----------------------------------------------------------
// Servem a testes e ferramentas; o laço por quadro usa só `updateHeldPointLight`.

/** Atenuação do three (`getDistanceAttenuation`, ramo físico, sem
 * `LEGACY_LIGHTS`): 1/máx(d^decay, 0,01) vezes o corte suave pow2(1-(d/D)^4).
 * `distance` <= 0 desliga o corte. */
export function heldLightAttenuation(distance, decay, d) {
    const dist = Math.max(0, Number.isFinite(d) ? d : 0);
    const exponent = Number.isFinite(decay) ? decay : 2;
    const falloff = 1 / Math.max(Math.pow(dist, exponent), 0.01);
    if (!(Number.isFinite(distance) && distance > 0)) return falloff;
    const ratio = Math.min(1, dist / distance);
    const square = ratio * ratio;
    const cut = 1 - square * square;
    return falloff * cut * cut;
}

/** Irradiância que a luz entrega a `d` blocos da chama (candela × atenuação). */
export function heldLightIrradiance(spec, intensity, d) {
    if (!spec) return 0;
    const candela = Number.isFinite(intensity) ? Math.max(0, intensity) : 0;
    return candela * heldLightAttenuation(spec.distance, spec.decay, d);
}

/** Último `d`, em blocos a partir da chama, com irradiância >= `floor`. */
export function heldLightReach(spec, intensity, floor, from = 0.25, to = 20, step = 0.025) {
    let last = 0;
    for (let d = from; d <= to; d += step) {
        if (heldLightIrradiance(spec, intensity, d) >= floor) last = d;
    }
    return last;
}

/** Calor 0..1 que avatar, mangas e item segurado compõem a partir da luz da mão
 * ([[player-lighting.js]]). A candela é calibrada para o mundo, então o avatar
 * trabalha com a razão sobre o pico teórico dos itens: nunca encosta no teto (o
 * tremor do braço continua visível) e nunca apaga. */
export const HELD_LIGHT_WARMTH = Object.freeze({
    max: 0.72,
    reference: Math.max(...Array.from(HELD_LIGHTS.values(), spec => spec.base + spec.flicker * HELD_LIGHT_FLICKER_PEAK)),
});

export function heldLightWarmth(intensity) {
    const candela = Number.isFinite(intensity) ? Math.max(0, intensity) : 0;
    const { max, reference } = HELD_LIGHT_WARMTH;
    return reference > 0 ? Math.min(max, candela / reference * max) : 0;
}

/** Adiciona uma única luz antes da primeira renderização, já com os números da
 * tocha. A contagem de luzes da cena nunca muda depois disso. */
export function createHeldPointLight(THREE, scene) {
    const spec = HELD_LIGHTS.get(ID.TORCH);
    const light = new THREE.PointLight(spec.color, 0, spec.distance, spec.decay);
    light.castShadow = false;
    scene.add(light);
    return light;
}

/** A cor de repouso da única PointLight: o âmbar da tocha. */
export const HELD_LIGHT_DEFAULT_COLOR = HELD_LIGHTS.get(ID.TORCH).color;

/**
 * Devolve a luz ao estado da tocha sem acendê-la. É o **reset explícito**: guardar
 * o cogumelo na mão (ou mergulhar, ou abrir o inventário) zerava só a
 * intensidade, e a cor ficava a do último item — a tocha voltava **tingida** de
 * vermelho ou azul até o jogador trocar de slot outra vez. O `intensity` 0
 * esconde o problema no mundo, mas a luz reaparece colorida no primeiro item que
 * ilumina por outro caminho, e os consumidores que leem `light.color` direto
 * (partículas, chamas do céu) herdam o tom errado.
 */
export function resetHeldPointLight(light) {
    const torch = heldLightFor(ID.TORCH);
    light.color.setHex(torch.color);
    light.distance = torch.distance;
    light.decay = torch.decay;
    light.intensity = 0;
}

/**
 * Nunca troca a quantidade de luzes, mesmo quando guardada ou submersa: sem
 * `.visible`, sem add/remove (nada de recompilar shader), e só escritas em
 * campos — nenhuma alocação por quadro.
 *
 * O caminho de **desligar** passa por `resetHeldPointLight`: cor, alcance,
 * decaimento e intensidade voltam ao âmbar da tocha, nunca à cor do último
 * cogumelo segurado.
 */
export function updateHeldPointLight(light, camera, itemId, underwater, time) {
    const spec = heldLightFor(itemId);
    if (!spec || underwater) {
        resetHeldPointLight(light);
        return;
    }
    light.color.setHex(spec.color);
    light.distance = spec.distance;
    light.decay = spec.decay;
    light.intensity = heldLightIntensity(spec, time);
    light.position.set(spec.offset.x, spec.offset.y, spec.offset.z);
    camera.localToWorld(light.position);
}
