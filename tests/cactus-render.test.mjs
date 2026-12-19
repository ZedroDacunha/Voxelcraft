import test from 'node:test';
import assert from 'node:assert/strict';

import * as THREE from '../vendor/three/three.module.js';
import { ATLAS_UV_PAD_PX, atlasUV, BLOCKS, ID, TILE_PX } from '../world-catalog.js';
import { chunkKey, idx } from '../world-grid.js';
import { CHUNK_SIZE, WORLD_HEIGHT } from '../world-save-settings.js';
import { tileForBlockFace } from '../world-block-orientation.js';
import { CACTUS_TILE_TO_FACE, cactusFacePixel } from '../world-cactus-textures.js';
import { createDesertFeatureDisplayGeometry, createDesertFeatureGeometry } from '../src/world/world-desert-render.js';
import { buildCactusSpineMeshData } from '../src/world/world-cactus-spines.js';
import { CACTUS_CONTACT_SHADOW_SIZE, CONTACT_SHADOW_OFFSET } from '../world-contact-shadows.js';
import { createPlayerHeldItem } from '../src/player/player-held-item.js';
import { worldFixture } from './helpers/world-fixture.mjs';

const at = (x, y, z) => idx(x, y, z);
const close = (actual, expected, epsilon = 1e-6) => Math.abs(actual - expected) <= epsilon;

function geometryQuads(geometry) {
    const position = geometry.attributes.position.array;
    const normal = geometry.attributes.normal.array;
    const uv = geometry.attributes.uv.array;
    const quads = [];
    const bodyVertexCount = geometry.userData?.cactusSpineStats?.firstVertex ?? position.length / 3;
    for (let first = 0; first < bodyVertexCount; first += 4) {
        const points = [], uvs = [];
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        let minZ = Infinity, maxZ = -Infinity;
        for (let vertex = first; vertex < first + 4; vertex++) {
            const x = position[vertex * 3], y = position[vertex * 3 + 1], z = position[vertex * 3 + 2];
            points.push([x, y, z]);
            uvs.push([uv[vertex * 2], uv[vertex * 2 + 1]]);
            minX = Math.min(minX, x); maxX = Math.max(maxX, x);
            minY = Math.min(minY, y); maxY = Math.max(maxY, y);
            minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
        }
        quads.push({
            normal: [normal[first * 3], normal[first * 3 + 1], normal[first * 3 + 2]],
            points, uvs, minX, maxX, minY, maxY, minZ, maxZ,
        });
    }
    return quads;
}

function pixelCenterUv(tile, x, y) {
    const rect = atlasUV(tile);
    return [
        rect.u0 + (x + 0.5) / TILE_PX * rect.uWidth,
        rect.v0 + (1 - (y + 0.5) / TILE_PX) * rect.vHeight,
    ];
}

test('o cacto colocado repete a textura por segmento e acrescenta espinhos em volume', () => {
    const cactus = createDesertFeatureGeometry({ THREE, feature: 'cactus', height: 3 });
    const quads = geometryQuads(cactus);
    const stemSides = quads.filter(quad => {
        const [nx, , nz] = quad.normal;
        if (Math.abs(nx) === 1) {
            return close(Math.abs(quad.points[0][0]), 0.21, 1e-5)
                && close(quad.maxZ - quad.minZ, 0.42, 1e-5)
                && close(quad.maxY - quad.minY, 1, 1e-5);
        }
        if (Math.abs(nz) === 1) {
            return close(Math.abs(quad.points[0][2]), 0.21, 1e-5)
                && close(quad.maxX - quad.minX, 0.42, 1e-5)
                && close(quad.maxY - quad.minY, 1, 1e-5);
        }
        return false;
    });
    assert.equal(stemSides.length, 12, 'quatro laterais completas em cada voxel do tronco');
    assert.deepEqual([...new Set(stemSides.map(quad => quad.minY))].sort(), [0, 1, 2],
        'a haste é dividida em segmentos inteiros, não esticada por três voxels');
    const stemTops = quads.filter(quad => quad.normal[1] === 1
        && close(quad.maxX - quad.minX, 0.42, 1e-5)
        && close(quad.maxZ - quad.minZ, 0.42, 1e-5));
    assert.equal(stemTops.length, 1, 'a coluna só desenha a tampa no topo verdadeiro');
    assert.equal(stemTops[0].minY, 3);
    assert.ok([...cactus.attributes.caveOwnLight.array].every(value => value === 0),
        'tronco e espinhos herdam a mesma luz de instância, sem brilho próprio');
    for (const quad of stemSides) {
        const tile = tileForBlockFace(BLOCKS[ID.CACTUS].tiles, 'side', quad.normal);
        const rect = atlasUV(tile, ATLAS_UV_PAD_PX);
        const vRange = Math.max(...quad.uvs.map(uv => uv[1])) - Math.min(...quad.uvs.map(uv => uv[1]));
        assert.ok(close(vRange, rect.vHeight), `tile ${tile} não ocupa o segmento inteiro`);
    }

    const single = createDesertFeatureGeometry({ THREE, feature: 'cactus', height: 1 });
    single.computeBoundingBox();
    assert.ok(single.boundingBox.max.x > 0.25 && single.boundingBox.min.x < -0.25,
        'as agulhas finas avançam além da haste nos dois lados X');
    assert.ok(single.boundingBox.max.z > 0.25 && single.boundingBox.min.z < -0.25,
        'as agulhas finas avançam além da haste nos dois lados Z');
    const spineStats = single.userData.cactusSpineStats;
    assert.ok(spineStats.needles > 0 && spineStats.anchors > 0);
    assert.equal(spineStats.triangles, spineStats.needles * 4,
        'a coluna combina as pirâmides fechadas numa única geometria');
    const sideNeedles = buildCactusSpineMeshData(1).roots.filter(root => root.face !== '+Y');
    assert.deepEqual(new Set(sideNeedles.map(needle => needle.face)), new Set(['+Z', '+X', '-Z', '-X']),
        'há espinhos alinhados nas quatro faces laterais');
    for (const needle of sideNeedles) {
        const sourceFace = CACTUS_TILE_TO_FACE[needle.tile];
        const color = cactusFacePixel(sourceFace, needle.sampleX, needle.sampleY);
        assert.ok(color[0] > 190 && color[1] > 170 && color[2] > 125,
            `o texel ${needle.tile} (${needle.sampleX}, ${needle.sampleY}) não é bege: ${color}`);
        const expected = pixelCenterUv(needle.tile, needle.sampleX, needle.sampleY);
        assert.ok(close(needle.uv[0], expected[0]) && close(needle.uv[1], expected[1]),
            'as agulhas amostram o texel de origem da própria aréola, sem nova textura');
        const protrusion = needle.tip.reduce((sum, value, axis) =>
            sum + (value - needle.root[axis]) * needle.normal[axis], 0);
        const length = Math.hypot(...needle.tip.map((value, axis) => value - needle.root[axis]));
        assert.ok(protrusion > 0.03, 'a ponta avança para fora da superfície');
        assert.ok(length >= 0.042 && length <= 0.088, 'a agulha mantém o comprimento fino combinado');
    }
});

test('a geometria de mão é compacta, clonada e não redimensiona o cacto do mundo', () => {
    const placed = createDesertFeatureGeometry({ THREE, feature: 'cactus', height: 3 });
    placed.computeBoundingBox();
    const worldBounds = placed.boundingBox.clone();

    // Este caso reproduz o antigo modelo alto, mas a escala agora age numa cópia.
    const scaledCopy = createDesertFeatureDisplayGeometry({
        THREE, feature: 'cactus', height: 3, scale: 0.18,
    });
    scaledCopy.computeBoundingBox();
    assert.notEqual(scaledCopy, placed);
    assert.ok(scaledCopy.boundingBox.max.y > 0.54,
        'a cópia compacta inclui as pontas dos espinhos 3D do topo');
    assert.ok(scaledCopy.boundingBox.max.y <= 0.54 + 0.088 * 0.18 + 1e-5,
        'as pontas continuam dentro do limite de comprimento da agulha');
    placed.computeBoundingBox();
    assert.ok(placed.boundingBox.max.y >= 3 - 1e-6, 'a escala do item alterou a geometria instanciada');
    assert.deepEqual(placed.boundingBox.min.toArray(), worldBounds.min.toArray());
    assert.deepEqual(placed.boundingBox.max.toArray(), worldBounds.max.toArray());

    const heldGeometry = createDesertFeatureDisplayGeometry({
        THREE, feature: 'cactus', height: 1, scale: 0.54,
    });
    heldGeometry.computeBoundingBox();
    assert.ok(heldGeometry.boundingBox.max.y > 0.54, 'a miniatura de mão mantém as pontas 3D no topo');
    assert.ok(heldGeometry.boundingBox.max.y <= 0.54 + 0.088 * 0.54 + 1e-5,
        'a ponta do item segurado respeita o porte compacto');
    const heldMaxY = heldGeometry.boundingBox.max.y;
    assert.ok(heldGeometry.boundingBox.max.x - heldGeometry.boundingBox.min.x < 0.38,
        'a miniatura de mão ficou larga demais');

    const arm = new THREE.Group();
    const held = createPlayerHeldItem(THREE, arm);
    const material = new THREE.MeshBasicMaterial();
    const original = new THREE.Mesh(heldGeometry, material);
    held.update(ID.CACTUS, original, null, false);
    const thirdPersonCopy = held.anchor.children[0];
    assert.notEqual(thirdPersonCopy, original);
    assert.equal(thirdPersonCopy.geometry, heldGeometry, 'primeira e terceira pessoa compartilham o recurso');
    assert.deepEqual(thirdPersonCopy.scale.toArray(), [1, 1, 1]);
    assert.ok(close(heldGeometry.boundingBox.max.y, heldMaxY),
        'o clone segurado conserva o mesmo volume compacto com as pontas');

    material.dispose();
    heldGeometry.dispose();
    scaledCopy.dispose();
});

function blankChunk(cx, cz) {
    const volume = CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT;
    return {
        cx, cz, maxY: 0, tallGrassCount: 0, caveFeatureCount: 0, desertFeatureCount: 0,
        data: new Uint8Array(volume), skyLight: new Uint8Array(volume), blockLight: new Uint8Array(volume),
    };
}

test('o cacto colocado amostra luz externa e se atualiza quando a fonte cruza a divisa', () => {
    const chunks = new Map();
    const placed = blankChunk(0, 0), lightChunk = blankChunk(1, 0);
    const x = CHUNK_SIZE - 1, z = 8, y = 11, height = 3;
    placed.data[at(x, y - 1, z)] = ID.SAND;
    for (let dy = 0; dy < height; dy++) {
        placed.data[at(x, y + dy, z)] = ID.CACTUS;
        // O cacto é sólido; valores nestas células não podem iluminar a instância.
        placed.blockLight[at(x, y + dy, z)] = 0;
        lightChunk.blockLight[at(0, y + dy, z)] = 12;
    }
    placed.maxY = y + height - 1;
    placed.desertFeatureCount = height;
    chunks.set(chunkKey(0, 0), placed);
    chunks.set(chunkKey(1, 0), lightChunk);

    const instances = new Map(), types = new Set();
    let nextId = 0;
    const world = worldFixture({ BLOCKS, ID, hash2: () => 0, isBedBlock: () => false, online: null });
    Object.assign(world, {
        seed: 123,
        chunks,
        getChunk: (cx, cz) => chunks.get(chunkKey(cx, cz)),
        setBlock() {},
        desertFeatureAssets: {
            geometries: { cactus: new Map([[height, {}]]) },
            materials: { vegetation: {} },
            contactShadow: { geometry: {}, material: {} },
        },
        decorations: {
            hasType: type => types.has(type),
            registerType(type) { types.add(type); },
            addInstance(type, position, rotation, scale, color) {
                const id = ++nextId;
                instances.set(id, { type, position, rotation, scale, color: [...color] });
                return id;
            },
            updateInstanceColor(type, id, color) {
                const instance = instances.get(id);
                if (!instance || instance.type !== type) return false;
                instance.color = [...color];
                return true;
            },
            removeInstance(type, id) {
                assert.equal(instances.get(id)?.type, type);
                instances.delete(id);
            },
            computeBounds() {},
        },
    });

    world.refreshChunkDecorations(placed);
    const entries = world.decorationsByChunk.get(chunkKey(0, 0));
    const entry = entries.find(candidate => candidate.cactusLight);
    assert.ok(entry?.cactusLight, 'a coluna guardou os dados para o relight');
    assert.ok(entry.lightProbeChunks.has(chunkKey(1, 0)), 'a sonda registrou o chunk da face externa');
    const instance = instances.get(entry.id);
    assert.deepEqual(instance.color, [0, 12 / 15, 1],
        'a luz do vizinho ilumina o cacto, apesar das células sólidas zeradas');
    const shadowId = entry.cactusShadowId;
    assert.ok(Number.isInteger(shadowId), 'a coluna tem sombra de contato');
    assert.equal(entries.filter(candidate => candidate.type.startsWith('desert-cactus-contact-shadow')).length, 1,
        'uma coluna empilhada cria uma sombra só, na base real');
    const shadow = instances.get(shadowId);
    assert.deepEqual(shadow.position, [x + 0.5, y + CONTACT_SHADOW_OFFSET, z + 0.5]);
    assert.deepEqual(shadow.scale, [CACTUS_CONTACT_SHADOW_SIZE, CACTUS_CONTACT_SHADOW_SIZE, 1]);
    assert.deepEqual(shadow.color, [12 / 15, 12 / 15, 12 / 15],
        'a sombra responde à luz local da base');

    lightChunk.blockLight.fill(0);
    assert.equal(world.refreshDecorationLight(lightChunk), 1,
        'o chunk da fonte reilumina o cacto do outro lado da divisa');
    assert.deepEqual(instance.color, [0, 0, 1], 'a luz removida não deixa brilho residual');
    assert.deepEqual(shadow.color, [0, 0, 0], 'no breu total a sombra some sem deixar mancha preta');

    placed.skyLight[at(x, y + height, z)] = 9;
    assert.equal(world.refreshDecorationLight(placed), 1);
    assert.ok(close(instance.color[0], 9 / 15), 'a luz do topo verdadeiro não é diluída pela altura da coluna');
    assert.deepEqual(shadow.color, [0, 0, 0], 'a sombra só mede luz junto à base, não a luz do topo');
    placed.skyLight[at(x, y + height, z)] = 0;
    world.refreshDecorationLight(placed);
    assert.deepEqual(instance.color, [0, 0, 1]);

    for (let dy = 0; dy < height; dy++) lightChunk.blockLight[at(0, y + dy, z)] = 12;
    world.refreshDecorationLight(lightChunk);
    assert.deepEqual(instance.color, [0, 12 / 15, 1]);
    assert.deepEqual(shadow.color, [12 / 15, 12 / 15, 12 / 15]);
    world.markChunkDirty = () => {};
    world.unloadFar(-4, 0); // mantém o dono em cx=0 e descarrega a sonda em cx=1.
    assert.equal(world.getChunk(1, 0), undefined);
    assert.deepEqual(instance.color, [0, 0, 1],
        'descarregar o chunk amostrado também remove a luz residual do cacto');
});

test('a coluna mais alta do deserto respeita o orçamento de triângulos numa única malha', () => {
    const geometry = createDesertFeatureGeometry({ THREE, feature: 'cactus', height: 4 });
    const totalTriangles = geometry.index.count / 3;
    assert.ok(totalTriangles <= 4000, `${totalTriangles} triângulos com tronco e espinhos`);
    assert.equal(geometry.userData.cactusSpineStats.triangles, buildCactusSpineMeshData(4).triangleCount);
    assert.equal(geometry.userData.cactusSpineStats.vertexCount, geometry.attributes.position.count
        - geometry.userData.cactusSpineStats.firstVertex);
    assert.ok(geometry.getAttribute('cactusSpineFade'));
});
