// Compara os pixels e as chamadas de desenho do mesmo bloco com os dois programas.
import * as THREE from '../vendor/three/three.module.js';
import {
    BLOCK_SELECTION_GLOW_DEFAULT, configureBlockSelection, createSelectionGlow,
    selectionWeightsAt, updateBlockSelection,
} from '../world-block-selection.js';
import { configureTorchFlicker } from '../world-lighting-effects.js';

export function testTerrainLight() {
    const renderer = new THREE.WebGLRenderer();
    // Sem isto, um shader que não compila só aparece como "tudo preto": o three
    // engole o log do driver e o teste mede a cor de limpeza do alvo. Guardar o
    // erro e devolvê-lo faz a falha dizer **qual linha** do GLSL quebrou.
    const shaderErrors = [];
    renderer.debug.onShaderError = (gl, program, vs, fs) => {
        const log = [gl.getProgramInfoLog(program), gl.getShaderInfoLog(vs), gl.getShaderInfoLog(fs)]
            .filter(Boolean).map(text => String(text).trim()).filter(Boolean).join('\n');
        shaderErrors.push(log || 'programa recusado sem log do driver');
    };
    const target = new THREE.WebGLRenderTarget(32, 32);
    // A 32x32 cada bloco tem 16 px, menos do que a faixa de 0,04 do contorno; o
    // miolo e a aresta do destaque são medidos num alvo de 256 (128 px por bloco).
    const PROBE = 256;
    const probeTarget = new THREE.WebGLRenderTarget(PROBE, PROBE);
    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 4);
    camera.position.z = 2;
    const geometry = new THREE.PlaneGeometry(2, 2);
    const count = geometry.attributes.position.count;
    // `torchInfluence` é vec2 (tocha, fornalha) desde a Etapa 2 do cogumelo:
    // os dois dividiam atributos e o programa do terreno chegava ao limite de
    // oito slots de vértice do WebGL1.
    for (const name of ['torchInfluence', 'color']) {
        const size = name === 'torchInfluence' ? 2 : 3;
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
    // O brilho do lugar é medido nos dois extremos: dia pleno (tinta branca, véu
    // no teto do projeto) e breu (cinza-ardósia, véu no piso). A placa é a mesma;
    // só o uniform muda, como o jogo faz a cada quadro.
    const glow = createSelectionGlow();
    updateBlockSelection(center, null);
    configureBlockSelection(lit, center, false, false, glow);
    const face = new THREE.Mesh(geometry, old);
    const ambient = new THREE.AmbientLight(0xffffff, 1);
    scene.add(face, ambient);
    renderer.setRenderTarget(target);
    function sample(x = 16, y = 16) {
        renderer.render(scene, camera);
        const pixel = new Uint8Array(4);
        renderer.readRenderTargetPixels(target, x, y, 1, 1, pixel);
        return [...pixel];
    }
    function readProbe() {
        renderer.setRenderTarget(probeTarget);
        renderer.render(scene, camera);
        const pixels = new Uint8Array(PROBE * PROBE * 4);
        renderer.readRenderTargetPixels(probeTarget, 0, 0, PROBE, PROBE, pixels);
        renderer.setRenderTarget(target);
        return pixels;
    }
    // Compara a placa com o alvo marcado e com ele limpo: a região que mudou É o
    // destaque, sem depender de coordenada decorada. Devolve a caixa ocupada (em
    // pixels, 128 por bloco), quantos pixels mudaram e o valor mais escuro/mais
    // claro dentro dela — miolo e contorno medidos na GPU.
    function compareProbe(clean, marked) {
        let litPixels = 0, minX = PROBE, minY = PROBE, maxX = -1, maxY = -1;
        const low = [255, 255, 255], high = [0, 0, 0];
        for (let y = 0; y < PROBE; y += 1) {
            for (let x = 0; x < PROBE; x += 1) {
                const i = (y * PROBE + x) * 4;
                if (marked[i] === clean[i] && marked[i + 1] === clean[i + 1] && marked[i + 2] === clean[i + 2]) continue;
                litPixels += 1;
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
                for (let channel = 0; channel < 3; channel += 1) {
                    if (marked[i + channel] < low[channel]) low[channel] = marked[i + channel];
                    if (marked[i + channel] > high[channel]) high[channel] = marked[i + channel];
                }
            }
        }
        return {
            clean: [clean[0], clean[1], clean[2]],
            low: litPixels ? low : [0, 0, 0],
            high,
            litPixels,
            box: litPixels ? [minX, minY, maxX - minX + 1, maxY - minY + 1] : [0, 0, 0, 0],
        };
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
        // Só o canal da tocha (x); y é o fogo da fornalha e continua 0.
        for (let i = 0; i < count; i++) geometry.attributes.torchInfluence.setX(i, 1);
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
        // A placa ocupa quatro células. A normal +Z identifica o voxel logo atrás:
        // a célula apontada é o quadrante [0,1]², ou seja, os pixels 16..31.
        updateBlockSelection(center, null);
        const cleanProbe = readProbe();
        updateBlockSelection(center, { x: 0, y: 0, z: -1 });
        // (24,24) é o miolo da célula, onde o contorno ainda não começou.
        glow.value = BLOCK_SELECTION_GLOW_DEFAULT;
        const dayWeights = { ...selectionWeightsAt(glow.value) };
        const selected = sample(24, 24);
        const neighbor = sample(8);
        const markedProbe = readProbe();
        // O destaque mora no shader do terreno: continua sendo uma chamada só.
        const probeCalls = renderer.info.render.calls;
        // Breu: o mesmo alvo marcado, com o brilho no piso. A região que muda tem
        // de continuar sendo exatamente uma célula, e o contraste tem de cair.
        glow.value = 0;
        const darkWeights = { ...selectionWeightsAt(glow.value) };
        const darkSelected = sample(24, 24);
        const darkProbe = readProbe();
        glow.value = BLOCK_SELECTION_GLOW_DEFAULT;
        updateBlockSelection(center, null);
        const cleared = sample(24, 24);
        const tint255 = (weights) => [weights.r, weights.g, weights.b].map(value => value * 255);
        if (shaderErrors.length) {
            throw new Error(`o programa do terreno não compilou:\n${shaderErrors.join('\n')}`);
        }
        return {
            selected, probe: compareProbe(cleanProbe, markedProbe), probeCalls,
            fill: dayWeights.fill, edge: dayWeights.edge, tint: tint255(dayWeights),
            darkSelected, darkProbe: compareProbe(cleanProbe, darkProbe),
            darkFill: darkWeights.fill, darkEdge: darkWeights.edge, darkTint: tint255(darkWeights),
            neighbor, cleared, baseline, night, sun, shade, torch, oldTorch, torchNight, torchNoSceneLight, before, after,
        };
    } finally {
        old.dispose();
        lit.dispose();
        geometry.dispose();
        atlas.dispose();
        target.dispose();
        probeTarget.dispose();
        renderer.dispose();
        renderer.forceContextLoss();
    }
}
