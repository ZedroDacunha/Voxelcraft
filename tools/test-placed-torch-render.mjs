import * as THREE from '../vendor/three/three.module.js';
import { createPlacedTorches } from '../src/world/world-placed-torches.js';
import { createHeldTorch, updateHeldTorch } from '../world-held-torch.js';
import { ID } from '../world-catalog.js';
import { mulberry32 } from '../world-math.js';

// Mesma pose, semente, câmera e iluminação para isolar a aparência da peça.
export function testPlacedTorchRender() {
    const scene = new THREE.Scene(), renderer = new THREE.WebGLRenderer();
    const size = 144, target = new THREE.WebGLRenderTarget(size, size);
    const camera = new THREE.OrthographicCamera(-0.82, 0.82, 1.07, -1.07, 0.1, 12);
    camera.position.set(1.6, 1.18, 3.5);
    camera.lookAt(0.5, 0.95, 0.5);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x888888, 1.3));
    renderer.setRenderTarget(target);
    const frame = () => {
        renderer.render(scene, camera);
        const pixels = new Uint8Array(size * size * 4);
        renderer.readRenderTargetPixels(target, 0, 0, size, size, pixels);
        return pixels;
    };
    const random = Math.random;
    try {
        new THREE.Sprite();
        Math.random = mulberry32(71);
        const held = createHeldTorch(THREE);
        held.group.rotation.set(0, 0, 0);
        const scale = held.group.scale.x;
        held.group.position.set(0.5 - scale * held.coal.position.x, 0, 0.5 - scale * held.coal.position.z);
        for (const light of held.fireLightRing) light.visible = false;
        scene.add(held.group);
        updateHeldTorch(held, 900, 0);
        const reference = frame();
        scene.remove(held.group);
        const manager = createPlacedTorches(THREE, scene, new THREE.Vector3(0, -2, 0));
        const chunk = { cx: 0, cz: 0 };
        Math.random = mulberry32(71);
        manager.sync(chunk, [[0, 0, 0, ID.TORCH]]);
        manager.update(900);
        const placed = frame();
        let total = 0, difference = 0;
        for (let i = 0; i < placed.length; i++) {
            if (i % 4 === 3) continue;
            total += reference[i];
            difference += Math.abs(placed[i] - reference[i]);
        }
        manager.remove(chunk);
        return { difference: difference / total, signal: total, empty: frame().every((v, i) => i % 4 === 3 || v === 0) };
    } finally {
        Math.random = random;
        target.dispose();
        renderer.dispose();
    }
}
