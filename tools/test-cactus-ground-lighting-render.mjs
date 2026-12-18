import * as THREE from '../vendor/three/three.module.js';
import { configureTorchFlicker } from '../world-lighting-effects.js';
import { buildChunkMeshBuffers, extractChunkMeshSnapshot } from '../src/world/world-mesher.js';
import {
    cactusPositions, cardinal, groundFixture, topSandFaces, torchPosition,
} from './cactus-ground-lighting-fixture.mjs';

const SIZE = 512;
const CELL_SIZE = SIZE / 16;

function meanRGB(pixels) {
    const count = pixels.length / 4;
    const rgb = [0, 0, 0];
    for (let index = 0; index < pixels.length; index += 4) {
        rgb[0] += pixels[index];
        rgb[1] += pixels[index + 1];
        rgb[2] += pixels[index + 2];
    }
    return rgb.map(value => value / count);
}

function averageRGB(values) {
    return values[0].map((_, channel) => values.reduce((sum, value) => sum + value[channel], 0) / values.length);
}

/**
 * Renders the deterministic low-sky sand/cactus/torch fixture through the real
 * terrain-lighting shader. The props themselves are omitted from the overhead
 * probe so each supporting sand face can be sampled without occlusion.
 */
export function testCactusGroundLightingRender() {
    const chunk = groundFixture();
    const snapshot = extractChunkMeshSnapshot(chunk, () => null);
    const meshData = buildChunkMeshBuffers(snapshot, {}, false);
    const faces = topSandFaces(meshData);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(meshData.positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(meshData.normals, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(meshData.uvs, 2));
    geometry.setAttribute('color', new THREE.BufferAttribute(meshData.colors, 3));
    geometry.setAttribute('torchInfluence', new THREE.BufferAttribute(meshData.torchInfluence, 2));
    geometry.setAttribute('lightHue', new THREE.BufferAttribute(meshData.lightHue, 3));
    geometry.setIndex(new THREE.BufferAttribute(meshData.indices.subarray(0, meshData.indexCount), 1));
    geometry.computeBoundingSphere();

    const atlas = new THREE.DataTexture(new Uint8Array([180, 180, 180, 255]), 1, 1);
    atlas.colorSpace = THREE.SRGBColorSpace;
    atlas.magFilter = THREE.NearestFilter;
    atlas.minFilter = THREE.NearestFilter;
    atlas.generateMipmaps = false;
    atlas.needsUpdate = true;
    const skyUniforms = {
        daylight: { value: 0 },
        lightDirection: { value: new THREE.Vector3(0, 1, 0) },
    };
    const material = new THREE.MeshLambertMaterial({ map: atlas, vertexColors: true });
    configureTorchFlicker(material, skyUniforms);

    const scene = new THREE.Scene();
    const ground = new THREE.Mesh(geometry, material);
    scene.add(ground, new THREE.AmbientLight(0xffffff, 1));
    const camera = new THREE.OrthographicCamera(-8, 8, 8, -8, 0.1, 64);
    camera.position.set(8, 24, 8);
    camera.up.set(0, 0, -1);
    camera.lookAt(8, 6, 8);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);

    const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false });
    renderer.setPixelRatio(1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setSize(SIZE, SIZE, false);
    const renderTarget = new THREE.WebGLRenderTarget(SIZE, SIZE, {
        format: THREE.RGBAFormat,
        type: THREE.UnsignedByteType,
        depthBuffer: true,
        stencilBuffer: false,
    });
    renderTarget.texture.colorSpace = THREE.SRGBColorSpace;
    renderer.setRenderTarget(renderTarget);

    const shaderErrors = [];
    renderer.debug.onShaderError = (gl, program, vertexShader, fragmentShader) => {
        const log = [gl.getProgramInfoLog(program), gl.getShaderInfoLog(vertexShader), gl.getShaderInfoLog(fragmentShader)]
            .filter(Boolean).map(text => String(text).trim()).filter(Boolean).join('\n');
        shaderErrors.push(log || 'programa recusado sem log do driver');
    };

    const renderPixels = () => {
        renderer.setRenderTarget(renderTarget);
        renderer.clear(true, true, true);
        renderer.render(scene, camera);
        const pixels = new Uint8Array(SIZE * SIZE * 4);
        renderer.readRenderTargetPixels(renderTarget, 0, 0, SIZE, SIZE, pixels);
        return pixels;
    };
    const sampleCell = (pixels, x, z, radius = 5) => {
        const ndc = new THREE.Vector3(x + 0.5, 6, z + 0.5).project(camera);
        const centerX = Math.floor((ndc.x + 1) * SIZE / 2);
        const centerY = Math.floor((ndc.y + 1) * SIZE / 2);
        const sample = [];
        for (let y = centerY - radius; y <= centerY + radius; y++) {
            for (let xPixel = centerX - radius; xPixel <= centerX + radius; xPixel++) {
                if (xPixel < 0 || xPixel >= SIZE || y < 0 || y >= SIZE) continue;
                const offset = (y * SIZE + xPixel) * 4;
                sample.push(pixels[offset], pixels[offset + 1], pixels[offset + 2], pixels[offset + 3]);
            }
        }
        return { rgb: meanRGB(sample), pixels: sample };
    };

    try {
        const torchAttribute = geometry.attributes.torchInfluence;
        const originalTorch = new Float32Array(torchAttribute.array);
        torchAttribute.array.fill(0);
        torchAttribute.needsUpdate = true;
        const skyOnlyPixels = renderPixels();
        torchAttribute.array.set(originalTorch);
        torchAttribute.needsUpdate = true;
        const litPixels = renderPixels();

        const cactusSky = cactusPositions.map(({ x, z }) => {
            const under = sampleCell(skyOnlyPixels, x, z).rgb;
            const neighbors = cardinal
                .map(([dx, dz]) => faces.get(`${x + dx},${z + dz}`))
                .filter(Boolean)
                .map(face => sampleCell(skyOnlyPixels, face.x, face.z).rgb);
            const around = averageRGB(neighbors);
            return { x, z, under, neighbors: around, delta: under.map((value, i) => value - around[i]) };
        });

        const torchSky = sampleCell(skyOnlyPixels, torchPosition.x, torchPosition.z).rgb;
        const torchLit = sampleCell(litPixels, torchPosition.x, torchPosition.z).rgb;
        const torchBoost = torchLit.map((value, i) => value - torchSky[i]);

        // A one-level torch sample (1/15) is the worst case for the old shader:
        // half-step screen dither was divided by the tiny warm-light peak and
        // could make the emissive negative. Override one isolated face so every
        // fragment is tested at that exact level, independent of the fixture's
        // surrounding light gradient.
        const lowFace = faces.get('13,13');
        if (!lowFace) throw new Error('fixture sem face isolada para a prova de dither fraco');
        torchAttribute.array.fill(0);
        for (let corner = 0; corner < 4; corner++) {
            const vertex = lowFace.first + corner, offset = vertex * 2;
            torchAttribute.array[offset] = 1 / 15;
            torchAttribute.array[offset + 1] = 0;
        }
        torchAttribute.needsUpdate = true;
        const weakPixels = renderPixels();
        const weakSky = sampleCell(skyOnlyPixels, lowFace.x, lowFace.z, 5);
        const weakLit = sampleCell(weakPixels, lowFace.x, lowFace.z, 5);
        const weakRedDelta = [];
        for (let i = 0; i < weakSky.pixels.length; i += 4) {
            weakRedDelta.push(weakLit.pixels[i] - weakSky.pixels[i]);
        }
        const lowTorch = {
            x: lowFace.x,
            z: lowFace.z,
            influence: 1 / 15,
            sky: weakSky.rgb,
            lit: weakLit.rgb,
            redDelta: {
                minimum: Math.min(...weakRedDelta),
                mean: weakRedDelta.reduce((sum, value) => sum + value, 0) / weakRedDelta.length,
                maximum: Math.max(...weakRedDelta),
            },
        };

        if (shaderErrors.length) throw new Error(`o shader de terreno não compilou:\n${shaderErrors.join('\n')}`);
        return {
            renderer: renderer.getContext().getParameter(renderer.getContext().RENDERER),
            faceCount: faces.size,
            pixelsPerCell: CELL_SIZE,
            skyOnly: cactusSky,
            torch: { sky: torchSky, lit: torchLit, boost: torchBoost },
            lowTorch,
        };
    } finally {
        renderTarget.dispose();
        material.dispose();
        geometry.dispose();
        atlas.dispose();
        renderer.dispose();
        renderer.forceContextLoss();
    }
}
