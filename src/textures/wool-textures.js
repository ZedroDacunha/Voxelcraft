// Velo autoral: relevo de cachos, mechas sobrepostas e fibras de alta frequência.
// O campo é periódico, compartilhado entre atlas, fardo e ovelha.
import { mulberry32, hash2 } from '../../world-math.js';

export const WOOL_TEXTURE_SIZE = 64;
export const WOOL_TILE_SIZE = 32;
export const WOOL_PALETTES = Object.freeze({
    white: Object.freeze({ tint: 0xe9e4d6, shadow: [168, 160, 148], crest: [233, 228, 214] }),
    gray: Object.freeze({ tint: 0x9a9a94, shadow: [88, 87, 83], crest: [154, 154, 148] }),
    black: Object.freeze({ tint: 0x3a3a3e, shadow: [35, 36, 40], crest: [58, 58, 62] }),
});
const N = WOOL_TEXTURE_SIZE, TAU = Math.PI * 2;
const wrap = (n, period = N) => ((n % period) + period) % period;
const torus = d => wrap(d + N / 2) - N / 2;
const clamp = v => Math.max(0, Math.min(1, v));
const smooth = v => { const t = clamp(v); return t * t * (3 - 2 * t); };
const keyFor = coat => Object.hasOwn(WOOL_PALETTES, coat) ? coat : 'white';

function bakeRelief() {
    const random = mulberry32(20261204), sites = [];
    // Cada mecha tem raio, inclinação, fase e ovalização próprios.
    for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) {
        sites.push({ x: i * 8 + 4 + (random() - .5) * 5,
            y: j * 8 + 4 + (random() - .5) * 5,
            angle: random() * TAU, radius: 3.3 + random() * 1.9,
            oval: .72 + random() * .42, phase: random() * TAU,
            tone: (random() - .5) * .16, handed: random() < .5 ? -1 : 1 });
    }
    const data = new Float32Array(N * N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const warpX = .55 * Math.sin(TAU * y / N * 5) + .35 * Math.cos(TAU * x / N * 3);
        const warpY = .55 * Math.cos(TAU * x / N * 5) + .35 * Math.sin(TAU * y / N * 4);
        let first = 0, second = 0;
        for (const site of sites) {
            const dx = torus(x + .5 + warpX - site.x), dy = torus(y + .5 + warpY - site.y);
            if (Math.abs(dx) > 8 || Math.abs(dy) > 8) continue;
            const c = Math.cos(site.angle), s = Math.sin(site.angle);
            const u = (dx * c + dy * s) / site.oval, v = -dx * s + dy * c;
            const r = Math.hypot(u, v) / site.radius;
            if (r > 1.45) continue;
            const theta = Math.atan2(v, u);
            // Espiral aberta: fase cresce com o raio, não círculos repetidos.
            const curl = .5 + .5 * Math.cos(theta * site.handed + r * 8.1 + site.phase + .45 * Math.sin(theta * 3));
            const ridge = curl ** 2.2;
            const mound = 1 - smooth((r - .55) / .85);
            const upper = .5 - .5 * Math.sin(theta + site.angle + .6);
            const value = mound * (.26 + .35 * ridge + .23 * upper * ridge + site.tone);
            if (value > first) { second = first; first = value; }
            else if (value > second) second = value;
        }
        const coarse = hash2(x >> 1, y >> 1, 8411) - .5;
        const fine = hash2(x, y, 1697) - .5;
        const fibers = Math.sin(TAU * (x * 13 + y * 9) / N + 2.1 * Math.sin(TAU * (x - y) / N * 4));
        const cross = Math.cos(TAU * (x * 7 - y * 15) / N + Math.sin(TAU * y / N * 3));
        data[y * N + x] = clamp(.12 + first + second * .13 + coarse * .075 + fine * .10 + fibers * .038 + cross * .025);
    }
    return data;
}

let relief;
const palettes = new Map();
function pixelsFor(coat) {
    const key = keyFor(coat);
    if (palettes.has(key)) return palettes.get(key);
    relief ??= bakeRelief();
    const { shadow, crest } = WOOL_PALETTES[key];
    const pixels = new Uint8ClampedArray(N * N * 4);
    for (let i = 0; i < relief.length; i++) {
        const tone = smooth(relief[i]);
        for (let c = 0; c < 3; c++) pixels[i * 4 + c] = Math.round(shadow[c] + (crest[c] - shadow[c]) * tone);
        pixels[i * 4 + 3] = 255;
    }
    palettes.set(key, pixels);
    return pixels;
}

/** Cópia segura dos pixels da arte, sem dependência de DOM. */
export function createWoolPixels(coat = 'white') { return pixelsFor(coat).slice(); }

export function woolPixel(coat, x, y) {
    // O tile 32×32 e o fardo são amostras filtradas do mesmo campo 64×64.
    const pixels = pixelsFor(coat);
    const px = wrap(Math.floor(x), WOOL_TILE_SIZE) * 2, py = wrap(Math.floor(y), WOOL_TILE_SIZE) * 2;
    const i = (py * N + px) * 4, j = i + N * 4;
    return [0, 1, 2].map(c => Math.round((pixels[i+c] + pixels[i+4+c] + pixels[j+c] + pixels[j+4+c]) / 4));
}

const linear = s => s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4;
const srgb = l => l <= .0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - .055;
function tintPixels(coat) {
    // MeshLambert multiplica map pela cor do material em espaço linear.
    // Preserva o tom histórico (e o contrato do golpe) sem escurecer duas vezes.
    const key = keyFor(coat), data = createWoolPixels(key), tint = WOOL_PALETTES[key].tint;
    const channels = [tint >> 16, (tint >> 8) & 255, tint & 255];
    for (let i = 0; i < data.length; i += 4) for (let c = 0; c < 3; c++)
        data[i+c] = Math.round(255 * srgb(clamp(linear(data[i+c] / 255) / linear(channels[c] / 255))));
    return data;
}
function canvasFromPixels(pixels) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = N;
    const ctx = canvas.getContext('2d');
    const image = ctx.createImageData(N, N);
    image.data.set(pixels);
    ctx.putImageData(image, 0, 0);
    return canvas;
}
export function createWoolCanvas(coat = 'white') { return canvasFromPixels(pixelsFor(coat)); }

const textures = new WeakMap();
export function getWoolTexture(THREE, coat = 'white') {
    let cache = textures.get(THREE);
    if (!cache) { cache = new Map(); textures.set(THREE, cache); }
    const key = keyFor(coat);
    if (cache.has(key)) return cache.get(key);
    const pixels = tintPixels(key);
    // Node usa a mesma arte sem DOM. No navegador a textura é CanvasTexture.
    const texture = typeof document === 'undefined'
        ? new THREE.DataTexture(pixels, N, N, THREE.RGBAFormat)
        : new THREE.CanvasTexture(canvasFromPixels(pixels));
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.flipY = true;
    texture.needsUpdate = true;
    cache.set(key, texture);
    return texture;
}
