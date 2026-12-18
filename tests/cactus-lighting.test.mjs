import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.js';
import { BLOCKS, ID } from '../world-catalog.js';
import { chunkKey, idx } from '../world-grid.js';
import { CHUNK_SIZE as S, WORLD_HEIGHT as H } from '../world-save-settings.js';
import { blockLightSource } from '../world-light-spectrum.js';
import { propagateBlockLightSpectrum } from '../world-light-region.js';
import { isAirLikeVegetation, isLightTransparentDecoration, rebuildSkyLightColumn, voxelOcclusionWeight } from '../src/world/world-lighting.js';
import { buildChunkMeshBuffers, extractChunkMeshSnapshot } from '../src/world/world-mesher.js';
import { createMesherWorkerHandler } from '../src/world/world-mesher-worker.js';
import { createCaveFeatureMaterial } from '../src/world/world-cave-features-render.js';
import { createDesertFeatureDisplayGeometry } from '../src/world/world-desert-render.js';
import { createPlayerLighting } from '../src/player/player-lighting.js';
import { CACTUS_CONTACT_SHADOW_OPACITY, createCactusContactShadowAssets } from '../world-contact-shadows.js';
import { supportsCactusContactShadow } from '../src/world/world-desert.js';
import { worldFixture } from './helpers/world-fixture.mjs';

const at = (x, y, z) => idx(x, y, z);
const volume = S * S * H;

function blankChunk(cx = 0, cz = 0) {
    return {
        cx, cz, maxY: 7,
        data: new Uint8Array(volume),
        skyLight: new Uint8Array(volume),
        blockLight: new Uint8Array(volume),
        blockLightColor: new Uint8Array(volume * 3),
        blockLightRgb: new Uint16Array(volume),
        lightChanged: false,
    };
}

function makeLightWorld(chunks) {
    const byKey = new Map(chunks.map(chunk => [chunkKey(chunk.cx, chunk.cz), chunk]));
    const world = worldFixture({
        BLOCKS, ID,
        WaterSystem: { isBlock: () => false, waterIds: null },
        furnaces: new Map(),
    });
    world.chunks = byKey;
    world.getChunk = (cx, cz) => byKey.get(chunkKey(cx, cz)) ?? null;
    world.propagateSpectrumAround = () => [];
    world.markChunkDirty = () => {};
    world.refreshDecorationLight = () => {};
    return world;
}

test('cacto mantém solidez física, mas não bloqueia luz nem AO', () => {
    const cactus = BLOCKS[ID.CACTUS];
    assert.equal(cactus.solid, true, 'a correção não altera a física');
    assert.equal(isAirLikeVegetation(cactus), false, 'solidez física continua distinta de vegetação de ar');
    assert.equal(isLightTransparentDecoration(cactus), true);
    assert.equal(voxelOcclusionWeight(cactus), 0, 'cacto não vira cubo opaco para o AO');
    assert.equal(voxelOcclusionWeight(BLOCKS[ID.STONE]), 1, 'pedra continua oclusora');

    const chunk = blankChunk();
    chunk.data[at(4, 4, 4)] = ID.STONE;
    chunk.data[at(4, 5, 4)] = ID.CACTUS;
    chunk.data[at(4, 6, 4)] = ID.CACTUS;
    rebuildSkyLightColumn(chunk, 4, 4, {
        WORLD_HEIGHT: H, ID, BLOCKS, idx, WaterSystem: { isBlock: () => false },
    });
    assert.equal(chunk.skyLight[at(4, 6, 4)], 15);
    assert.equal(chunk.skyLight[at(4, 5, 4)], 15, 'colunas empilhadas não cortam o céu');
    assert.equal(chunk.skyLight[at(4, 4, 4)], 0, 'o bloco sólido de apoio continua bloqueando o céu');
});

test('cacto não vira oclusor cúbico nem reduz o piso mínimo do AO', () => {
    const build = sideAType => {
        const chunk = blankChunk();
        chunk.maxY = 7;
        chunk.skyLight.fill(15);
        chunk.data[at(5, 5, 5)] = ID.STONE;
        // Fecha um canto do topo da pedra; o cacto substitui um dos dois lados.
        chunk.data[at(4, 6, 5)] = sideAType;
        chunk.data[at(5, 6, 4)] = ID.STONE;
        chunk.data[at(4, 6, 4)] = ID.STONE;
        const snapshot = extractChunkMeshSnapshot(chunk, () => null);
        return buildChunkMeshBuffers(snapshot);
    };
    const withCactus = build(ID.CACTUS), withAir = build(0), withStone = build(ID.STONE);
    assert.deepEqual(withCactus, withAir, 'o cacto não introduz AO nem altera o mesher');

    const cornerBrightness = mesh => {
        for (let first = 0; first < mesh.vertexCount; first += 4) {
            const offset = first * 3;
            if (mesh.normals[offset + 1] !== 1) continue;
            for (let vertex = 0; vertex < 4; vertex++) {
                const i = (first + vertex) * 3;
                if (mesh.positions[i] === 5 && mesh.positions[i + 1] === 6 && mesh.positions[i + 2] === 5) {
                    return mesh.colors[i];
                }
            }
        }
        return NaN;
    };
    assert.ok(Math.abs(cornerBrightness(withCactus) - 0.72) < 1e-5,
        'a pedra adjacente conserva o degrau parcial de AO em vez do canto cúbico cheio');
    const originalFloorShade = 0.58 * (0.18 + 0.75 * 0.82);
    assert.ok(Math.abs(cornerBrightness(withStone) - originalFloorShade) < 1e-5,
        'o canto totalmente ocluído mantém o piso AO 0,58 e a amostra de céu original');
});

test('a luz de bloco escalar atravessa o cacto na divisa com atenuação unitária', () => {
    const sourceChunk = blankChunk(0, 0), cactusChunk = blankChunk(1, 0);
    const source = at(S - 1, 12, 5), cactus = at(0, 12, 5), beyond = at(1, 12, 5);
    sourceChunk.data[source] = ID.TORCH;
    cactusChunk.data[cactus] = ID.CACTUS;
    const world = makeLightWorld([sourceChunk, cactusChunk]);
    world.rebuildLocalLight({ x: S - 1, y: 12, z: 5 });
    assert.ok(cactusChunk.blockLight[cactus] > 0, 'a célula sólida de cacto recebe luz');
    assert.ok(cactusChunk.blockLight[beyond] > 0, 'a luz quente continua para além do cacto');
    assert.equal(cactusChunk.blockLight[cactus], sourceChunk.blockLight[source] - 1);
});

test('a propagação RGB preserva a matiz através do cacto na divisa', () => {
    const sourceChunk = blankChunk(0, 0), cactusChunk = blankChunk(1, 0);
    const source = at(S - 1, 12, 5), cactus = at(0, 12, 5), beyond = at(1, 12, 5);
    sourceChunk.data[source] = ID.BLUE_GLOW_MUSHROOM;
    cactusChunk.data[cactus] = ID.CACTUS;
    sourceChunk.blockLight[source] = 6;
    cactusChunk.blockLight[cactus] = 5;
    cactusChunk.blockLight[beyond] = 4;
    propagateBlockLightSpectrum([sourceChunk, cactusChunk],
        [sourceChunk.blockLightColor, cactusChunk.blockLightColor], {
            blocks: BLOCKS,
            chunkSize: S,
            leavesId: ID.LEAVES,
            emission: type => blockLightSource(type),
            sourcesOf: chunk => chunk === sourceChunk ? [source] : [],
            scratch: {},
        });
    const cactusColor = cactusChunk.blockLightColor.subarray(cactus * 3, cactus * 3 + 3);
    const beyondColor = cactusChunk.blockLightColor.subarray(beyond * 3, beyond * 3 + 3);
    assert.ok(cactusColor[2] > cactusColor[0], 'a matiz azul chega ao voxel do cacto');
    assert.ok(beyondColor[2] > beyondColor[0], 'a matiz continua do outro lado');
});

test('worker e thread mantêm paridade de AO na borda com cacto no chunk vizinho', () => {
    const chunks = new Map();
    for (let cz = -1; cz <= 1; cz++) for (let cx = -1; cx <= 1; cx++) {
        const chunk = blankChunk(cx, cz);
        chunk.skyLight.fill(15);
        chunks.set(chunkKey(cx, cz), chunk);
    }
    const owner = chunks.get(chunkKey(0, 0));
    const neighbor = chunks.get(chunkKey(1, 0));
    owner.data[at(S - 1, 5, 5)] = ID.STONE;
    neighbor.data[at(0, 6, 4)] = ID.CACTUS;
    const snapshot = extractChunkMeshSnapshot(owner, (cx, cz) => chunks.get(chunkKey(cx, cz)) ?? null);
    const threaded = buildChunkMeshBuffers(snapshot, {}, false);
    let workerReply = null;
    const worker = createMesherWorkerHandler((message, transfers) => {
        workerReply = structuredClone(message, { transfer: transfers });
    });
    worker({
        data: {
            jobId: 1,
            meshVersion: snapshot.meshVersion ?? snapshot.revision,
            snapshot: structuredClone(snapshot),
        },
    });
    assert.ok(workerReply?.result, 'o worker devolveu a malha');
    assert.deepEqual(workerReply.result, threaded, 'arrays de worker e thread são idênticos');

    let topFace = -1;
    for (let first = 0; first < threaded.vertexCount; first += 4) {
        const i = first * 3;
        if (threaded.normals[i + 1] !== 1) continue;
        const xs = [0, 1, 2, 3].map(v => threaded.positions[(first + v) * 3]);
        const ys = [0, 1, 2, 3].map(v => threaded.positions[(first + v) * 3 + 1]);
        const zs = [0, 1, 2, 3].map(v => threaded.positions[(first + v) * 3 + 2]);
        if (Math.min(...xs) === S - 1 && Math.max(...xs) === S
            && Math.min(...ys) === 6 && Math.max(...ys) === 6
            && Math.min(...zs) === 5 && Math.max(...zs) === 6) {
            topFace = first;
            break;
        }
    }
    assert.notEqual(topFace, -1, 'a face de pedra atravessa a divisa do chunk');
    for (let vertex = 0; vertex < 4; vertex++) {
        assert.ok(threaded.colors[(topFace + vertex) * 3] > 0.99,
            'cacto diagonal não deixa AO de cubo cheio na pedra');
    }
});

test('a sombra do cacto só é permitida sobre apoio sólido diferente de cacto', () => {
    assert.equal(supportsCactusContactShadow(ID.SAND, BLOCKS, ID), true);
    assert.equal(supportsCactusContactShadow(ID.CACTUS, BLOCKS, ID), false);
    assert.equal(supportsCactusContactShadow(ID.TALL_GRASS, BLOCKS, ID), false);
    assert.equal(supportsCactusContactShadow(0, BLOCKS, ID), false);
});

test('a sombra instanciada é radial, sutil e tem alfa modulado pela luz local', () => {
    const assets = createCactusContactShadowAssets(THREE);
    const { data, width, height } = assets.texture.image;
    assert.equal(width, 64);
    assert.equal(height, 64);
    assert.ok(data[(32 + 32 * width) * 4 + 3] > 240, 'centro do blob radial');
    assert.equal(data[(0 + 0 * width) * 4 + 3], 0, 'borda da textura some suavemente');
    assert.equal(assets.material.transparent, true);
    assert.equal(assets.material.depthWrite, false);
    assert.equal(assets.material.opacity, CACTUS_CONTACT_SHADOW_OPACITY);
    assert.ok(assets.material.opacity <= 0.14, 'a opacidade máxima permanece sutil');

    const shader = {
        uniforms: {},
        vertexShader: '#include <common>\\n#include <color_vertex>',
        fragmentShader: '#include <common>\\n#include <color_fragment>',
    };
    assets.material.onBeforeCompile(shader);
    assert.match(shader.vertexShader, /vCactusShadowLight = clamp\(instanceColor\.r, 0\.0, 1\.0\)/);
    assert.match(shader.fragmentShader, /diffuseColor\.a \*= vCactusShadowLight/);
    assets.geometry.dispose();
    assets.material.dispose();
    assets.texture.dispose();
});

test('o cacto segurado recebe luz ambiente e quente no material do jogador, sem vetores por update', () => {
    const atlas = new THREE.Texture();
    const sourceMaterial = createCaveFeatureMaterial(THREE, atlas);
    const geometry = createDesertFeatureDisplayGeometry({ THREE, feature: 'cactus', height: 1, scale: 0.54 });
    const first = new THREE.Mesh(geometry, sourceMaterial);
    const third = new THREE.Mesh(geometry, sourceMaterial);
    let objectAllocations = 0;
    const allocationProbe = { ...THREE };
    for (const name of ['Vector2', 'Vector3', 'Vector4', 'Matrix4', 'Color', 'Quaternion', 'Euler']) {
        const Base = THREE[name];
        allocationProbe[name] = class extends Base {
            constructor(...args) { super(...args); objectAllocations++; }
        };
    }
    const lighting = createPlayerLighting(allocationProbe);
    lighting.syncHeld(ID.CACTUS, first, third);
    assert.notEqual(first.material, sourceMaterial, 'o material da mão não altera a decoração do mundo');
    assert.equal(first.material, third.material, 'primeira e terceira pessoa compartilham a cópia iluminada');

    const material = first.material;
    const shader = {
        uniforms: {},
        vertexShader: '#include <common>\\n#include <color_vertex>',
        fragmentShader: '#include <common>\\n#include <color_fragment>\\n#include <emissivemap_fragment>',
    };
    const light = { sky: 0.5, block: 0.4, hue: null, hueStrength: 0 };
    lighting.update(light, 0);
    material.onBeforeCompile(shader);
    assert.equal(shader.uniforms.uVoxelObjectLight, lighting.uniform);
    assert.equal(shader.uniforms.uVoxelObjectLight.value, lighting.uniform.value);
    assert.ok(Math.abs(lighting.uniform.value.x - 0.6) < 1e-12, 'o cacto herda luz ambiente do jogador');
    assert.equal(lighting.uniform.value.y, 0.4, 'o canal de tocha local chega sem dupla atenuação');
    assert.match(shader.fragmentShader, /diffuseColor\.rgb \*= uVoxelObjectLight\.x/);
    assert.equal((shader.fragmentShader.match(/diffuseColor\.rgb \*= uVoxelObjectLight\.x/g) ?? []).length, 1,
        'a amostra ambiente não recebe dupla atenuação');
    assert.match(shader.fragmentShader, /objectWarm=voxelWarmLight\(uVoxelObjectLight\.y\)/);
    assert.equal((shader.fragmentShader.match(/vec3 voxelWarmLight\(float level\)/g) ?? []).length, 1,
        'a luz quente não duplica a função do material de vegetação');

    const value = lighting.uniform.value;
    const hue = lighting.uniform.hue;
    const input = { sky: 0, block: 0, hue: null, hueStrength: 0 };
    const allocationsBeforeUpdates = objectAllocations;
    for (let i = 0; i < 40; i++) {
        input.sky = i / 39;
        input.block = 1 - input.sky;
        lighting.update(input, 0);
    }
    assert.equal(lighting.uniform.value, value);
    assert.equal(lighting.uniform.hue, hue);
    assert.equal(objectAllocations, allocationsBeforeUpdates,
        'update não aloca vetor, matriz, quaternion, Euler ou cor por quadro');
    assert.equal(first.material, material, 'updates não recriam o material segurado');

    lighting.dispose();
    geometry.dispose();
    sourceMaterial.dispose();
    atlas.dispose();
});
