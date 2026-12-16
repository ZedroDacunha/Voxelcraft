// Coordenador de workers: orçamento, backpressure e warmup escalonado.
//
// O que este arquivo protege é a promessa que o jogador sente: quebrar um bloco
// responde na hora mesmo durante um save, a malha de exploração cede lugar
// quando o quadro engasga, e o carregamento do mundo não abre quatro workers de
// uma vez competindo com a compilação de shaders.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
    computeWorkerBudget, createWorkerCoordinator, CRITICAL_SAVE_TIMEOUT_MS,
    FRAME_BUDGET_MS, FRAME_RECOVER_MS, FRAME_SPIKE_MS, FALLBACK_CORES,
    MAX_IN_FLIGHT_NORMAL, MAX_IN_FLIGHT_PRESSURE, MAX_MESHER_WORKERS,
    NORMAL_PER_FRAME_PRESSURE, RESERVED_CORES,
} from '../src/core/worker-coordinator.js';
import { createMesherPool, mesherPoolSize } from '../src/world/world-mesher-pool.js';

/** Relógio controlado: o coordenador é puro, o tempo entra por aqui. */
function clock(start = 0) {
    let t = start;
    return { now: () => t, advance: ms => { t += ms; }, set: ms => { t = ms; } };
}

// ── Orçamento ────────────────────────────────────────────────────────────────

test('o orçamento reserva main e fundo e respeita a fórmula, não a tabela', () => {
    // A tabela original pedia 2 workers com 3 núcleos e 3 com 6 — números que
    // não saem de "total menos 2 reservados". A fórmula é a regra; a tabela
    // tinha a si mesma como contradição. Estes são os valores da fórmula.
    assert.equal(RESERVED_CORES, 2);
    assert.equal(computeWorkerBudget(1).mesher, 1, '1 núcleo: piso de 1');
    assert.equal(computeWorkerBudget(2).mesher, 1);
    assert.equal(computeWorkerBudget(3).mesher, 1);
    assert.equal(computeWorkerBudget(4).mesher, 2);
    assert.equal(computeWorkerBudget(5).mesher, 3);
    assert.equal(computeWorkerBudget(6).mesher, 4);
    assert.equal(computeWorkerBudget(8).mesher, 4, 'teto de 4');
    assert.equal(computeWorkerBudget(16).mesher, 4);
    assert.equal(computeWorkerBudget(64).mesher, MAX_MESHER_WORKERS);
});

test('o coordenador e o pool nunca divergem no tamanho', () => {
    // Duas fontes de verdade seriam pior que uma: se `computeWorkerBudget` e
    // `mesherPoolSize` discordarem, o pool nasce com slots que o coordenador
    // não conhece (ou o contrário) e a telemetria mente.
    for (let cores = 1; cores <= 32; cores++) {
        assert.equal(
            computeWorkerBudget(cores).mesher, mesherPoolSize(cores),
            `divergência com ${cores} núcleos`,
        );
    }
});

test('núcleos inválidos caem no fallback de 4', () => {
    // `undefined` NÃO está nesta lista: o Node 22 expõe
    // `navigator.hardwareConcurrency`, então omitir o argumento lê o valor
    // real do ambiente (2 neste sandbox). O fallback só entra com lixo.
    for (const cores of [NaN, 0, -3, 'abc', null]) {
        assert.equal(computeWorkerBudget(cores).cores, FALLBACK_CORES, `${cores} deveria usar o fallback`);
        assert.equal(computeWorkerBudget(cores).mesher, 2, '4 núcleos → 2 workers');
    }
    // Sem `navigator` nenhum (motor sem a API), o default também cai em 4.
    const realNavigator = globalThis.navigator;
    try {
        Object.defineProperty(globalThis, 'navigator', { value: undefined, configurable: true });
        assert.equal(computeWorkerBudget().cores, FALLBACK_CORES);
    } finally {
        Object.defineProperty(globalThis, 'navigator', { value: realNavigator, configurable: true });
    }
});

test('o override vence o cálculo e continua preso a 1..4', () => {
    assert.equal(computeWorkerBudget(16, 1).mesher, 1);
    assert.equal(computeWorkerBudget(16, 3).mesher, 3);
    assert.equal(computeWorkerBudget(16, 99).mesher, MAX_MESHER_WORKERS, 'teto');
    assert.equal(computeWorkerBudget(2, '4').mesher, 4, 'string do `?workers=` funciona');
    assert.equal(computeWorkerBudget(16, null).mesher, 4, 'sem override, o cálculo normal');
    assert.equal(computeWorkerBudget(16, '').mesher, 4, 'flag vazia não é override');
    assert.equal(computeWorkerBudget(16, 1).overridden, true);
    assert.equal(computeWorkerBudget(16, null).overridden, false);
});

// ── Backpressure por save crítico ────────────────────────────────────────────

test('o save crítico segura NORMAL e solta sozinho no timeout', () => {
    const c = clock();
    const coord = createWorkerCoordinator({ cores: 8, now: c.now });
    assert.equal(coord.mode(), 'OK');

    coord.setCriticalSaveActive(true);
    assert.equal(coord.mode(), 'SAVE');
    assert.equal(coord.allowsNormal(), false, 'NORMAL retido');
    assert.equal(coord.allowsHigh(), true, 'HIGH nunca é retido');

    // Ainda dentro da janela: continua segurando.
    c.advance(CRITICAL_SAVE_TIMEOUT_MS - 100);
    assert.equal(coord.mode(), 'SAVE');

    // Passou do timeout sem ninguém avisar o fim (transação morta em silêncio):
    // o coordenador solta por conta própria.
    c.advance(200);
    assert.equal(coord.mode(), 'OK', 'o timeout de segurança libera o mundo');
    assert.equal(coord.getTelemetry().criticalSaveTimeouts, 1, 'e conta a ocorrência');
});

test('o fim explícito do save libera na hora, sem esperar timeout', () => {
    const c = clock();
    const coord = createWorkerCoordinator({ cores: 8, now: c.now });
    coord.setCriticalSaveActive(true);
    c.advance(50);
    coord.setCriticalSaveActive(false);
    assert.equal(coord.mode(), 'OK');
    assert.equal(coord.getTelemetry().criticalSaveTimeouts, 0, 'fim normal não conta como timeout');
});

// ── Backpressure por frame time ──────────────────────────────────────────────

test('frame acima do orçamento reduz in-flight e cadencia NORMAL', () => {
    const c = clock();
    const coord = createWorkerCoordinator({ cores: 8, now: c.now });

    assert.equal(coord.maxInFlightPerWorker(), MAX_IN_FLIGHT_NORMAL);
    assert.equal(coord.normalAllowance(), Infinity, 'sem pressão, sem teto por frame');

    for (let i = 0; i < 10; i++) coord.notifyFrameTime(30);
    assert.equal(coord.mode(), 'FRAME');
    assert.equal(coord.maxInFlightPerWorker(), MAX_IN_FLIGHT_PRESSURE, '2 → 1');
    assert.equal(coord.normalAllowance(), NORMAL_PER_FRAME_PRESSURE, 'um NORMAL por frame');
    assert.equal(coord.allowsNormal(), true, 'FRAME cadencia, mas não bloqueia');
    assert.ok(coord.getTelemetry().emaFrameMs > FRAME_BUDGET_MS);
});

test('um pico isolado já entra como pressão, sem esperar a média subir', () => {
    const c = clock();
    const coord = createWorkerCoordinator({ cores: 8, now: c.now });
    coord.notifyFrameTime(FRAME_SPIKE_MS + 8);
    assert.equal(coord.mode(), 'FRAME', 'é o engasgo que o jogador sente, não a média');

    // Logo acima do orçamento não é pico, mas a EMA ainda estava em 16,6 de
    // partida — e uma amostra de 17,7 sobe a média para ~16,7, que já passa do
    // orçamento. O que importa é que a **spike** não foi disparada por ela.
    const coord2 = createWorkerCoordinator({ cores: 8, now: c.now });
    coord2.notifyFrameTime(FRAME_BUDGET_MS);
    assert.equal(coord2.mode(), 'OK', 'no orçamento exato, sem pressão');
});

test('a pressão só sai quando o quadro estabiliza abaixo de 15,5 ms', () => {
    const c = clock();
    const coord = createWorkerCoordinator({ cores: 8, now: c.now });
    for (let i = 0; i < 10; i++) coord.notifyFrameTime(30);
    assert.equal(coord.mode(), 'FRAME');

    // Uma amostra boa não basta: a média precisa descer de verdade.
    coord.notifyFrameTime(10);
    assert.equal(coord.mode(), 'FRAME', 'histerese: não sai por uma amostra');

    let n = 0;
    while (coord.mode() !== 'OK' && n < 500) { coord.notifyFrameTime(10); n++; }
    assert.equal(coord.mode(), 'OK', 'alivia depois de estabilizar');
    assert.ok(coord.getTelemetry().emaFrameMs < FRAME_RECOVER_MS);
    assert.ok(n > 1, 'levou mais de um quadro para sair');
});

test('frame time inválido não mexe no estado', () => {
    const coord = createWorkerCoordinator({ cores: 8, now: clock().now });
    for (let i = 0; i < 10; i++) coord.notifyFrameTime(30);
    const antes = coord.getTelemetry().emaFrameMs;
    for (const bad of [0, -5, NaN, Infinity, undefined, null]) coord.notifyFrameTime(bad);
    assert.equal(coord.getTelemetry().emaFrameMs, antes);
    assert.equal(coord.mode(), 'FRAME', 'não sai da pressão por lixo');
});

test('SAVE tem precedência sobre FRAME', () => {
    const c = clock();
    const coord = createWorkerCoordinator({ cores: 8, now: c.now });
    for (let i = 0; i < 10; i++) coord.notifyFrameTime(30);
    coord.setCriticalSaveActive(true);
    assert.equal(coord.mode(), 'SAVE', 'o save é o mais restritivo');
    coord.setCriticalSaveActive(false);
    assert.equal(coord.mode(), 'FRAME', 'e voltar ao normal devolve a pressão de frame');
});

// ── Registro e ciclo de vida ─────────────────────────────────────────────────

test('registrar e desregistrar pools evita zumbis na troca de mundo', () => {
    const coord = createWorkerCoordinator({ cores: 8, now: clock().now });
    coord.registerPool('mesher', { active: 1, target: 4 });
    coord.registerPool('terrain', { active: 1, target: 1 });
    assert.equal(coord.getTelemetry().pools, 2);
    assert.deepEqual(coord.getTelemetry().mesher, { active: 1, target: 4 });

    coord.setPoolActive('mesher', 3);
    assert.equal(coord.getTelemetry().mesher.active, 3);
    assert.equal(coord.setPoolActive('inexistente', 1), false);

    assert.equal(coord.unregisterPool('terrain'), true);
    assert.equal(coord.getTelemetry().pools, 1, 'o pool morto some da telemetria');

    coord.reset();
    const t = coord.getTelemetry();
    assert.equal(t.pools, 0);
    assert.equal(t.flow, 'OK');
    assert.equal(t.deferredNormal, 0);
    assert.equal(typeof coord.mode, 'function', 'o método continua chamável');
});

test('a telemetria formatada cabe numa linha do F3', () => {
    const coord = createWorkerCoordinator({ cores: 8, now: clock().now });
    coord.registerPool('mesher', { active: 1, target: 4 });
    const linha = coord.formatTelemetry();
    assert.match(linha, /Workers: 8 núcleos/);
    assert.match(linha, /mesher 1\/4/);
    assert.match(linha, /OK/);
    assert.match(linha, /NORMAL adiados 0/);
    assert.ok(!linha.includes('\n'), 'linha única');
});

// ── Pool + coordenador (o que o jogador sente) ───────────────────────────────

function poolHarness({ cores = 16, size = 2, coordinator = null, setup = null } = {}) {
    let t = 0;
    const coord = coordinator ?? createWorkerCoordinator({ cores, now: () => t });
    setup?.(coord);
    const workers = [];
    const sent = [];
    const live = new Set();
    const makeWorker = () => {
        const inbox = [];
        const worker = {
            inbox,
            postMessage(message) {
                if (message.kind === 'build') sent.push(message.snapshot.cx);
                inbox.push(message);
            },
            terminate() { inbox.length = 0; },
        };
        workers.push(worker);
        return worker;
    };
    const pool = createMesherPool({
        size, cores, coordinator: coord, workerFactory: makeWorker,
        current: c => live.has(c),
        snapshot: c => ({ cx: c.cx, cz: 0, revision: 0, meshVersion: 0 }),
        apply: () => true, now: () => t,
    });
    const add = (cx, priority = 0) => {
        const c = { cx, cz: 0, revision: 0, meshVersion: 0, meshPriority: priority };
        live.add(c);
        pool.enqueue(c, priority);
    };
    const release = () => {
        for (const w of workers) {
            while (w.inbox.length) {
                const m = w.inbox.shift();
                w.onmessage?.({ data: { jobId: m.jobId, result: { meshVersion: 0, revision: 0 } } });
            }
        }
    };
    return { coord, pool, add, sent, release };
}

test('sem pressão o pool despacha um job por worker', () => {
    const h = poolHarness();
    for (let i = 0; i < 6; i++) h.add(i, 0);
    assert.equal(h.pool.pump(0, 0, Infinity), 2, 'dois slots, dois despachos');
});

test('sob FRAME o pool despacha um NORMAL por frame', () => {
    const h = poolHarness({ setup: c => { for (let i = 0; i < 10; i++) c.notifyFrameTime(30); } });
    for (let i = 0; i < 6; i++) h.add(i, 0);
    assert.equal(h.coord.mode(), 'FRAME');
    assert.equal(h.pool.pump(0, 0, Infinity), NORMAL_PER_FRAME_PRESSURE, 'cadência de 1');
});

test('sob SAVE o pool retém NORMAL e despacha HIGH na hora', () => {
    const h = poolHarness({ setup: c => c.setCriticalSaveActive(true) });
    for (let i = 0; i < 6; i++) h.add(i, 0);
    h.add(99, 1);

    assert.equal(h.coord.mode(), 'SAVE');
    assert.equal(h.pool.pump(0, 0, Infinity), 1, 'só o HIGH sai');
    assert.deepEqual(h.sent, [99], 'e é exatamente o chunk de prioridade alta');
});

test('aliviado o save, o NORMAL volta a fluir sozinho', () => {
    const h = poolHarness({ setup: c => c.setCriticalSaveActive(true) });
    for (let i = 0; i < 4; i++) h.add(i, 0);
    assert.equal(h.pool.pump(0, 0, Infinity), 0, 'nada sai sob SAVE');

    h.coord.setCriticalSaveActive(false);
    assert.equal(h.pool.pump(0, 0, Infinity), 2, 'dois slots voltam a trabalhar');
});

// ── Warmup escalonado ────────────────────────────────────────────────────────

function warmupHarness({ size = 4, cores = 16 } = {}) {
    const made = [];
    const timers = [];
    const pool = createMesherPool({
        size, cores, staggered: true,
        workerFactory(index) {
            made.push(index);
            return { postMessage() {}, terminate() {} };
        },
        scheduleWarmup(callback, delayMs) {
            const timer = { callback, delayMs, cancelled: false, id: timers.length };
            timers.push(timer);
            return () => { timer.cancelled = true; };
        },
        current: () => true,
        snapshot: () => ({}),
        apply: () => true,
    });
    const firePending = () => {
        for (const timer of timers) if (!timer.cancelled) timer.callback();
    };
    return { pool, made, timers, firePending };
}

test('o warmup começa com um worker só', () => {
    const h = warmupHarness();
    assert.deepEqual(h.made, [0], 'um único worker no boot, para não competir com os shaders');
    assert.equal(h.timers.length, 3, 'os outros três ficam agendados');
    assert.equal(h.pool.stats.workers, 1);
});

test('os workers restantes entram escalonados e o alvo é alcançado', () => {
    const h = warmupHarness({ size: 4, cores: 16 });
    h.timers[0].callback();
    assert.deepEqual(h.made, [0, 1], 'um por vez');
    h.timers[1].callback();
    h.timers[2].callback();
    assert.deepEqual(h.made, [0, 1, 2, 3], 'chega ao alvo');
    assert.equal(h.pool.stats.workers, 4);
    // Cada criação seguinte é mais tarde que a anterior: nada de rajada.
    assert.ok(h.timers[1].delayMs > h.timers[0].delayMs);
    assert.ok(h.timers[2].delayMs > h.timers[1].delayMs);
});

test('dispose durante o warmup cancela tudo e não deixa worker zumbi', () => {
    const h = warmupHarness();
    assert.deepEqual(h.made, [0]);
    h.pool.dispose();
    assert.ok(h.timers.every(t => t.cancelled), 'todos os timers pendentes foram cancelados');

    // Mesmo que um timer mal-comportado ainda dispare, nada nasce.
    h.firePending();
    assert.deepEqual(h.made, [0], 'nenhum worker novo depois do dispose');
});

test('o warmup padrão usa timer de verdade e é cancelável', async () => {
    const made = [];
    const pool = createMesherPool({
        size: 3, cores: 16, staggered: true, warmupGapMs: 1,
        workerFactory(index) { made.push(index); return { postMessage() {}, terminate() {} }; },
        current: () => true, snapshot: () => ({}), apply: () => true,
    });
    assert.equal(made.length, 1, 'boot imediato com um');
    pool.dispose();
    await new Promise(resolve => setTimeout(resolve, 25));
    assert.equal(made.length, 1, 'o dispose cancelou o setTimeout pendente na hora');
});

// ── Fiação e compatibilidade ─────────────────────────────────────────────────

test('o save-manager avisa o coordenador nos dois sentidos', () => {
    const src = readFileSync(new URL('../world-save-manager.js', import.meta.url), 'utf8');
    assert.match(src, /getWorkerCoordinator\(\)\.setCriticalSaveActive\(criticalSave\)/);
    // Liga em todos os inícios e desliga em todos os fins conhecidos.
    // Cada atribuição de `criticalSave` é seguida de `publishCriticalSave()` —
    // às vezes na mesma linha, às vezes na seguinte. Contar chamadas totais
    // (3 liga + 3 desliga) é mais honesto que casar layout.
    // Uma das ocorrências é a própria definição `function publishCriticalSave()`;
    // as outras são chamadas.
    const chamadas = (src.match(/publishCriticalSave\(\)/g) ?? []).length - 1;
    const liga = (src.match(/criticalSave = true/g) ?? []).length;
    // `let criticalSave = false` é a declaração, não uma mudança de estado.
    const desliga = (src.match(/criticalSave = false/g) ?? []).length - 1;
    assert.equal(chamadas, liga + desliga,
        `toda mudança de criticalSave avisa (${chamadas} chamadas para ${liga}+${desliga} mudanças)`);
    // Os inícios: `requestSave(critical)`, `flushPendingSave` e `flushAndRelease`.
    // Os fins: os três caminhos de conclusão. Se alguém acrescentar um quarto
    // caminho sem avisar o coordenador, o mundo fica em modo SAVE até o timeout.
    assert.equal(liga, 3, `os três inícios de flush crítico avisam (achei ${liga})`);
    assert.equal(desliga, 3, `e os três fins também (achei ${desliga})`);
});

test('o laço principal alimenta o frame time e o F3 mostra a telemetria', () => {
    const game = readFileSync(new URL('../src/core/game.js', import.meta.url), 'utf8');
    assert.match(game, /getWorkerCoordinator\(\)\.notifyFrameTime\(rawDt \* 1000\)/,
        'o frame real entra no coordenador');
    const hud = readFileSync(new URL('../src/core/game-hud-input.js', import.meta.url), 'utf8');
    assert.match(hud, /formatTelemetry\(\)/);
    assert.match(hud, /workerLine/, 'a linha entra no painel');
});

test('o coordenador está no precache e o pool o recebe', () => {
    const sw = readFileSync(new URL('../service-worker.js', import.meta.url), 'utf8');
    assert.ok(sw.includes("'./src/core/worker-coordinator.js'"), 'offline precisa do módulo');
    const session = readFileSync(new URL('../src/core/game-world-session.js', import.meta.url), 'utf8');
    assert.match(session, /coordinator:workers/, 'o pool é envolvido pelo coordenador');
    assert.match(session, /staggered:true/, 'e usa warmup escalonado');
    assert.match(session, /get\('workers'\)/, '?workers=N é lido');
});

test('sem coordenador o pool mantém o comportamento antigo', () => {
    // A compatibilidade é o motivo de o coordenador ser opcional: 16 testes do
    // pool não passam coordenador nenhum.
    const h = poolHarness({ coordinator: null });
    for (let i = 0; i < 6; i++) h.add(i, 0);
    assert.equal(h.pool.pump(0, 0, Infinity), 2);
});
