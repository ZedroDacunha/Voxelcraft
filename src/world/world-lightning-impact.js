// Impacto do raio no terreno (Parte 1.3).
//
// Um raio que atinge o chão faz quatro coisas ao mesmo tempo, e cada uma tem o
// seu canal: acende (luz), cospe faísca e fumaça (partículas), queima o que é
// queimável (terreno) e estala (som). Este módulo junta as quatro num lugar só
// porque elas têm de acontecer **juntas** — um raio que só acende, ou que só
// estala, lê como bug.
//
// Tudo é determinístico: o `random` vem de fora (o `mulberry32` do mundo) e
// nenhuma decisão usa `Math.random`.
//
// ## A regra que não se negocia
//
// Nenhum bloco construído é destruído e **nenhum fogo nasce**. A tabela de
// efeitos está em [[world-lightning-bolt.js]] › `strikeEffectFor`, e este módulo
// só executa o que ela decide — não tem opinião própria sobre blocos.

import { LEAVES_REMOVED, SCORCH_NEIGHBORS, STRIKE_EFFECT, strikeEffectFor } from './world-lightning-bolt.js';
import { ID } from './world-catalog.js';

/** Duração do pulso de luz do impacto, em segundos. */
export const IMPACT_LIGHT_SECONDS = 0.22;
/**
 * Força do pulso, somada na luz difusa da cena (`hemiLight.intensity`).
 *
 * Não existe `PointLight` de impacto, e isso é decisão de arquitetura. O jogo
 * tem **uma** `PointLight` (a do item na mão), e o Three recompila todos os
 * materiais da cena quando muda a quantidade de luzes de verdade — uma segunda
 * luz permanente custaria um engasgo de shader para um efeito de 0,22 s por
 * raio. O impacto acende no canal que já existe: a luz difusa que o clarão do
 * céu já move ([[world-sky.js]] › `hemiLight`), mais o brilho de vértice dos
 * objetos (`lightWorldObject`), que é como os mobs já respondem a tocha.
 */
export const IMPACT_LIGHT_PEAK = 2.4;
/** Cor da luz: azul-branco muito quente, como a descarga elétrica. */
export const IMPACT_LIGHT_COLOR = 0xcfe0ff;

/** Quantas faíscas e quanta fumaça um impacto solta (se as partículas ligadas). */
export const IMPACT_SPARKS = 14;
export const IMPACT_SMOKE = 8;

/** Cor das faíscas (alaranjado elétrico) e da fumaça (cinza-escuro). */
export const SPARK_COLOR = 0xffb765;
export const SMOKE_COLOR = 0x2b2b2f;

/**
 * Estado do pulso de luz, pré-alocado.
 *
 * Guarda a posição e o tempo; o `game.js` lê `level` por quadro e soma na luz
 * que já existe. Nenhum objeto de cena é tocado aqui — o módulo é puro, e é por
 * isso que a curva de 0,22 s é testável sem WebGL.
 */
export function createImpactLight() {
    return { time: IMPACT_LIGHT_SECONDS, active: false, level: 0, x: 0, y: 0, z: 0 };
}

/** Liga o pulso em `(x, y, z)` por [[IMPACT_LIGHT_SECONDS]]. */
export function triggerImpactLight(state, x, y, z) {
    state.active = true;
    state.time = 0;
    state.level = IMPACT_LIGHT_PEAK;
    state.x = x;
    state.y = y;
    state.z = z;
    return state;
}

/**
 * Avança o envelope. Queda **rápida e quadrática**: um clarão de descarga some
 * antes de o olho acomodar; uma queda linear lê como lâmpada apagando.
 */
export function advanceImpactLight(state, dt) {
    if (!state.active) {
        state.level = 0;
        return state;
    }
    state.time += Math.max(0, Number(dt) || 0);
    if (state.time >= IMPACT_LIGHT_SECONDS) {
        state.active = false;
        state.level = 0;
        return state;
    }
    const t = state.time / IMPACT_LIGHT_SECONDS;
    state.level = IMPACT_LIGHT_PEAK * (1 - t) * (1 - t);
    return state;
}

/** Zera o pulso na hora (pausa, saída do mundo, raio novo). */
export function resetImpactLight(state) {
    state.active = false;
    state.time = IMPACT_LIGHT_SECONDS;
    state.level = 0;
    return state;
}

/**
 * O que o impacto faz com os blocos — **puro**: devolve o plano, não aplica.
 *
 * O chamador (o `game.js`) traduz o plano em `world.setBlock`. Separar assim é
 * o que permite testar a regra de segurança sem montar um mundo: se o plano
 * tiver um bloco protegido, o teste pega antes de qualquer voxel mudar.
 *
 * `plan` é pré-alocado: `count` diz quantas entradas valem, e cada entrada é
 * `{ x, y, z, type, kind }` — nunca um objeto novo por raio.
 */
export function createImpactPlan() {
    return {
        count: 0,
        entries: [
        { x: 0, y: 0, z: 0, type: 0, kind: STRIKE_EFFECT.NONE },
        { x: 0, y: 0, z: 0, type: 0, kind: STRIKE_EFFECT.NONE },
        { x: 0, y: 0, z: 0, type: 0, kind: STRIKE_EFFECT.NONE },
        { x: 0, y: 0, z: 0, type: 0, kind: STRIKE_EFFECT.NONE },
        { x: 0, y: 0, z: 0, type: 0, kind: STRIKE_EFFECT.NONE },
    ],
        effect: STRIKE_EFFECT.NONE,
    };
}

function pushPlan(plan, x, y, z, type, kind) {
    if (plan.count >= plan.entries.length) return plan;
    const entry = plan.entries[plan.count++];
    entry.x = x;
    entry.y = y;
    entry.z = z;
    entry.type = type;
    entry.kind = kind;
    return plan;
}

/**
 * Monta o plano de transformação do terreno para o bloco atingido.
 *
 * | Bloco | Plano |
 * | --- | --- |
 * | `GRASS` | o central vira `DIRT`, mais até [[SCORCH_NEIGHBORS]] vizinhos de grama |
 * | `LEAVES` | até [[LEAVES_REMOVED]] folhas viram ar — **nunca** o tronco |
 * | `SAND`, protegido | nada muda (`SPARK`/`STEAM`: faísca e vapor) |
 *
 * `neighbors` é uma lista de `{ x, y, z, type }` (os vizinhos já lidos pelo
 * chamador). O plano **filtra por conta própria**: um vizinho protegido nunca
 * entra, mesmo que o chamador erre a lista. A blindagem não depende de quem
 * chama.
 */
export function planImpact(plan, strikeX, strikeY, strikeZ, type, neighbors = null) {
    plan.count = 0;
    plan.effect = strikeEffectFor(type);
    if (plan.effect === STRIKE_EFFECT.SCORCH) {
        pushPlan(plan, strikeX, strikeY, strikeZ, ID.DIRT, STRIKE_EFFECT.SCORCH);
        if (neighbors) {
            for (let i = 0; i < neighbors.length && plan.count <= SCORCH_NEIGHBORS; i++) {
                const n = neighbors[i];
                // Só grama queima; e a checagem é local, não delegada.
                if (n.type !== ID.GRASS) continue;
                if (strikeEffectFor(n.type) !== STRIKE_EFFECT.SCORCH) continue;
                pushPlan(plan, n.x, n.y, n.z, ID.DIRT, STRIKE_EFFECT.SCORCH);
            }
        }
    } else if (plan.effect === STRIKE_EFFECT.LEAF) {
        pushPlan(plan, strikeX, strikeY, strikeZ, 0, STRIKE_EFFECT.LEAF);
        if (neighbors) {
            for (let i = 0; i < neighbors.length && plan.count < LEAVES_REMOVED; i++) {
                const n = neighbors[i];
                // Só folha some: o tronco é protegido e nunca entra no plano.
                if (n.type !== ID.LEAVES) continue;
                pushPlan(plan, n.x, n.y, n.z, 0, STRIKE_EFFECT.LEAF);
            }
        }
    }
    // `GLASS` não existe neste jogo (ver [[world-lightning-bolt.js]] ›
    // `HAS_GLASS_BLOCK`), e `SPARK`/`STEAM`/`NONE` não mudam bloco nenhum.
    return plan;
}

/** O plano é seguro? Devolve o primeiro bloco protegido que ele mexeria, ou `null`. */
export function planViolation(plan, isProtected) {
    for (let i = 0; i < plan.count; i++) {
        const entry = plan.entries[i];
        if (isProtected(entry)) return entry;
    }
    return null;
}
