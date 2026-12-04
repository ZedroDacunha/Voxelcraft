// Chuva local. O terreno só é consultado na primeira leitura de cada coluna válida.
import * as THREE from '../../vendor/three/three.module.js';
import { mulberry32 } from '../../world-math.js';
import { CHUNK_SIZE } from '../../world-save-settings.js';
import { idx } from '../../world-grid.js';
import { BLOCKS } from './world-catalog.js';
import { getRainDropTexture, getRainDropVariantUV, RAIN_MATERIAL_PRESET } from '../textures/rain-textures.js';

const GRID = 49, HALF = 24, RADIUS = 22, HEIGHT = 24, MAX = 2200;
const wrap = n => ((n % GRID) + GRID) % GRID;

export function readRainCeiling(world, x, z) {
    const cx = Math.floor(x / CHUNK_SIZE), cz = Math.floor(z / CHUNK_SIZE);
    const chunk = world.getChunk(cx, cz);
    if (!chunk) return Infinity;
    let i = idx(x - cx * CHUNK_SIZE, chunk.maxY, z - cz * CHUNK_SIZE);
    for (let y = chunk.maxY; y >= 0; y--, i -= CHUNK_SIZE * CHUNK_SIZE) {
        const type = chunk.data[i];
        if (!type) continue;
        const block = BLOCKS[type];
        if (block?.waterLevel) return y + block.waterLevel;
        if (block && block.solid !== false) return y + 1;
    }
    return -Infinity;
}

export function createCeilingMap(read) {
    const heights = new Float64Array(GRID * GRID).fill(NaN);
    let cx = Infinity, cz = Infinity;
    function invalidateRect(x, z, width) {
        const endX = Math.min(cx + HALF + 1, x + width);
        const endZ = Math.min(cz + HALF + 1, z + width);
        for (let j = Math.max(cz - HALF, z); j < endZ; j++) {
            const row = wrap(j) * GRID;
            for (let i = Math.max(cx - HALF, x); i < endX; i++) heights[row + wrap(i)] = NaN;
        }
    }
    return {
        center(x, z) {
            x = Math.floor(x); z = Math.floor(z);
            if (cx === x && cz === z) return;
            // Um slot do anel representa a coluna a 49 blocos de distância da
            // anterior. Releia somente as faixas que passaram a estar na janela.
            const left = x - HALF, right = x + HALF, back = z - HALF, front = z + HALF;
            const overlapL = Math.max(left, cx - HALF), overlapR = Math.min(right, cx + HALF);
            for (let j = back; j <= front; j++) {
                const row = wrap(j) * GRID;
                if (j < cz - HALF || j > cz + HALF || overlapR < overlapL) {
                    for (let i = left; i <= right; i++) heights[row + wrap(i)] = read(i, j);
                } else {
                    for (let i = left; i < overlapL; i++) heights[row + wrap(i)] = read(i, j);
                    for (let i = overlapR + 1; i <= right; i++) heights[row + wrap(i)] = read(i, j);
                }
            }
            cx = x; cz = z;
        },
        get(x, z) {
            if (Math.abs(x - cx) > HALF || Math.abs(z - cz) > HALF) return Infinity;
            const i = wrap(z) * GRID + wrap(x);
            if (Number.isNaN(heights[i])) heights[i] = read(x, z);
            return heights[i];
        },
        invalidate(x, z) { invalidateRect(x, z, 1); },
        invalidateChunk(cx, cz) { invalidateRect(cx * CHUNK_SIZE, cz * CHUNK_SIZE, CHUNK_SIZE); },
    };
}

export function createRainWeather(seed) {
    const random = mulberry32(seed ^ 0xa17e);
    let automatic = true, target = 0, intensity = 0;
    const duration = () => target ? 40 + random() * 80 : 150 + random() * 210;
    let remaining = duration();
    return {
        get intensity() { return intensity; },
        set(mode) {
            automatic = mode === 'auto';
            if (!automatic) target = mode === 'rain' ? 1 : 0;
            remaining = duration();
        },
        follow(value) {
            automatic = false;
            target = value;
        },
        step(dt) {
            if (automatic && (remaining -= dt) <= 0) {
                target = 1 - target;
                remaining = duration();
            }
            const delta = dt / 5;
            intensity += Math.max(-delta, Math.min(delta, target - intensity));
        },
    };
}

export function rainDropLimit(quality) {
    if (quality <= 0.5) return 0;
    if (quality <= 0.75) return 450;
    return quality <= 1 ? 1200 : MAX;
}

export function createWorldRain({ scene, seed, readCeiling, texture = getRainDropTexture() }) {
    const ceilings = createCeilingMap(readCeiling);
    const weather = createRainWeather(seed);
    const random = mulberry32(seed ^ 0xbaca);
    const positions = new Float32Array(MAX * 4); // xyz e visibilidade no volume
    const styles = new Float32Array(MAX * 4); // janela UV, comprimento e resposta ao vento
    const speeds = new Float32Array(MAX);
    for (let i = 0; i < MAX; i++) {
        const uv = getRainDropVariantUV(i % 4);
        const k = i * 4;
        speeds[i] = 11 + random() * 7;
        styles[k] = uv.offsetU; styles[k + 1] = uv.scaleU;
        styles[k + 2] = 0.55 + random() * 0.55;
        styles[k + 3] = 0.8 + random() * 0.4;
    }

    const geometry = new THREE.InstancedBufferGeometry();
    geometry.copy(new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0));
    const drops = new THREE.InstancedBufferAttribute(positions, 4).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('rainDrop', drops);
    geometry.setAttribute('rainStyle', new THREE.InstancedBufferAttribute(styles, 4));
    geometry.instanceCount = 0;
    const wind = new THREE.Vector2();
    const material = new THREE.MeshBasicMaterial({ ...RAIN_MATERIAL_PRESET, map: texture, side: THREE.DoubleSide });
    material.forceSinglePass = true;
    material.onBeforeCompile = shader => {
        shader.uniforms.rainWind = { value: wind };
        shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
            attribute vec4 rainDrop, rainStyle;
            uniform vec2 rainWind;`)
            .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv.x = rainStyle.x + uv.x * rainStyle.y;')
            .replace('#include <begin_vertex>', `
                vec2 delta = cameraPosition.xz - rainDrop.xz;
                vec2 front = delta / max(length(delta), 0.001);
                vec2 right = vec2(front.y, -front.x);
                float height = position.y * rainStyle.z * rainDrop.w;
                vec3 transformed = rainDrop.xyz;
                transformed.y += height;
                transformed.xz += right * position.x * 0.17 * rainDrop.w - rainWind * rainStyle.w * height;
            `);
    };
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'Chuva';
    mesh.renderOrder = 3;
    mesh.frustumCulled = false;
    mesh.visible = false;
    scene.add(mesh);
    let lastX = Infinity, lastY = Infinity, lastZ = Infinity, previousCount = 0;

    function update(dt, eye, quality, intensity, day, windX, windZ) {
        const count = Math.round(rainDropLimit(quality) * intensity);
        geometry.instanceCount = count;
        mesh.visible = false;
        if (!count) { previousCount = 0; return; }
        ceilings.center(eye.x, eye.z);
        const reset = Math.hypot(eye.x - lastX, eye.z - lastZ) >= RADIUS || Math.abs(eye.y - lastY) >= HEIGHT;
        const top = eye.y + 16, bottom = top - HEIGHT;
        wind.set(windX, windZ);
        material.color.setRGB(0.23 + 0.55 * day, 0.32 + 0.52 * day, 0.48 + 0.44 * day);
        material.opacity = (0.42 + 0.4 * day) * Math.min(1, intensity * 4);
        for (let i = 0; i < count; i++) {
            const k = i * 4;
            let x, y, z;
            const spawn = reset || i >= previousCount;
            if (spawn) {
                const angle = random() * Math.PI * 2, radius = RADIUS * Math.sqrt(random());
                x = eye.x + Math.cos(angle) * radius; z = eye.z + Math.sin(angle) * radius;
                y = top;
            } else {
                const fall = speeds[i] * dt, drift = fall * styles[k + 3];
                x = positions[k] + windX * drift; z = positions[k + 2] + windZ * drift;
                y = positions[k + 1] - fall;
                const dx = x - eye.x, dz = z - eye.z, r2 = dx * dx + dz * dz;
                if (r2 > RADIUS * RADIUS) {
                    const shift = 2 * RADIUS / Math.sqrt(r2);
                    x -= dx * shift; z -= dz * shift;
                }
            }
            const roof = ceilings.get(Math.floor(x), Math.floor(z));
            const floor = Math.max(bottom, roof);
            if (spawn && floor < top) y = top - random() * (top - floor);
            else if (y <= floor || y > top) y = top;
            const visible = y > roof;
            positions[k] = x; positions[k + 1] = y; positions[k + 2] = z;
            positions[k + 3] = visible ? 1 : 0;
            if (visible) mesh.visible = true;
        }
        previousCount = count;
        lastX = eye.x; lastY = eye.y; lastZ = eye.z;
        drops.needsUpdate = true;
    }
    return { mesh, ceilings, weather, update };
}
