// A única PointLight do mundo pertence ao item segurado.
import { ID } from './world-catalog.js';

// Luz do item na mão. A tocha tremula (fogo), a lanterna é firme e alcança mais;
// `offset` é onde a luz fica no espaço da câmera (na ponta do que se segura).
export const HELD_LIGHTS = new Map([
    [ID.TORCH, { color: 0xffb45b, base: 1.05, flicker: 0.12, distance: 7, offset: { x: 0.40, y: -0.32, z: -0.85 } }],
    [ID.MOFIM_LANTERN, { color: 0xffdc9a, base: 1.2, flicker: 0.03, distance: 9, offset: { x: 0.36, y: -0.35, z: -0.75 } }],
]);

/** Especificação da luz do item segurado, ou `null` se ele não ilumina. */
export function heldLightFor(blockType) {
    return HELD_LIGHTS.get(blockType) ?? null;
}

// Duas senoides de períodos diferentes: o fogo respira sem parecer um pisca.
export function heldLightIntensity(spec, time) {
    if (!spec) return 0;
    const t = Number.isFinite(time) ? time : 0;
    return spec.base + spec.flicker * Math.sin(t * 8.7) + spec.flicker * 0.42 * Math.sin(t * 13.1 + 1.2);
}


/** Adiciona uma única luz antes da primeira renderização. */
export function createHeldPointLight(THREE, scene) {
    const light = new THREE.PointLight(0xffb85c, 0, 7, 2);
    light.castShadow = false;
    scene.add(light);
    return light;
}

/** Nunca troca a quantidade de luzes, mesmo quando guardada ou submersa. */
export function updateHeldPointLight(light, camera, itemId, underwater, time) {
    const spec = heldLightFor(itemId);
    if (!spec || underwater) {
        light.intensity = 0;
        return;
    }
    light.color.setHex(spec.color);
    light.distance = spec.distance;
    light.intensity = heldLightIntensity(spec, time);
    light.position.set(spec.offset.x, spec.offset.y, spec.offset.z);
    camera.localToWorld(light.position);
}
