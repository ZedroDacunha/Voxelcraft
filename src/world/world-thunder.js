// Atraso, atenuação e fila do trovão.
//
// Módulo **puro**: sem WebAudio, sem DOM, sem relógio de verdade. Ele responde
// três perguntas que a Parte 1.1 deixou em aberto quando o relâmpago dispara:
//
// 1. **Quando** o trovão chega (a luz vem na hora, o som não);
// 2. **Quanto** ele chega (ganho e corte de agudos por distância);
// 3. **Como** ele chega abafado quando o jogador está sob teto ou no subsolo.
//
// Quem sintetiza o som é [[world-audio.js]]; aqui só há número. Isso mantém o
// teste determinístico e deixa a Parte 1.2 verificável sem contexto de áudio.
//
// ## Por que o atraso não é a velocidade real do som
//
// O som viaja a ~343 m/s, o que daria 1 s por 343 blocos — quase nada num raio
// de 260 blocos. O mundo do jogo é comprimido: 260 blocos parecem muito mais
// que 260 m, e um trovão praticamente simultâneo com o clarão não vende a
// distância. A calibração aqui é de **jogabilidade**: [[THUNDER_DELAY_PER_BLOCK]]
// segundos por bloco, com um piso e um teto, o que dá ~0,16 s para um raio
// quase em cima e ~4 s para um no horizonte. A conta fica gravada numa função
// só, então mudar a sensação é mudar uma constante.

/** Segundos de atraso por bloco de distância (calibração de jogabilidade). */
export const THUNDER_DELAY_PER_BLOCK = 0.016;

/** Piso e teto do atraso: o trovão nunca é instantâneo nem eterno. */
export const THUNDER_DELAY_MIN = 0.15;
export const THUNDER_DELAY_MAX = 4.2;

/** Além disto o trovão não é mais audível: o horizonte engoliu. */
export const THUNDER_AUDIBLE_RANGE = 300;

/** Abaixo disto o estalo seco do `crack` é audível (raio quase em cima). */
export const THUNDER_CRACK_RANGE = 26;

/**
 * Atraso em segundos entre o clarão e o trovão.
 *
 * A distância que entra é a do **relâmpago sorteado** (não a distância do raio
 * no céu, que é sempre `skyDistance`): é ela que representa quão longe a
 * descarga caiu, e é a mesma que alimenta o volume.
 */
export function thunderDelayFor(distance) {
    const d = Number.isFinite(distance) ? Math.max(0, distance) : 0;
    const raw = d * THUNDER_DELAY_PER_BLOCK;
    return Math.min(THUNDER_DELAY_MAX, Math.max(THUNDER_DELAY_MIN, raw));
}

/**
 * Ganho do trovão pela distância, já sem o abafamento do teto.
 *
 * Cai com o quadrado da distância até [[THUNDER_AUDIBLE_RANGE]], mas com um
 * piso para o ribombar do horizonte ainda ser audível — longe, ele não é
 * *silêncio*, é *grave e baixo*. Esse piso é o que faz o horizonte parecer
 * longe em vez de mudo.
 */
export function thunderGainFor(distance) {
    const d = Math.min(THUNDER_AUDIBLE_RANGE, Math.max(0, Number.isFinite(distance) ? distance : 0));
    const near = 1 - d / THUNDER_AUDIBLE_RANGE;
    return 0.06 + 0.94 * near ** 2.2;
}

/**
 * Corte do filtro *lowpass* pela distância (Hz).
 *
 * A atmosfera absorve agudo antes de grave: perto, o trovão estala; longe, só
 * sobra o corpo. Os extremos vêm dos dois horizontes do jogo — 4,6 kHz em cima
 * do raio e 240 Hz no limite da audição.
 */
export function thunderCutoffFor(distance) {
    const d = Math.min(THUNDER_AUDIBLE_RANGE, Math.max(0, Number.isFinite(distance) ? distance : 0));
    const t = d / THUNDER_AUDIBLE_RANGE;
    // Curva de potência: cai rápido nos primeiros 100 blocos (onde o agudo
    // desaparece) e depois se estabiliza no corpo grave.
    return 240 + 4360 * (1 - t) ** 2.4;
}

/**
 * Fator de abafamento (ganho e corte) de quem está sob teto ou no subsolo.
 *
 * Reaproveita o mesmo sinal que a chuva usa para o abrigo (`sheltered` em
 * [[game.js]], vindo do mapa de teto de [[world-rain.js]]), então não há uma
 * segunda ideia de "estar coberto" no projeto. Devolve os multiplicadores em
 * `out` para não alocar no laço.
 */
export function thunderShelter(out, sheltered) {
    // Abafado: o telhado tira quase todo o agudo e uns 7 dB de volume. Continua
    // audível — é isso que dá a sensação de estar dentro de casa na tempestade.
    out.gain = sheltered ? 0.42 : 1;
    out.cutoff = sheltered ? 0.33 : 1;
    return out;
}

/**
 * O estalo inicial (`crack`) só existe perto: longe, o agudo se perde antes de
 * chegar. Devolve o ganho do estalo (0 = não há estalo).
 */
export function thunderCrackGainFor(distance, intensity = 1) {
    if (!(distance < THUNDER_CRACK_RANGE)) return 0;
    const near = 1 - distance / THUNDER_CRACK_RANGE;
    return Math.max(0, Math.min(1, near ** 1.6)) * Math.max(0, Math.min(1, intensity)) * 0.55;
}

/** O pacote acústico completo de um trovão — o que o áudio consome. */
export function thunderProfileFor(distance, { sheltered = false, intensity = 1 } = {}) {
    const shelter = thunderShelter({ gain: 1, cutoff: 1 }, sheltered);
    return {
        delay: thunderDelayFor(distance),
        gain: thunderGainFor(distance) * shelter.gain,
        cutoff: thunderCutoffFor(distance) * shelter.cutoff,
        crack: thunderCrackGainFor(distance, intensity),
        sheltered: Boolean(sheltered),
    };
}

// --- Fila do trovão ----------------------------------------------------------
//
// O relâmpago dispara **agora** e o trovão chega depois. A fila guarda, por
// trovão: o instante em que ele deve tocar e o perfil acústico já resolvido.
//
// Duas escolhas que importam:
//
// - **Alocação só no disparo, nunca no `update`.** Cada trovão é um objeto
//   criado quando o relâmpago acontece (alguns por minuto). O `update` só anda
//   um índice e devolve o que venceu — sem criar nada.
// - **O perfil é resolvido no disparo**, não na hora de tocar. A posição do
//   jogador no instante do trovão não importa: o som "chega" de onde o raio
//   caiu, e o abafamento é o do abrigo de quem ouve **quando ele cai**. Se o
//   jogador correr para dentro de casa depois do clarão, o trovão já foi
//   resolvido como externo — que é o que acontece de verdade.

/** Quantos trovões podem ficar pendentes ao mesmo tempo. */
export const THUNDER_QUEUE_LIMIT = 12;

export function createThunderQueue() {
    // Array pré-alocado, usado como fila circular por `head`/`count`. Estourar
    // o limite descarta o mais antigo — melhor perder um ribombar do que
    // empilhar som até virar uma metralhadora de trovões.
    const entries = new Array(THUNDER_QUEUE_LIMIT);
    for (let i = 0; i < THUNDER_QUEUE_LIMIT; i++) {
        entries[i] = { at: 0, distance: 0, intensity: 0, sheltered: false, profile: null };
    }
    let head = 0, count = 0;

    function clear() {
        head = 0;
        count = 0;
    }

    /**
     * Agenda um trovão. `now` é o relógio do jogo em segundos; o perfil entra
     * pronto (calculado uma vez, no disparo).
     */
    function schedule(now, distance, intensity, profile) {
        if (!(count < THUNDER_QUEUE_LIMIT)) {
            // Fila cheia: descarta o mais antigo e usa o slot.
            head = (head + 1) % THUNDER_QUEUE_LIMIT;
            count--;
        }
        const entry = entries[(head + count) % THUNDER_QUEUE_LIMIT];
        entry.at = now + profile.delay;
        entry.distance = distance;
        entry.intensity = intensity;
        entry.sheltered = profile.sheltered;
        entry.profile = profile;
        count++;
        return entry;
    }

    /**
     * Move o relógio e devolve quantos trovões venceram (e onde estão).
     *
     * O chamador percorre `ready(i)` de `0` a `due - 1`; só depois chama
     * `consume(due)`. Separar as duas etapas evita alocar uma lista por quadro.
     */
    function advance(now) {
        let due = 0;
        while (due < count && now >= entries[(head + due) % THUNDER_QUEUE_LIMIT].at) due++;
        return due;
    }

    /** O trovão vencedor número `i` (0 é o mais antigo). */
    function ready(i) {
        return entries[(head + (i % count)) % THUNDER_QUEUE_LIMIT];
    }

    /** Remove os `due` vencedores da frente. */
    function consume(due) {
        const consumed = Math.min(due, count);
        head = (head + consumed) % THUNDER_QUEUE_LIMIT;
        count -= consumed;
        return consumed;
    }

    return {
        schedule,
        advance,
        ready,
        consume,
        clear,
        get pending() { return count; },
        /** O próximo a tocar, ou `null` — a inspeção/animação de teste usa isto. */
        get next() { return count ? entries[head] : null; },
    };
}
