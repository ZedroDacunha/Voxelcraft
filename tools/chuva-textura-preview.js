import * as THREE from '../vendor/three/three.module.js';
import { getRainDropTexture, getRainDropVariantUV, getRainSplashTexture, RAIN_MATERIAL_PRESET } from '../src/textures/rain-textures.js';
import { mulberry32 } from '../world-math.js';

const texture = getRainDropTexture();
const sampleNames = ['Próxima', 'Intermediária I', 'Intermediária II', 'Distante'];
for (const [i, name] of sampleNames.entries()) {
    const figure = document.createElement('figure');
    const pair = document.createElement('div');
    pair.className = 'sample';
    for (let background = 0; background < 2; background++) {
        const canvas = document.createElement('canvas');
        canvas.width = 32;
        canvas.height = 128;
        canvas.getContext('2d').drawImage(texture.image, i * 32, 0, 32, 128, 0, 0, 32, 128);
        pair.append(canvas);
    }
    const caption = document.createElement('figcaption');
    caption.textContent = name;
    figure.append(pair, caption);
    document.querySelector('#samples').append(figure);
}

const sky = document.querySelector('#sky');
const stats = document.querySelector('#stats');
const density = document.querySelector('#density');
const climate = document.querySelector('#climate');
const pause = document.querySelector('#pause');
const renderer = new THREE.WebGLRenderer({ canvas: document.querySelector('#rain'), alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
const scene = new THREE.Scene();
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
camera.position.z = 2;
const max = 2048;
const quad = new THREE.PlaneGeometry(1, 1);
const geometry = new THREE.InstancedBufferGeometry();
geometry.setIndex(quad.index);
geometry.setAttribute('position', quad.attributes.position);
geometry.setAttribute('uv', quad.attributes.uv);
const seeds = new Float32Array(max * 4);
const atlas = new Float32Array(max * 2);
const random = mulberry32(103);
for (let i = 0; i < max; i++) {
    const variant = i % 4;
    seeds.set([random(), random(), 0.38 + random() * 0.45 - variant * 0.06, 0.27 - variant * 0.045], i * 4);
    const uv = getRainDropVariantUV(variant);
    atlas.set([uv.offsetU, uv.scaleU], i * 2);
}
geometry.setAttribute('rainSeed', new THREE.InstancedBufferAttribute(seeds, 4));
geometry.setAttribute('rainUV', new THREE.InstancedBufferAttribute(atlas, 2));
const time = { value: 0 };
const aspect = { value: 1 };
const material = new THREE.MeshBasicMaterial({ ...RAIN_MATERIAL_PRESET, map: texture });
material.onBeforeCompile = shader => {
    shader.uniforms.rainTime = time;
    shader.uniforms.rainAspect = aspect;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
        attribute vec4 rainSeed;
        attribute vec2 rainUV;
        uniform float rainTime, rainAspect;`)
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv.x = rainUV.x + uv.x * rainUV.y;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
            float fall = fract(rainSeed.y + rainTime * rainSeed.z);
            transformed.y = (0.5 - fall) * 2.4 + position.y * rainSeed.w;
            transformed.x = (rainSeed.x - 0.5) * 2.2
                + (fall * 0.12 + (position.x * 0.25 - position.y * 0.05) * rainSeed.w) / rainAspect;`);
};
const mesh = new THREE.Mesh(geometry, material);
mesh.frustumCulled = false;
scene.add(mesh);
let previous, elapsed = 0, frames = 0;
function updateDensity() {
    stats.textContent = 'Medindo quadros…';
    frames = elapsed = 0;
    geometry.instanceCount = Number(density.value);
    mesh.visible = geometry.instanceCount > 0;
}
density.onchange = updateDensity;
updateDensity();
const climates = { day: [0xffffff, 0.90], cloud: [0xc3d1dc, 0.83], night: [0x839aba, 0.65] };
function updateClimate() {
    sky.dataset.sky = climate.value;
    const [color, opacity] = climates[climate.value];
    material.color.setHex(color);
    material.opacity = opacity;
}
climate.onchange = updateClimate;
updateClimate();
new ResizeObserver(() => {
    renderer.setSize(sky.clientWidth, sky.clientHeight, false);
    aspect.value = sky.clientWidth / sky.clientHeight;
}).observe(sky);
const impactAtlas = getRainSplashTexture().image;
const groundImpact = document.querySelector('#ground-impact').getContext('2d');
const waterImpact = document.querySelector('#water-impact').getContext('2d');
function previewImpact(ctx, water, seconds) {
    ctx.clearRect(0, 0, 320, 160);
    for (let i = 0; i < 5; i++) {
        const life = water ? .32 : .18;
        const age = (seconds + i * .137) % .74;
        if (age >= life) continue;
        const p = age / life, ease = 1 - (1 - p) ** 2;
        const w = water ? 28 + ease * 88 : 36 + ease * 44;
        const h = water ? w : 35 + ease * 33;
        const x = 36 + i * 62, y = 80 + (i % 2) * 24;
        ctx.globalAlpha = Math.min(1, .45 + p * 5) * (1 - p) ** 1.6 * climates[climate.value][1];
        ctx.drawImage(impactAtlas, water ? 64 : 0, 0, 64, 64, x - w / 2, water ? y - h / 2 : y - h, w, h);
    }
    ctx.globalAlpha = 1;
}
let paused = matchMedia('(prefers-reduced-motion: reduce)').matches;
function showPause() { pause.textContent = paused ? 'Continuar' : 'Pausar'; }
pause.onclick = () => { paused = !paused; showPause(); };
showPause();
document.addEventListener('visibilitychange', () => { previous = undefined; frames = elapsed = 0; });
renderer.setAnimationLoop(now => {
    const dt = previous === undefined ? 0 : now - previous;
    previous = now;
    if (!paused) time.value += Math.min(dt, 100) / 1000;
    previewImpact(groundImpact, false, time.value);
    previewImpact(waterImpact, true, time.value);
    renderer.render(scene, camera);
    elapsed += dt;
    frames++;
    if (elapsed >= 750) {
        stats.textContent = (1000 * frames / elapsed).toFixed(1) + ' FPS · '
            + (elapsed / frames).toFixed(1) + ' ms/quadro · ' + renderer.info.render.calls + ' chamada(s) de desenho';
        frames = elapsed = 0;
    }
});
