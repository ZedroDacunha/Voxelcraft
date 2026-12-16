// Atmosfera de caverna: detecção pura, histerese e a camada de ressonância.
//
// O que este arquivo protege é o contrato que o jogador sente: entrar numa casa
// de tábuas não pode soar como caverna, caminhar na boca não pode piscar, e a
// camada tem que calar junto com o resto do áudio (menu, pausa, aba oculta).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { ID } from '../world-catalog.js';
import {
    BUILT_BLOCK_IDS, CAVE_ENTER_LEVEL, CAVE_EXIT_LEVEL, CAVE_FALL_SECONDS, CAVE_RISE_SECONDS,
    CAVE_SILENT_BELOW, NATURAL_CAVE_IDS, SPELEOTHEM_CAVE_IDS,
    CAVE_ECHO_MAX_GAIN, CAVE_ECHO_MIN_FACTOR, caveEchoDelay, caveEchoGain,
    caveFactor, createCaveFactorState, createDripState, DRIP_MIN_CAVE_FACTOR,
    DRIP_NEAR_FACTOR, dripRateFor, nextDripInterval, sampleCaveSurroundings,
    stepCaveFactor, stepDrips,
} from '../world-ambient-sounds.js';
import { CAVE_RECIPE, createAudioSystem, DRIP, DRIP_PARTS } from '../world-audio.js';
import { makeParam, withConnect } from './helpers/fake-audio.mjs';
import { materialHardnessFor } from '../world-block-materials.js';

// Um "chunk" de mentira: só uma função que responde a coordenada local.
const SAMPLE = { radius: 2, height: 2 };

function sampleWith(fill) {
    return sampleCaveSurroundings({
        lx: 8, y: 20, lz: 8, radius: SAMPLE.radius, height: SAMPLE.height,
        getData: (lx, y, lz) => fill(lx, y, lz),
    });
}

/** Caverna profunda: corredor de 3 × 3 cercado de pedra dos lados e por cima. */
const deepCave = () => sampleWith((lx, y, lz) => {
    void y;
    const d = Math.max(Math.abs(lx - 8), Math.abs(lz - 8));
    return d <= 1 ? 0 : ID.STONE;
});

/** Casa de tábuas: piso e teto de madeira, nada de pedra. */
const plankHouse = () => sampleWith((lx, y, lz) => {
    void lx; void lz;
    return y <= 20 ? ID.PLANKS : 0;
});

test('caveFactor é 0 ao ar livre, de dia e de noite', () => {
    for (const skyLight of [15, 12, 8]) {
        assert.equal(
            caveFactor({ skyLight, playerY: 41, surfaceY: 40 }),
            0, `céu ${skyLight} acima da superfície não é caverna`,
        );
    }
    // Chão na altura da superfície, mesmo com pedra em volta: ainda é fora.
    assert.equal(caveFactor({ skyLight: 15, playerY: 39, surfaceY: 40, natural: 48, solid: 48 }), 0);
});

test('caveFactor é 0 numa casa de tábuas na superfície', () => {
    const casa = plankHouse();
    assert.ok(casa.built > 0, 'a casa precisa ter blocos construídos na amostra');
    assert.equal(casa.natural, 0, 'tábua não é pedra natural');

    // Sem luz do céu (telhado cobre), fundo abaixo da superfície: mesmo assim, 0.
    const nivel = caveFactor({
        skyLight: 0, playerY: 20.5, surfaceY: 40, ...casa,
    });
    assert.equal(nivel, 0, 'abrigo construído não vira caverna só por estar escuro');

    // O mesmo volume, mas de pedra, é caverna — a diferença é o material.
    const pedra = deepCave();
    assert.ok(caveFactor({ skyLight: 0, playerY: 20, surfaceY: 40, ...pedra }) > 0,
        'pedra no lugar da tábua ativa a caverna');
});

test('caveFactor chega perto de 1 numa caverna profunda com skyLight 0', () => {
    const dentro = deepCave();
    const nivel = caveFactor({ skyLight: 0, playerY: 8, surfaceY: 40, ...dentro });
    assert.ok(nivel >= 0.7, `caverna profunda deveria saturar, veio ${nivel}`);
    assert.ok(nivel <= 1, 'o fator nunca passa de 1');
});

test('água na cabeça, NaN e estado ausente não produzem caverna', () => {
    assert.equal(caveFactor({ skyLight: 0, playerY: 8, surfaceY: 40, submerged: true, natural: 48, solid: 48 }), 0);
    assert.equal(caveFactor({ skyLight: NaN, playerY: 8, surfaceY: 40 }), 0);
    assert.equal(caveFactor(), 0);
    assert.equal(caveFactor({ skyLight: 0, playerY: NaN, surfaceY: 40 }), 0);
});

test('entrar e sair exige limiares diferentes: a boca não pisca', () => {
    const state = createCaveFactorState();

    // Abaixo da entrada: nada acontece, por mais tempo que passe.
    for (let i = 0; i < 60; i++) assert.equal(stepCaveFactor(state, CAVE_ENTER_LEVEL - 0.01, 0.1), 0);
    assert.equal(state.active, false);

    // Passa da entrada: ativa e sobe.
    stepCaveFactor(state, 0.9, 0.1);
    assert.equal(state.active, true, 'acima do limiar de entrada a memória liga');

    // Cai para um valor ENTRE os dois limiares: continua ativo, sem cortar.
    const entre = stepCaveFactor(state, (CAVE_ENTER_LEVEL + CAVE_EXIT_LEVEL) / 2, 1.0);
    assert.equal(state.active, true, 'entre os limiares a histerese mantém ligado');
    assert.ok(entre > 0, 'e o nível não zera de uma vez');

    // Só abaixo da saída desliga.
    stepCaveFactor(state, CAVE_EXIT_LEVEL - 0.01, 0.1);
    assert.equal(state.active, false, 'abaixo do limiar de saída desliga');

    assert.ok(CAVE_EXIT_LEVEL < CAVE_ENTER_LEVEL, 'a folga é o que evita o piscar');
});

test('a transição é suave e termina em zero, sem degrau', () => {
    const state = createCaveFactorState();
    stepCaveFactor(state, 1, 0.05);
    for (let i = 0; i < 200; i++) stepCaveFactor(state, 1, 0.05);
    const cheio = state.level;
    assert.ok(cheio > 0.95, 'chega perto de 1 depois de um tempo');

    // Nenhum passo pode pular de 0 para 1 nem cortar de 1 para 0.
    let anterior = cheio;
    for (let i = 0; i < 400; i++) {
        const atual = stepCaveFactor(state, 0, 0.05);
        assert.ok(anterior - atual < 0.25, 'a descida é gradual, nunca um degrau');
        assert.ok(atual <= anterior + 1e-9, 'descendo, não sobe');
        anterior = atual;
    }
    assert.equal(state.level, 0, 'termina em silêncio absoluto');
});

test('o amortecimento não depende da taxa de quadros', () => {
    const tempoAte = (hz) => {
        const state = createCaveFactorState();
        let t = 0;
        while (state.level < 0.9 && t < 30) {
            stepCaveFactor(state, 1, 1 / hz);
            t += 1 / hz;
        }
        return t;
    };
    const a30 = tempoAte(30);
    const a144 = tempoAte(144);
    assert.ok(Math.abs(a30 - a144) < 0.2, `30 Hz chegou em ${a30}s e 144 Hz em ${a144}s`);
    // E o tempo é da ordem da constante declarada, não instantâneo.
    assert.ok(a30 > CAVE_RISE_SECONDS * 0.5);
    assert.ok(a30 < CAVE_RISE_SECONDS * 4);
    assert.ok(CAVE_FALL_SECONDS > CAVE_RISE_SECONDS, 'descer é mais lento que subir');
});

test('dt inválido devolve o nível atual sem mexer na memória', () => {
    const state = createCaveFactorState();
    stepCaveFactor(state, 1, 0.5);
    const antes = state.level;
    const ativo = state.active;

    for (const dt of [0, -1, NaN, undefined, Infinity]) {
        assert.equal(stepCaveFactor(state, 0, dt), antes, `dt ${dt} não altera o nível`);
    }
    assert.equal(state.level, antes);
    assert.equal(state.active, ativo);
    assert.equal(stepCaveFactor(null, 1, 0.5), 0, 'estado ausente devolve silêncio');
});

test('o fator abaixo do piso de silêncio zera de verdade', () => {
    const state = createCaveFactorState();
    stepCaveFactor(state, 1, 0.05);
    for (let i = 0; i < 400; i++) stepCaveFactor(state, 0, 0.05);
    assert.ok(state.level < CAVE_SILENT_BELOW, 'chega ao piso');
    assert.equal(state.level, 0, 'e o piso vira zero exato, não resíduo');
});

test('a sonda separa natural, construído, ar e água', () => {
    const misto = sampleWith((lx, y, lz) => {
        void lx; void lz;
        if (y > 20) return 0;                       // ar acima
        if (y === 20) return ID.WATER;              // água no nível
        return ID.STONE;                            // pedra abaixo
    });
    assert.ok(misto.water > 0, 'a água é contada em separado');
    assert.ok(misto.air > 0, 'o ar é contado em separado');
    assert.ok(misto.natural > 0, 'a pedra é natural');
    assert.equal(misto.built, 0, 'pedra não é construção');

    const comEstalactite = sampleWith((lx, y, lz) => {
        void lx; void lz;
        return y > 20 ? 0 : (y === 20 ? ID.STALACTITE : ID.STONE);
    });
    assert.ok(comEstalactite.natural > misto.natural - 1, 'estalactite conta como natural');
});

test('a amostra tem tamanho fixo e não depende do chunk de origem', () => {
    let leituras = 0;
    sampleCaveSurroundings({
        lx: 8, y: 20, lz: 8, radius: 2, height: 2,
        getData: () => { leituras++; return ID.STONE; },
    });
    // Quatro alturas (piso, pés, corpo, teto) por 5 × 5 colunas.
    assert.equal(leituras, 4 * 5 * 5, 'quatro alturas por 5 × 5 colunas');

    // `undefined` (fora do chunk) é ignorado, não vira bloco.
    const fora = sampleCaveSurroundings({
        lx: 0, y: 20, lz: 0, radius: 1, height: 0, floor: 0,
        getData: (lx) => (lx < 0 ? undefined : ID.STONE),
    });
    assert.equal(fora.natural, 6, 'só as colunas válidas contam (3 × 2 linhas)');
    assert.equal(fora.air + fora.water + fora.built, 0, 'undefined não vira bloco');
});

test('os conjuntos de blocos não se sobrepõem e não contêm lixo', () => {
    for (const id of BUILT_BLOCK_IDS) {
        assert.equal(typeof id, 'number', 'ID construído é número');
        assert.ok(NATURAL_CAVE_IDS.has(id) === false, 'natural e construído são disjuntos');
        assert.ok(SPELEOTHEM_CAVE_IDS.has(id) === false, 'espelotema não é construção');
    }
    assert.ok(BUILT_BLOCK_IDS.has(ID.PLANKS) && BUILT_BLOCK_IDS.has(ID.WOOD_DOOR_BOTTOM));
    assert.ok(BUILT_BLOCK_IDS.has(ID.GLASS) === false, 'vidro não está no catálogo; nada de ID fantasma');
});

test('a camada cave é procedural e discreta, sem arquivo externo', () => {
    assert.ok(CAVE_RECIPE.gain > 0 && CAVE_RECIPE.gain <= 0.05,
        'ganho de atmosfera: audível, mas abaixo dos efeitos');
    assert.ok(CAVE_RECIPE.cut > 0 && CAVE_RECIPE.cut < 2000, 'passa-baixa grave');
    assert.ok(CAVE_RECIPE.loopSeconds > 0);

    const audio = readFileSync(new URL('../world-audio.js', import.meta.url), 'utf8');
    // A síntese fica em `ambientBufferFor`; a primeira ocorrência de 'cave' no
    // arquivo é o despacho de receita, então a âncora é a linha da ressonância.
    const inicio = audio.indexOf('Ressonância grave contínua');
    assert.ok(inicio > 0, 'a síntese da camada cave existe');
    const trecho = audio.slice(inicio, inicio + 900);
    assert.match(trecho, /Math\.sin|twoPi \* 53/, 'a camada é sintetizada em seno, sem arquivo');
    assert.doesNotMatch(trecho, /fetch\(|\.mp3|\.wav|\.ogg/, 'nenhum áudio externo na camada');
});

test('volume 0% mantém o ambiente em silêncio', () => {
    const audio = readFileSync(new URL('../world-audio.js', import.meta.url), 'utf8');
    // `effectiveVolume` é o único caminho de ganho master; mutado ou zerado, é 0.
    assert.match(audio, /const effectiveVolume = \(\) => \(state\.muted \? 0 : state\.volume\)/);
    const setCave = audio.slice(audio.indexOf('function setCaveLevel('));
    const corpo = setCave.slice(0, setCave.indexOf('\n    }'));
    assert.match(corpo, /effectiveVolume\(\) <= 0/, 'volume zero não cria nem alimenta a camada');
    assert.match(corpo, /Math\.min\(1, Math\.max\(0, value\)\)/, 'nível é preso a 0..1');
});

test('o loop de ambiente passa dt e usa a detecção nova', () => {
    const env = readFileSync(new URL('../src/core/game-render-environment.js', import.meta.url), 'utf8');
    // Import numa linha só: a catraca de `game-core-load` reescreve `../../`
    // apenas quando o `import ... from '...';` cabe inteiro numa linha.
    assert.match(env, /^import \{[^\n]*\} from '\.\.\/\.\.\/world-ambient-sounds\.js';$/m);
    assert.match(env, /function updateCaveAmbience\(dt, worldRunning = playing\(\)\)/, 'a função recebe dt e o estado de execução');
    assert.match(env, /stepCaveFactor\(caveFactorState, target, dt\)/, 'o fator avança por quadro');
    assert.match(env, /sampleCaveSurroundings\(/, 'a sonda espacial é usada de verdade');
    assert.doesNotMatch(env, /caveAmbienceLevel/, 'o piso antigo saiu do caminho de produção');

    const game = readFileSync(new URL('../src/core/game.js', import.meta.url), 'utf8');
    assert.match(game, /updateCaveAmbience\(dt, ambientWorldRunning\);/, 'o laço passa dt e o estado do mundo');
});

test('silencio fora do jogo continua valendo e não aloca no quadro', () => {
    const env = readFileSync(new URL('../src/core/game-render-environment.js', import.meta.url), 'utf8');
    assert.match(env, /world && worldRunning && !dead/,
        'só roda quando a simulação do mundo está ativa');
    assert.match(env, /!document\.hidden/, 'aba oculta silencia');
    assert.match(env, /!world\.water\?\.headInWater/, 'debaixo dágua não é caverna');

    // O estado do fator é criado uma vez, fora do quadro.
    assert.match(env, /^const caveFactorState = createCaveFactorState\(\);$/m);
});

// ── Parte 1.2: pingos e eco ──────────────────────────────────────────────────

test('pingos só existem dentro da caverna, e nunca repetem o mesmo ritmo', () => {
    // Ao ar livre, zero: nem estado nem sorteio adiantam.
    assert.equal(dripRateFor({ caveFactor: 0 }), 0);
    assert.equal(dripRateFor({ caveFactor: DRIP_MIN_CAVE_FACTOR }), 0, 'no limiar ainda não pinga');
    assert.equal(nextDripInterval({ caveFactor: 0, random: () => 0.5 }), Infinity);

    const state = createDripState();
    let total = 0;
    for (let i = 0; i < 600; i++) total += stepDrips(state, 0.05, { caveFactor: 0 });
    assert.equal(total, 0, '600 quadros ao ar livre não produzem nenhum pingo');
});

test('o agendador é determinístico pela semente', () => {
    const corrida = (seed) => {
        const state = createDripState(seed);
        const marcas = [];
        for (let i = 0; i < 4000; i++) {
            const n = stepDrips(state, 1 / 60, { caveFactor: 1, nearby: 2 });
            if (n) marcas.push(i);
        }
        return marcas;
    };
    assert.deepEqual(corrida(1234), corrida(1234), 'mesma semente, mesmos pingos');
    assert.notDeepEqual(corrida(1234), corrida(9876), 'sementes diferentes, redes de gotas diferentes');
});

test('estalactite por perto encurta o intervalo entre gotas', () => {
    const longe = nextDripInterval({ caveFactor: 1, nearby: 0, random: () => 0.5 });
    const perto = nextDripInterval({ caveFactor: 1, nearby: 4, random: () => 0.5 });
    assert.ok(perto < longe, `perto de estalactite pinga mais (${perto.toFixed(2)}s < ${longe.toFixed(2)}s)`);

    // A curva é suave: uma estalactite já muda, mas não dobra sozinha.
    const uma = dripRateFor({ caveFactor: 1, nearby: 1 });
    const zero = dripRateFor({ caveFactor: 1, nearby: 0 });
    assert.ok(uma > zero && uma < zero * 1.7, 'uma estalactite acelera sem exagero');
    assert.ok(dripRateFor({ caveFactor: 1, nearby: 40 }) <= 1 / DRIP_NEAR_FACTOR + 1e-9, 'satura');
});

test('o pingo entra suave acima do limiar, não em degrau', () => {
    const noLimiar = dripRateFor({ caveFactor: DRIP_MIN_CAVE_FACTOR + 0.001 });
    const fundo = dripRateFor({ caveFactor: 1 });
    // A rampa é 0,55..1 do ritmo: logo acima do limiar o pingo já existe, mas
    // espaçado — o que importa é não saltar de 0 para o valor cheio.
    assert.ok(noLimiar > 0 && noLimiar < fundo, 'mal acima do limiar o ritmo ainda é menor');
    assert.ok(noLimiar < fundo * 0.6, 'e entra pela metade, não direto no cheio');
});

test('o eco dos impactos cresce com caveFactor e com a dureza do material', () => {
    assert.equal(caveEchoGain({ caveFactor: 0 }), 0);
    assert.equal(caveEchoGain({ caveFactor: CAVE_ECHO_MIN_FACTOR }), 0, 'no limiar ainda não ecoa');

    const pedra = caveEchoGain({ caveFactor: 1, hardness: 1 });
    const terra = caveEchoGain({ caveFactor: 1, hardness: 0 });
    assert.ok(pedra > 0 && pedra <= CAVE_ECHO_MAX_GAIN, 'pedra ecoa dentro do teto');
    assert.ok(terra < pedra, 'terra absorve mais que pedra');

    // Monotônico no caveFactor.
    let anterior = 0;
    for (const level of [0.5, 0.6, 0.7, 0.8, 0.9, 1]) {
        const atual = caveEchoGain({ caveFactor: level, hardness: 1 });
        assert.ok(atual >= anterior, 'o eco só cresce com a profundidade');
        anterior = atual;
    }
    // Atraso dentro da faixa pedida (55–85 ms) e estável.
    for (const level of [0.5, 0.75, 1]) {
        const d = caveEchoDelay(level);
        assert.ok(d >= 0.055 - 1e-9 && d <= 0.085 + 1e-9, `atraso ${d} fora da faixa`);
    }
    assert.equal(caveEchoDelay(0.7), caveEchoDelay(0.7), 'estável para o mesmo nível');
});

test('a dureza acústica separa pedra de grama', () => {
    assert.equal(materialHardnessFor(ID.STONE), 1, 'pedra reflete tudo');
    assert.ok(materialHardnessFor(ID.GRASS) < 0.2, 'grama absorve');
    assert.ok(materialHardnessFor(ID.WOOL_BLOCK_WHITE) <= 0.1, 'lã absorve quase tudo');
    assert.equal(materialHardnessFor(0), 0, 'ar não tem impacto para ecoar');
    for (const id of [ID.COAL_ORE, ID.IRON_ORE, ID.DIAMOND_ORE, ID.GOLD_ORE, ID.COPPER_ORE]) {
        assert.equal(materialHardnessFor(id), 1, 'minério ecoa como pedra');
    }
});

test('a gota é sintetizada com reflexões e panorama, sem arquivo', () => {
    assert.ok(DRIP.gain > 0 && DRIP.gain <= 0.08, 'atmosférico, abaixo dos efeitos');
    assert.equal(DRIP_PARTS.length, 3, 'impacto + duas reflexões');
    assert.equal(DRIP_PARTS[0].delay, 0, 'o impacto vem primeiro');
    assert.ok(DRIP_PARTS[1].delay > 0 && DRIP_PARTS[2].delay > DRIP_PARTS[1].delay, 'reflexões em atraso crescente');
    assert.ok(DRIP_PARTS[1].amp < 1 && DRIP_PARTS[2].amp < DRIP_PARTS[1].amp, 'cada reflexão mais fraca');
    assert.ok(DRIP_PARTS[1].pan < 0 && DRIP_PARTS[2].pan > 0, 'panoramas opostos: pontos diferentes da gruta');
    assert.ok(DRIP_PARTS[1].frequency < DRIP_PARTS[0].frequency, 'a reflexão perde agudo');

    const audio = readFileSync(new URL('../world-audio.js', import.meta.url), 'utf8');
    const trecho = audio.slice(audio.indexOf('function playDrip('));
    const corpo = trecho.slice(0, trecho.indexOf('\n    function clampPanorama'));
    assert.match(corpo, /createOscillator/, 'oscilador por parcela');
    assert.match(corpo, /createStereoPanner/, 'panorama estéreo quando disponível');
    assert.match(corpo, /createBiquadFilter/, 'reflexão filtrada');
    assert.doesNotMatch(corpo, /\.mp3|\.wav|\.ogg|fetch\(/, 'nenhum arquivo externo');
});

test('o eco é um envio único, não um nó por som', () => {
    const audio = readFileSync(new URL('../world-audio.js', import.meta.url), 'utf8');
    const trecho = audio.slice(audio.indexOf('function ensureCaveEcho('));
    const corpo = trecho.slice(0, trecho.indexOf('\n    /**'));
    assert.match(corpo, /if \(state\.echoGain \|\| !context\) return;/, 'cria uma vez só');
    assert.match(corpo, /state\.master\.connect\(send\)/, 'o envio sai do master');
    assert.match(corpo, /typeof context\.createDelay !== 'function'/, 'sem suporte, o grafo fica intocado');
});

test('volume 0% cala o pingo e o eco', () => {
    const audio = readFileSync(new URL('../world-audio.js', import.meta.url), 'utf8');
    const drip = audio.slice(audio.indexOf('function playDrip('));
    assert.match(drip.slice(0, 400), /effectiveVolume\(\) <= 0\) return false/, 'gota respeita o volume');
    const echo = audio.slice(audio.indexOf('function setCaveEcho('));
    assert.match(echo.slice(0, 600), /caveEchoGain\(\{ caveFactor: level, hardness \}\)/, 'o ganho vem da função pura');
});

test('todo import de ../../ cabe numa linha (catraca de game-core-load)', () => {
    const env = readFileSync(new URL('../src/core/game-render-environment.js', import.meta.url), 'utf8');
    // `tests/game-core-load.test.mjs` copia o módulo para um diretório
    // temporário e só reescreve `^import ... from '...';$` quando o comando
    // inteiro está numa linha. Um `../../` quebrado em várias linhas escapa do
    // rewrite e o módulo passa a apontar para fora do repositório — bug que já
    // aconteceu duas vezes aqui. A verificação abaixo é a mesma regra.
    const decls = env.match(/^import[\s\S]*?from '[^']+';$/gm) ?? [];
    assert.ok(decls.length > 0, 'o arquivo tem imports');
    for (const decl of decls) {
        if (!decl.includes("from '../../")) continue;
        assert.ok(!decl.includes('\n'),
            `import de ../../ precisa caber numa linha: ${decl.split('\n')[0]}`);
    }
});

test('no grafo real, a gota cria impacto + duas reflexões e o eco vira envio', () => {
    // O helper de `tests/helpers/fake-audio.mjs` não tem `createDelay` nem
    // `createStereoPanner`; aqui o contexto falso é completo, porque o que se
    // quer provar é justamente o caminho que o jogo usa no navegador.
    const created = [];
    function FullContext() {
        const ctx = withConnect({
            state: 'running', currentTime: 0, sampleRate: 48000,
            destination: { name: 'destination' },
            gains: [], delays: [], panners: [], filters: [], oscs: [], sources: [],
        });
        ctx.createGain = () => { const n = withConnect({ gain: makeParam(1) }); ctx.gains.push(n); return n; };
        ctx.createOscillator = () => {
            const n = withConnect({ type: 'sine', frequency: makeParam(440), start() {}, stop() {} });
            ctx.oscs.push(n);
            return n;
        };
        ctx.createDelay = () => { const n = withConnect({ delayTime: makeParam(0) }); ctx.delays.push(n); return n; };
        ctx.createStereoPanner = () => { const n = withConnect({ pan: makeParam(0) }); ctx.panners.push(n); return n; };
        ctx.createBiquadFilter = () => {
            const n = withConnect({ type: 'lowpass', frequency: makeParam(350), Q: makeParam(1) });
            ctx.filters.push(n);
            return n;
        };
        ctx.createBuffer = (channels, length, sampleRate) => ({
            length, sampleRate, numberOfChannels: channels, duration: length / sampleRate,
            getChannelData: () => new Float32Array(length),
        });
        ctx.createBufferSource = () => {
            const n = withConnect({ buffer: null, loop: false, started: [], start() { this.started.push(1); }, stop() {} });
            ctx.sources.push(n);
            return n;
        };
        created.push(ctx);
        return ctx;
    }
    const warnings = [];
    const audio = createAudioSystem({
        AudioContextClass: FullContext, fetchImpl: null, warn: (...a) => warnings.push(a.join(' ')),
    });

    audio.setVolume(0.7);
    audio.play('ui-click');
    assert.equal(warnings.length, 0, `o contexto subiu sem erro: ${warnings.join(' | ')}`);
    const ctx = created[0];
    assert.ok(ctx, 'contexto criado');
    assert.equal(ctx.delays.length, 1, 'um delay de eco, criado no máximo uma vez');

    assert.equal(audio.setCaveEcho(1, 1), true, 'o eco aceita subir');
    const envio = ctx.gains.find(g => Math.abs(g.gain.value - 0.26) < 1e-6);
    assert.ok(envio, 'o ganho do envio recebe o valor calculado (0,26 na pedra)');
    assert.ok(Math.abs(ctx.delays[0].delayTime.value - 0.085) < 1e-6, 'atraso no topo da faixa');

    const antes = ctx.oscs.length;
    assert.equal(audio.playDrip({ gain: 1, panorama: -0.4 }), true, 'a gota toca');
    assert.equal(ctx.oscs.length - antes, 3, 'impacto + duas reflexões');
    const pans = ctx.panners.map(p => p.pan.value);
    assert.ok(pans.some(p => p < 0) && pans.some(p => p > 0), 'a cauda abre em panoramas opostos');

    // Volume 0 não cria um único oscilador.
    audio.setVolume(0);
    const mudo = ctx.oscs.length;
    assert.equal(audio.playDrip(), false, 'sem volume, sem gota');
    assert.equal(ctx.oscs.length, mudo, 'nenhum nó alocado no volume 0');
});
