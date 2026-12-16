import { raycastVoxels } from './world-raycast.js';
import { ZOMBIE_NOTICE_RADIUS } from './world-zombie-awareness.js';

// O ataque consulta a visão no quadro do dano. Até movimentos dentro de um
// mesmo voxel podem expor a quina de uma parede: só reutilize o mesmo raio.
export function createZombieVisibility(THREE, access) {
    const origin = new THREE.Vector3();
    const direction = new THREE.Vector3();
    const samples = new WeakMap();
    const rayHit={};

    return function canSee(zombie, target, now, revision) {
        origin.set(zombie.state.x, zombie.state.y + 1.55, zombie.state.z);
        direction.subVectors(target, origin);
        const distance = direction.length();
        if (!(distance <= ZOMBIE_NOTICE_RADIUS)) return false;
        if (distance < 0.001) return true;

        let sample = samples.get(zombie);
        if (sample && now < sample.expires && sample.revision === revision &&
            origin.x===sample.ox&&origin.y===sample.oy&&origin.z===sample.oz&&
            target.x===sample.tx&&target.y===sample.ty&&target.z===sample.tz) return sample.visible;

        if (!sample) {
            sample = {};
            samples.set(zombie, sample);
        }
        sample.ox=origin.x;sample.oy=origin.y;sample.oz=origin.z;
        sample.tx=target.x;sample.ty=target.y;sample.tz=target.z;
        sample.expires = now + 100;
        sample.revision = revision;
        sample.visible = !raycastVoxels(origin, direction.multiplyScalar(1 / distance),
            Math.max(0, distance - 0.01), access, rayHit);
        return sample.visible;
    };
}
