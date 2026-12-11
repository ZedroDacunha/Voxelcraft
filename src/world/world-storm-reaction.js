// Reação dos mobs ao trovão.
//
// Módulo **puro**: decide **quem** reage a um trovão e **para onde** — sem DOM,
// sem Three.js, sem alocação. Cada criatura aplica a decisão do seu jeito
// (a ovelha corre, o Mofim dá uma esquiva no ar, o zumbi investiga), mas a
// regra de alcance fica aqui, num lugar só.
//
// ## Por que a reação não é "todo mundo no mundo"
//
// Um trovão no horizonte é um som; um trovão a 20 blocos é um evento. Se o
// trovão distante assustasse o rebanho inteiro, o mundo viraria um metrônomo
// de ovelhas correndo a cada 10 s de tempestade. Cada criatura tem o seu raio
// sensorial, e ele é **menor** que o alcance auditível do trovão (300 blocos):
// o jogador ouve longe, mas a fauna só se incomoda perto.
//
// ## Contágio
//
// A ovelha já tem a regra de não gerar cadeia infinita em
// [[sheep-ai.js]] › `predatorAlert`: o susto se espalha **uma vez** por rebanho
// e dentro de um raio curto, com atraso. Esta reação reaproveita exatamente
// essa função em vez de inventar um segundo contágio — assim um relâmpago não
// cria um efeito dominó que a perseguição de zumbi já não teria.

/** Raio em que a ovelha interrompe a pastagem e corre (blocos). */
export const SHEEP_STORM_RADIUS = 28;
/** Raio do susto do Mofim (blocos). */
export const MOFIM_STORM_RADIUS = 26;
/** Raio em que o zumbi investiga o estrondo (blocos). */
export const ZOMBIE_STORM_RADIUS = 24;

/** Duração do susto da ovelha por trovão (segundos). */
export const SHEEP_STORM_FLEE_TIME = 3.5;
/** Duração do susto do Mofim por trovão (segundos). */
export const MOFIM_STORM_SCARE_TIME = 2.4;

/**
 * A criatura está dentro do raio sensorial do trovão?
 *
 * Comparação em distância ao quadrado — a conta que o laço faz a cada criatura
 * e que não pode pagar uma raiz. Aceita coordenadas soltas para não exigir um
 * `Vector3` (que alocaria).
 */
export function withinStormRange(x, z, boltX, boltZ, radius) {
    if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(boltX) || !Number.isFinite(boltZ)) return false;
    const dx = x - boltX, dz = z - boltZ;
    return dx * dx + dz * dz <= radius * radius;
}

/**
 * O ponto de onde a criatura foge.
 *
 * É o **impacto**, não o trovão: a criatura não sabe de onde veio o som, sabe
 * onde caiu o raio. `out` entra por parâmetro para o laço não alocar.
 */
export function stormThreatFor(out, boltX, boltZ) {
    out.x = boltX;
    out.z = boltZ;
    return out;
}

/**
 * O encontro de um trovão com o mundo: quem reagiu.
 *
 * `out` é reaproveitado pelo chamador (uma instância por quadro no `game.js`).
 * Devolve o próprio `out` para encadear.
 */
export function createStormReaction() {
    return { boltX: 0, boltZ: 0, at: 0, active: false, sheep: 0, mofim: 0, zombie: 0 };
}

/**
 * Marca o relâmpago que acabou de cair e que a fauna deve reagir.
 *
 * Só um por vez: um segundo relâmpago antes de a fauna digerir o primeiro
 * substitui o alvo. Guardar uma fila de trovões para os mobs não mudaria o
 * comportamento (eles já estariam assustados) e criaria estado que ninguém
 * limpa.
 */
export function armStormReaction(reaction, { boltX, boltZ, at }) {
    reaction.boltX = boltX;
    reaction.boltZ = boltZ;
    reaction.at = at;
    reaction.active = Number.isFinite(boltX) && Number.isFinite(boltZ);
    reaction.sheep = 0;
    reaction.mofim = 0;
    reaction.zombie = 0;
    return reaction;
}

/** Consome a reação pendente (o `game.js` chama depois de passá-la aos mobs). */
export function consumeStormReaction(reaction) {
    if (!reaction.active) return null;
    reaction.active = false;
    return reaction;
}
