import { ID } from './world-catalog.js';
import {
    SMOKE_ACTIVE_FRAME_COUNT,
    createSmokeFrameTextures,
} from './world-smoke-textures.js';

/**
 * Converte o progresso da partícula (`0..1`) no índice do quadro ativo (`0..14`).
 * O quadro 15 é vazio e fica reservado para a folha 4×4 completa; a partícula
 * é removida imediatamente ao fim da vida útil.
 */
export function computeSmokeFrameIndex(progress) {
    const clamped = Math.max(0, Math.min(0.9999, progress));
    return Math.min(SMOKE_ACTIVE_FRAME_COUNT - 1, Math.floor(clamped * SMOKE_ACTIVE_FRAME_COUNT));
}

export class FurnaceSmokeSystem {
    constructor(THREE, scene) {
        this.THREE = THREE;
        this.scene = scene;
        this.textures = createSmokeFrameTextures(THREE);
        this.particles = [];
        this.emitTimers = new Map();
        this.maxParticles = 40;
    }

    spawn(x, y, z) {
        if (this.particles.length >= this.maxParticles) return;
        const { THREE, scene } = this;
        const material = new THREE.SpriteMaterial({
            map: this.textures[0],
            color: 0xffffff,
            transparent: true,
            opacity: 0.94,
            depthWrite: false,
            fog: true,
        });
        const sprite = new THREE.Sprite(material);
        // O puff nasce encostado na borda inferior do quadro 32×32; ancorar perto
        // da base faz a fumaça brotar direto do topo do forno e subir ao crescer.
        sprite.center.set(0.5, 0.08);
        sprite.position.set(
            x + 0.5 + (Math.random() - 0.5) * 0.14,
            y + 1.02,
            z + 0.5 + (Math.random() - 0.5) * 0.14,
        );
        const baseScale = 0.68 + Math.random() * 0.14;
        sprite.scale.set(baseScale * 0.9, baseScale * 0.9, 1);
        scene.add(sprite);
        const life = 1.45 + Math.random() * 0.4;
        this.particles.push({
            mesh: sprite,
            material,
            life,
            maxLife: life,
            baseScale,
            frameIndex: 0,
            driftX: (Math.random() - 0.5) * 0.14,
            driftZ: (Math.random() - 0.5) * 0.14,
            rise: 0.38 + Math.random() * 0.18,
        });
    }

    update(dt, furnaces, world, playerPosition) {
        const nearRadiusSq = 32 * 32;
        for (const [key, furnace] of furnaces) {
            if (furnace.burn <= 0) { this.emitTimers.delete(key); continue; }
            const [x, y, z] = key.split(',').map(Number);
            // Distância antes de consultar o mundo: forno longe não gera fumaça
            // nem custa leitura de bloco.
            const dx = playerPosition.x - (x + 0.5), dz = playerPosition.z - (z + 0.5);
            if (dx * dx + dz * dz > nearRadiusSq) { this.emitTimers.delete(key); continue; }
            if (world.getBlock(x, y, z) !== ID.FURNACE || world.getBlock(x, y + 1, z) !== 0) {
                this.emitTimers.delete(key);
                continue;
            }
            let timer = (this.emitTimers.get(key) ?? 0) - dt;
            if (timer <= 0) {
                this.spawn(x, y, z);
                timer = 0.34 + Math.random() * 0.18;
            }
            this.emitTimers.set(key, timer);
        }

        for (let i = this.particles.length - 1; i >= 0; i--) {
            const particle = this.particles[i];
            particle.life -= dt;
            if (particle.life <= 0) {
                this.scene.remove(particle.mesh);
                particle.material.dispose();
                this.particles.splice(i, 1);
                continue;
            }
            const progress = 1 - particle.life / particle.maxLife;
            const frameIndex = computeSmokeFrameIndex(progress);
            if (frameIndex !== particle.frameIndex) {
                particle.frameIndex = frameIndex;
                particle.material.map = this.textures[frameIndex];
            }
            particle.mesh.position.x += particle.driftX * dt;
            particle.mesh.position.y += particle.rise * dt;
            particle.mesh.position.z += particle.driftZ * dt;
            const scale = particle.baseScale * (0.9 + progress * 0.38);
            particle.mesh.scale.set(scale, scale, 1);
            particle.material.opacity = progress < 0.72
                ? 0.94
                : Math.max(0, 0.94 * (1 - ((progress - 0.72) / 0.28) * 0.35));
        }
    }

    dispose() {
        for (const particle of this.particles) {
            this.scene.remove(particle.mesh);
            particle.material.dispose();
        }
        this.particles.length = 0;
        this.emitTimers.clear();
        for (const tex of this.textures) tex.dispose();
    }
}
