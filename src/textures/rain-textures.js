// Atlas óptico da chuva. Os quatro rastros compartilham uma única amostra RGBA.
import { CanvasTexture, ClampToEdgeWrapping, LinearFilter, NormalBlending, SRGBColorSpace } from '../../vendor/three/three.module.js';
import { mulberry32 } from '../../world-math.js';

const SIZE = 128;
const WIDTH = 32;
const variants = Array.from({ length: 4 }, (_, i) => Object.freeze({
    offsetU: i / 4, offsetV: 0, scaleU: 1 / 4, scaleV: 1,
}));

export const RAIN_MATERIAL_PRESET = Object.freeze({
    transparent: true, depthWrite: false, blending: NormalBlending, fog: true,
});

export function getRainDropVariantUV(variantIndex = 0) {
    if (!Number.isInteger(variantIndex) || !variants[variantIndex]) {
        throw new RangeError('A variante de chuva deve estar entre 0 e 3.');
    }
    return variants[variantIndex];
}

export function createRainDropCanvas() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE;
    const ctx = canvas.getContext('2d');
    const image = ctx.createImageData(SIZE, SIZE);
    const random = mulberry32(20261203);
    for (let column = 0; column < 4; column++) {
        const distance = column / 3;
        const radius = 5.4 - distance * 2 + random() * 0.4;
        const tip = 109 - 6 * distance + random() * 3;
        const tail = 6 + 17 * distance + random() * 3;
        const drift = random() - 0.5;
        for (let y = 1; y < SIZE - 1; y++) {
            const t = Math.min(1, (y - tail) / (tip - tail));
            if (t <= 0) continue;
            // O rastro converge para a cabeça. A calota inferior fecha em elipse.
            const cap = Math.max(0, (y - tip) / (radius * 1.65));
            const width = radius * (0.28 + 0.72 * t ** 1.6);
            const axis = 15.5 + drift * (1 - t);
            for (let x = 1; x < WIDTH - 1; x++) {
                const u = (x - axis) / width;
                const edge = Math.max(0, 1 - u * u - cap * cap);
                if (!edge) continue;
                const core = Math.exp(-((u + 0.29) ** 2) / (0.045 + distance * 0.055));
                const alpha = edge ** 1.5 * t ** 1.25 * (0.43 + 0.48 * core) * (1 - distance * 0.34);
                const i = (y * SIZE + column * WIDTH + x) * 4;
                image.data[i] = 205 + 48 * core;
                image.data[i + 1] = 228 + 26 * core;
                image.data[i + 2] = 255;
                image.data[i + 3] = alpha * 255;
            }
        }
    }
    ctx.putImageData(image, 0, 0);
    return canvas;
}

let cachedTexture;
export function getRainDropTexture() {
    if (!cachedTexture) {
        const texture = new CanvasTexture(createRainDropCanvas());
        texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
        texture.minFilter = texture.magFilter = LinearFilter;
        texture.generateMipmaps = false;
        texture.premultiplyAlpha = false;
        texture.colorSpace = SRGBColorSpace;
        cachedTexture = texture;
    }
    return cachedTexture;
}

// Atlas POT: coroa vertical no primeiro slot, onda horizontal no segundo.
// Todas as margens, inclusive a divisória, permanecem alpha zero.
export function createRainSplashCanvas() {
    const canvas = document.createElement('canvas');
    canvas.width = 128; canvas.height = 64;
    const ctx = canvas.getContext('2d');
    const image = ctx.createImageData(128, 64);
    const random = mulberry32(20261204);
    // Trajetórias radiais de pequenas gotas: calculadas uma única vez no bake.
    const jets = [];
    for (let i = 0; i < 9; i++) {
        const a = (i - 4) / 4;
        jets.push({ dx: a * (17 + random() * 8), rise: 15 + random() * 20,
            width: 1.1 + random() * .8, bead: .65 + random() * .55 });
    }
    for (let y = 1; y < 63; y++) for (let x = 1; x < 63; x++) {
        const dx = x - 31.5, h = 57 - y;
        let alpha = .28 * Math.exp(-(dx * dx / 125 + h * h / 7));
        for (const jet of jets) {
            // Filete curvo afinando e gota arredondada junto à extremidade.
            const t = Math.max(0, Math.min(1, h / jet.rise));
            const axis = jet.dx * Math.sqrt(t);
            const w = jet.width * (1 - .5 * t);
            const edge = Math.max(0, 1 - Math.abs(dx - axis) / (w * 2));
            if (h > 0 && h < jet.rise)
                alpha = Math.max(alpha, .62 * edge * edge * Math.sin(Math.PI * t) ** .6);
            const d = Math.hypot(dx - jet.dx, h - jet.rise);
            alpha = Math.max(alpha, .68 * Math.max(0, 1 - d / (2.6 * jet.bead)) ** 1.5);
        }
        const fade = Math.min(1, x / 4, (63 - x) / 4, y / 4, (63 - y) / 4);
        let k = (y * 128 + x) * 4;
        image.data[k] = 222; image.data[k + 1] = 240; image.data[k + 2] = 255;
        image.data[k + 3] = Math.round(alpha * fade * 255);
        const radius = Math.hypot(x - 31.5, y - 31.5);
        // Anel fino e halo discreto, sem preenchimento no centro.
        const edge = Math.max(0, 1 - Math.abs(radius - 24) / 2.8);
        const halo = Math.max(0, 1 - Math.abs(radius - 24) / 4.0);
        k += 64 * 4;
        image.data[k] = 220; image.data[k + 1] = 238; image.data[k + 2] = 255;
        image.data[k + 3] = Math.round((.57 * edge ** 1.5 + .12 * halo ** 2) * fade * 255);
    }
    ctx.putImageData(image, 0, 0);
    return canvas;
}

let cachedSplashTexture;
export function getRainSplashTexture() {
    if (!cachedSplashTexture) {
        const texture = new CanvasTexture(createRainSplashCanvas());
        texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
        texture.minFilter = texture.magFilter = LinearFilter;
        texture.generateMipmaps = false;
        texture.premultiplyAlpha = false;
        texture.colorSpace = SRGBColorSpace;
        cachedSplashTexture = texture;
    }
    return cachedSplashTexture;
}
