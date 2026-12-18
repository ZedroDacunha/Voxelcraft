// Áudio da interface.
//
// O jogo não versiona arquivos de som: cada efeito é **sintetizado** com
// WebAudio a partir de uma receita (onda, frequência, envelope). Se existir um
// arquivo em `assets/sounds/<nome>.ogg` (ou `.wav`), ele tem prioridade — dá
// para trocar um som por vez, sem mexer em código: basta copiar o arquivo com o
// nome certo.
//
// Tudo é injetável (AudioContext, fetch, document, relógio) para o módulo
// funcionar nos testes sem navegador.

import {
    CAVE_ECHO_DELAY_SECONDS, caveEchoDelay, caveEchoGain,
} from './world-ambient-sounds.js';
import { mulberry32 } from './world-math.js';
import { thunderProfileFor } from './src/world/world-thunder.js';

// Trovão: pico base e as janelas de tempo das camadas. Ficam exportados porque
// o teste do áudio os usa para conferir a forma do envelope sem ouvir.
export const THUNDER_PEAK = 0.62;
/** Duração do buffer de ruído reaproveitado (segundos). */
export const NOISE_BUFFER_SECONDS = 0.5;
// Estrondo: ataque rápido (o trovão não "entra" devagar) e cauda longa.
export const THUNDER_RUMBLE = Object.freeze({
    delay: 0.01, attack: 0.06, min: 1.8, max: 4.2, q: 0.8,
});
// Atrasos das reflexões: 180–680 ms, cada uma mais grave que a anterior.
export const THUNDER_ECHO_DELAYS = Object.freeze([0.18, 0.39, 0.68]);

export const SOUND_RECIPES = Object.freeze({
    // clique seco, curto, um pouco mais grave no fim
    'ui-click': Object.freeze({
        wave: 'triangle', from: 640, to: 420, attack: 0.004, duration: 0.08, gain: 0.22,
    }),
    // passada de mouse: bem discreta, só para dar textura
    'ui-hover': Object.freeze({
        wave: 'sine', from: 940, to: 900, attack: 0.004, duration: 0.035, gain: 0.06,
    }),
    // Passos: ruído curto com filtro passa-baixa. O material muda o corte e a
    // duração — grama é abafada e curta, pedra é brilhante e seca, areia é
    // ruído puro, madeira tem ressonância (Q alto).
    'step-grass': Object.freeze({
        kind: 'noise', cut: 1900, cutTo: 800, q: 0.7, attack: 0.005, duration: 0.09, gain: 0.09,
    }),
    'step-dirt': Object.freeze({
        kind: 'noise', cut: 1150, cutTo: 520, q: 0.8, attack: 0.005, duration: 0.10, gain: 0.10,
    }),
    'step-stone': Object.freeze({
        kind: 'noise', cut: 3200, cutTo: 1500, q: 1.2, attack: 0.003, duration: 0.07, gain: 0.085,
    }),
    'step-wood': Object.freeze({
        kind: 'noise', cut: 950, cutTo: 480, q: 2.4, attack: 0.004, duration: 0.09, gain: 0.10,
    }),
    'step-sand': Object.freeze({
        kind: 'noise', cut: 2600, cutTo: 2300, q: 0.4, attack: 0.009, duration: 0.12, gain: 0.075,
    }),
    // Cascalho: passo mais granulado e seco que a areia — corte mais alto e
    // uma cautela (q maior) que deixa o ruído de grãos mais nítido.
    'step-gravel': Object.freeze({
        kind: 'noise', cut: 3000, cutTo: 2100, q: 0.7, attack: 0.007, duration: 0.10, gain: 0.08,
    }),
    // Quebrar: ruído com baque grave embaixo. Material duro tem corte mais
    // brilhante e baque mais curto/seco; material macio é abafado e some devagar.
    'step-wool': Object.freeze({
        kind: 'noise', cut: 700, cutTo: 320, q: 0.5, attack: 0.008, duration: 0.12, gain: 0.06,
    }),
    'break-grass': Object.freeze({
        kind: 'noise', cut: 1500, cutTo: 600, q: 0.7, attack: 0.002, duration: 0.16, gain: 0.16,
        thump: Object.freeze({ from: 180, to: 90, duration: 0.11, gain: 0.10 }),
    }),
    'break-dirt': Object.freeze({
        kind: 'noise', cut: 1000, cutTo: 420, q: 0.8, attack: 0.002, duration: 0.15, gain: 0.17,
        thump: Object.freeze({ from: 160, to: 80, duration: 0.10, gain: 0.11 }),
    }),
    'break-stone': Object.freeze({
        kind: 'noise', cut: 3600, cutTo: 1200, q: 1.6, attack: 0.001, duration: 0.11, gain: 0.18,
        thump: Object.freeze({ from: 210, to: 110, duration: 0.08, gain: 0.13 }),
    }),
    'break-wood': Object.freeze({
        kind: 'noise', cut: 1700, cutTo: 700, q: 2.6, attack: 0.002, duration: 0.13, gain: 0.17,
        thump: Object.freeze({ from: 240, to: 120, duration: 0.10, gain: 0.10 }),
    }),
    'break-sand': Object.freeze({
        kind: 'noise', cut: 2400, cutTo: 1800, q: 0.4, attack: 0.004, duration: 0.18, gain: 0.14,
        thump: Object.freeze({ from: 140, to: 80, duration: 0.12, gain: 0.07 }),
    }),
    // Cascalho: quebra mais seca e pedregosa que a areia — baque mais curto e
    // agudo, como seixos se desfazendo.
    'break-gravel': Object.freeze({
        kind: 'noise', cut: 2900, cutTo: 1500, q: 0.9, attack: 0.003, duration: 0.15, gain: 0.15,
        thump: Object.freeze({ from: 170, to: 95, duration: 0.10, gain: 0.09 }),
    }),
    // Batida: cada golpe durante a mineração, antes do bloco cair. Mais curta e
    // mais discreta que o quebrar — é a percussão que segura o ritmo, não o
    // evento. Sem baque: o grave fica reservado para o impacto final.
    'break-wool': Object.freeze({
        kind: 'noise', cut: 820, cutTo: 300, q: 0.5, attack: 0.002, duration: 0.17, gain: 0.13,
        thump: Object.freeze({ from: 120, to: 70, duration: 0.10, gain: 0.06 }),
    }),
    'hit-grass': Object.freeze({
        kind: 'noise', cut: 1600, cutTo: 900, q: 0.7, attack: 0.001, duration: 0.05, gain: 0.075,
    }),
    'hit-dirt': Object.freeze({
        kind: 'noise', cut: 1050, cutTo: 600, q: 0.8, attack: 0.001, duration: 0.05, gain: 0.08,
    }),
    'hit-stone': Object.freeze({
        kind: 'noise', cut: 3800, cutTo: 2200, q: 1.5, attack: 0.001, duration: 0.04, gain: 0.085,
        thump: Object.freeze({ from: 300, to: 220, duration: 0.03, gain: 0.03 }),
    }),
    'hit-wood': Object.freeze({
        kind: 'noise', cut: 1900, cutTo: 1100, q: 2.2, attack: 0.001, duration: 0.045, gain: 0.08,
        thump: Object.freeze({ from: 330, to: 240, duration: 0.03, gain: 0.025 }),
    }),
    'hit-sand': Object.freeze({
        kind: 'noise', cut: 2500, cutTo: 2000, q: 0.4, attack: 0.002, duration: 0.06, gain: 0.07,
    }),
    'hit-gravel': Object.freeze({
        kind: 'noise', cut: 3100, cutTo: 1900, q: 0.8, attack: 0.001, duration: 0.05, gain: 0.075,
    }),
    // Bancada de trabalho: toque suave amadeirado ao pousar item, clique leve
    // ao recolher e batida dupla sutil ao concluir uma receita.
    'craft-place': Object.freeze({
        kind: 'noise', cut: 1350, cutTo: 620, q: 2.3, attack: 0.002, duration: 0.065, gain: 0.11,
        thump: Object.freeze({ from: 260, to: 140, duration: 0.045, gain: 0.055 }),
    }),
    'craft-pickup': Object.freeze({
        kind: 'noise', cut: 2300, cutTo: 1200, q: 1.8, attack: 0.001, duration: 0.045, gain: 0.08,
        thump: Object.freeze({ from: 420, to: 290, duration: 0.03, gain: 0.03 }),
    }),
    'craft-done': Object.freeze({
        wave: 'triangle', from: 392, to: 523, repeat: 2, gap: 0.045, attack: 0.003, duration: 0.085, gain: 0.11,
    }),
    // Forno: acender (crepitar que abre), apagar (sopro de cinza) e o item que
    // ficou pronto (golpe curto, quase metálico). Sem laço enquanto queima.
    'hit-wool': Object.freeze({
        kind: 'noise', cut: 900, cutTo: 520, q: 0.5, attack: 0.004, duration: 0.05, gain: 0.07,
    }),
    'furnace-light': Object.freeze({
        kind: 'noise', cut: 2400, cutTo: 700, q: 0.6, attack: 0.03, duration: 0.50, gain: 0.13,
        thump: Object.freeze({ from: 130, to: 85, duration: 0.28, gain: 0.05 }),
    }),
    'furnace-out': Object.freeze({
        kind: 'noise', cut: 900, cutTo: 260, q: 0.5, attack: 0.06, duration: 0.40, gain: 0.09,
    }),
    'furnace-done': Object.freeze({
        wave: 'triangle', from: 1180, to: 880, attack: 0.002, duration: 0.12, gain: 0.10,
    }),
    // Dano: impacto curto com gemido grave descendo. A morte é a mesma ideia
    // esticada — o corpo cai, o tom vai até o fundo do poço.
    // Golpe num bicho: baque curto e abafado (não é pedra, não é madeira) — o
    // som que faltava para o clique ter resposta. A morte usa o mesmo som mais
    // grave e mais comprido, via `rate`, em vez de uma receita nova.
    'suffocation-crush': Object.freeze({
        kind: 'noise', cut: 820, cutTo: 230, q: 0.7, attack: 0.003, duration: 0.18, gain: 0.13,
        thump: Object.freeze({ from: 115, to: 48, duration: 0.15, gain: 0.10 }),
    }),
    'mob-hit': Object.freeze({
        kind: 'noise', cut: 1400, cutTo: 430, q: 1.1, attack: 0.001, duration: 0.13, gain: 0.17,
        thump: Object.freeze({ from: 190, to: 96, duration: 0.12, gain: 0.13 }),
    }),
    'hurt': Object.freeze({
        kind: 'noise', cut: 900, cutTo: 300, q: 1.4, attack: 0.003, duration: 0.18, gain: 0.15,
        thump: Object.freeze({ from: 220, to: 110, duration: 0.16, gain: 0.14 }),
    }),
    // Contato com espinhos: um estalo curto de folhas secas sob a dor normal.
    'hurt-cactus': Object.freeze({
        kind: 'noise', cut: 2600, cutTo: 900, q: 0.8, attack: 0.001, duration: 0.11, gain: 0.12,
        thump: Object.freeze({ from: 310, to: 170, duration: 0.075, gain: 0.07 }),
    }),
    'death': Object.freeze({
        kind: 'noise', cut: 700, cutTo: 180, q: 1.2, attack: 0.01, duration: 0.6, gain: 0.18,
        thump: Object.freeze({ from: 180, to: 55, duration: 0.55, gain: 0.16 }),
    }),
    // Mofim: chilreio. Dois trinados curtos e agudos (como inseto), com `repeat`
    // — um oscilador só não faz "tsi-tsi". Fica discreto porque o volume cai com
    // a distância (`gainScale` quem cuida disso no jogo).
    'mofim-chirp': Object.freeze({
        wave: 'sine', from: 1850, to: 2450, attack: 0.004, duration: 0.055, gain: 0.06,
        repeat: 2, gap: 0.085,
    }),
    // Água: entrar (splash com corpo grave), sair (curto, escorrendo),
    // submergir (abafado, grave) e a braçada (leve e curta).
    'water-splash': Object.freeze({
        kind: 'noise', cut: 2600, cutTo: 500, q: 0.5, attack: 0.002, duration: 0.22, gain: 0.16,
        thump: Object.freeze({ from: 150, to: 70, duration: 0.12, gain: 0.07 }),
    }),
    'water-exit': Object.freeze({
        kind: 'noise', cut: 1500, cutTo: 800, q: 0.6, attack: 0.006, duration: 0.16, gain: 0.10,
    }),
    'water-dive': Object.freeze({
        kind: 'noise', cut: 700, cutTo: 260, q: 1.2, attack: 0.03, duration: 0.30, gain: 0.10,
    }),
    'swim-stroke': Object.freeze({
        kind: 'noise', cut: 1200, cutTo: 620, q: 0.7, attack: 0.012, duration: 0.16, gain: 0.08,
    }),
    // Porta: rangido de dobradiça (ruído longo com ressonância) + batente de
    // madeira (baque). Abrir é mais lento e mais grave; fechar é um golpe seco.
    'place-wool': Object.freeze({
        kind: 'noise', cut: 700, cutTo: 420, q: 0.5, attack: 0.004, duration: 0.08, gain: 0.09,
        thump: Object.freeze({ from: 120, to: 80, duration: 0.05, gain: 0.05 }),
    }),
    // Balido: três sílabas curtas descendo ("bé-é-é"). É o chamado de passeio,
    // discreto, e o de "chegou perto", mais agudo e curto — dois sons diferentes
    // para as duas situações.
    'zombie-groan': Object.freeze({
        wave:'sawtooth',from:112,to:80,attack:.055,duration:.42,gain:.095,
    }),
    'sheep-bleat': Object.freeze({
        wave: 'sawtooth', from: 320, to: 248, attack: 0.02, duration: 0.18, gain: 0.13,
        repeat: 3, gap: 0.05,
    }),
    'sheep-bleat-near': Object.freeze({
        wave: 'sawtooth', from: 392, to: 300, attack: 0.012, duration: 0.15, gain: 0.16,
        repeat: 2, gap: 0.04,
    }),
    // Tosquia: a tesoura cortando lã. Ruído curto e fino, sem baque — o baque
    // é do golpe, e tosquiar não é golpe.
    'shear': Object.freeze({
        kind: 'noise', cut: 2800, cutTo: 1500, q: 1.1, attack: 0.003, duration: 0.13, gain: 0.15,
    }),
    'door-open': Object.freeze({
        kind: 'noise', cut: 1100, cutTo: 420, q: 3.2, attack: 0.02, duration: 0.26, gain: 0.13,
        thump: Object.freeze({ from: 170, to: 105, duration: 0.09, gain: 0.07 }),
    }),
    'door-close': Object.freeze({
        kind: 'noise', cut: 900, cutTo: 380, q: 2.4, attack: 0.004, duration: 0.14, gain: 0.15,
        thump: Object.freeze({ from: 210, to: 115, duration: 0.08, gain: 0.12 }),
    }),
    // Colocar: seco, curto e mais agudo que quebrar — é o "assentar" do bloco.
    'place-grass': Object.freeze({
        kind: 'noise', cut: 1300, cutTo: 700, q: 0.8, attack: 0.002, duration: 0.07, gain: 0.11,
        thump: Object.freeze({ from: 210, to: 150, duration: 0.05, gain: 0.06 }),
    }),
    'place-dirt': Object.freeze({
        kind: 'noise', cut: 900, cutTo: 500, q: 0.9, attack: 0.002, duration: 0.07, gain: 0.12,
        thump: Object.freeze({ from: 200, to: 140, duration: 0.05, gain: 0.07 }),
    }),
    'place-stone': Object.freeze({
        kind: 'noise', cut: 3400, cutTo: 1600, q: 1.8, attack: 0.001, duration: 0.05, gain: 0.13,
        thump: Object.freeze({ from: 260, to: 190, duration: 0.04, gain: 0.08 }),
    }),
    'place-wood': Object.freeze({
        kind: 'noise', cut: 1500, cutTo: 650, q: 2.4, attack: 0.002, duration: 0.06, gain: 0.12,
        thump: Object.freeze({ from: 280, to: 180, duration: 0.05, gain: 0.07 }),
    }),
    'place-sand': Object.freeze({
        kind: 'noise', cut: 2500, cutTo: 2000, q: 0.4, attack: 0.004, duration: 0.08, gain: 0.10,
        thump: Object.freeze({ from: 180, to: 120, duration: 0.05, gain: 0.05 }),
    }),
    'place-gravel': Object.freeze({
        kind: 'noise', cut: 2800, cutTo: 1700, q: 0.8, attack: 0.003, duration: 0.07, gain: 0.11,
        thump: Object.freeze({ from: 200, to: 135, duration: 0.05, gain: 0.06 }),
    }),
    // Comer: mordida crocante e estalada na casca/polpa da maçã, mastigação
    // macia para carnes, e o engolir discreto ao terminar o alimento.
    'eat-crunch': Object.freeze({
        kind: 'noise', cut: 4200, cutTo: 1150, q: 1.9, attack: 0.001, duration: 0.085, gain: 0.16,
        thump: Object.freeze({ from: 310, to: 145, duration: 0.055, gain: 0.075 }),
    }),
    'eat-chew': Object.freeze({
        kind: 'noise', cut: 1350, cutTo: 520, q: 1.1, attack: 0.004, duration: 0.095, gain: 0.13,
        thump: Object.freeze({ from: 195, to: 105, duration: 0.065, gain: 0.065 }),
    }),
    'eat-swallow': Object.freeze({
        wave: 'triangle', from: 260, to: 135, attack: 0.008, duration: 0.095, gain: 0.09,
    }),
});

export const SOUND_NAMES = Object.freeze(Object.keys(SOUND_RECIPES));
export const SOUND_ASSET_EXTENSIONS = Object.freeze(['ogg', 'wav']);
export const SOUND_ASSET_DIR = 'assets/sounds';
export const DEFAULT_SOUND_VOLUME = 0.7;

// Ambiente: vento e grilos gerais, mais a camada seca que só entra no deserto.
// São laços de ruído gerados na hora (um por camada, por página), nunca som por quadro.
export const AMBIENT_LAYERS = Object.freeze(['wind', 'crickets', 'desert']);
export const AMBIENT_RECIPES = Object.freeze({
    // vento: ruído grave filtrado, com corpo
    wind: Object.freeze({ gain: 0.055, cut: 480, q: 0.7, loopSeconds: 3 }),
    // grilos: chiado fino e estreito, quase no limite do audível
    crickets: Object.freeze({ gain: 0.042, cut: 4200, q: 8, loopSeconds: 4 }),
    // Deserto: grãos secos e rajadas médias, bem abaixo do vento principal.
    desert: Object.freeze({ gain: 0.036, cut: 1900, q: 0.9, loopSeconds: 5 }),
});
// Fade das camadas: entrar e sair de fase nunca é um degrau (o degrau estala).
export const AMBIENT_FADE_SECONDS = 0.9;

// Cachoeira: laço próprio, ligado só quando há água caindo perto (quem decide é
// world-waterfall.js). Mais grave e mais presente que o vento: é água batendo.
const RAIN_RECIPE = Object.freeze({ gain: 0.38, cut: 6200, q: 0.55, loopSeconds: 2.4 });
export const WATERFALL_RECIPE = Object.freeze({
    gain: 0.5, cut: 2600, q: 0.6, loopSeconds: 2.5,
});
// Ressonância subterrânea discreta; gotas ficam no mesmo buffer em loop.
export const CAVE_RECIPE = Object.freeze({
    gain: 0.026, cut: 880, q: 0.85, loopSeconds: 6,
});
// A cachoeira entra e sai mais devagar que o ambiente: o jogador pode estar
// andando na beirada do alcance, e um fade curto faria o som piscar.
export const WATERFALL_FADE_SECONDS = 1.1;

// Receita da gota: impacto + duas reflexões. O impacto é o "plim" cristalino; as
// reflexões são mais graves (a pedra perde agudo), mais fracas e em panoramas
// opostos, para a cauda não soar como um só ponto.
export const DRIP = Object.freeze({ gain: 0.055, decay: 0.34 });
export const DRIP_PARTS = Object.freeze([
    Object.freeze({ frequency: 1850, delay: 0, amp: 1, pan: 0, tail: 1, cut: 0 }),
    Object.freeze({ frequency: 1180, delay: 0.075, amp: 0.36, pan: -0.45, tail: 1.6, cut: 1600 }),
    Object.freeze({ frequency: 880, delay: 0.145, amp: 0.18, pan: 0.5, tail: 2.2, cut: 1200 }),
]);

export function soundAssetCandidates(name) {
    if (name.endsWith('.wav') || name === 'crickets.mp3') return [`${SOUND_ASSET_DIR}/${name}`];
    return SOUND_ASSET_EXTENSIONS.map(ext => `${SOUND_ASSET_DIR}/${name}.${ext}`);
}

function clampVolume(value, fallback = DEFAULT_SOUND_VOLUME) {
    const number = Number(value);
    if (!Number.isFinite(number)) return fallback;
    return Math.min(1, Math.max(0, number));
}

export function createAudioSystem({
    AudioContextClass = globalThis.AudioContext ?? globalThis.webkitAudioContext ?? null,
    fetchImpl = typeof fetch === 'function' ? (...args) => fetch(...args) : null,
    volume = DEFAULT_SOUND_VOLUME,
    warn = (...args) => console.warn(...args),
} = {}) {
    const state = {
        context: null,
        master: null,
        burialFilter: null, burialGain: null, directGain: null, buried: false,
        // Eco de caverna: um envio único (master -> delay -> filtro -> ganho),
        // criado uma vez. Nada é alocado por som disparado.
        echoSend: null, echoDelay: null, echoFilter: null, echoGain: null, echoLevel: 0,
        volume: clampVolume(volume),
        muted: false,
        failed: false,
    };
    // nome -> AudioBuffer (arquivo do jogador) ou null (não existe: síntese)
    const assets = new Map();
    // nome -> Promise em andamento, para dois pedidos não baixarem o mesmo som
    const pending = new Map();
    const noiseCache = new WeakMap();
    const warned = new Set();

    const effectiveVolume = () => (state.muted ? 0 : state.volume);

    // Eco de caverna como **envio**: o master manda uma cópia atenuada para um
    // delay curto filtrado, e essa cópia volta ao destino. Um nó só serve todos
    // os sons; o que muda por impacto é o ganho do envio, não a topologia.
    function ensureCaveEcho(context) {
        if (state.echoGain || !context) return;
        // Sem `createDelay` não há eco: sair antes de criar qualquer nó mantém
        // o grafo mínimo (e os contadores dos testes de áudio intactos).
        if (typeof context.createDelay !== 'function') return;
        const delay = context.createDelay(0.5);
        const send = context.createGain();
        send.gain.value = 0;
        delay.delayTime.value = CAVE_ECHO_DELAY_SECONDS[0];
        send.connect(delay);
        if (typeof context.createBiquadFilter === 'function') {
            const filter = context.createBiquadFilter();
            filter.type = 'lowpass';
            // A reflexão perde agudo: só o corpo grave volta.
            filter.frequency.value = 1100;
            filter.Q.value = 0.6;
            delay.connect(filter);
            filter.connect(context.destination);
            state.echoFilter = filter;
        } else {
            delay.connect(context.destination);
        }
        state.echoDelay = delay;
        state.echoGain = send;
        state.master.connect(send);
    }

    /**
     * Liga/desliga o eco conforme o `caveFactor` e o material do impacto.
     * `hardness` 0..1: pedra reflete, terra absorve.
     */
    function setCaveEcho(level, hardness = 1) {
        const wanted = caveEchoGain({ caveFactor: level, hardness });
        if (!state.context || !state.echoGain) {
            state.echoLevel = wanted;
            return false;
        }
        if (Math.abs(wanted - state.echoLevel) < 0.004) return false;
        const when = state.context.currentTime ?? 0;
        if (state.echoDelay) state.echoDelay.delayTime.setTargetAtTime(caveEchoDelay(level), when, 0.05);
        if (typeof state.echoGain.gain.setTargetAtTime === 'function') {
            state.echoGain.gain.setTargetAtTime(wanted, when, 0.12);
        } else {
            state.echoGain.gain.value = wanted;
        }
        state.echoLevel = wanted;
        return true;
    }

    function ensureContext() {
        if (state.context || state.failed) return state.context;
        if (!AudioContextClass) {
            state.failed = true;
            warn('Áudio indisponível: este navegador não expõe AudioContext.');
            return null;
        }
        try {
            state.context = new AudioContextClass();
            state.master = state.context.createGain();
            state.master.gain.value = effectiveVolume();
            state.master.connect(state.context.destination);
            ensureCaveEcho(state.context);
            if(state.buried)applyBurialRouting();
        } catch (error) {
            state.failed = true;
            warn('Falha ao criar o contexto de áudio:', error);
            return null;
        }
        return state.context;
    }

    // Master recebe todos os laços/sons já em execução. UI, dano e
    // compressão têm saída direta com o mesmo volume durante o soterramento.
    function applyBurialRouting(){
        const context=state.context;
        if(!context||!state.master)return;
        if(state.buried){
            if(!state.burialFilter){
                state.burialFilter=context.createBiquadFilter();
                state.burialFilter.type='lowpass';
                state.burialGain=context.createGain();
                state.directGain=context.createGain();
                state.burialFilter.connect(state.burialGain);
                state.burialGain.connect(context.destination);
                state.directGain.connect(context.destination);
                state.directGain.gain.value=effectiveVolume();
            }
            const when=context.currentTime??0;
            const frequency=state.burialFilter.frequency,gain=state.burialGain.gain;
            frequency.cancelScheduledValues?.(when);gain.cancelScheduledValues?.(when);
            frequency.setValueAtTime(Math.min(20000,(context.sampleRate??44100)/2),when);
            gain.setValueAtTime(1,when);
            frequency.setTargetAtTime(650,when,.035);
            gain.setTargetAtTime(.48,when,.035);
            state.master.disconnect();
            state.master.connect(state.burialFilter);
        }else{
            state.master.disconnect();
            state.master.connect(context.destination);
        }
    }
    function setSuffocating(value){
        const buried=Boolean(value);
        if(buried===state.buried)return false;
        state.buried=buried;applyBurialRouting();return true;
    }
    function soundOutput(name){
        return state.buried&&state.directGain&&(name.startsWith('ui-')||name==='hurt'||name==='death'||name==='suffocation-crush')
            ?state.directGain:state.master;
    }

    async function unlock() {
        const context = ensureContext();
        if (!context) return false;
        if (context.state === 'suspended' && typeof context.resume === 'function') {
            try {
                await context.resume();
            } catch (error) {
                warn('Falha ao liberar o áudio:', error);
                return false;
            }
        }
        return true;
    }

    function playBuffer(buffer, gainScale = 1, rate = 1, output = state.master) {
        const context = state.context;
        const source = context.createBufferSource();
        source.buffer = buffer;
        source.playbackRate.value = rate;
        if (gainScale === 1) {
            source.connect(output);
        } else {
            const gain = context.createGain();
            gain.gain.value = gainScale;
            source.connect(gain);
            gain.connect(output);
        }
        source.start(0);
        return true;
    }

    // Ruído branco reaproveitado: um buffer por contexto, filtrado a cada passo.
    function noiseBufferFor(context) {
        let buffer = noiseCache.get(context);
        if (buffer && buffer.length) return buffer;
        const sampleRate = context.sampleRate ?? 44100;
        const length = Math.max(1, Math.floor(sampleRate * NOISE_BUFFER_SECONDS));
        buffer = context.createBuffer(1, length, sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
        noiseCache.set(context, buffer);
        return buffer;
    }

    function playNoise(recipe, gainScale = 1, rate = 1, output = state.master) {
        const context = state.context;
        const when = context.currentTime ?? 0;
        const source = context.createBufferSource();
        source.buffer = noiseBufferFor(context);
        const rateParam = source.playbackRate;
        if (rateParam) {
            if (typeof rateParam.setValueAtTime === 'function') rateParam.setValueAtTime(rate, when);
            else rateParam.value = rate;
        }
        const filter = context.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(recipe.cut * rate, when);
        if (recipe.cutTo) {
            filter.frequency.exponentialRampToValueAtTime(
                Math.max(60, recipe.cutTo * rate), when + recipe.duration);
        }
        filter.Q?.setValueAtTime?.(recipe.q ?? 1, when);
        const gain = context.createGain();
        const peak = Math.max(0.0001, recipe.gain * gainScale);
        gain.gain.setValueAtTime(0.0001, when);
        gain.gain.linearRampToValueAtTime(peak, when + recipe.attack);
        gain.gain.exponentialRampToValueAtTime(0.0001, when + recipe.duration);
        source.connect(filter);
        filter.connect(gain);
        gain.connect(output);
        source.start(when);
        source.stop(when + recipe.duration + 0.02);
        // Baque grave: dá corpo ao impacto, que o ruído sozinho não tem.
        if (recipe.thump) {
            playTone({
                wave: 'sine',
                from: recipe.thump.from * rate,
                to: recipe.thump.to * rate,
                attack: 0.002,
                duration: recipe.thump.duration,
                gain: recipe.thump.gain,
            }, gainScale, 1, 1, output);
        }
        return true;
    }

    // Receitas de som podem pedir repetição (`repeat: 2, gap: 0.085`): o mesmo
    // tom toca de novo depois do intervalo. É o que transforma um bip em trinado
    // sem precisar de amostra.
    function playTone(recipe, gainScale = 1, rate = 1, durationScale = 1, output = state.master) {
        const count = Math.max(1, Math.round(recipe.repeat ?? 1));
        const gap = recipe.gap ?? 0;
        for (let i = 0; i < count; i++) playToneOnce(recipe, gainScale, rate, i * gap * durationScale, durationScale, output);
        return true;
    }

    function playToneOnce(recipe, gainScale, rate, offset = 0, durationScale = 1, output = state.master) {
        const context = state.context;
        const when = (context.currentTime ?? 0) + offset;
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = recipe.wave;
        oscillator.frequency.setValueAtTime(recipe.from * rate, when);
        if (recipe.to !== recipe.from) {
            oscillator.frequency.exponentialRampToValueAtTime(
                Math.max(20, recipe.to * rate), when + recipe.duration * durationScale);
        }
        const peak = Math.max(0.0001, recipe.gain * gainScale);
        gain.gain.setValueAtTime(0.0001, when);
        gain.gain.linearRampToValueAtTime(peak, when + recipe.attack * durationScale);
        gain.gain.exponentialRampToValueAtTime(0.0001, when + recipe.duration * durationScale);
        oscillator.connect(gain);
        gain.connect(output);
        oscillator.start(when);
        oscillator.stop(when + recipe.duration * durationScale + 0.02);
        return true;
    }

    // --- ambiente -------------------------------------------------------
    // Um buffer por camada, gerado em JS: vento é ruído com grave acumulado,
    // grilos são pulsos curtos e agudos em ritmo irregular (ruído filtrado
    // soaria como chiado, não como inseto).
    const ambientBuffers = new WeakMap();

    // Receita de um laço contínuo: ambiente (vento/grilos) ou cachoeira.
    function loopRecipeFor(name) {
        if (name === 'rain') return RAIN_RECIPE;
        return AMBIENT_RECIPES[name] ?? (name === 'waterfall' ? WATERFALL_RECIPE : name === 'cave' ? CAVE_RECIPE : null);
    }

    function ambientBufferFor(context, name) {
        let cache = ambientBuffers.get(context);
        if (!cache) { cache = new Map(); ambientBuffers.set(context, cache); }
        if (cache.has(name)) return cache.get(name);
        const recipe = loopRecipeFor(name) ?? AMBIENT_RECIPES.wind;
        const sampleRate = context.sampleRate ?? 44100;
        const length = Math.max(1, Math.floor(sampleRate * recipe.loopSeconds));
        const buffer = context.createBuffer(1, length, sampleRate);
        const data = buffer.getChannelData(0);
        const twoPi = Math.PI * 2;
        if (name === 'rain') {
            // Bandas de ruído correlacionadas: corpo grave e chiado fino das gotas.
            // A continuação do sinal se mistura ao início para fechar o laço.
            let brown = 0, mid = 0, fine = 0, drop = 0, tick = 0;
            const blend = Math.min(length, Math.max(1, Math.round(sampleRate * 0.04)));
            for (let i = 0; i < length + blend; i++) {
                const white = Math.random() * 2 - 1;
                brown += 0.018 * (white - brown);
                mid += 0.14 * (white - mid);
                fine += 0.58 * (white - fine);
                // Microgotas no próprio buffer já existente: nenhum nó por impacto.
                if (Math.random() < 80 / sampleRate) drop = .12 + Math.random() * .17;
                tick += .32 * (white - tick);
                const sample = 1.6 * brown + 0.78 * mid + 0.36 * fine + drop * tick;
                drop *= Math.exp(-1 / (sampleRate * .006));
                if (i < length) data[i] = sample;
                else {
                    const j = i - length, t = j / blend;
                    data[j] = data[j] * t + sample * (1 - t);
                }
            }
        } else if (name === 'waterfall') {
            // Água caindo: ruído com três pesos (grave = o volume de água,
            // médio = o corpo, agudo = o respingo), com uma ondulação lenta que
            // faz parecer caudal e não chuva. O fim do buffer é dobrado sobre o
            // começo para o laço não estalar na emenda.
            const twoPiLocal = Math.PI * 2;
            const fade = Math.max(1, Math.floor(sampleRate * 0.08));
            const scratch = new Float32Array(length + fade);
            let low = 0, mid = 0, high = 0;
            let peak = 0;
            for (let i = 0; i < scratch.length; i++) {
                const t = (i % length) / length;
                const noise = Math.random() * 2 - 1;
                low += 0.06 * (noise - low);
                mid += 0.22 * (noise - mid);
                high += 0.55 * (noise - high);
                const surge = 0.82 + 0.18 * Math.sin(twoPiLocal * t * 3) * Math.sin(twoPiLocal * t * 5);
                const value = (low * 1.8 + mid * 0.9 + high * 0.25) * surge;
                scratch[i] = value;
                if (Math.abs(value) > peak) peak = Math.abs(value);
            }
            const normalize = peak > 0 ? 0.9 / peak : 1;
            for (let i = 0; i < length; i++) data[i] = scratch[i] * normalize;
            for (let i = 0; i < fade; i++) {
                const k = i / fade;
                data[i] = (data[i] * k + scratch[length + i] * normalize * (1 - k));
            }
        } else if (name === 'cave') {
            // Ressonância grave contínua e gotas orgânicas, no mesmo buffer cíclico.
            const drops = [0.72, 2.18, 4.91, 5.48];
            for (let i = 0; i < length; i++) {
                const t = i / sampleRate;
                let value = Math.sin(twoPi * 53 * t) * 0.10
                    + Math.sin(twoPi * 71 * t + 0.7) * 0.045;
                for (const start of drops) {
                    const age = t - start;
                    if (age < 0 || age > 0.28) continue;
                    const envelope = Math.exp(-age * 18);
                    value += Math.sin(twoPi * (610 - age * 260) * age) * envelope * 0.085;
                }
                data[i] = value;
            }
        } else if (name === 'desert') {
            // Sopro de dunas: um corpo filtrado grave, uma faixa média de grãos
            // e rajadas largas que voltam suavemente ao início do buffer.
            let low = 0, grit = 0;
            const fade = Math.max(1, Math.floor(sampleRate * 0.12));
            const scratch = new Float32Array(length + fade);
            for (let i = 0; i < scratch.length; i++) {
                const t = (i % length) / length;
                const white = Math.random() * 2 - 1;
                low += 0.012 * (white - low);
                grit += 0.16 * (white - grit);
                const gust = 0.56 + 0.44 * Math.sin(twoPi * t * 1.6 + 0.3) * Math.sin(twoPi * t * 0.7);
                const grains = Math.sin(twoPi * (t * 23 + Math.sin(t * 6.28) * 0.2));
                scratch[i] = (low * 1.25 + grit * 0.34 + grains * 0.035) * (0.35 + gust * 0.9);
            }
            for (let i = 0; i < length; i++) {
                const t = i / fade;
                data[i] = i < fade
                    ? scratch[i] * t + scratch[length + i] * (1 - t)
                    : scratch[i];
            }
        } else if (name === 'crickets') {
            // sequência fixa de pulsos: curto, agudo, com silêncio entre eles.
            // O laço de 4 s cabe ~3 "chamados", o que soa orgânico sem repetir
            // rápido demais.
            const bursts = [0.05, 0.62, 0.9, 1.55, 2.3, 2.35, 2.4, 3.1];
            for (const start of bursts) {
                const begin = Math.floor(start * sampleRate);
                const chirp = Math.floor(sampleRate * 0.055);
                const freq = 4100 + (start % 0.3) * 900;
                for (let i = 0; i < chirp && begin + i < length; i++) {
                    const t = i / sampleRate;
                    const envelope = Math.sin(Math.PI * (i / chirp)) ** 2;
                    data[begin + i] += Math.sin(twoPi * freq * t) * envelope * 0.5;
                }
            }
        } else {
            // vento: ruído branco passado por um passa-baixa de um polo, com o
            // corte variando devagar (rajada) — o que dá a sensação de ar.
            let low = 0;
            for (let i = 0; i < length; i++) {
                const t = i / length;
                const gust = 0.55 + 0.45 * Math.sin(twoPi * t * 2) * Math.sin(twoPi * t);
                const cutoff = 0.02 + 0.02 * gust;
                low += cutoff * ((Math.random() * 2 - 1) - low);
                data[i] = low * (1.4 + gust * 1.2);
            }
        }
        cache.set(name, buffer);
        return buffer;
    }

    const ambientNodes = new Map();
    let caveApplied = 0;

    function ensureAmbientLayer(name) {
        const existing = ambientNodes.get(name);
        if (existing) return existing;
        const context = state.context;
        const recipe = loopRecipeFor(name);
        if (!context || !recipe) return null;
        const when = context.currentTime ?? 0;
        const source = context.createBufferSource();
        source.loop = true;
        const filter = context.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(recipe.cut, when);
        filter.Q?.setValueAtTime?.(recipe.q, when);
        const gain = context.createGain();
        gain.gain.value = 0;
        filter.connect(gain);
        gain.connect(state.master);
        const layer = { source, filter, gain };
        ambientNodes.set(name, layer);
        const start = recording => {
            if (ambientNodes.get(name) !== layer) return;
            source.buffer = recording ?? ambientBufferFor(context, name);
            source.connect(recording ? gain : filter);
            source.start();
        };
        if (name === 'crickets' && fetchImpl) {
            loadAsset('crickets.mp3').then(start);
        } else {
            start(null);
        }
        return layer;
    }

    // Ganhos por camada (0 a 1). O volume final é o da receita vezes esse valor,
    // então quem decide a mixagem é o jogo, e o timbre é daqui.
    function setAmbientLevels(levels = {}) {
        const wanted = {};
        let total = 0;
        for (const name of AMBIENT_LAYERS) {
            const value = Number(levels?.[name]);
            wanted[name] = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
            total += wanted[name];
        }
        // nada para tocar e nada tocando: não cria AudioContext à toa (o
        // navegador só libera áudio depois de um gesto do jogador)
        if (total <= 0 && ambientNodes.size === 0) return false;
        if (!ensureContext()) return false;
        const context = state.context;
        const when = context.currentTime ?? 0;
        const ramp = Math.max(0.01, AMBIENT_FADE_SECONDS / 3);
        for (const name of AMBIENT_LAYERS) {
            const target = wanted[name] * (AMBIENT_RECIPES[name]?.gain ?? 0);
            const layer = target > 0 ? ensureAmbientLayer(name) : ambientNodes.get(name);
            if (!layer) continue;
            const param = layer.gain.gain;
            if (typeof param.setTargetAtTime === 'function') param.setTargetAtTime(target, when, ramp);
            else param.value = target;
        }
        return true;
    }

    /**
     * Ganho do laço da cachoeira (0 a 1, já pronto: quem calcula é
     * world-waterfall.js). Mesma máquina das camadas de ambiente — um nó só por
     * laço, fade em vez de degrau —, mas fora da mixagem do ambiente.
     */
    function setWaterfallLevel(level) {
        const value = Number(level);
        const wanted = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
        if (wanted <= 0 && !ambientNodes.has('waterfall')) return false;
        if (!ensureContext()) return false;
        const when = state.context.currentTime ?? 0;
        const ramp = Math.max(0.01, WATERFALL_FADE_SECONDS / 3);
        const layer = wanted > 0 ? ensureAmbientLayer('waterfall') : ambientNodes.get('waterfall');
        if (!layer) return false;
        const target = wanted * WATERFALL_RECIPE.gain;
        const param = layer.gain.gain;
        if (typeof param.setTargetAtTime === 'function') param.setTargetAtTime(target, when, ramp);
        else param.value = target;
        return true;
    }

    function setCaveLevel(level) {
        const value = Number(level);
        const wanted = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
        if (Math.abs(wanted - caveApplied) < 0.03) return false;
        if (wanted > 0 && effectiveVolume() <= 0 && !ambientNodes.has('cave')) return false;
        const layer = wanted > 0 ? ensureAmbientLayer('cave') : ambientNodes.get('cave');
        if (!layer) { caveApplied = 0; return false; }
        const when = state.context.currentTime ?? 0;
        const target = wanted * CAVE_RECIPE.gain;
        const param = layer.gain.gain;
        if (typeof param.setTargetAtTime === 'function') param.setTargetAtTime(target, when, 0.78);
        else param.value = target;
        caveApplied = wanted;
        return true;
    }

    function setRainLevel(intensity, sheltered) {
        const level = Math.round(clampVolume(intensity, 0) * 64) / 64;
        const layer = level > 0 && effectiveVolume() > 0
            ? ensureAmbientLayer('rain') : ambientNodes.get('rain');
        if (!layer) return;
        const gain = level * RAIN_RECIPE.gain * (sheltered ? 0.26 : 1);
        const cutoff = sheltered ? 950 : RAIN_RECIPE.cut;
        const when = state.context.currentTime;
        if (layer.rainGain !== gain) {
            layer.gain.gain.setTargetAtTime(gain, when, 0.16);
            layer.rainGain = gain;
        }
        if (layer.rainCutoff !== cutoff) {
            layer.filter.frequency.setTargetAtTime(cutoff, when, 0.22);
            layer.rainCutoff = cutoff;
        }
    }

    /** Para todos os laços contínuos (ambiente e cachoeira) e limpa o estado. */
    function stopAmbient() {
        for (const layer of ambientNodes.values()) {
            try {
                layer.gain.gain.value = 0;
                layer.source.stop?.(0);
            } catch {
                // já parado
            }
        }
        ambientNodes.clear();
        return true;
    }

    function loadAsset(name) {
        if (assets.has(name)) return Promise.resolve(assets.get(name));
        if (pending.has(name)) return pending.get(name);
        // sem fetch ou sem contexto: a síntese resolve e nada é cacheado
        if (!fetchImpl || !state.context) return Promise.resolve(null);
        const task = (async () => {
            for (const url of soundAssetCandidates(name)) {
                try {
                    const response = await fetchImpl(url);
                    if (!response || !response.ok) continue;
                    const data = await response.arrayBuffer();
                    const buffer = await new Promise((resolve, reject) => {
                        const result = state.context.decodeAudioData(data, resolve, reject);
                        if (result && typeof result.then === 'function') result.then(resolve, reject);
                    });
                    if (buffer) {
                        assets.set(name, buffer);
                        return buffer;
                    }
                } catch {
                    // arquivo ausente ou inválido: tenta a próxima extensão
                }
            }
            assets.set(name, null); // não existe: não busca de novo
            return null;
        })().finally(() => pending.delete(name));
        pending.set(name, task);
        return task;
    }

    function play(name, { gainScale = 1, rate = 1, sample = name, pitchScale = 1 } = {}) {
        const pitch=Number.isFinite(pitchScale)&&pitchScale>0?pitchScale:1;
        const recipe = SOUND_RECIPES[name];
        if (!recipe) {
            if (!warned.has(name)) {
                warned.add(name);
                warn(`Som desconhecido: ${name}`);
            }
            return false;
        }
        if (effectiveVolume() <= 0) return false;
        if (!ensureContext()) return false;
        const output=soundOutput(name);
        const synth = recipe.kind === 'noise'
            ? () => playNoise(recipe, gainScale, rate*pitch,output)
            : () => playTone(recipe, gainScale, rate*pitch, 1/pitch,output);
        if (assets.has(sample)) {
            const buffer = assets.get(sample);
            if (!buffer) return synth();
            return pitch!==1?playBuffer(buffer,gainScale,rate*pitch,output):sample === name ? playBuffer(buffer,1,1,output) : playBuffer(buffer, gainScale, rate,output);
        }
        // ainda não sabe se existe arquivo: toca a síntese agora e busca em
        // segundo plano, para o próximo som já usar o arquivo
        if (!pending.has(sample)) loadAsset(sample).catch(() => {});
        return synth();
    }

    /**
     * Uma gota d'água sintetizada, com duas reflexões e panorama variável.
     *
     * - impacto: oscilador com salto curto de frequência para baixo (o "plim"
     *   cristalino), decaimento rápido;
     * - cauda: duas reflexões mais graves e mais fracas, com atraso e
     *   panorama diferentes, para parecerem vir de pontos distintos da gruta;
     * - `panorama` (-1..1) desloca o conjunto, então gotas seguidas não
     *   empilham no mesmo ponto do campo estéreo.
     *
     * Nós são criados por gota (uma gota por vários segundos: custo irrelevante
     * e não há como reaproveitar sem virar alocação por quadro).
     */
    function playDrip({ gain = 1, panorama = 0, rate = 1 } = {}) {
        const context = state.context;
        if (!context || !state.master) return false;
        if (effectiveVolume() <= 0) return false;
        const when = (context.currentTime ?? 0) + 0.01;
        // Parcela 0 é o impacto; 1 e 2 são as reflexões. Lista fixa, sem índice
        // que dependa do tamanho de outro array.
        const parts = DRIP_PARTS;
        for (let i = 0; i < parts.length; i++) {
            const part = parts[i];
            const start = when + part.delay;
            const osc = context.createOscillator();
            const env = context.createGain();
            osc.type = 'sine';
            const f0 = part.frequency * rate;
            // Salto de frequência: a gota começa mais aguda e cai no impacto.
            osc.frequency.setValueAtTime(f0 * 1.9, start);
            osc.frequency.exponentialRampToValueAtTime(Math.max(30, f0), start + 0.012);
            const peak = Math.max(0.0001, DRIP.gain * part.amp * gain);
            const fimEnv = start + DRIP.decay * part.tail;
            env.gain.setValueAtTime(0.0001, start);
            env.gain.linearRampToValueAtTime(peak, start + 0.004);
            env.gain.exponentialRampToValueAtTime(0.0001, fimEnv);
            osc.connect(env);
            let node = env;
            if (context.createStereoPanner) {
                const panner = context.createStereoPanner();
                panner.pan.value = clampPanorama(panorama + part.pan);
                env.connect(panner);
                node = panner;
            }
            if (part.cut && context.createBiquadFilter) {
                // Reflexão perde agudo: só o corpo da gota volta.
                const filter = context.createBiquadFilter();
                filter.type = 'lowpass';
                filter.frequency.value = part.cut;
                node.connect(filter);
                node = filter;
            }
            node.connect(state.master);
            osc.start(start);
            osc.stop(fimEnv + 0.02);
        }
        return true;
    }

    // --- Estalo do impacto do raio (Parte 1.3) ------------------------------
    //
    // Diferente do trovão: o trovão é o som **do céu**, que chega segundos
    // depois. Este é o som do **ponto de impacto**, instantâneo — o estalo
    // elétrico e o chiado de vapor de onde o raio tocou o chão.
    //
    // Duas camadas curtas (nada de 3 s): um transiente seco de ruído em banda
    // alta com decaimento em ~90 ms, e um chiado de vapor filtrado por cima. A
    // soma dura menos de 0,3 s — o suficiente para localizar o impacto sem
    // competir com o estrondo que vem depois.
    // Contador de estalos: o teste confere que o impacto pediu som de verdade.
    let crackleCount = 0;
    function playLightningCrackle({ distance = 10, gainScale = 1, seed = 1 } = {}) {
        const context = state.context;
        if (!context || !state.master) return false;
        if (effectiveVolume() <= 0) return false;
        // Longe, o estalo se perde (o trovão continua chegando): é o mesmo
        // princípio do estalo do trovão, com um alcance bem menor.
        const drop = 1 - Math.min(1, Math.max(0, (distance - 6) / 40));
        if (drop <= 0) return false;
        const random = mulberry32((seed | 0) ^ 0x1a5b);
        const when = (context.currentTime ?? 0) + 0.005;
        const volume = effectiveVolume();
        const peak = Math.max(0.0001, 0.5 * drop * gainScale * volume);
        const buffer = noiseBufferFor(context);

        // 1. Estalo: ruído curto, passa-alta, ataque quase instantâneo.
        const crack = context.createBufferSource();
        crack.buffer = buffer;
        crack.loop = false;
        const crackFilter = context.createBiquadFilter();
        crackFilter.type = 'highpass';
        crackFilter.frequency.value = 1800 + random() * 1200;
        const crackGain = context.createGain();
        const crackEnd = when + 0.05 + random() * 0.04;
        crackGain.gain.setValueAtTime(0.0001, when);
        crackGain.gain.linearRampToValueAtTime(peak, when + 0.003);
        crackGain.gain.exponentialRampToValueAtTime(0.0001, crackEnd);
        crack.connect(crackFilter);
        crackFilter.connect(crackGain);
        crackGain.connect(state.master);
        crack.start(when);
        crack.stop(crackEnd + 0.01);

        // 2. Chiado de vapor: ruído em banda média com cauda mais longa.
        const hiss = context.createBufferSource();
        hiss.buffer = buffer;
        hiss.loop = true;
        const hissFilter = context.createBiquadFilter();
        hissFilter.type = 'bandpass';
        hissFilter.frequency.value = 3200 + random() * 1400;
        hissFilter.Q.value = 0.7;
        const hissGain = context.createGain();
        const hissEnd = when + 0.16 + random() * 0.1;
        hissGain.gain.setValueAtTime(0.0001, when);
        hissGain.gain.linearRampToValueAtTime(peak * 0.32, when + 0.02);
        hissGain.gain.exponentialRampToValueAtTime(0.0001, hissEnd);
        hiss.connect(hissFilter);
        hissFilter.connect(hissGain);
        hissGain.connect(state.master);
        hiss.start(when);
        hiss.stop(hissEnd + 0.01);
        crackleCount++;
        return true;
    }

    // --- Trovão procedural -------------------------------------------------
    //
    // Três camadas, como o ouvido as separa:
    //
    // 1. **Estalo** — transiente seco de 60–110 ms, ruído em faixa média-alta
    //    com ataque quase instantâneo. Só existe em raio próximo
    //    (`THUNDER_CRACK_RANGE`); longe, o agudo se perde antes de chegar.
    // 2. **Estrondo** — ruído marrom (grave, integrado) por *lowpass* que cai
    //    de frequência ao longo de 1,8–4,2 s, com ataque rápido e decaimento
    //    longo. A queda de corte é o que faz soar como "descarga rolando" em
    //    vez de um sopro estático.
    // 3. **Ecos** — 2–3 reflexões mais graves e mais fracas, escalonadas de
    //    180 a 680 ms, cada uma com corte próprio. É o relevo devolvendo o som.
    //
    // Variação orgânica: cada trovão sorteia duração, corte e tom, então dois
    // raios seguidos nunca soam iguais. A semente entra por parâmetro para o
    // teste reproduzir o mesmo trovão.
    //
    // Ganho: o pico é escalado por `THUNDER_PEAK` (0,62 — quase 4 dB de folga)
    // e o barramento tem um compressor leve, para a soma das três camadas de dois
    // raios em sequência não clipar o master.
    function playThunder({ distance = 100, intensity = 1, sheltered = false, seed = 1, gainScale = 1 } = {}) {
        const context = ensureContext();
        if (!context || !state.master) return false;
        if (effectiveVolume() <= 0) return false;
        const profile = thunderProfileFor(distance, { sheltered, intensity });
        if (profile.gain <= 0) return false;
        const random = mulberry32((seed | 0) ^ 0x7a1d);
        const when = (context.currentTime ?? 0) + 0.01;
        const bus = state.thunderBus ?? (state.thunderBus = createThunderBus(context));
        const output = bus ?? state.master;
        const volume = effectiveVolume();
        const peak = Math.max(0.0001, profile.gain * THUNDER_PEAK * gainScale * volume);

        // 1. Estalo: só perto. Filtro em banda (passa-alta + passa-baixa) para
        //    não competir com o corpo grave do estrondo.
        if (profile.crack > 0.001) {
            playThunderLayer(context, output, noiseBufferFor(context), {
                when: when + 0.004,
                duration: 0.055 + random() * 0.055,
                attack: 0.004,
                peak: peak * profile.crack,
                cut: Math.min(12000, 2600 + profile.cutoff * 1.4),
                cutTo: Math.max(700, profile.cutoff * 0.5),
                highpass: 320,
                q: 0.7,
            });
        }

        // 2. Estrondo: o corpo. Duração e tom variam por trovão; a queda do
        //    corte segue a distância (longe já chega abafado).
        const rumble = THUNDER_RUMBLE;
        const duration = rumble.min + random() * (rumble.max - rumble.min);
        const start = when + rumble.delay + random() * 0.02;
        playThunderLayer(context, output, noiseBufferFor(context), {
            when: start,
            duration,
            attack: rumble.attack,
            peak,
            // O corte inicial é o da distância (o que a atmosfera deixou passar)
            // e o final desce mais: o estrondo "afunda" enquanto rola.
            cut: Math.max(90, profile.cutoff * (0.9 + random() * 0.2)),
            cutTo: Math.max(60, profile.cutoff * (0.28 + random() * 0.12)),
            highpass: 22,
            q: rumble.q,
            // Modulação lenta de amplitude: um LFO de ~3 Hz dá a irregularidade
            // do ribombar sem precisar de segunda fonte de ruído.
            wobble: 0.10 + random() * 0.10,
        });

        // 3. Ecos: 2–3 reflexões escalonadas, cada uma mais fraca e mais grave.
        const echoes = 2 + (random() < 0.45 ? 1 : 0);
        for (let i = 0; i < echoes; i++) {
            const delay = THUNDER_ECHO_DELAYS[i] + random() * 0.06;
            playThunderLayer(context, output, noiseBufferFor(context), {
                when: start + delay,
                duration: Math.min(1.9, duration * (0.52 - i * 0.09)),
                attack: 0.05 + random() * 0.03,
                peak: peak * (0.30 - i * 0.075) * (0.85 + random() * 0.3),
                cut: Math.max(80, profile.cutoff * (0.42 - i * 0.08)),
                cutTo: Math.max(55, profile.cutoff * (0.16 - i * 0.03)),
                highpass: 30,
                q: 0.5,
                wobble: 0.06,
            });
        }
        state.thunderCount = (state.thunderCount ?? 0) + 1;
        return profile;
    }

    /**
     * Barramento do trovão: um compressor leve antes do master.
     *
     * Dois raios seguidos somam pico; o compressor comprime ~6 dB no total em
     * vez de deixar clipar. Criado uma vez e reaproveitado — nada de nó por
     * trovão.
     */
    function createThunderBus(context) {
        if (typeof context.createDynamicsCompressor !== 'function') return null;
        const compressor = context.createDynamicsCompressor();
        compressor.threshold.value = -14;
        compressor.knee.value = 12;
        compressor.ratio.value = 3.5;
        compressor.attack.value = 0.006;
        compressor.release.value = 0.28;
        compressor.connect(state.master);
        state.thunderCompressor = compressor;
        return compressor;
    }

    /**
     * Uma camada de ruído filtrado do trovão.
     *
     * O envelope é ataque linear + decaimento exponencial. A "modulação
     * orgânica" é um LFO de amplitude aplicado no mesmo ganho (sem nó extra):
     * a cada 1/6 s o envelope é reescrito com ±wobble, o que quebra a
     * monotonia do decaimento puro sem custar outro oscilador.
     */
    function playThunderLayer(context, output, buffer, {
        when, duration, attack, peak, cut, cutTo, highpass = 30, q = 0.7, wobble = 0,
    }) {
        const source = context.createBufferSource();
        source.buffer = buffer;
        // O buffer de ruído tem NOISE_BUFFER_SECONDS: o estrondo é mais longo
        // que isso, então ele toca em laço. A duração vem da constante (e não de
        // `buffer.duration`) porque o buffer pode ser um stub de teste; quem
        // manda no laço é o tempo que a camada precisa durar.
        source.loop = duration > NOISE_BUFFER_SECONDS * 0.95;
        const filter = context.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(Math.max(60, cut), when);
        if (cutTo) {
            filter.frequency.exponentialRampToValueAtTime(Math.max(40, cutTo), when + duration);
        }
        filter.Q?.setValueAtTime?.(q, when);
        // O passa-alta tira o "vento" grave demais que só rouba headroom.
        let node = source;
        if (highpass > 30) {
            const high = context.createBiquadFilter();
            high.type = 'highpass';
            high.frequency.setValueAtTime(highpass, when);
            source.connect(high);
            node = high;
        }
        node.connect(filter);
        const gain = context.createGain();
        gain.gain.setValueAtTime(0.0001, when);
        gain.gain.linearRampToValueAtTime(peak, when + attack);
        if (wobble > 0) {
            // Envelope com ondulação: pontos a cada ~1/6 s, cada um um pouco
            // acima ou abaixo da curva ideal.
            const steps = Math.max(3, Math.floor(duration / 0.16));
            for (let i = 1; i <= steps; i++) {
                const t = when + attack + (duration - attack) * (i / steps);
                const base = peak * Math.exp(-3.1 * (i / steps));
                const value = Math.max(0.0001, base * (1 + (Math.random() * 2 - 1) * wobble));
                gain.gain.linearRampToValueAtTime(value, t);
            }
            gain.gain.setValueAtTime(0.0001, when + duration);
        } else {
            gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);
        }
        filter.connect(gain);
        gain.connect(output);
        source.start(when);
        source.stop(when + duration + 0.05);
    }

    function clampPanorama(value) {
        const p = Number(value);
        return Number.isFinite(p) ? Math.min(1, Math.max(-1, p)) : 0;
    }

    function setVolume(value) {
        state.volume = clampVolume(value, state.volume);
        if (state.master) state.master.gain.value = effectiveVolume();
        if(state.directGain)state.directGain.gain.value=effectiveVolume();
        return state.volume;
    }

    function setMuted(value) {
        state.muted = Boolean(value);
        if (state.master) state.master.gain.value = effectiveVolume();
        if(state.directGain)state.directGain.gain.value=effectiveVolume();
        return state.muted;
    }

    async function preload(names = SOUND_NAMES) {
        if (!ensureContext()) return 0;
        let ready = 0;
        for (const name of names) {
            const buffer = await loadAsset(name);
            if (buffer) ready++;
        }
        return ready;
    }

    function dispose() {
        try {
            state.context?.close?.();
        } catch {
            // nada a fazer: contexto já fechado
        }
        ambientNodes.clear();
        caveApplied = 0;
        state.context = null;
        state.master = null;
        state.burialFilter=state.burialGain=state.directGain=null;state.buried=false;
        // O envio de eco morre junto com o contexto; soltar as referências
        // evita que elas sobrevivam ao próximo `ensureContext`.
        state.echoSend=state.echoDelay=state.echoFilter=state.echoGain=null;
        state.echoLevel=0;
        // O barramento do trovão morre junto com o contexto; soltar a
        // referência evita que ele sobreviva ao próximo `ensureContext`.
        state.thunderBus=null;state.thunderCompressor=null;
        assets.clear();
        pending.clear();
    }

    return {
        get volume() { return state.volume; },
        get muted() { return state.muted; },
        get ready() { return Boolean(state.context); },
        get available() { return Boolean(AudioContextClass); },
        play,
        preload,
        setAmbientLevels,
        setWaterfallLevel,
        setCaveLevel,
        setCaveEcho,
        playDrip,
        playLightningCrackle,
        /** Quantos estalos de impacto tocaram (diagnóstico de teste). */
        get lightningCrackleCount() { return crackleCount; },
        setRainLevel,
        playThunder,
        /** Quantos trovões já tocaram (só inspeção/teste). */
        get thunderCount() { return state.thunderCount ?? 0; },
        setSuffocating,
        stopAmbient,
        setMuted,
        setVolume,
        unlock,
        dispose,
    };
}

// Um único sistema de áudio para o jogo inteiro: o menu cria (com o volume
// salvo) e o jogo reaproveita. Sem isso cada módulo abriria um AudioContext.
let sharedAudio = null;
export function getSharedAudio(options = {}) {
    if (!sharedAudio) sharedAudio = createAudioSystem(options);
    return sharedAudio;
}

// Elementos que "clicam": botões de menu, inventário, diálogos.
export const UI_SOUND_SELECTOR = 'button, [role="button"], [role="menuitem"]';
export const UI_SOUND_HOVER_THROTTLE_MS = 60;
const MENU_SURFACES = '#title-screen, #world-menu, #menu, .world-dialog';
const MENU_CLICK_SAMPLE = 'menu-click.wav';

// Delegação no documento: um único listener cobre menu, diálogos e inventário
// sem cada módulo precisar conhecer o áudio.
export function bindUiSounds(audio, doc, {
    selector = UI_SOUND_SELECTOR,
    hoverThrottleMs = UI_SOUND_HOVER_THROTTLE_MS,
    now = () => Date.now(),
    clickSound = 'ui-click',
    hoverSound = 'ui-hover',
} = {}) {
    if (!audio || !doc?.addEventListener) return () => {};

    let lastHover = null;
    let lastHoverAt = -Infinity;

    const targetOf = event => {
        const target = event?.target;
        const closest = target?.closest;
        return typeof closest === 'function' ? closest.call(target, selector) : null;
    };

    const isDisabled = el => Boolean(el?.disabled) || el?.getAttribute?.('aria-disabled') === 'true';

    const menuClickReady = audio.preload?.([MENU_CLICK_SAMPLE]);
    const onPress = event => {
        if (typeof event?.button === 'number' && event.button > 0) return;
        const el = targetOf(event);
        if (!el || isDisabled(el) || el.closest(MENU_SURFACES)) return;
        audio.unlock();
        audio.play(clickSound);
    };

    // O mesmo click cobre mouse, toque e a ativação nativa pelo teclado.
    const onMenuClick = async event => {
        if (typeof event.button === 'number' && event.button > 0) return;
        const el = targetOf(event);
        if (!el || isDisabled(el) || !el.closest(MENU_SURFACES)) return;
        audio.unlock();
        await menuClickReady;
        audio.play(clickSound, { sample: MENU_CLICK_SAMPLE });
    };

    const onHover = event => {
        const el = targetOf(event);
        if (!el || isDisabled(el) || el === lastHover) return;
        const at = now();
        if (at - lastHoverAt < hoverThrottleMs) return;
        lastHover = el;
        lastHoverAt = at;
        audio.play(hoverSound);
    };

    const onKeyDown = () => { audio.unlock(); };

    doc.addEventListener('pointerdown', onPress, true);
    doc.addEventListener('click', onMenuClick, true);
    doc.addEventListener('pointerover', onHover, true);
    doc.addEventListener('keydown', onKeyDown, true);

    return () => {
        doc.removeEventListener('pointerdown', onPress, true);
        doc.removeEventListener('click', onMenuClick, true);
        doc.removeEventListener('pointerover', onHover, true);
        doc.removeEventListener('keydown', onKeyDown, true);
    };
}
