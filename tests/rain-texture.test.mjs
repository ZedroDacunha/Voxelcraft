import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.js';
import { createRainDropCanvas, getRainDropTexture, getRainDropVariantUV, RAIN_MATERIAL_PRESET } from '../src/textures/rain-textures.js';

function recordCanvas(t) {
    const calls = { canvas: 0, context: 0 };
    const previous = globalThis.document;
    t.after(() => {
        if (previous === undefined) delete globalThis.document;
        else globalThis.document = previous;
    });
    globalThis.document = { createElement(tag) {
        assert.equal(tag, 'canvas');
        calls.canvas++;
        return { getContext(kind) {
            assert.equal(kind, '2d');
            calls.context++;
            return {
                createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
                putImageData: image => { this.pixels = image.data; },
            };
        } };
    } };
    return calls;
}

test('o atlas POT repete os mesmos pixels e reserva bordas transparentes entre variantes', t => {
    recordCanvas(t);
    const { width, height, pixels } = createRainDropCanvas();
    assert.equal(width, 128);
    assert.equal(height, 128);
    assert.deepEqual(pixels, createRainDropCanvas().pixels);
    const profiles = new Set();
    for (let c = 0; c < 4; c++) {
        let sum = 0;
        for (let y = 0; y < height; y++) for (let x = 0; x < 32; x++) {
            const alpha = pixels[4 * (y * width + c * 32 + x) + 3];
            if (y === 0 || y === 127 || x === 0 || x === 31) assert.equal(alpha, 0);
            sum += alpha;
        }
        profiles.add(sum);
    }
    assert.equal(profiles.size, 4);
});

test('a cabeça concentra opacidade e o núcleo claro fica deslocado dentro do halo', t => {
    recordCanvas(t);
    const { pixels } = createRainDropCanvas();
    for (let c = 0; c < 4; c++) {
        const channel = (x, y, i) => pixels[(128 * y + 32 * c + x) * 4 + i];
        const opacity = y => Array.from({ length: 32 }, (_, x) => channel(x, y, 3)).reduce((a,b) => a+b);
        assert.ok(opacity(42) > 0 && opacity(95) > 3 * opacity(42));
        const red = Array.from({ length: 32 }, (_, x) => channel(x, 95, 0));
        const core = red.indexOf(Math.max(...red));
        assert.ok(core < 16 && red[core] > red[17] + 12);
        assert.ok(channel(core, 95, 3) > channel(17, 95, 3) && channel(17, 95, 3) > 0);
    }
});

test('textura singleton e UVs compartilhados permitem um único material para as quatro colunas', t => {
    const calls = recordCanvas(t);
    const texture = getRainDropTexture();
    assert.equal(getRainDropTexture(), texture);
    assert.deepEqual(calls, { canvas: 1, context: 1 });
    assert.ok(texture.isCanvasTexture);
    assert.equal(texture.wrapS, THREE.ClampToEdgeWrapping);
    assert.equal(texture.wrapT, THREE.ClampToEdgeWrapping);
    assert.equal(texture.minFilter, THREE.LinearFilter);
    assert.equal(texture.magFilter, THREE.LinearFilter);
    assert.equal(texture.generateMipmaps, false);
    assert.equal(texture.premultiplyAlpha, false);
    assert.deepEqual(RAIN_MATERIAL_PRESET, {
        transparent: true, depthWrite: false, blending: THREE.NormalBlending, fog: true,
    });
    for (let i = 0; i < 4; i++) {
        assert.deepEqual(getRainDropVariantUV(i), { offsetU: i / 4, offsetV: 0, scaleU: 0.25, scaleV: 1 });
        assert.equal(getRainDropVariantUV(i), getRainDropVariantUV(i));
    }
    assert.throws(() => getRainDropVariantUV(4), RangeError);
});
