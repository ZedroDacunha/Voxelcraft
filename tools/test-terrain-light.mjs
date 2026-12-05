// Compara os pixels e as chamadas de desenho do mesmo bloco com os dois programas.
import * as THREE from '../vendor/three/three.module.js';
import { configureBlockSelection, updateBlockSelection } from '../world-block-selection.js';
import { configureTorchFlicker } from '../world-lighting-effects.js';

export function testTerrainLight() {
    const renderer = new THREE.WebGLRenderer();
    const target = new THREE.WebGLRenderTarget(32, 32);
    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 4);
    camera.position.z = 2;
    const geometry = new THREE.PlaneGeometry(2, 2);
    const count = geometry.attributes.position.count;
    for (const name of ['torchInfluence', 'furnaceFlame', 'color']) {
        const size = name === 'color' ? 3 : 1;
        geometry.setAttribute(name, new THREE.Float32BufferAttribute(new Float32Array(count * size).fill(size === 3 ? 1 : 0), size));
    }
    const atlas = new THREE.DataTexture(new Uint8Array([180, 180, 180, 255]), 1, 1);
    atlas.needsUpdate = true;
    const old = new THREE.MeshLambertMaterial({ map: atlas, vertexColors: true });
    const lit = old.clone();
    const sky = { daylight: { value: 0 }, lightDirection: { value: new THREE.Vector3(0, 0, 1) } };
    configureTorchFlicker(old);
    configureTorchFlicker(lit, sky);
    const center = new THREE.Vector3();
    updateBlockSelection(center, null);
    configureBlockSelection(lit, center);
    const face = new THREE.Mesh(geometry, old);
    const ambient = new THREE.AmbientLight(0xffffff, 1);
    scene.add(face, ambient);
    renderer.setRenderTarget(target);
    function sample(x = 16) {
        renderer.render(scene, camera);
        const pixel = new Uint8Array(4);
        renderer.readRenderTargetPixels(target, x, 16, 1, 1, pixel);
        return [...pixel];
    }
    try {
        const baseline = sample();
        const before = renderer.info.render.calls;
        face.material = lit;
        const night = sample();
        sky.daylight.value = 1;
        const sun = sample();
        sky.lightDirection.value.z = -1;
        const shade = sample();
        const after = renderer.info.render.calls;
        geometry.attributes.torchInfluence.array.fill(1);
        geometry.attributes.torchInfluence.needsUpdate = true;
        const torch = sample();
        sky.daylight.value = 0;
        const torchNight = sample();
        ambient.intensity = 0;
        const torchNoSceneLight = sample();
        ambient.intensity = 1;
        face.material = old;
        const oldTorch = sample();
        face.material = lit;
        sky.daylight.value = 0;
        geometry.attributes.torchInfluence.array.fill(0);
        geometry.attributes.torchInfluence.needsUpdate = true;
        // A placa ocupa quatro células. A normal +Z identifica o voxel logo atrás.
        updateBlockSelection(center, { x: 0, y: 0, z: -1 });
        const selected = sample(24);
        const neighbor = sample(8);
        updateBlockSelection(center, null);
        const cleared = sample(24);
        return { selected, neighbor, cleared, baseline, night, sun, shade, torch, oldTorch, torchNight, torchNoSceneLight, before, after };
    } finally {
        old.dispose();
        lit.dispose();
        geometry.dispose();
        atlas.dispose();
        target.dispose();
        renderer.dispose();
        renderer.forceContextLoss();
    }
}
