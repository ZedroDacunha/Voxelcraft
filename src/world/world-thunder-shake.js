// Micro-tremor de câmera no trovão (Parte 1.2, §4).
//
// A descarga elétrica sacode o chão, e a câmera sente — mas só para quem está
// perto o bastante para o estalo chegar antes do ribombar. Este módulo é **puro**:
// recebe distância e tempo, devolve dois ângulos. Não conhece `THREE`, câmera nem
// configurações, então a curva inteira é testável sem montar um navegador.
//
// A regra que dá o tom: o tremor é **angular e só visual**. Nunca entra na
// posição do jogador, na mira do raycast nem no controle do olhar. Quem aplica já
// tem esse contrato ([[game.js]] › `swimCamera.rotateX/rotateZ`, como o jolt de
// dano) e quem desliga é a opção *Balanço da câmera*.

/** Além disto o raio não sacode a câmera — nem um pouco. */
export const THUNDER_SHAKE_RANGE = 22;

/** A partir daqui (inclusive) a amplitude é máxima; abaixo, ela só cresce. */
export const THUNDER_SHAKE_CLOSE = 6;

/** Duração total do tremor: 60 ms de tranco + a vibração amortecida. */
export const THUNDER_SHAKE_SECONDS = 0.4;

/** Quanto tempo o tranco inicial domina antes da vibração grave. */
export const THUNDER_SHAKE_JOLT = 0.06;

/** Pico angular em radianos: 0,9° a ≤ 6 blocos, 0,25° só no limite do alcance. */
export const THUNDER_SHAKE_MAX_RAD = 0.9 * Math.PI / 180;
export const THUNDER_SHAKE_MIN_RAD = 0.25 * Math.PI / 180;

/**
 * Amplitude pelo ângulo de abrigo: sob teto o chão abafa a onda.
 * O pedido é "~35% menor"; `0.65` é esse número, escrito uma vez.
 */
export const THUNDER_SHAKE_SHELTER = 0.65;

/** Amortecimento do envelope exponencial por segundo. */
export const THUNDER_SHAKE_DECAY = 9;

/**
 * O quanto um raio a `distance` blocos sacode: `0..1`, quadrático inverso.
 *
 * A curva zera **exatamente** em `THUNDER_SHAKE_RANGE` (não "quase zero"): um
 * raio no limite não pode deixar um resíduo que o jogador sinta como tremor
 * fantasma sem estrondo. A monotonicidade importa mais que a forma — por isso
 * `d²` e não uma raiz, que arredondaria dois raios próximos para o mesmo valor.
 */
export function thunderShakeAmountFor(distance) {
    const d = Number(distance);
    if (!Number.isFinite(d)) return 0;
    if (d <= THUNDER_SHAKE_CLOSE) return 1;
    if (d >= THUNDER_SHAKE_RANGE) return 0;
    // Quadrática inversa: a 14 blocos (meio do alcance) dá 1 − (8/16)² = 0,75.
    const t = (d - THUNDER_SHAKE_CLOSE) / (THUNDER_SHAKE_RANGE - THUNDER_SHAKE_CLOSE);
    return (1 - t) * (1 - t);
}

/**
 * Ângulo de pico para a distância, já com o abrigo aplicado.
 *
 * `THUNDER_SHAKE_MIN_RAD` é o piso **na borda do alcance** e `MAX_RAD` o teto
 * perto; entre os dois a amplitude segue a curva acima. Interpolar assim (em vez
 * de só multiplicar) garante que a 21,9 blocos ainda haja um arrepio de 0,25° e
 * que a 22,1 não haja nada — sem degrau no meio.
 */
export function thunderShakePeakFor(distance, sheltered = false) {
    const amount = thunderShakeAmountFor(distance);
    if (amount <= 0) return 0;
    const peak = THUNDER_SHAKE_MIN_RAD + (THUNDER_SHAKE_MAX_RAD - THUNDER_SHAKE_MIN_RAD) * amount;
    return sheltered ? peak * THUNDER_SHAKE_SHELTER : peak;
}

/**
 * Estado do tremor: três números e um booleano, pré-alocados.
 *
 * `start` grava a distância; `advance` avança o relógio e escreve `pitch`/`roll`.
 * Nenhum dos dois aloca — `advance` é chamado a cada quadro, dentro do laço de
 * renderização, e a regra do projeto vale aqui como em qualquer `update(dt)`.
 */
export function createThunderShake() {
    return { active: false, time: 0, peak: 0, pitch: 0, roll: 0, sign: 1 };
}

/**
 * Contador de raios para o sentido do tranco.
 *
 * A alternância **tem de ser global**, não por instância: se cada instância
 * começasse em `sign: 1`, duas instâncias criadas juntas (ou uma recriada ao
 * entrar no mundo) sacudiriam sempre para o mesmo lado. O jogador percebe a
 * repetição justamente porque o cérebro compara um trovão com o anterior.
 */
let thunderShakeStrikes = 0;

/** Zera o tremor (pausa, morte, saída do mundo, balanço desligado). */
export function resetThunderShake(shake) {
    shake.active = false;
    shake.time = 0;
    shake.peak = 0;
    shake.pitch = 0;
    shake.roll = 0;
    return shake;
}

/**
 * Arma o tremor para um raio a `distance`.
 *
 * Devolve `false` quando não há o que sacudir (longe demais, desligado), para o
 * chamador não precisar repetir a regra. Um raio mais forte reinicia o tremor de
 * um mais fraco — o segundo tranco é o que o jogador deve sentir.
 */
export function armThunderShake(shake, distance, options = {}) {
    const sheltered = options.sheltered === true;
    if (options.enabled === false) return resetThunderShake(shake), false;
    const peak = thunderShakePeakFor(distance, sheltered);
    if (peak <= 0) return false;
    // Alterna o sentido do tranco: dois raios seguidos não sacodem para o mesmo
    // lado, o que denunciaria a repetição. O contador é de módulo (ver
    // `thunderShakeStrikes`), não da instância.
    thunderShakeStrikes = (thunderShakeStrikes + 1) % 2;
    shake.sign = thunderShakeStrikes === 0 ? -1 : 1;
    shake.active = true;
    shake.time = 0;
    shake.peak = peak;
    shake.pitch = 0;
    shake.roll = 0;
    return true;
}

/**
 * Avança o envelope e escreve `pitch`/`roll`, em radianos.
 *
 * A forma tem dois regimes, e é a transição entre eles que faz o tranco:
 *
 * - **tranco** (`0 .. 0.06 s`): oscilação de alta frequência, o "crack" do pé
 *   no chão. Nasce no pico, é **positiva** (a pancada empurra a câmera para um
 *   lado só) e apaga em 60 ms.
 * - **vibração grave** (`0.06 .. 0.4 s`): senoide lenta com envelope
 *   `exp(-decay · t)`. É o ribombar passando por baixo.
 *
 * O **pico é garantido no primeiro quadro**: as senoides começam em zero, então
 * sem o tranco a primeira amostra seria `peak · 0 · …` e o jogador veria um
 * arrepio fraco antes do forte. O tranco entra com `cos`, que vale 1 em `t = 0`.
 *
 * `pitch` e `roll` usam frequências diferentes (5,5 e 3,7 Hz) e o `roll` leva o
 * sinal alternado por raio: a câmera descreve um pequeno oito, e dois raios
 * seguidos não sacodem para o mesmo lado.
 */
export function advanceThunderShake(shake, dt, enabled = true) {
    if (!enabled) return resetThunderShake(shake);
    if (!shake.active) return shake;
    const step = Math.max(0, Number(dt) || 0);
    // Um quadro longo (aba em segundo plano) não pode deixar o tremor preso no
    // meio: o envelope segue o tempo de jogo e termina quando o tempo acaba.
    shake.time = Math.min(THUNDER_SHAKE_SECONDS, shake.time + step);
    const t = shake.time;
    if (t >= THUNDER_SHAKE_SECONDS) {
        shake.active = false;
        shake.pitch = 0;
        shake.roll = 0;
        return shake;
    }
    // Vibração grave: meia senoide — começa em 0, atinge o pico no meio do
    // período e volta. O exponencial é o decaimento pedido.
    const decay = Math.exp(-THUNDER_SHAKE_DECAY * t);
    const rumblePitch = Math.sin(t * Math.PI * 2 * 5.5) * decay;
    const rumbleRoll = Math.sin(t * Math.PI * 2 * 3.7) * decay * shake.sign;
    // Tranco: só nos primeiros 60 ms, positivo e caindo até zero.
    let jolt = 0;
    if (t < THUNDER_SHAKE_JOLT) {
        const k = 1 - t / THUNDER_SHAKE_JOLT;
        // `cos` de 0 a π/2: vale 1 em t=0 e desce suave até 0 na borda, sem
        // entrar negativo (um tranco negativo na emenda brigaria com a
        // vibração que acabou de começar).
        jolt = Math.cos(k * Math.PI * 0.5) * k;
    }
    shake.pitch = shake.peak * (rumblePitch * 0.85 + jolt * 0.9);
    shake.roll = shake.peak * (rumbleRoll * 0.7 + jolt * 0.7 * shake.sign);
    return shake;
}

/** `true` quando o tremor está ligado e há ângulo a aplicar na câmera. */
export function thunderShakeVisible(shake) {
    return shake.active && (shake.pitch !== 0 || shake.roll !== 0);
}
