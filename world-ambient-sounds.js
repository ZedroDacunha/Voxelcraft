// Ambiente: vento e grilos, em fases.
//
// Todos os outros sons do jogo são **eventos** — algo acontece, dispara um som
// curto. Ambiente é o contrário: som contínuo. Disparar um som por quadro viraria
// metralhadora, e um laço ligado o tempo todo vira ruído de fundo que o jogador
// aprende a ignorar.
//
// Então o ambiente é **escasso de propósito**: ele alterna fases (silêncio,
// vento, grilos, os dois), cada uma com duração sorteada. O silêncio entre as
// fases é o que faz o vento voltar a ser audível, e os dois raramente coincidem —
// quando coincidem, é curtinho.
//
// Este módulo só decide *quanto* de cada camada; o áudio aplica com fade.
//
// A única exceção é a leitura do mundo: `sampleCaveSurroundings` percorre células
// de chunk. Ela é pura mesmo assim — recebe os IDs por parâmetro (como
// `world-caves.js` faz) e não conhece DOM, Three.js nem o catálogo.

import { ID } from './world-catalog.js';
import { mulberry32 } from './world-math.js';

export const AMBIENT_LAYERS = Object.freeze(['wind', 'crickets']);

export const AMBIENT_MODES = Object.freeze(['silence', 'wind', 'crickets', 'both']);

// Faixas de duração (segundos) de cada fase.
export const AMBIENT_PHASE_SECONDS = Object.freeze({
    silence: Object.freeze([10, 22]),
    wind: Object.freeze([15, 32]),
    crickets: Object.freeze([12, 26]),
    both: Object.freeze([6, 12]),
});

// Peso de cada fase no sorteio. O silêncio e o vento dominam; "os dois" é a
// exceção que dá variedade sem transformar a trilha em parede de som.
export const AMBIENT_MODE_WEIGHTS = Object.freeze({
    silence: 0.34,
    wind: 0.34,
    crickets: 0.20,
    both: 0.12,
});

// Abaixo disso a camada não existe naquele lugar/hora (grilo de dia = 0).
export const AMBIENT_AVAILABILITY_FLOOR = 0.06;

const clamp01 = (value) => Math.min(1, Math.max(0, value));

/**
 * Quanto de cada camada **pode** existir aqui e agora (0 a 1).
 *
 * - vento: existe em todo lugar, mais forte no alto (cume venta, vale não).
 * - grilos: só de noite e perto do nível do mar; em cima de uma montanha ou
 *   dentro de uma caverna funda não há grilo.
 */
export function ambientAvailability({ height = 64, night = false, seaLevel = 26 } = {}) {
    const y = Number(height);
    const altitude = Number.isFinite(y) ? y - seaLevel : 0;
    // 0,5 no nível do mar → 0,85 bem alto; nunca zero (o vento não desliga)
    const wind = clamp01(0.5 + clamp01(altitude / 60) * 0.35 + (night ? 0.05 : 0));
    // grilos: 1 no nível do mar, caindo até 0 a 18 blocos de distância dele
    const near = clamp01(1 - Math.abs(altitude) / 18);
    const crickets = night ? near * 0.9 : 0;
    return { wind, crickets };
}

/** Ganho de cada camada numa fase, já multiplicado pela disponibilidade. */
export function ambientLevelsFor(mode, availability = {}) {
    const wind = clamp01(Number(availability.wind) || 0);
    const crickets = clamp01(Number(availability.crickets) || 0);
    const wantsWind = mode === 'wind' || mode === 'both';
    const wantsCrickets = mode === 'crickets' || mode === 'both';
    return {
        wind: wantsWind ? wind : 0,
        crickets: wantsCrickets ? crickets : 0,
    };
}

/** Fases possíveis agora: sem grilo disponível, nem "grilos" nem "os dois". */
export function ambientModesFor(availability = {}) {
    const { wind, crickets } = ambientAvailabilityOf(availability);
    return AMBIENT_MODES.filter(mode => {
        if (mode === 'silence') return true;
        const wantsWind = mode === 'wind' || mode === 'both';
        const wantsCrickets = mode === 'crickets' || mode === 'both';
        if (wantsWind && wind < AMBIENT_AVAILABILITY_FLOOR) return false;
        if (wantsCrickets && crickets < AMBIENT_AVAILABILITY_FLOOR) return false;
        return true;
    });
}

function ambientAvailabilityOf(availability) {
    return {
        wind: clamp01(Number(availability?.wind) || 0),
        crickets: clamp01(Number(availability?.crickets) || 0),
    };
}

function randomBetween([min, max], random) {
    const r = Number(random());
    const t = Number.isFinite(r) ? clamp01(r) : 0.5;
    return min + (max - min) * t;
}

/** Duração sorteada de uma fase, em segundos. */
export function ambientPhaseSeconds(mode, random = Math.random) {
    const range = AMBIENT_PHASE_SECONDS[mode] ?? AMBIENT_PHASE_SECONDS.silence;
    return randomBetween(range, random);
}

/**
 * Sorteia a próxima fase, respeitando o que existe no lugar e na hora.
 *
 * `avoid` (a fase que acabou) sai do sorteio: silêncio seguido de silêncio soa
 * como se o áudio tivesse morrido, e vento atrás de vento parece um laço. Com a
 * repetição proibida, toda pausa é seguida de alguma camada — e é justamente o
 * contraste que faz o vento voltar a existir para quem está jogando.
 */
export function nextAmbientMode({ availability = {}, random = Math.random, avoid = null } = {}) {
    const all = ambientModesFor(availability);
    const modes = all.length > 1 ? all.filter(mode => mode !== avoid) : all;
    const weights = modes.map(mode => AMBIENT_MODE_WEIGHTS[mode] ?? 0);
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    if (!(total > 0)) return 'silence';
    let ticket = clamp01(Number(random()) || 0) * total;
    for (let i = 0; i < modes.length; i++) {
        ticket -= weights[i];
        if (ticket < 0) return modes[i];
    }
    return modes[modes.length - 1];
}

/** Estado inicial: começa em silêncio, curto, para não entrar no mundo com som. */
export function createAmbientState() {
    return { mode: 'silence', remaining: 8 };
}

/**
 * Relógio do ambiente. Um passo por quadro, custo desprezível.
 *
 * Devolve os ganhos atuais e `changed` quando uma fase nova começou — o áudio
 * usa isso para fazer o fade só na troca.
 */
export function stepAmbient(state, dt, { availability = {}, random = Math.random } = {}) {
    const current = {
        mode: state.mode,
        remaining: state.remaining,
        ...ambientLevelsFor(state.mode, availability),
        changed: false,
    };
    if (!Number.isFinite(dt) || dt <= 0) return current;

    state.remaining -= dt;
    if (state.remaining > 0) {
        // o que existe mudou (amanheceu, o jogador cavou)? então a fase atual
        // pode ter ficado impossível — encurta para trocar logo
        const levels = ambientLevelsFor(state.mode, availability);
        if (state.mode !== 'silence' && levels.wind + levels.crickets <= 0) {
            state.remaining = 0;
        } else {
            return { mode: state.mode, remaining: state.remaining, ...levels, changed: false };
        }
    }

    const mode = nextAmbientMode({ availability, random, avoid: state.mode });
    state.mode = mode;
    state.remaining = ambientPhaseSeconds(mode, random);
    return {
        mode,
        remaining: state.remaining,
        ...ambientLevelsFor(mode, availability),
        changed: true,
    };
}


/** Intensidade progressiva da ambiência subterrânea (0..1).
 * Só ativa com céu bloqueado, abaixo do relevo e fora d'água. */
export function caveAmbienceLevel({ skyLight = 15, playerY = 0, surfaceY = 0, submerged = false } = {}) {
    const sky = Number(skyLight);
    const player = Number(playerY);
    const surface = Number(surfaceY);
    if (submerged || !Number.isFinite(sky) || sky > 1
        || !Number.isFinite(player) || !Number.isFinite(surface) || player >= surface - 2) return 0;
    const t = clamp01((surface - player - 3) / 24);
    return t * t * (3 - 2 * t);
}

// ── Atmosfera de caverna ─────────────────────────────────────────────────────
//
// `caveAmbienceLevel` (acima) é o piso histórico: só olha luz e profundidade.
// Ele continua existindo porque é um contrato já testado, mas erra em dois casos
// que o jogador percebe na hora: uma casa de tábuas na superfície tem `skyLight`
// baixo e ficaria "caverna", e a boca da caverna oscila porque a decisão muda de
// quadro a quadro sem memória. As funções abaixo resolvem os dois.

/** Blocos naturais de subsolo: pedra, terra, cascalho e todo minério. */
export const NATURAL_CAVE_IDS = Object.freeze(new Set([
    ID.STONE, ID.SANDSTONE, ID.DIRT, ID.GRASS, ID.GRAVEL, ID.SAND,
    ID.COAL_ORE, ID.COPPER_ORE, ID.IRON_ORE, ID.GOLD_ORE, ID.DIAMOND_ORE,
]));

/** Espelotemas são `solid: false`, mas são teto de caverna de verdade. */
export const SPELEOTHEM_CAVE_IDS = Object.freeze(new Set([
    ID.STALACTITE, ID.STALAGMITE, ID.STALACTITE_TIP, ID.STALAGMITE_TOP,
]));

/** Tudo que o jogador ergue ou fabrica. Nunca conta como teto natural. */
export const BUILT_BLOCK_IDS = Object.freeze(new Set([
    ID.PLANKS, ID.COBBLE, ID.LOG, ID.CRAFTING_TABLE, ID.FURNACE, ID.CHEST,
    ID.TORCH, ID.TORCH_WALL_XP, ID.TORCH_WALL_XN, ID.TORCH_WALL_ZP, ID.TORCH_WALL_ZN,
    ID.MOFIM_LANTERN, ID.WOOL_BLOCK_WHITE, ID.WOOL_BLOCK_GRAY, ID.WOOL_BLOCK_BLACK,
    ID.WOOD_DOOR_BOTTOM, ID.WOOD_DOOR_TOP, ID.WOOD_DOOR_BOTTOM_OPEN, ID.WOOD_DOOR_TOP_OPEN,
    ID.BED, ID.BED_HEAD, ID.BED_FOOT, ID.BED_GRAY, ID.BED_HEAD_GRAY, ID.BED_FOOT_GRAY,
    ID.BED_BLACK, ID.BED_HEAD_BLACK, ID.BED_FOOT_BLACK,
]));

const CAVE_SAMPLE_RADIUS = 2;
const CAVE_SAMPLE_HEIGHT = 2;
// A sonda olha um voxel abaixo dos pés: o piso pesa tanto quanto o teto para
// dizer "estou dentro da pedra", e sem ele o jogador apoiado na rocha contaria
// só o teto.
const CAVE_SAMPLE_FLOOR = 1;

/**
 * Lê o volume ao redor da cabeça do jogador num `chunk` de 16 × 16.
 *
 * Devolve contagens, não frações: quem decide o peso de cada uma é
 * `caveFactor`, e manter a leitura crua deixa o teste falar a mesma língua.
 * `getData(lx, y, lz)` isola o layout do chunk de quem chama.
 *
 * Custo: 4 alturas × 5 × 5 células = 100 leituras, uma vez por quadro. Nada é
 * alocado além do objeto de retorno.
 */
export function sampleCaveSurroundings({
    lx, y, lz, getData,
    radius = CAVE_SAMPLE_RADIUS, height = CAVE_SAMPLE_HEIGHT, floor = CAVE_SAMPLE_FLOOR,
}) {
    const out = { natural: 0, built: 0, solid: 0, air: 0, water: 0 };
    for (let dy = -floor; dy <= height; dy++) {
        for (let dz = -radius; dz <= radius; dz++) {
            for (let dx = -radius; dx <= radius; dx++) {
                const type = getData(lx + dx, y + dy, lz + dz);
                if (type === undefined || type === null) continue;
                if (type === 0) { out.air++; continue; }
                if (NATURAL_CAVE_IDS.has(type)) { out.natural++; out.solid++; continue; }
                if (SPELEOTHEM_CAVE_IDS.has(type)) { out.natural++; continue; }
                if (BUILT_BLOCK_IDS.has(type)) { out.built++; out.solid++; continue; }
                if (type >= ID.WATER_FLOW_1 && type <= ID.WATER_FALL) { out.water++; continue; }
                if (type === ID.WATER) { out.water++; continue; }
                // Bloco que não é natural nem construído (vegetação, item solto):
                // não é teto, mas também não deve bloquear a leitura.
                if (type !== 0) out.solid++;
            }
        }
    }
    return out;
}

/**
 * Fator de caverna instantâneo (0..1), sem memória. É a entrada de
 * `stepCaveFactor`, que aplica histerese e amortecimento.
 *
 * Regras, em ordem de desempate:
 * 1. Água na cabeça, céu aberto ou chão acima do teto: não é caverna.
 * 2. Abrigo construído sem pedra natural ao redor: casa, não caverna. É o
 *    anti-falso-positivo — tábuas, portas e cama de uma casa são `solid` e
 *    baixariam a luz, mas não têm `natural` suficiente.
 * 3. Profundidade manda: quanto mais fundo abaixo da superfície, mais caverna,
 *    com saturação em 32 voxels (a partir daí já é caverna de verdade).
 * 4. Escuridão confirma: sem luz do céu é o sinal mais forte de subsolo.
 * 5. Corredores de 1 bloco cercados de pedra também valem, mesmo rasos.
 */
export function caveFactor({
    skyLight = 15, playerY = 0, surfaceY = 0, submerged = false,
    natural = 0, built = 0, solid = 0, air = 0,
} = {}) {
    const sky = Number(skyLight);
    const player = Number(playerY);
    const surface = Number(surfaceY);
    if (submerged) return 0;
    if (!Number.isFinite(sky) || !Number.isFinite(player) || !Number.isFinite(surface)) return 0;
    if (sky > 1) return 0;
    if (player >= surface - 2) return 0;

    const depth = surface - player;
    // Casa de tábuas: quase tudo sólido é construído e quase nada é pedra.
    if (built > 0 && natural < built) return 0;

    const naturalShare = solid > 0 ? clamp01(natural / solid) : 0;
    const depthFactor = clamp01((depth - 3) / 32);
    const darkFactor = clamp01((2 - sky) / 2);
    // Corredor fechado: pouca coisa para onde ir, tudo pedra.
    const enclosed = natural >= 8 && air <= 6
        ? clamp01((natural - 8) / 16) * clamp01((12 - air) / 8)
        : 0;
    const raw = Math.max(depthFactor * (0.35 + 0.65 * darkFactor) * naturalShare, enclosed * naturalShare);
    return clamp01(raw);
}

/** Limiares de entrada e saída da histerese. A folga evita piscar na boca. */
export const CAVE_ENTER_LEVEL = 0.35;
export const CAVE_EXIT_LEVEL = 0.18;
/** Segundos para o fador subir e descer (amortecimento dependente de `dt`). */
export const CAVE_RISE_SECONDS = 1.4;
export const CAVE_FALL_SECONDS = 2.6;
/** Abaixo disto o fator é tratado como zero: não vale gastar nó de áudio. */
export const CAVE_SILENT_BELOW = 0.02;

/** Estado inicial do fator. `active` é a memória da histerese. */
export function createCaveFactorState() {
    return { level: 0, active: false };
}

/**
 * Avança o fator um quadro. Delega `target` a `caveFactor` (instantâneo) e
 * aplica histerese + interpolação exponencial dependente de `dt`.
 *
 * A histerese é a memória `state.active`: para *entrar* é preciso passar de
 * `CAVE_ENTER_LEVEL`; uma vez dentro, só *sai* abaixo de `CAVE_EXIT_LEVEL`.
 * Sem ela, caminhar na boca da caverna ligaria e desligaria a cada passo.
 */
export function stepCaveFactor(state, target, dt) {
    if (!state || typeof state !== 'object') return 0;
    const raw = clamp01(Number(target) || 0);
    const instant = { level: Number(state.level) || 0, active: Boolean(state.active) };

    if (!Number.isFinite(dt) || dt <= 0) return instant.level;

    if (state.active) {
        if (raw < CAVE_EXIT_LEVEL) state.active = false;
    } else if (raw > CAVE_ENTER_LEVEL) {
        state.active = true;
    }

    const goal = state.active ? raw : 0;
    const current = Number(state.level) || 0;
    // Amortecimento exponencial: 1 - e^(-dt/tau). Nunca ultrapassa o alvo e
    // independe da taxa de quadros — 30 e 144 Hz chegam ao mesmo lugar.
    const tau = goal > current ? CAVE_RISE_SECONDS : CAVE_FALL_SECONDS;
    const alpha = 1 - Math.exp(-dt / tau);
    let next = current + (goal - current) * alpha;
    if (next < CAVE_SILENT_BELOW && goal === 0) next = 0;
    state.level = clamp01(next);
    return state.level;
}

// ── Pingos d'água e eco de caverna (Parte 1.2) ───────────────────────────────
//
// A ressonância da Parte 1.1 é um colchão contínuo. Estas funções acrescentam os
// dois sinais que dizem "caverna" ao ouvido: a gota com cauda de eco e a
// reflexão curta que dá corpo aos passos e à picareta.

/** Semente fixa do agendador: mesma sessão, mesmos pingos. */
export const DRIP_SEED = 0x5eed1e5;
/** Intervalo médio entre gotas (segundos) numa caverna sem estalactite. */
export const DRIP_INTERVAL_SECONDS = Object.freeze([3.2, 8.4]);
/** Com estalactite próxima o intervalo encurta até este fator (mais pingos). */
export const DRIP_NEAR_FACTOR = 0.42;
/** Abaixo deste `caveFactor` não há pingo nenhum. */
export const DRIP_MIN_CAVE_FACTOR = 0.35;
/** Raio (em blocos) em que uma estalactite conta como "perto". */
export const DRIP_SPELEOTHEM_RADIUS = 6;

const clampByte = value => Math.min(1, Math.max(0, Number(value) || 0));

/**
 * Frequência relativa dos pingos: 1 no pior caso (sem estalactite), maior perto
 * delas. `nearby` são as estalactites num raio de `DRIP_SPELEOTHEM_RADIUS`.
 *
 * A curva é suave de propósito: passar de uma estalactite para três não deve
 * dobrar o ritmo de repente, senão o som vira metralhadora ao andar.
 */
export function dripRateFor({ caveFactor = 0, nearby = 0 } = {}) {
    const level = clampByte(caveFactor);
    if (level <= DRIP_MIN_CAVE_FACTOR) return 0;
    const near = Math.max(0, Number(nearby) || 0);
    // 0 estalactite → 1×, 1 → ~1,4×, 2 → ~1,8×, 6+ → satura em 1/0.42 ≈ 2,4×
    const boost = 1 + 1.4 * (1 - Math.exp(-near / 2));
    // Entra suavemente acima do limiar: o pingo não aparece no talo.
    const ramp = clampByte((level - DRIP_MIN_CAVE_FACTOR) / (1 - DRIP_MIN_CAVE_FACTOR));
    return Math.min(1 / DRIP_NEAR_FACTOR, boost) * (0.55 + 0.45 * ramp);
}

/**
 * Próximo intervalo entre gotas, em segundos. Determinístico pela semente:
 * `random` é um PRNG injetado (em produção, `mulberry32(DRIP_SEED)`).
 */
export function nextDripInterval({ caveFactor = 0, nearby = 0, random }) {
    const rate = dripRateFor({ caveFactor, nearby });
    if (!(rate > 0)) return Infinity;
    const [min, max] = DRIP_INTERVAL_SECONDS;
    const u = clampByte(random ? random() : 0.5);
    const base = min + (max - min) * u;
    return base / rate;
}

/** Estado do agendador. `remaining` é o tempo até a próxima gota. */
export function createDripState(seed = DRIP_SEED) {
    return { remaining: 2.5, random: mulberry32(seed), seed, drops: 0 };
}

/**
 * Avança o agendador um quadro. Devolve quantas gotas tocar agora — quase
 * sempre 0 ou 1; o laço existe para um quadro muito longo não perder o pulso.
 *
 * Sem caverna o contador `remaining` fica em zero e retorna 0 na hora: ao entrar
 * na caverna, a primeira gota cai depois de um intervalo natural, não colada na
 * transição.
 */
export function stepDrips(state, dt, { caveFactor = 0, nearby = 0 } = {}) {
    if (!state || typeof state !== 'object') return 0;
    const rate = dripRateFor({ caveFactor, nearby });
    if (!(rate > 0)) {
        state.remaining = 0;
        return 0;
    }
    if (!Number.isFinite(dt) || dt <= 0) return 0;
    if (!(state.remaining > 0)) {
        state.remaining = nextDripInterval({ caveFactor, nearby, random: state.random });
        return 0;
    }
    state.remaining -= dt;
    let drops = 0;
    while (state.remaining <= 0 && drops < 4) {
        drops++;
        state.remaining += nextDripInterval({ caveFactor, nearby, random: state.random });
    }
    state.drops += drops;
    return drops;
}

/** Eco dos impactos: parâmetros do slapback. */
export const CAVE_ECHO_MIN_FACTOR = 0.45;
export const CAVE_ECHO_DELAY_SECONDS = Object.freeze([0.055, 0.085]);
export const CAVE_ECHO_MAX_GAIN = 0.26;
/** Som mais grave ecoa mais: a pedra reflete, a grama absorve. */
export const CAVE_ECHO_HARD_GAIN = 1;

/**
 * Ganho do eco de um impacto (0 = sem eco), proporcional a `caveFactor`.
 *
 * `hardness` escala de 0 (material macio) a 1 (pedra/minério). Passos em pedra
 * ecoam; passos em terra quase não. É o que faz a picareta soar dentro da
 * caverna sem transformar o caminhar no capim em catedral.
 */
export function caveEchoGain({ caveFactor = 0, hardness = 1 } = {}) {
    const level = clampByte(caveFactor);
    if (level <= CAVE_ECHO_MIN_FACTOR) return 0;
    const hard = clampByte(hardness);
    const span = 1 - CAVE_ECHO_MIN_FACTOR;
    const t = clampByte((level - CAVE_ECHO_MIN_FACTOR) / span);
    return CAVE_ECHO_MAX_GAIN * t * (0.35 + 0.65 * hard) * CAVE_ECHO_HARD_GAIN;
}

/** Atraso do slapback, em segundos, estável para um mesmo `caveFactor`. */
export function caveEchoDelay(caveFactor = 0) {
    const level = clampByte(caveFactor);
    const [min, max] = CAVE_ECHO_DELAY_SECONDS;
    return min + (max - min) * level;
}
