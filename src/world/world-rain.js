// Chuva local. O terreno só é consultado na primeira leitura de cada coluna válida.
import * as THREE from '../../vendor/three/three.module.js';
import { mulberry32 } from '../../world-math.js';
import { CHUNK_SIZE } from '../../world-save-settings.js';
import { idx } from '../../world-grid.js';
import { BLOCKS } from './world-catalog.js';
import { getRainDropTexture, getRainDropVariantUV, getRainSplashTexture, RAIN_MATERIAL_PRESET } from '../textures/rain-textures.js';

const GRID = 49, HALF = 24, RADIUS = 22, HEIGHT = 24, MAX = 2200;
const wrap = n => ((n % GRID) + GRID) % GRID;

export const RAIN_SURFACE_NONE = 0, RAIN_SURFACE_SOLID = 1, RAIN_SURFACE_WATER = 2;
export const MAX_RAIN_SPLASHES = 420;
export const RAIN_SPLASH_RADIUS = 16;

export function readRainCeiling(world, x, z, kinds, slot) {
    if (kinds) kinds[slot] = RAIN_SURFACE_NONE;
    const cx = Math.floor(x / CHUNK_SIZE), cz = Math.floor(z / CHUNK_SIZE);
    const chunk = world.getChunk(cx, cz);
    if (!chunk) return Infinity;
    let i = idx(x - cx * CHUNK_SIZE, chunk.maxY, z - cz * CHUNK_SIZE);
    for (let y = chunk.maxY; y >= 0; y--, i -= CHUNK_SIZE * CHUNK_SIZE) {
        const type = chunk.data[i];
        if (!type) continue;
        const block = BLOCKS[type];
        if (block?.render === 'liquid') {
            if (kinds) kinds[slot] = RAIN_SURFACE_WATER;
            // Fonte livre usa a mesma altura nominal da malha de água (0,88).
            // Água corrente mantém a altura do nível; quinas interpoladas
            // pelo mesher são aproximações dentro da célula.
            const above = y < chunk.maxY ? chunk.data[i + CHUNK_SIZE * CHUNK_SIZE] : 0;
            return y + (block.waterSource && !above ? .88 : block.waterLevel);
        }
        if (block && block.solid !== false) {
            if (kinds) kinds[slot] = RAIN_SURFACE_SOLID;
            return y + 1;
        }
    }
    return -Infinity;
}

export function createCeilingMap(read) {
    const heights = new Float64Array(GRID * GRID).fill(NaN);
    const kinds = new Uint8Array(GRID * GRID);
    function refresh(x, z, slot) {
        kinds[slot] = RAIN_SURFACE_SOLID; // leitores antigos retornam apenas altura
        const height = read(x, z, kinds, slot);
        heights[slot] = height;
        if (!Number.isFinite(height)) kinds[slot] = RAIN_SURFACE_NONE;
        return height;
    }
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
                    for (let i = left; i <= right; i++) refresh(i, j, row + wrap(i));
                } else {
                    for (let i = left; i < overlapL; i++) refresh(i, j, row + wrap(i));
                    for (let i = overlapR + 1; i <= right; i++) refresh(i, j, row + wrap(i));
                }
            }
            cx = x; cz = z;
        },
        get(x, z) {
            if (Math.abs(x - cx) > HALF || Math.abs(z - cz) > HALF) return Infinity;
            const i = wrap(z) * GRID + wrap(x);
            if (Number.isNaN(heights[i])) refresh(x, z, i);
            return heights[i];
        },
        kind(x, z) {
            if (Math.abs(x - cx) > HALF || Math.abs(z - cz) > HALF) return RAIN_SURFACE_NONE;
            const i = wrap(z) * GRID + wrap(x);
            if (Number.isNaN(heights[i])) refresh(x, z, i);
            return kinds[i];
        },
        invalidate(x, z) { invalidateRect(x, z, 1); },
        invalidateChunk(cx, cz) { invalidateRect(cx * CHUNK_SIZE, cz * CHUNK_SIZE, CHUNK_SIZE); },
    };
}

// --- Tempestade --------------------------------------------------------------
//
// Três estados de clima: `clear`, `rain` e `storm`. A chuva continua sendo a
// intensidade (0..1); a tempestade é a **intensidade com outro temperamento** e
// ganha um segundo número, `stormIntensity`, que sobe devagar e é ele que
// manda no vento, nas nuvens e nos relâmpagos.
//
// Por que dois números: a chuva começa e para com transições de cinco segundos
// (o jogador vê a cortina de água abrir e fechar). A tempestade é lenta em tudo
// — crescer de nublado a tempestade leva [[STORM_RISE_SECONDS]], e o que muda
// no céu acompanha a mesma rampa, então não há um "estalo" de nuvem preta.

/** Tempo de rampa da tempestade (segundos) para subir e para dissipar. */
export const STORM_RISE_SECONDS = 12;
export const STORM_FALL_SECONDS = 20;

/** Chance de uma frente de chuva evoluir para tempestade no ciclo natural. */
const STORM_GROWTH_CHANCE = 0.08;

/** Quanto tempo uma tempestade natural dura antes de dissipar para chuva. */
const STORM_DURATION_MIN = 45;
const STORM_DURATION_MAX = 95;

/**
 * Modos aceitos pelos comandos e pela rede. `thunder` é o nome do Minecraft
 * para tempestade; a tabela de chat também aceita `storm`.
 */
export const WEATHER_MODES = Object.freeze(['rain', 'storm', 'clear', 'auto']);

/** O estado do clima para um modo — é o que o `/clima` escreve. */
export function weatherModeOf(mode) {
    return mode === 'storm' || mode === 'thunder' ? 'storm'
        : mode === 'rain' ? 'rain'
            : mode === 'clear' ? 'clear'
                : mode === 'auto' ? 'auto' : null;
}

export function createRainWeather(seed) {
    const random = mulberry32(seed ^ 0xa17e);
    let automatic = true, target = 0, intensity = 0;
    let storm = 0, stormTarget = 0, stormHold = 0;
    const duration = () => target ? 40 + random() * 80 : 150 + random() * 210;
    let remaining = duration();
    return {
        get intensity() { return intensity; },
        /** 0..1 — quanto de tempestade há por cima da chuva. */
        get stormIntensity() { return storm; },
        /** O estado que o jogador escolheu (ou o natural): `clear`/`rain`/`storm`. */
        get mode() {
            if (!automatic) return stormTarget > 0 ? 'storm' : target === 1 ? 'rain' : 'clear';
            return storm > 0.02 ? 'storm' : intensity > 0.02 ? 'rain' : 'clear';
        },
        set(mode) {
            const state = weatherModeOf(mode);
            if (!state) return false;
            automatic = state === 'auto';
            if (!automatic) {
                // `storm` implica chuva: a tempestade sem a cortina de água não
                // existe — e a rampa da intensidade já dá o tempo do trovão.
                target = state === 'clear' ? 0 : 1;
                stormTarget = state === 'storm' ? 1 : 0;
                stormHold = state === 'storm' ? STORM_DURATION_MAX : 0;
            } else {
                // Voltar ao automático não zera o que está no céu: a nuvem
                // dissipa pela rampa, como qualquer outra mudança.
                stormHold = 0;
            }
            remaining = duration();
            return true;
        },
        /**
         * Segue o anfitrião: a chuva recebida manda na intensidade e a
         * tempestade recebida (`storm`, opcional) manda no segundo número.
         * Sem `storm` no pacote — um anfitrião antigo — o convidado não inventa
         * relâmpago sozinho: a tempestade fica em zero.
         */
        follow(value, stormValue) {
            automatic = false;
            target = value;
            stormTarget = stormValue >= 0.01 ? Math.min(1, stormValue) : 0;
        },
        step(dt) {
            if (!(dt > 0)) return;
            if (automatic) {
                if (stormTarget > 0) {
                    stormHold -= dt;
                    // A tempestade natural dura um tempo e volta a ser chuva
                    // comum — ela não fica presa no máximo para sempre.
                    if (stormHold <= 0) stormTarget = 0;
                }
                if ((remaining -= dt) <= 0) {
                    target = 1 - target;
                    remaining = duration();
                    // A chuva que começa pode evoluir: é o "ocasionalmente" do
                    // ciclo natural, decidido uma vez por frente de chuva.
                    if (target === 1 && random() < STORM_GROWTH_CHANCE) {
                        stormTarget = 1;
                        stormHold = STORM_DURATION_MIN + random() * (STORM_DURATION_MAX - STORM_DURATION_MIN);
                    }
                }
            }
            const delta = dt / 5;
            intensity += Math.max(-delta, Math.min(delta, target - intensity));
            // A rampa da tempestade é assimétrica: subir é mais rápido do que
            // dissipar (o tempo fecha depressa e abre devagar).
            const rise = dt / (stormTarget > storm ? STORM_RISE_SECONDS : STORM_FALL_SECONDS);
            storm += Math.max(-rise, Math.min(rise, stormTarget - storm));
            if (storm < 1e-4) storm = 0;
            if (storm > 1 - 1e-4) storm = 1;
        },
    };
}

export function rainDropLimit(quality) {
    if (quality <= 0.5) return 0;
    if (quality <= 0.75) return 450;
    return quality <= 1 ? 1200 : MAX;
}


export function rainSplashLimit(quality) {
    if (!(quality > .5)) return 0;
    if (quality <= .75) return 90;
    return quality <= 1 ? 220 : MAX_RAIN_SPLASHES;
}

// Um InstancedMesh para os dois materiais ópticos: o shader escolhe o slot
// do atlas e a opacidade por instância. Nenhuma Matrix4/Vector3 é criada em update.
export function createRainSplashes(scene, seed, texture = getRainSplashTexture()) {
    const random = mulberry32(seed ^ 0x9c31);
    const x = new Float32Array(MAX_RAIN_SPLASHES), y = new Float32Array(MAX_RAIN_SPLASHES);
    const z = new Float32Array(MAX_RAIN_SPLASHES), age = new Float32Array(MAX_RAIN_SPLASHES);
    const duration = new Float32Array(MAX_RAIN_SPLASHES), scale = new Float32Array(MAX_RAIN_SPLASHES);
    const rotation = new Float32Array(MAX_RAIN_SPLASHES), kind = new Uint8Array(MAX_RAIN_SPLASHES);
    const styles = new Float32Array(MAX_RAIN_SPLASHES * 2);
    const geometry = new THREE.PlaneGeometry(1, 1);
    const style = new THREE.InstancedBufferAttribute(styles, 2).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('splashStyle', style);
    const material = new THREE.MeshBasicMaterial({ ...RAIN_MATERIAL_PRESET, map: texture, side: THREE.DoubleSide });
    material.forceSinglePass = true;
    material.onBeforeCompile = shader => {
        shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
            attribute vec2 splashStyle;
            varying float splashAlpha;`)
            .replace('#include <uv_vertex>', `#include <uv_vertex>
                vMapUv.x = splashStyle.x * .5 + uv.x * .5;
                splashAlpha = splashStyle.y;`);
        shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
            varying float splashAlpha;`)
            .replace('#include <map_fragment>', '#include <map_fragment>\\ndiffuseColor.a *= splashAlpha;');
    };
    const mesh = new THREE.InstancedMesh(geometry, material, MAX_RAIN_SPLASHES);
    mesh.name = 'Impactos da chuva';
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0; mesh.visible = false; mesh.frustumCulled = false; mesh.renderOrder = 4;
    scene.add(mesh);
    const matrices = mesh.instanceMatrix.array;
    let count = 0, limit = 0;
    function clear() {
        count = limit = mesh.count = 0;
        mesh.visible = false;
    }
    function remove(i) {
        const last = --count;
        if (i === last) return;
        x[i] = x[last]; y[i] = y[last]; z[i] = z[last]; age[i] = age[last];
        duration[i] = duration[last]; scale[i] = scale[last];
        rotation[i] = rotation[last]; kind[i] = kind[last];
    }
    function begin(dt, eye, quality, intensity, day, ceilings) {
        limit = rainSplashLimit(quality);
        if (!limit || !(intensity > 0)) { clear(); return; }
        count = Math.min(count, limit);
        material.color.setRGB(.31 + .55 * day, .42 + .50 * day, .58 + .39 * day);
        material.opacity = (.52 + .40 * day) * (1 - .17 * intensity);
        for (let i = 0; i < count;) {
            age[i] += dt;
            const dx = x[i] - eye.x, dz = z[i] - eye.z;
            // Edições invalidam também impactos ainda vivos: nunca fica um
            // respingo flutuando sob o novo teto de uma construção.
            const bx = Math.floor(x[i]), bz = Math.floor(z[i]);
            if (age[i] >= duration[i] || dx * dx + dz * dz > RAIN_SPLASH_RADIUS ** 2 ||
                (ceilings && (Math.abs(ceilings.get(bx, bz) + .02 - y[i]) > .001 ||
                    ceilings.kind(bx, bz) !== kind[i]))) remove(i);
            else i++;
        }
    }
    function spawn(px, ceilingY, pz, surface) {
        if (count >= limit || !Number.isFinite(ceilingY) ||
            (surface !== RAIN_SURFACE_SOLID && surface !== RAIN_SURFACE_WATER)) return false;
        const i = count++;
        x[i] = px; y[i] = ceilingY + .02; z[i] = pz; age[i] = 0; kind[i] = surface;
        duration[i] = surface === RAIN_SURFACE_WATER ? .26 + random() * .08 : .14 + random() * .06;
        scale[i] = .8 + random() * .4;
        rotation[i] = random() * Math.PI * 2;
        return true;
    }
    function flush(eye) {
        for (let i = 0; i < count; i++) {
            const p = Math.min(1, age[i] / duration[i]), ease = 1 - (1 - p) ** 2;
            const water = kind[i] === RAIN_SURFACE_WATER;
            const width = scale[i] * (water ? .10 + .40 * ease : .13 + .24 * ease);
            const height = water ? width : scale[i] * (.13 + .13 * ease);
            const yaw = water ? rotation[i] : Math.atan2(eye.x - x[i], eye.z - z[i]) + Math.sin(rotation[i]) * .13;
            const c = Math.cos(yaw), s = Math.sin(yaw), k = i * 16;
            // Colunas da matriz: eixo X, eixo Y, normal, translação.
            matrices[k] = c * width; matrices[k + 1] = 0; matrices[k + 2] = -s * width; matrices[k + 3] = 0;
            matrices[k + 4] = water ? -s * height : 0;
            matrices[k + 5] = water ? 0 : height;
            matrices[k + 6] = water ? -c * height : 0; matrices[k + 7] = 0;
            matrices[k + 8] = water ? 0 : s; matrices[k + 9] = water ? 1 : 0; matrices[k + 10] = water ? 0 : c; matrices[k + 11] = 0;
            matrices[k + 12] = x[i]; matrices[k + 13] = y[i] + (water ? 0 : height * .5);
            matrices[k + 14] = z[i]; matrices[k + 15] = 1;
            styles[i * 2] = water ? 1 : 0;
            styles[i * 2 + 1] = Math.min(1, .45 + p * 5) * (1 - p) ** 1.6;
        }
        mesh.count = count; mesh.visible = count > 0;
        if (count) { mesh.instanceMatrix.needsUpdate = true; style.needsUpdate = true; }
    }
    function dispose() { clear(); scene.remove(mesh); geometry.dispose(); material.dispose(); }
    return { mesh, begin, spawn, flush, clear, dispose, get count() { return count; } };
}

export function createWorldRain({ scene, seed, readCeiling, texture = getRainDropTexture(),
    splashTexture = typeof document === 'undefined' ? new THREE.Texture() : getRainSplashTexture() }) {
    const ceilings = createCeilingMap(readCeiling);
    const weather = createRainWeather(seed);
    const splashes = createRainSplashes(scene, seed, splashTexture);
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

    function update(dt, eye, quality, intensity, day, windX, windZ, stormIntensity = 0) {
        const count = Math.round(rainDropLimit(quality) * intensity);
        geometry.instanceCount = count;
        mesh.visible = false;
        if (!count) { previousCount = 0; splashes.clear(); return; }
        // Tempestade: a cortina inclina e acelera. O vento entra **aqui**, e não
        // em quem chama, porque é a gota que responde a ele — o mesmo vetor
        // serve para a inclinação visual e para o deslocamento real da gota.
        const gust = 1 + 1.6 * stormIntensity;
        windX *= gust; windZ *= gust;
        const fallScale = 1 + 0.35 * stormIntensity;
        ceilings.center(eye.x, eye.z);
        const reset = Math.hypot(eye.x - lastX, eye.z - lastZ) >= RADIUS || Math.abs(eye.y - lastY) >= HEIGHT;
        const top = eye.y + 16, bottom = top - HEIGHT;
        if (reset) splashes.clear();
        splashes.begin(dt, eye, quality, intensity, day, ceilings);
        wind.set(windX, windZ);
        material.color.setRGB(0.23 + 0.55 * day, 0.32 + 0.52 * day, 0.48 + 0.44 * day);
        material.opacity = (0.42 + 0.4 * day) * Math.min(1, intensity * 4);
        for (let i = 0; i < count; i++) {
            const k = i * 4;
            let x, y, z, wrapped = false;
            const spawn = reset || i >= previousCount;
            if (spawn) {
                const angle = random() * Math.PI * 2, radius = RADIUS * Math.sqrt(random());
                x = eye.x + Math.cos(angle) * radius; z = eye.z + Math.sin(angle) * radius;
                y = top;
            } else {
                const fall = speeds[i] * fallScale * dt, drift = fall * styles[k + 3];
                x = positions[k] + windX * drift; z = positions[k + 2] + windZ * drift;
                y = positions[k + 1] - fall;
                const dx = x - eye.x, dz = z - eye.z, r2 = dx * dx + dz * dz;
                if (r2 > RADIUS * RADIUS) {
                    const shift = 2 * RADIUS / Math.sqrt(r2);
                    x -= dx * shift; z -= dz * shift; wrapped = true;
                }
            }
            const bx = Math.floor(x), bz = Math.floor(z);
            const roof = ceilings.get(bx, bz);
            const dx = x - eye.x, dz = z - eye.z;
            // Só cruzamento descendente de uma gota visível, nunca spawn,
            // reciclagem lateral, limite do volume, nem coluna desconhecida.
            if (!spawn && !wrapped && positions[k + 3] && positions[k + 1] > roof && y <= roof &&
                roof >= bottom && roof < top && dx * dx + dz * dz <= RAIN_SPLASH_RADIUS ** 2) {
                splashes.spawn(x, roof, z, ceilings.kind(bx, bz));
            }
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
        splashes.flush(eye);
    }
    return { mesh, ceilings, weather, splashes, update };
}
