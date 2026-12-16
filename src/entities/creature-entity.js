// Sistema de criaturas terrestres (o Mofim) — integração com o jogo.
//
// A **lógica do bicho** (modelo, movimento, visão, rastro, combate) vive em
// `world-creature.js` (`createCreatureSystemClass`); este módulo concentra a
// **ligação com o jogo**: os callbacks que o mundo da criatura não conhece —
// toque do chilreio, qualidade do pó do rastro, o vento que sopra esse pó e a
// queda do corpo (que deixa pó luminoso no lugar).
//
// O estado mutável do jogo (áudio, catálogo, qualidade de gráficos, direção do
// vento) entra por getters, então não há dependência circular com `game.js`.

import { createCreatureSystemClass } from '../../world-creature.js';
import { dustScaleFor } from '../../world-creature-dust.js';
import { clamp01 } from '../../world-math.js';

/**
 * Cria a classe do sistema de criaturas (Mofim).
 *
 * @param {object} deps
 * @param {object} deps.THREE
 * @param {object} deps.ID         catálogo de ids
 * @param {object} deps.BLOCKS     catálogo de blocos
 * @param {number} deps.CHUNK_SIZE
 * @param {Function} deps.floorDiv
 * @param {Function} deps.hash2
 * @param {object} deps.audio      sistema de áudio compartilhado
 * @param {Function} deps.spawnItemEntity
 * @param {() => string} deps.getParticlesSetting   opção "Partículas"
 * @param {() => string} deps.getGfxMode            qualidade de gráficos
 * @param {() => {x: number, z: number, level: number, time: number}} deps.getWind
 * @returns {Function} classe `CreatureSystem` (instanciada com o mundo depois)
 */
export function createCreatureSystem({
    THREE, ID, BLOCKS, CHUNK_SIZE, floorDiv, hash2,
    audio, spawnItemEntity, getParticlesSetting, getGfxMode, getWind,
}) {
    return createCreatureSystemClass({
        THREE, ID, BLOCKS, CHUNK_SIZE, floorDiv, hash2,
        // O chilreio chega mais fraco com a distância; `startle` (levou golpe ou viu
        // o jogador de perto) sai mais alto e mais agudo que o chamado de passeio.
        onChirp: ({ reason, distance }) => {
            const falloff = clamp01(1 - distance / 16);
            if (falloff < 0.12) return;
            audio.play('mofim-chirp', {
                gainScale: falloff * (reason === 'idle' ? 0.55 : 0.95),
                rate: reason === 'startle' ? 1.22 : (reason === 'panic' ? 1.1 : 1),
            });
        },
        // Pó do rastro: sai de graça na qualidade alta, pela metade em 0,75 e não
        // sai em Baixa (escala 0,5) — partícula é a primeira coisa que se corta.
        // Escala 0 dá passo vazio — com Partículas desligadas nenhum pó nasce.
        dustQuality: () => (getParticlesSetting() === 'off' ? 0 : dustScaleFor(getGfxMode())),
        // O pó é soprado pelo mesmo vento que verga o capim: mesma direção (uma por
        // mundo) e mesma intensidade (a fase do ambiente, com rampa).
        wind: getWind,
        // Mofim derrubado: o corpo some e deixa pó luminoso no lugar. Um punhado
        // (ou dois, conforme o bicho) — três pós + uma tábua viram uma lanterna.
        onDeath: entity => {
            const count = 1 + (entity.id % 2);
            spawnItemEntity(ID.MOFIM_DUST, count,
                new THREE.Vector3(entity.x, entity.y + 0.35, entity.z),
                new THREE.Vector3(0, 0.45, 0), 0.3);
        },
    });
}
