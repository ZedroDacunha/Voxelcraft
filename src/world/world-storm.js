// Relâmpagos da tempestade: agendamento, envelope de clarões e o raio.
//
// Módulo **puro**: sem DOM, sem Three.js, sem relógio de verdade. Tudo o que
// depende do mundo entra por parâmetro (`seed` para o sorteio, `dt` para o
// tempo), então o comportamento é reprodutível em teste — ao contrário de um
// `Math.random()` solto, que faria o mesmo teste passar hoje e falhar amanhã.
//
// O desenho ([[world-sky.js]]) e o trovão (Parte 1.2) são consumidores: daqui
// só sai número. O clarão é um envelope de **intensidade** por tempo; quem
// transforma isso em luz é o céu.
//
// ## O envelope
//
// Um relâmpago de verdade não é um pulso só: é um clarão forte seguido de um ou
// dois repiques, enquanto o canal ionizado continua disparando. O envelope aqui
// imita isso — pulso principal em `t = 0` e 1–2 repiques rápidos ([[PULSE_GAP_MIN]],
// [[PULSE_GAP_MAX]]) dentro de uma janela total de [[FLASH_MIN_SECONDS]] a
// [[FLASH_MAX_SECONDS]].
//
// ## O gancho do trovão
//
// `consumeTriggeredLightnings()` é a fila do áudio da Parte 1.2. Quem chama
// drena e recebe `{ distance, intensity, azimuth }` — a distância em blocos é a
// que vai virar atraso (o som viaja a ~343 m/s, então 120 blocos são ~0,35 s).
// O consumo zera a fila: o trovão toca uma vez por relâmpago, não a cada quadro.

import { mulberry32 } from '../../world-math.js';
import {
    buildBoltGeometry, chooseStrikeColumn, createBoltGeometry, createBoltPulse,
    createStrikeColumn, readSurfaceKind, startBoltPulse,
} from './world-lightning-bolt.js';

/** Abaixo disto a tempestade não produz relâmpagos (chuva comum também não). */
export const STORM_FLASH_THRESHOLD = 0.35;

/** Intervalo entre relâmpagos durante a tempestade (segundos). */
export const LIGHTNING_INTERVAL_MIN = 6;
export const LIGHTNING_INTERVAL_MAX = 18;

/** Distância do raio ao jogador, em blocos — vira o atraso do trovão na 1.2. */
export const LIGHTNING_DISTANCE_MIN = 35;
export const LIGHTNING_DISTANCE_MAX = 260;

/** Duração total do envelope de clarões. */
export const FLASH_MIN_SECONDS = 0.25;
export const FLASH_MAX_SECONDS = 0.45;

/** Folga entre o clarão principal e cada repique. */
const PULSE_GAP_MIN = 0.035;
const PULSE_GAP_MAX = 0.11;

/** Quanto cada repique perde em relação ao pulso principal. */
const AFTERGLOW_FALLOFF = 0.55;

/** Pontos do raio: quantos segmentos e qual abertura do zigue-zague. */
const BOLT_SEGMENTS_MIN = 9;
const BOLT_SEGMENTS_MAX = 15;
const BOLT_SPREAD = 0.42;
const BOLT_BRANCHES_MIN = 1;
const BOLT_BRANCHES_MAX = 3;

/** Altura em que o raio começa (base das nuvens) e onde termina (horizonte). */
const BOLT_TOP = 1;
const BOLT_BOTTOM = -0.18;

const clamp01 = value => (value < 0 ? 0 : value > 1 ? 1 : value);

/**
 * Curva de um pulso: sobe num piscar, cai exponencial.
 *
 * `age` em segundos desde o pico, `decay` a constante de tempo. O ataque é
 * instantâneo de propósito — um relâmpago real chega ao olho sem rampa; a
 * suavização que interessa acontece na soma dos pulsos, não no ataque de cada
 * um.
 */
export function pulseAt(age, decay) {
    if (!(age >= 0) || !(decay > 0)) return 0;
    return Math.exp(-age / decay);
}

/**
 * Intensidade do clarão no instante `age` (segundos desde o primeiro pulso).
 *
 * Soma os pulsos do envelope: o principal com peso 1 e cada repique com
 * [[AFTERGLOW_FALLOFF]]^n. Devolve 0 antes do início e depois do fim — fora do
 * envelope não há clarão nenhum, e é isso que permite ao céu desligar o raio.
 */
export function flashIntensityAt(envelope, age) {
    if (!envelope || !(age >= 0)) return 0;
    // Passou da janela, acabou: zero exato, para o céu poder apagar o raio sem
    // resíduo e o teste poder afirmar igualdade (a exponencial nunca chega a 0).
    if (age > envelope.duration) return 0;
    const pulses = envelope.pulses;
    if (!pulses || !pulses.length) return 0;
    let sum = 0;
    for (let i = 0; i < pulses.length; i++) {
        const pulse = pulses[i];
        if (age < pulse.at) continue;
        sum += pulse.peak * pulseAt(age - pulse.at, pulse.decay);
    }
    return sum > 1 ? 1 : sum;
}

/**
 * Sorteia o envelope de um relâmpago.
 *
 * Devolve `{ pulses, duration }`. `pulses` são `{ at, peak, decay }`, com `at`
 * crescente a partir de 0. O total (`duration`) é a soma do último `at` com o
 * tempo que o último pulso leva para cair abaixo do limiar visual
 * ([[FLASH_VISIBLE]]).
 *
 * `random` é injetado para o teste ser determinístico; quem chama de verdade
 * passa o PRNG da tempestade.
 */
export const FLASH_VISIBLE = 0.05;
export function createFlashEnvelope(random) {
    const afterglows = random() < 0.35 ? 1 : 2;
    const pulses = [{ at: 0, peak: 0.86 + random() * 0.14, decay: 0.012 + random() * 0.01 }];
    let at = 0;
    for (let i = 0; i < afterglows; i++) {
        at += PULSE_GAP_MIN + random() * (PULSE_GAP_MAX - PULSE_GAP_MIN);
        const peak = pulses[0].peak * AFTERGLOW_FALLOFF ** (i + 1) * (0.8 + random() * 0.2);
        pulses.push({ at, peak, decay: 0.02 + random() * 0.012 });
    }
    // A janela total fica entre FLASH_MIN e FLASH_MAX: se o sorteio passou, o
    // último pulso encolhe; se ficou curto, o envelope respira um pouco mais.
    const last = pulses[pulses.length - 1];
    const target = FLASH_MIN_SECONDS + random() * (FLASH_MAX_SECONDS - FLASH_MIN_SECONDS);
    let duration = last.at + last.decay * Math.log(last.peak / FLASH_VISIBLE);
    if (duration < target) {
        const stretch = target / Math.max(duration, 1e-4);
        for (const pulse of pulses) { pulse.at *= stretch; pulse.decay *= stretch; }
        duration = target;
    }
    return { pulses, duration };
}

/**
 * Os pontos de um raio ramificado, em coordenadas de céu normalizadas.
 *
 * `x`/`z` ficam em `[-1, 1]` (o céu multiplica pela distância desejada), `y`
 * desce de [[BOLT_TOP]] até [[BOLT_BOTTOM]] com zigue-zague. O zigue-zague é
 * **deslocamento acumulado** (soma de passos pequenos), não ruído branco: um
 * raio é um caminho contínuo, e passos independentes o fariam voltar no próprio
 * eixo.
 *
 * Devolve `{ main: Float32Array, branches: Float32Array[] }`, com `main` como
 * pares de pontos consecutivos (`[x0,y0,z0, x1,y1,z1, ...]`) prontos para um
 * `LineSegments`. Cada ramo nasce num ponto do tronco e cai mais raso e mais
 * torto — o formato clássico do raio em forquilha.
 */
export function createBoltShape(random) {
    const segments = BOLT_SEGMENTS_MIN + Math.floor(random() * (BOLT_SEGMENTS_MAX - BOLT_SEGMENTS_MIN + 1));
    const points = [];
    let x = 0, z = 0;
    for (let i = 0; i <= segments; i++) {
        const t = i / segments;
        if (i > 0) {
            // Cada passo desloca o caminho um pouco; a volta no fim evita que a
            // soma sempre passe do limite do quadro.
            x += (random() * 2 - 1) * BOLT_SPREAD / segments * 3;
            z += (random() * 2 - 1) * BOLT_SPREAD / segments * 3;
            x = Math.max(-0.8, Math.min(0.8, x));
            z = Math.max(-0.8, Math.min(0.8, z));
        }
        points.push([x, BOLT_TOP + (BOLT_BOTTOM - BOLT_TOP) * t, z]);
    }
    // Vira pares consecutivos: N pontos → N-1 segmentos → 2(N-1) vértices.
    const main = new Float32Array((points.length - 1) * 6);
    for (let i = 0; i < points.length - 1; i++) {
        main.set(points[i], i * 6);
        main.set(points[i + 1], i * 6 + 3);
    }
    const branchCount = BOLT_BRANCHES_MIN + Math.floor(random() * (BOLT_BRANCHES_MAX - BOLT_BRANCHES_MIN + 1));
    const branches = [];
    for (let b = 0; b < branchCount; b++) {
        // Sai de um ponto qualquer do tronco e desce menos (ramo curto).
        const start = 1 + Math.floor(random() * (points.length - 3));
        const [sx, sy, sz] = points[start];
        const length = 2 + Math.floor(random() * 3);
        const branch = [];
        let bx = sx, by = sy, bz = sz;
        for (let i = 0; i < length; i++) {
            branch.push(bx, by, bz);
            bx += (random() * 2 - 1) * 0.26;
            by -= (BOLT_TOP - BOLT_BOTTOM) / segments * (0.6 + random() * 0.5);
            bz += (random() * 2 - 1) * 0.26;
            branch.push(bx, by, bz);
        }
        branches.push(new Float32Array(branch));
    }
    return { main, branches };
}

/**
 * O sistema de relâmpagos da tempestade.
 *
 * `createStormLightningSystem({ seed })` — o estado inteiro é interno, como no
 * resto do clima. A cada quadro:
 *
 * ```js
 * system.update(dt, stormIntensity);
 * const flash = system.flash;          // 0..1, já com o conforto aplicado
 * ```
 *
 * `comfort` é o multiplicador de acessibilidade (`1` normal, menor quando o
 * jogador pediu efeitos suaves): ele entra **no pico**, não no relógio, para o
 * raio continuar no mesmo instante para todo mundo e o trovão da 1.2 não
 * desencontrar.
 */
export function createStormLightningSystem({ seed = 1, comfort = 1 } = {}) {
    // PRNG próprio, derivado da semente do mundo: dois mundos com a mesma seed
    // veem os mesmos relâmpagos, e o teste sabe o que esperar.
    const random = mulberry32((seed | 0) ^ 0x5c0de);
    const triggers = [];
    let timer = LIGHTNING_INTERVAL_MIN + random() * (LIGHTNING_INTERVAL_MAX - LIGHTNING_INTERVAL_MIN);
    let envelope = null;
    let age = 0;
    let flash = 0;
    let comfortScale = clamp01(comfort);
    let active = false;
    let strikes = 0;
    let lastStrike = null;
    // Estado do raio físico, pré-alocado: um objeto de geometria (buffers fixos)
    // e um de pulso por sistema. Nada é criado no `update`.
    const boltGeometry = createBoltGeometry();
    const boltPulse = createBoltPulse();
    const strikeColumn = createStrikeColumn();

    function schedule() {
        // O próximo intervalo já sai do PRNG na hora do disparo: o sorteio não
        // depende de quantos quadros a tempestade durou, só de quantos raios.
        timer = LIGHTNING_INTERVAL_MIN + random() * (LIGHTNING_INTERVAL_MAX - LIGHTNING_INTERVAL_MIN);
    }

    // Diagnóstico da 1.3: quantos raios acharam coluna no mundo e quantos não.
    let physicalStrikes = 0;
    let fallenBack = 0;

    function strike(originX, originZ, world) {
        envelope = createFlashEnvelope(random);
        age = 0;
        active = true;
        strikes++;
        // O raio **físico** procura uma coluna real no mapa. Quando o mundo não
        // está disponível (teste puro, carregamento), cai no formato de céu da
        // 1.1 — o raio ainda existe, só não toca o chão.
        let physical = false;
        if (world && Number.isFinite(originX) && Number.isFinite(originZ)) {
            physical = chooseStrikeColumn(world, originX, originZ, random, strikeColumn);
        }
        if (physical) {
            physicalStrikes++;
            buildBoltGeometry(boltGeometry, strikeColumn.x, strikeColumn.y, strikeColumn.z, random);
            startBoltPulse(boltPulse, random);
            // Distância **3D real** até o jogador: o trovão da 1.2 e o tremor da
            // câmera usam a mesma, e é o que faz um raio a 20 blocos na diagonal
            // soar como 20 e não como a distância horizontal.
            const dx = boltGeometry.baseX - originX;
            const dy = boltGeometry.baseY;
            const dz = boltGeometry.baseZ - originZ;
            const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
            // O azimute continua existindo para o consumidor antigo (o céu e o
            // teste da 1.1), mas agora vem da posição real do impacto.
            const azimuth = Math.atan2(dz, dx);
            const proximity = 1 - Math.min(1, Math.max(0,
                (distance - LIGHTNING_DISTANCE_MIN) /
                (LIGHTNING_DISTANCE_MAX - LIGHTNING_DISTANCE_MIN)));
            const intensity = 0.55 + 0.45 * proximity;
            lastStrike = {
                distance, intensity, azimuth, physical: true,
                shape: createBoltShape(random),
                x: boltGeometry.baseX, y: boltGeometry.baseY, z: boltGeometry.baseZ,
                strikeX: strikeColumn.x, strikeY: strikeColumn.y, strikeZ: strikeColumn.z,
                surface: strikeColumn.surface,
                bolt: boltGeometry, pulse: boltPulse,
            };
            // O disparo leva a posição física: é dela que saem a luz do impacto,
            // as partículas, o terreno e a reação dos mobs. A fila é a mesma; o
            // formato do raio não entra nela (o áudio não desenha).
            triggers.push({
                distance, intensity, azimuth,
                x: lastStrike.x, y: lastStrike.y, z: lastStrike.z,
                strikeX: strikeColumn.x, strikeY: strikeColumn.y, strikeZ: strikeColumn.z,
                surface: strikeColumn.surface,
                physical: true,
            });
        } else {
            fallenBack++;
            const distance = LIGHTNING_DISTANCE_MIN + random() * (LIGHTNING_DISTANCE_MAX - LIGHTNING_DISTANCE_MIN);
            const azimuth = random() * Math.PI * 2;
            const shape = createBoltShape(random);
            const proximity = 1 - (distance - LIGHTNING_DISTANCE_MIN) /
                (LIGHTNING_DISTANCE_MAX - LIGHTNING_DISTANCE_MIN);
            lastStrike = { distance, intensity: 0.55 + 0.45 * proximity, azimuth, shape, physical: false };
            triggers.push({ distance, intensity: lastStrike.intensity, azimuth, physical: false });
        }
        schedule();
    }

    /**
     * Dispara um raio **agora** numa coluna exata (comando `/raio`).
     *
     * Diferente do `strike` natural: aqui o alvo não é sorteado nem passa pelo
     * buffer de segurança — o jogador pediu aquele ponto. Mesmo assim o raio é
     * o mesmo objeto (geometria, pulso, disparo na fila), então o trovão, o
     * tremor e a reação dos mobs acontecem exatamente como num raio natural.
     *
     * Devolve a posição atingida, ou `false` quando o mundo não está pronto.
     */
    function strikeAt(x, y, z, origin, world) {
        if (!world || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return false;
        envelope = createFlashEnvelope(random);
        age = 0;
        active = true;
        strikes++;
        physicalStrikes++;
        buildBoltGeometry(boltGeometry, x, y, z, random);
        startBoltPulse(boltPulse, random);
        const originX = origin ? Number(origin.x) : boltGeometry.baseX;
        const originZ = origin ? Number(origin.z) : boltGeometry.baseZ;
        const dx = boltGeometry.baseX - originX;
        const dy = boltGeometry.baseY;
        const dz = boltGeometry.baseZ - originZ;
        const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
        const azimuth = Math.atan2(dz, dx);
        const proximity = 1 - Math.min(1, Math.max(0,
            (distance - LIGHTNING_DISTANCE_MIN) / (LIGHTNING_DISTANCE_MAX - LIGHTNING_DISTANCE_MIN)));
        const intensity = 0.55 + 0.45 * proximity;
        const surface = readSurfaceKind(world, x, y, z);
        lastStrike = {
            distance, intensity, azimuth, physical: true,
            shape: createBoltShape(random),
            x: boltGeometry.baseX, y: boltGeometry.baseY, z: boltGeometry.baseZ,
            strikeX: x, strikeY: y, strikeZ: z, surface,
            bolt: boltGeometry, pulse: boltPulse,
        };
        triggers.push({
            distance, intensity, azimuth,
            x: lastStrike.x, y: lastStrike.y, z: lastStrike.z,
            strikeX: x, strikeY: y, strikeZ: z, surface, physical: true,
        });
        schedule();
        return true;
    }

    /**
     * Passo da tempestade.
     *
     * `origin` e `world` são opcionais para não quebrar quem já chamava só com
     * `(dt, intensidade)`: sem eles, o raio cai como template de céu (1.1). Com
     * eles, o raio procura uma coluna real e atinge o terreno (1.3).
     */
    function update(dt, stormIntensity = 0, origin = null, world = null) {
        const intensity = clamp01(stormIntensity);
        if (!(dt > 0)) return flash;
        const originX = origin ? Number(origin.x) : NaN;
        const originZ = origin ? Number(origin.z) : NaN;
        if (intensity < STORM_FLASH_THRESHOLD) {
            // Sem tempestade não há clarão nenhum — nem o raio anterior termina
            // de piscar. A intensidade cai junto com a chuva e o envelope morre
            // com ela, para não haver relâmpago em céu limpo.
            envelope = null;
            active = false;
            flash = 0;
            timer = LIGHTNING_INTERVAL_MIN + random() * (LIGHTNING_INTERVAL_MAX - LIGHTNING_INTERVAL_MIN);
            return flash;
        }
        timer -= dt;
        if (timer <= 0) strike(originX, originZ, world);
        if (envelope) {
            // Amostra **antes** de avançar o relógio: o pulso principal tem
            // constante de tempo de ~30 ms e um quadro de 60 Hz dura 16 ms — se
            // o primeiro quadro já chegasse atrasado, o pico nunca apareceria e
            // o relâmpago viraria um pisca sem força.
            flash = flashIntensityAt(envelope, age) * comfortScale;
            if (age > envelope.duration) { envelope = null; active = false; flash = 0; }
            else age += dt;
        } else {
            flash = 0;
        }
        return flash;
    }

    // Array devolvido quando não há raio nenhum. Sem isto, `splice(0, 0)` cria um
    // `[]` novo a **cada quadro** do laço de render — e são ~8 relâmpagos por
    // tempestade contra 60 quadros por segundo. Um raio de verdade (raro) pode
    // alocar o seu array; o quadro silencioso, não.
    const NENHUM_DISPARO = Object.freeze([]);

    /** Tira da fila os raios novos; a 1.2 usa a distância para o atraso do som. */
    function consumeTriggeredLightnings() {
        if (triggers.length === 0) return NENHUM_DISPARO;
        return triggers.splice(0, triggers.length);
    }

    return {
        update,
        strikeAt,
        consumeTriggeredLightnings,
        /**
         * Quantos raios estão na fila. O laço do jogo consulta isto antes de
         * drenar, para o quadro sem relâmpago não chamar nem o `splice`.
         */
        get pendingTriggers() { return triggers.length; },
        /** Conforto visual (0..1): 1 normal, menor suaviza o pico. */
        setComfort(value) { comfortScale = clamp01(value); },
        /** Fim de tempestade à força (comando `/clima limpo`, por exemplo). */
        reset() {
            envelope = null; active = false; flash = 0; age = 0; triggers.length = 0;
            timer = LIGHTNING_INTERVAL_MIN + random() * (LIGHTNING_INTERVAL_MAX - LIGHTNING_INTERVAL_MIN);
        },
        get flash() { return flash; },
        /** O relâmpago em curso (distância, azimute e o raio), ou `null`. */
        get current() { return active ? lastStrike : null; },
        get flashing() { return active; },
        get strikes() { return strikes; },
        /**
         * O raio físico em curso: `{ bolt, pulse, x, y, z, ... }` ou `null`.
         *
         * O renderizador ([[world-lightning-render.js]]) lê daqui uma vez por
         * relâmpago e escreve as matrizes de instância. Não é cópia: `bolt` é o
         * buffer pré-alocado do sistema, reescrito no próximo raio.
         */
        get physical() { return lastStrike && lastStrike.physical ? lastStrike : null; },
        /** O pulso da piscada em curso (pré-alocado, mutado por quadro). */
        get pulse() { return lastStrike && lastStrike.physical ? boltPulse : null; },
        /** Quantos raios acharam coluna no mundo (diagnóstico de teste). */
        get physicalStrikes() { return physicalStrikes; },
        /** Quantos caíram no formato de céu por falta de mundo. */
        get fallenBackStrikes() { return fallenBack; },
        /** Encerra o raio físico em curso (a piscada acabou). */
        clearPhysical() { lastStrike = null; },
        get comfort() { return comfortScale; },
    };
}
