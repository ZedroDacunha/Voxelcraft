// Sistema de zumbis — integração com o jogo.
//
// A **lógica do zumbi** (modelo 3D, deteção/visão, perseguição, navegação,
// combate) vive em `world-zombie-*.js` (modelo, visibilidade, spawn, test); este
// módulo concentra a **ligação com o jogo**:
//
// - `createZombieVisibilitySystem`: o `canSee` que o zumbi usa para enxergar o
//   jogador (linha de visada contra o mundo, com o revision do mundo);
// - `createZombiePopulation`: a população de zumbis, com os callbacks de
//   criação/remoção e a lógica de onde cada um pode nascer (suporte de bloco,
//   cavernas, água, distância e luz);
// - `updateZombiePopulation`: o passo de cada zumbi no laço de quadros (visão,
//   mira, atualização do estado e box de colisão com o jogador).
//
// O estado mutável do jogo (mundo, jogador, parâmetros da URL, revision) entra
// por getters/parâmetros, então não há dependência circular com `game.js`.

import { createZombieModel } from '../../world-zombie-model.js';
import { createZombieTest } from '../../world-zombie-test.js';
import { createZombiePopulation, zombieSpawnAllowed, zombieFullBlockSupport } from '../../world-zombie-spawn.js';
import { createZombieVisibility } from '../../world-zombie-visibility.js';

/**
 * Cria o sistema de visibilidade dos zumbis (o `canSee` e o vector-scratch da
 * mira dos olhos).
 *
 * @param {object} deps
 * @param {object} deps.THREE
 * @param {object} deps.world
 * @returns {{ eyeTarget: object, canSee: Function }}
 */
export function createZombieVisibilitySystem({ THREE, world }) {
    const eyeTarget = new THREE.Vector3();
    const canSee = createZombieVisibility(THREE, {
        getBlock: (x, y, z) => world.getBlock(x, y, z),
        isIgnoredBlock: (type, x, y, z) => !world.isSolidForPhysics(x, y, z, type),
    });
    return { eyeTarget, canSee };
}

/**
 * Cria a população de zumbis (com os callbacks de criação/remoção e a lógica
 * de spawn). Retorna o objeto de população, já pronto para `.update()`.
 *
 * @param {object} deps
 * @param {object} deps.THREE
 * @param {object} deps.scene
 * @param {object} deps.world
 * @param {object} deps.ID
 * @param {object} deps.BLOCKS
 * @param {number} deps.CHUNK_SIZE
 * @param {number} deps.WORLD_HEIGHT
 * @param {Function} deps.floorDiv
 * @param {Function} deps.idx
 * @param {object} deps.WaterSystem
 * @param {Function} deps.collidesInWorld
 * @param {Function} deps.takeDamage
 * @returns {object} população de zumbis
 */
export function createZombiePopulationSystem({
    THREE, scene, world, ID, BLOCKS, CHUNK_SIZE, WORLD_HEIGHT,
    floorDiv, idx, WaterSystem, collidesInWorld, takeDamage,
}) {
    const canOccupy = (x, y, z) => {
        for (const dx of [-0.3, 0.3]) for (const dz of [-0.3, 0.3]) {
            if (!world.getChunk(floorDiv(Math.floor(x + dx), CHUNK_SIZE), floorDiv(Math.floor(z + dz), CHUNK_SIZE))) return false;
        }
        return !collidesInWorld(world, x, y, z, 1.8, 0.3);
    };
    const canStand = (x, y, z) => {
        for (const dx of [-0.29, 0.29]) for (const dz of [-0.29, 0.29]) {
            const bx = Math.floor(x + dx), bz = Math.floor(z + dz), by = Math.floor(y - 0.05);
            if (!world.getChunk(floorDiv(bx, CHUNK_SIZE), floorDiv(bz, CHUNK_SIZE))) return false;
            const id = world.getBlock(bx, by, bz);
            if (!zombieFullBlockSupport(id, BLOCKS)) return false;
        }
        return canOccupy(x, y, z);
    };

    const population = createZombiePopulation({
        createZombie: position => {
            const model = createZombieModel(THREE);
            scene.add(model.root);
            let zombie;
            zombie = createZombieTest({ model, position, canStand, canOccupy,
                onHit: damage => takeDamage(damage, 'mob'),
                onDeathComplete: () => population.remove(zombie) });
            zombie.model = model;
            return zombie;
        },
        removeZombie: zombie => { scene.remove(zombie.model.root); zombie.model.dispose(); },
        spawnCandidate: ({ x, z, player: p, day, random }) => {
            const bx = Math.floor(x), bz = Math.floor(z);
            const chunk = world.getChunk(floorDiv(bx, CHUNK_SIZE), floorDiv(bz, CHUNK_SIZE));
            if (!chunk || world.lightDirty.has(chunk)) return null;
            // Amostra várias alturas perto do jogador e a superfície, permitindo cavernas.
            const heights = [world.generator.heightAt(bx, bz) + 1];
            for (let i = 0; i < 12; i++) heights.push(Math.floor(p.y) + Math.floor(random() * 33) - 16);
            for (const y of heights) {
                if (y < 1 || y + 2 >= WORLD_HEIGHT) continue;
                const block = world.getBlock(bx, y, bz), above = world.getBlock(bx, y + 1, bz);
                if (WaterSystem.isBlock(block) || WaterSystem.isBlock(above)) continue;
                const index = idx(bx - chunk.cx * CHUNK_SIZE, y, bz - chunk.cz * CHUNK_SIZE);
                const safe = canStand(x, y, z);
                if (zombieSpawnAllowed({ distance: Math.hypot(x-p.x, y-p.y, z-p.z),
                    blockLight: chunk.blockLight[index], skyLight: chunk.skyLight[index], day, safe, lightReady: true })) return { x, y, z };
            }
            return null;
        },
    });
    return population;
}

/**
 * Atualiza a população de zumbis no laço de quadros: a visão do jogador, a
 * mira e o passo de cada zumbi.
 *
 * @param {object} deps
 * @param {object} deps.zombiePopulation  população (pode ser null)
 * @param {object} deps.eyeTarget         vector-scratch da mira
 * @param {Function} deps.canSee          visibilidade dos zumbis
 * @param {object} deps.player
 * @param {number} deps.now
 * @param {number} deps.sightRevision     revision do mundo (visada)
 * @param {boolean} deps.dead
 * @param {boolean} deps.creative
 * @param {number} deps.PLAYER_RADIUS
 * @param {number} dt
 * @param {number} day                    fase do dia
 * @param {boolean} spawn                 permitir nascer
 */
export function updateZombiePopulation({
    zombiePopulation, eyeTarget, canSee, player, now, sightRevision,
    dead, creative, PLAYER_RADIUS,
}, dt, day, spawn) {
    if (!zombiePopulation) return;
    zombiePopulation.update(dt, player.pos, day, { spawn });
    // A morte concluída em update() remove o próprio zumbi da população.
    for (const zombie of [...zombiePopulation.entities]) {
        const target = eyeTarget.set(player.pos.x, player.pos.y + player.eye, player.pos.z);
        const { dying, jump, knock } = zombie.state;
        const visible = !dead && !creative && !dying && !jump && !knock &&
            canSee(zombie, target, now, sightRevision);
        zombie.update(dt, { x: target.x, y: target.y, z: target.z,
            hasLineOfSight: visible, creative, dead,
            box: { min: { x: player.pos.x - PLAYER_RADIUS, y: player.pos.y, z: player.pos.z - PLAYER_RADIUS },
                max: { x: player.pos.x + PLAYER_RADIUS, y: player.pos.y + player.height, z: player.pos.z + PLAYER_RADIUS } } });
    }
}
