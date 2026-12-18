// Engine de áudio do jogo: síntese dos sons do mundo e a ligação com o
// `AudioContext` compartilhado (criado pelo menu, reaproveitado pelo jogo).
//
// A **síntese procedural** (receitas de onda, envelopes, nomes dos sons) vive em
// `world-audio.js`; a **fazedura do ambiente** (vento/gritos) em
// `world-ambient-sounds.js`; os **toques de bloco/passo** em
// `world-step-sounds.js` / `world-block-materials.js`. Este módulo concentra
// o que o jogo faz com esses ingredientes:
//
// - `applyAmbientLevels` / `updateAmbient`: descobre o que existe no lugar/hora
//   e aplica o nível no grafo de áudio (com fade, e só quando muda);
// - `playMiningHits`: a batida de cada golpe enquanto o bloco não cai;
// - `playFootsteps`: o som do bloco sob os pés, na cadência da passada.
//
// O estado mutável do jogo (jogador, bloco sob os pés, mira atual, visibilidade
// da aba) entra por **getters**, então o engine não depende do `game.js` (sem
// circularidade). Os sons de evento pontual (quebra, colocar, porta, dano,
// balido…) continuam a ser tocados no próprio ponto do jogo — são chamadas
// únicas a `audio.play`, não um subsistema com estado.

import { ambientAvailability, caveEchoGain, createAmbientState, stepAmbient } from '../../world-ambient-sounds.js';
import { materialSoundName } from '../../world-block-materials.js';
import { createGrassStepPicker, stepPitch, stepSoundFor } from '../../world-step-sounds.js';

/**
 * Cria o engine de áudio do jogo.
 *
 * @param {object} ctx estado e dependências do jogo (passados por getter para
 *   não depender do `game.js` e não criar dependência circular).
 * @param {() => object} ctx.getAudio    instância do sistema de áudio compartilhado
 * @param {() => object} ctx.getPlayer   posição/velocidade do jogador
 * @param {() => object} ctx.getWorld    mundo (leitura de blocos)
 * @param {() => object|null} ctx.getCurrentHit  mira atual do jogador
 * @param {object} ctx.ID               catálogo de ids de bloco
 * @param {() => number} ctx.getDay     fase do dia (para o ambiente noturno)
 * @param {number} ctx.WATER_LEVEL     nível da água (para o ambiente)
 * @param {() => boolean} ctx.playing   o jogo está em andamento
 * @param {() => boolean} ctx.isDead    o jogador morreu
 * @param {() => boolean} ctx.isHidden  a aba está escondida
 * @param {() => boolean} ctx.isSprinting
 * @param {() => boolean} ctx.isCrouching
 * @param {(event: string) => void} ctx.haptic  vibração (do `src/audio/haptics.js`)
 * @returns {{ applyAmbientLevels: Function, updateAmbient: Function, playMiningHits: Function, playFootsteps: Function }}
 */
export function createSoundEngine(ctx) {
    const {
        getAudio, getPlayer, getWorld, getCurrentHit, ID, getDay, WATER_LEVEL,
        playing, isDead, isHidden, isSprinting, isCrouching, haptic,
        isDesert = () => false,
        // Opcionais: o caveFactor e a dureza do material. Sem eles o eco fica
        // desligado, então os testes antigos e qualquer chamador parcial seguem
        // funcionando sem passar nada.
        getCaveFactor = () => 0,
        materialHardness = () => 1,
        // Relógio/PRNG opcionais para testes determinísticos de cooldown/pitch.
        now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
        random = Math.random,
    } = ctx;

    /**
     * Eco de caverna no próximo impacto. Só mexe no envio quando há caverna e
     * material que reflete; fora disso desliga de uma vez.
     */
    function applyCaveEcho(hardness) {
        const level = Number(getCaveFactor()) || 0;
        if (!(level > 0)) return;
        const audio = getAudio();
        if (typeof audio.setCaveEcho !== 'function') return;
        // O ganho exato é calculado no sistema de áudio, que conhece o grafo.
        // Aqui basta avisar o nível e a dureza: ele decide quanto do sinal volta.
        audio.setCaveEcho(level, hardness);
    }

    // O ambiente não é trilha: são fases curtas e espaçadas (silêncio, vento,
    // grilos, às vezes os dois). Quem decide a fase é world-ambient-sounds.js;
    // aqui só se descobre o que existe no lugar/hora e se aplica o resultado.
    const ambientState = createAmbientState();
    let ambientApplied = { wind: 0, crickets: 0, desert: 0 };

    function applyAmbientLevels(levels) {
        // evita reescrever o grafo de áudio a cada quadro: só quando muda de verdade
        const next = {
            wind: Number(levels.wind) || 0,
            crickets: Number(levels.crickets) || 0,
            desert: Number(levels.desert) || 0,
        };
        if (Math.abs(next.wind - ambientApplied.wind) < 0.01
            && Math.abs(next.crickets - ambientApplied.crickets) < 0.01
            && Math.abs(next.desert - ambientApplied.desert) < 0.01) return;
        ambientApplied = next;
        getAudio().setAmbientLevels(ambientApplied);
    }

    function updateAmbient(dt, worldRunning = playing()) {
        // Menu, pausa, morte e aba escondida: silêncio. A fase congela, então voltar
        // não recomeça o sorteio do zero. O loop passa o estado efetivo do mundo
        // para que inventários abertos não confundam pointer lock com pausa.
        if (!worldRunning || isDead() || isHidden()) {
            applyAmbientLevels({ wind: 0, crickets: 0, desert: 0 });
            return;
        }
        const availability = ambientAvailability({
            height: getPlayer().pos.y,
            night: getDay() < 0.35,
            seaLevel: WATER_LEVEL,
        });
        const levels = stepAmbient(ambientState, dt, { availability });
        // O assobio de areia só entra no deserto; o vento geral continua ligado
        // aos ciclos de silêncio/rajada, e as duas camadas saem com fade.
        levels.desert = isDesert() ? 0.62 : 0;
        applyAmbientLevels(levels);
    }

    // Batida de cada golpe enquanto o bloco não cai. A cadência vem da fase do
    // braço (countStrikes), então o som casa com o movimento sem cronômetro extra.
    function playMiningHits(strikes) {
        const currentHit = getCurrentHit();
        if (!strikes || !currentHit) return;
        // Grama alta cai no primeiro quadro: a batida só atrapalharia o som de quebra.
        if (currentHit.type === ID.TALL_GRASS) return;
        const sound = materialSoundName(currentHit.type, 'hit');
        if (!sound) return;
        applyCaveEcho(materialHardness(currentHit.type));
        for (let i = 0; i < strikes; i++) getAudio().play(sound, { rate: stepPitch() });
    }

    // Passos: o som vem do bloco sob os pés; a cadência já veio da passada.
    const nextGrassStep = createGrassStepPicker();

    function playFootsteps(steps) {
        if (!steps) return;
        const player = getPlayer();
        const type = getWorld().getBlock(
            Math.floor(player.pos.x), Math.floor(player.pos.y - 0.05), Math.floor(player.pos.z));
        const sound = stepSoundFor(type);
        if (!sound) return;
        applyCaveEcho(materialHardness(type));
        for (let i = 0; i < steps; i++) {
            getAudio().play(sound, {
                sample: type === ID.GRASS ? nextGrassStep() : sound,
                gainScale: isSprinting() ? 1.15 : (isCrouching() ? 0.6 : 1),
                rate: stepPitch(),
            });
        }
        haptic('step');
    }

    // Sons táteis da mesa de trabalho com cooldown curto contra saturação
    // em rajadas (Shift+Click / Livro de Receitas) e leve variação de pitch.
    const CRAFT_SOUND_COOLDOWN_MS = 65;
    const CRAFT_SOUND_MAP = { place: 'craft-place', pickup: 'craft-pickup', craft: 'craft-done' };
    let lastCraftSoundAt = -Infinity;
    let lastCraftSoundKind = '';

    function playCraftingTableSound(kind) {
        const recipe = CRAFT_SOUND_MAP[kind];
        if (!recipe) return false;
        const audio = getAudio?.();
        if (!audio || typeof audio.play !== 'function') return false;
        const ts = Number(now());
        if (Number.isFinite(ts) && ts - lastCraftSoundAt < CRAFT_SOUND_COOLDOWN_MS && lastCraftSoundKind === kind) {
            return false;
        }
        // Permite `craft` cortar cooldown de `place`/`pickup`, mas evita empilhar o mesmo toque.
        if (Number.isFinite(ts) && kind !== 'craft' && ts - lastCraftSoundAt < CRAFT_SOUND_COOLDOWN_MS * 0.6) {
            return false;
        }
        const pitch = 0.94 + Math.max(0, Math.min(1, Number(random()) || 0.5)) * 0.12;
        try {
            const ok = audio.play(recipe, { rate: pitch });
            if (ok !== false && Number.isFinite(ts)) {
                lastCraftSoundAt = ts;
                lastCraftSoundKind = kind;
            }
            return ok !== false;
        } catch {
            return false;
        }
    }

    // Níveis de ambiente aplicados (o vento visível do capim lê isto para
    // bailar com o mesmo vento que se ouve).
    function getAmbientLevels() {
        return ambientApplied;
    }

    return { applyAmbientLevels, updateAmbient, playMiningHits, playFootsteps, playCraftingTableSound, getAmbientLevels };
}
