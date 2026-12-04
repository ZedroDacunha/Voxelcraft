import * as THREE from '../vendor/three/three.module.js';
import { createWorldRain } from '../src/world/world-rain.js';

// Mesmos shader, atlas e lote usados no jogo. Só a chuva entra no contador.
export function testRainRender() {
    const renderer = new THREE.WebGLRenderer();
    const target = new THREE.WebGLRenderTarget(128, 128);
    const pixels = new Uint8Array(128 * 128 * 4);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 60);
    let roof = 0;
    const rain = createWorldRain({ scene, seed: 27, readCeiling: () => roof });
    renderer.setRenderTarget(target);
    function frame(quality) {
        rain.update(1 / 60, camera.position, quality, 1, 1, 0.1, 0);
        renderer.render(scene, camera);
        renderer.readRenderTargetPixels(target, 0, 0, 128, 128, pixels);
        const lit = pixels.filter((v, i) => i % 4 === 0 && v > 0).length;
        return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, lit };
    }
    try {
        camera.position.y = 20;
        const open = frame(2);
        const low = frame(0.75);
        const minimum = frame(0.5);
        roof = 80;
        camera.position.x = 100; // entra numa área nova, totalmente coberta
        return { open, low, minimum, cave: frame(2) };
    } finally {
        rain.splashes.dispose();
        rain.mesh.geometry.dispose();
        rain.mesh.material.dispose();
        target.dispose();
        renderer.dispose();
    }
}
