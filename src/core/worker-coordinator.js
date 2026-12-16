// Coordenador de workers: orçamento de núcleos, backpressure e telemetria.
//
// O problema que este módulo resolve não é "faltam workers", é "temos workers
// demais". Um pool dimensionado só por `hardwareConcurrency` ignora que a
// thread principal precisa de folga para render, física, áudio e input — e que
// um save crítico no IndexedDB compete com tudo. O coordenador é o lugar único
// onde essa conta é feita, para o pool, o save e o painel F3 não divergirem.
//
// 100% puro: sem `window`, sem `Worker`, sem timers. O tempo entra por `dt` e
// por `notifyFrameTime`; quem agenda de verdade é quem chama.

/** Núcleos assumidos quando o navegador não informa nada. */
export const FALLBACK_CORES = 4;
/** Um núcleo para a thread principal, outro para terreno/save. */
export const RESERVED_CORES = 2;
/** Teto absoluto do pool de malha, igual ao do `world-mesher-pool.js`. */
export const MAX_MESHER_WORKERS = 4;

/** Limiares de frame time, em milissegundos. */
export const FRAME_BUDGET_MS = 16.6;
export const FRAME_RECOVER_MS = 15.5;
export const FRAME_SPIKE_MS = 22;
/** Constante de tempo da média móvel exponencial do quadro. */
export const FRAME_EMA_ALPHA = 0.1;
/** Janela de jobs simultâneos por worker: 2 normal, 1 sob pressão. */
export const MAX_IN_FLIGHT_NORMAL = 2;
export const MAX_IN_FLIGHT_PRESSURE = 1;
/** Jobs NORMAL despachados por frame sob pressão. */
export const NORMAL_PER_FRAME_PRESSURE = 1;
/**
 * Tempo máximo que um save crítico pode segurar o despacho NORMAL. Se a
 * transação falhar em silêncio e ninguém avisar o fim, o coordenador solta
 * sozinho — nunca travar o mundo por causa de um callback perdido.
 */
export const CRITICAL_SAVE_TIMEOUT_MS = 2500;

const clampInt = (value, min, max) => Math.min(max, Math.max(min, Math.floor(Number(value) || 0)));

/**
 * Quantos mesher workers a máquina comporta.
 *
 * Núcleos totais menos a reserva (`RESERVED_CORES`), presos ao teto de 4. Com
 * 1 ou 2 núcleos sobra 0 ou 1: o piso é 1, porque sem nenhum worker o jogo cai
 * no mesher síncrono e engasga mais do que economiza.
 *
 * **Igual a `mesherPoolSize` de propósito.** A tabela original pedia 2 workers
 * com 3 núcleos e 3 com 6, números que não saem de "total menos 2 reservados" —
 * a tabela contradizia a própria regra. Quem manda é a fórmula, que é a que o
 * `world-mesher-pool.js` já aplica e que 16 testes travam. `worker-coordinator`
 * e pool nunca podem divergir: há asserção comparando os dois em várias
 * contagens de núcleo.
 *
 * `override` (vindo de `?workers=N` ou de `?mesherWorkers=N`) vence o cálculo,
 * mas continua preso a 1..4.
 */
export function computeWorkerBudget(cores = globalThis.navigator?.hardwareConcurrency, override = null) {
    const total = Number.isFinite(cores) && cores > 0 ? Math.floor(cores) : FALLBACK_CORES;
    const mesher = clampInt(total - RESERVED_CORES, 1, MAX_MESHER_WORKERS);
    const forced = override === null || override === undefined || override === ''
        ? null
        : Number(override);
    const target = Number.isFinite(forced) && forced > 0
        ? clampInt(forced, 1, MAX_MESHER_WORKERS)
        : mesher;
    return {
        cores: total,
        mesher: target,
        // Os subsistemas que o coordenador supervisiona, para o painel F3.
        terrain: 1,
        save: 1,
        reserved: RESERVED_CORES,
        overridden: target !== mesher,
    };
}

/**
 * Cria o coordenador.
 *
 * `now` é injetável para o teste controlar o relógio sem `setTimeout`, o que
 * mantém o módulo puro e o teste determinístico.
 */
export function createWorkerCoordinator({
    cores = globalThis.navigator?.hardwareConcurrency,
    override = null,
    now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
} = {}) {
    const budget = computeWorkerBudget(cores, override);
    const pools = new Map();

    // Estado de frame: média móvel exponencial e o pico do quadro mais recente.
    let emaFrameMs = FRAME_BUDGET_MS;
    let lastFrameMs = FRAME_BUDGET_MS;
    let pressure = false;

    // Save crítico: quando começou (null = inativo) e quantas vezes o timeout
    // de segurança precisou soltar sozinho.
    let criticalSaveSince = null;
    let criticalSaveTimeouts = 0;

    // Telemetria de vazão.
    let deferredNormal = 0;
    let deferredTotal = 0;
    let pumps = 0;

    function registerPool(name, { active = 0, target = budget.mesher } = {}) {
        pools.set(String(name), { active: Math.max(0, Number(active) || 0), target: Math.max(0, Number(target) || 0) });
        return pools.get(String(name));
    }

    function unregisterPool(name) {
        return pools.delete(String(name));
    }

    function setPoolActive(name, active) {
        const pool = pools.get(String(name));
        if (!pool) return false;
        pool.active = Math.max(0, Number(active) || 0);
        return true;
    }

    /** `true` se o save crítico está segurando o despacho agora. */
    function criticalSaveActive() {
        if (criticalSaveSince === null) return false;
        if (now() - criticalSaveSince >= CRITICAL_SAVE_TIMEOUT_MS) {
            criticalSaveSince = null;
            criticalSaveTimeouts++;
            return false;
        }
        return true;
    }

    /**
     * Liga/desliga o modo de save crítico. O timeout é avaliado na consulta, não
     * por timer: se o fim nunca chegar, a próxima pergunta já devolve `false`.
     */
    function setCriticalSaveActive(active) {
        if (active) {
            if (criticalSaveSince === null) criticalSaveSince = now();
        } else {
            criticalSaveSince = null;
        }
        return criticalSaveActive();
    }

    /**
     * Alimenta a média do quadro. Um pico isolado acima de `FRAME_SPIKE_MS`
     * entra como pressão mesmo antes da média subir — é o engasgo que o jogador
     * sente, não a média.
     */
    function notifyFrameTime(frameMs) {
        const ms = Number(frameMs);
        if (!Number.isFinite(ms) || ms <= 0) return pressure;
        lastFrameMs = ms;
        emaFrameMs = emaFrameMs + (ms - emaFrameMs) * FRAME_EMA_ALPHA;
        if (emaFrameMs > FRAME_BUDGET_MS || ms > FRAME_SPIKE_MS) pressure = true;
        else if (emaFrameMs < FRAME_RECOVER_MS) pressure = false;
        return pressure;
    }

    /** Janela de jobs simultâneos por worker: 1 sob pressão, 2 folgado. */
    function maxInFlightPerWorker() {
        return pressure ? MAX_IN_FLIGHT_PRESSURE : MAX_IN_FLIGHT_NORMAL;
    }

    /**
     * Modo de vazão atual, do mais restritivo ao mais livre:
     * - `SAVE`: save crítico em andamento (só HIGH sai);
     * - `FRAME`: orçamento de quadro estourado (NORMAL cadência);
     * - `OK`: vazão total.
     */
    function mode() {
        if (criticalSaveActive()) return 'SAVE';
        return pressure ? 'FRAME' : 'OK';
    }

    /** Quantos jobs NORMAL podem ser despachados neste frame. */
    function normalAllowance() {
        return mode() === 'OK' ? Infinity : NORMAL_PER_FRAME_PRESSURE;
    }

    /** HIGH nunca é retido: quebrar bloco, abrir porta, areia pousando. */
    function allowsHigh() {
        return true;
    }

    function allowsNormal() {
        return mode() !== 'SAVE';
    }

    /** Chamado pelo pool a cada pump: contabiliza o que ficou para depois. */
    function notePump({ sent = 0, attemptedNormal = 0 } = {}) {
        pumps++;
        if (mode() !== 'OK') {
            const held = Math.max(0, Math.floor(Number(attemptedNormal) || 0) - Math.floor(Number(sent) || 0));
            deferredNormal += held;
            deferredTotal += held;
        }
    }

    function getTelemetry() {
        const mesher = pools.get('mesher') ?? { active: 0, target: budget.mesher };
        return {
            cores: budget.cores,
            mesher: { active: mesher.active, target: mesher.target },
            flow: mode(),
            overridden: budget.overridden,
            emaFrameMs,
            lastFrameMs,
            maxInFlight: maxInFlightPerWorker(),
            deferredNormal,
            deferredTotal,
            criticalSaveTimeouts,
            pumps,
            pools: pools.size,
        };
    }

    /** Linha compacta para o painel F3. */
    function formatTelemetry() {
        const t = getTelemetry();
        const flag = t.overridden ? ' (?)' : '';
        return `Workers: ${t.cores} núcleos${flag} | mesher ${t.mesher.active}/${t.mesher.target}`
            + ` | ${t.flow} | NORMAL adiados ${t.deferredNormal}`
            + ` | quadro ${t.emaFrameMs.toFixed(1)} ms | in-flight ${t.maxInFlight}`;
    }

    function reset() {
        pools.clear();
        emaFrameMs = FRAME_BUDGET_MS;
        lastFrameMs = FRAME_BUDGET_MS;
        pressure = false;
        criticalSaveSince = null;
        criticalSaveTimeouts = 0;
        deferredNormal = 0;
        deferredTotal = 0;
        pumps = 0;
    }

    return {
        budget,
        registerPool,
        unregisterPool,
        setPoolActive,
        setCriticalSaveActive,
        criticalSaveActive,
        notifyFrameTime,
        maxInFlightPerWorker,
        mode,
        normalAllowance,
        allowsHigh,
        allowsNormal,
        notePump,
        getTelemetry,
        formatTelemetry,
        reset,
        get targetWorkers() { return budget.mesher; },
    };
}

// ── Instância compartilhada ──────────────────────────────────────────────────
//
// O pool, o save e o painel precisam falar com o **mesmo** coordenador. Um
// singleton preguiçoso evita passar a referência por cinco camadas — mas ele
// continua testável: `createWorkerCoordinator` é a fábrica pura, e o teste usa
// ela, não este atalho.
let shared = null;

export function getWorkerCoordinator(options) {
    if (!shared) shared = createWorkerCoordinator(options);
    return shared;
}

/** Só para o teste: descarta a instância compartilhada. */
export function resetSharedWorkerCoordinator() {
    shared = null;
}
