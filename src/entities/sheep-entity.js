// Sistema de ovelhas — integração com o jogo.
//
// A **lógica da ovelha** (modelo 3D, nascimento no pasto, passeio, pastagem,
// rebanho, tosquia de lã, física) vive em `world-sheep.js`
// (`createSheepSystemClass`); este módulo concentra a **ligação com o jogo**:
// os callbacks que o mundo da ovelha não conhece — o balido (com o volume
// caindo pela distância) e a morte (que solta a lã e a carne no chão).
//
// O estado mutável do jogo (áudio, catálogo, spân de item) entra por parâmetro
// ou getter, então não há dependência circular com `game.js`.

import { SHEEP_BLEAT_RANGE, SHEEP_WOOL_ITEMS, createSheepSystemClass, lambPitchScale } from '../../world-sheep.js';
import { clamp01 } from '../../world-math.js';
import { dustScaleFor } from '../../world-creature-dust.js';

/**
 * Cria a classe do sistema de ovelhas.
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
 * @returns {Function} classe `SheepSystem` (instanciada com o mundo depois)
 */
export function createSheepSystem({
    THREE, ID, BLOCKS, CHUNK_SIZE, floorDiv, hash2,
    audio, spawnItemEntity, getParticlesSetting = () => 'on', getGfxMode = () => 1, getCreatureDust = () => null,
}) {
    return createSheepSystemClass({
        THREE, ID, BLOCKS, CHUNK_SIZE, floorDiv, hash2,
        dustQuality: () => getParticlesSetting()==='off'?0:dustScaleFor(getGfxMode()),
        onFootstep: (x,y,z,count,kind) => getCreatureDust()?.emitGround(x,y,z,count,kind),
        // Balido: o chamado de passeio sai discreto; o "cheguei perto" sai mais
        // agudo e mais alto. Nos dois casos o volume cai com a distância, e longe
        // demais o som some — três ovelhas balindo juntas já é o bastante.
        onBleat: ({ reason, distance, entity }) => {
            const falloff = clamp01(1 - distance / SHEEP_BLEAT_RANGE);
            if (falloff < 0.08) return;
            const alert = reason === 'alert';
            const near = reason === 'near' || alert;
            audio.play(near ? 'sheep-bleat-near' : 'sheep-bleat', {
                gainScale: falloff * (near ? 0.9 : 0.6),
                rate: alert ? 1.4 : near ? 1.12 : 1,
                pitchScale:lambPitchScale(entity),
            });
        },
        // Morreu: solta a lã (se ainda tinha velo) e a carne — sempre. O balido sai
        // grave e comprido, como quem não gostou nada do último golpe.
        onDeath: ({ entity, drops }) => {
            const onde = new THREE.Vector3(entity.x, entity.visualY + 0.4, entity.z);
            const impulso = new THREE.Vector3(0, 0.45, 0);
            if (drops?.wool > 0) {
                spawnItemEntity(ID[SHEEP_WOOL_ITEMS[drops.coat]], drops.wool, onde, impulso, 0.3);
            }
            if (drops?.mutton > 0) {
                spawnItemEntity(ID.MUTTON, drops.mutton, onde, impulso, 0.3, 0, { noMerge: true });
            }
            audio.play('sheep-bleat-near', { gainScale: 0.8, rate: 0.82, pitchScale:lambPitchScale(entity) });
        },
    });
}
