import test from 'node:test';
import assert from 'node:assert/strict';
import {
    ATLAS_UV_PAD_PX,
    TILE_PX,
    atlasUV,
} from '../world-catalog.js';
import { FACES } from '../world-faces.js';
import {
    CACTUS_ATLAS_FACE_CELLS,
    cactusFacePixel,
} from '../world-cactus-textures.js';
import {
    CACTUS_COLUMN_MAX,
    CACTUS_COLUMN_MIN,
    CACTUS_SPINE_LOD_DEFAULT,
    CACTUS_SPINE_PALETTE,
    CACTUS_SPINE_ROOT_INSET,
    buildCactusSpineMeshData,
    cactusSpineSurfacePoint,
    configureCactusSpineFade,
    extractCactusSpineAnchors,
    setCactusSpineFadeRange,
} from '../src/world/world-cactus-spines.js';
import {
    createDesertFeatureDisplayGeometry,
    createDesertFeatureGeometry,
} from '../src/world/world-desert-render.js';

const EXPECTED_ANCHORS = Object.freeze({ '+Z': 26, '+X': 25, '+Y': 23, '-Z': 23, '-X': 22, '-Y': 0 });
const HEIGHT_BUDGET_TRIANGLES = 4000;
const SUPPORTED_DISPLAY_HEIGHTS = Object.freeze([1, 2, 3, 4, 5, 6]);

function cream(rgb) {
    const [r, g, b] = rgb;
    return r >= 200 && g >= 180 && b >= 150
        && r >= g && g >= b && r - g <= 40 && g - b <= 45 && r - b <= 72;
}

function axisAndSign(face, component) {
    for (let axis = 0; axis < 3; axis++) {
        if (face.dir[axis]) continue;
        if (face.corners.every(corner => corner.uv[component] === corner.pos[axis])) return { axis, sign: 1 };
        if (face.corners.every(corner => corner.uv[component] === 1 - corner.pos[axis])) return { axis, sign: -1 };
    }
    assert.fail(`No UV axis for ${face.dir.join(',')}`);
}

function uvFromSurface(face, surface, min, max) {
    const mapAxis = (component) => {
        const { axis, sign } = axisAndSign(face, component);
        const normalized = (surface[axis] - min[axis]) / (max[axis] - min[axis]);
        return sign > 0 ? normalized : 1 - normalized;
    };
    return [mapAxis(0), mapAxis(1)];
}

function atlasTexelFromFaceUV(faceUV, tile) {
    const rect = atlasUV(tile, ATLAS_UV_PAD_PX);
    const usable = TILE_PX - 2 * ATLAS_UV_PAD_PX;
    // `buildCaveBoxesGeometry` grava atlasUV(tile, 0.5) + face UV × extent;
    // descodificar esse caminho inclui o crop e a inversão do eixo V do atlas.
    const writtenU = rect.u0 + faceUV[0] * rect.uWidth;
    const writtenV = rect.v0 + faceUV[1] * rect.vHeight;
    const localU = (writtenU - rect.u0) / rect.uWidth;
    const localV = (writtenV - rect.v0) / rect.vHeight;
    return [
        ATLAS_UV_PAD_PX + localU * usable,
        TILE_PX - ATLAS_UV_PAD_PX - localV * usable,
    ];
}

function sRGBToLinear(channel) {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function edgeKey(a, b) {
    const ka = a.map(value => Number(value).toFixed(7)).join(',');
    const kb = b.map(value => Number(value).toFixed(7)).join(',');
    return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
}

function checkClosedPyramid(data, needle) {
    const edges = new Map();
    for (let triangle = 0; triangle < needle.triangleCount; triangle++) {
        const points = [];
        for (let vertex = 0; vertex < 3; vertex++) {
            const start = (needle.vertexStart + triangle * 3 + vertex) * 3;
            points.push([...data.positions.slice(start, start + 3)]);
        }
        assert.equal(new Set(points.map(point => point.map(n => n.toFixed(7)).join(','))).size, 3,
            'each triangular face has nonzero area');
        for (let edge = 0; edge < 3; edge++) {
            const key = edgeKey(points[edge], points[(edge + 1) % 3]);
            edges.set(key, (edges.get(key) ?? 0) + 1);
        }
    }
    assert.equal(edges.size, 6, 'a triangular pyramid has six distinct closed edges');
    assert.ok([...edges.values()].every(count => count === 2), 'every edge belongs to exactly two faces');
}

test('anchors come deterministically from every cream areola in the original six-face sheet', () => {
    const faceNames = new Set(CACTUS_ATLAS_FACE_CELLS.map(cell => cell.face));
    assert.deepEqual([...faceNames].sort(), ['+X', '+Y', '+Z', '-X', '-Y', '-Z']);
    for (const cell of CACTUS_ATLAS_FACE_CELLS) {
        const anchors = extractCactusSpineAnchors(cell.face);
        assert.equal(anchors.length, EXPECTED_ANCHORS[cell.face], `${cell.face}: component count matches the original PNG`);
        assert.deepEqual(anchors, extractCactusSpineAnchors(cell.face), `${cell.face}: extraction is stable`);
        for (const anchor of anchors) {
            assert.equal(anchor.face, cell.face);
            assert.ok(anchor.pixelCount >= 1 && anchor.pixelCount <= 4);
            assert.ok(anchor.px >= 0.5 && anchor.px <= 31.5);
            assert.ok(anchor.py >= 0.5 && anchor.py <= 31.5);
            assert.ok(anchor.pixels.every(([x, y]) => cream(cactusFacePixel(cell.face, x, y))),
                `${cell.face} anchor contains only cream source texels`);
        }
    }
});

test('all generated roots map through real face orientation, UV flip, atlas crop and narrowed stem', () => {
    const mesh = buildCactusSpineMeshData(4);
    const tileForFace = new Map(CACTUS_ATLAS_FACE_CELLS.map(cell => [cell.face, cell.tile]));
    const faceForName = name => FACES.find(face => {
        const [x, y, z] = face.dir;
        return (x ? `${x > 0 ? '+' : '-'}X` : y ? `${y > 0 ? '+' : '-'}Y` : `${z > 0 ? '+' : '-'}Z`) === name;
    });
    let maxTexelError = 0;
    const segmentBounds = segment => ({
        min: [CACTUS_COLUMN_MIN[0], segment, CACTUS_COLUMN_MIN[2]],
        max: [CACTUS_COLUMN_MAX[0], segment + 1, CACTUS_COLUMN_MAX[2]],
    });

    for (const root of mesh.roots) {
        const face = faceForName(root.face);
        const bounds = segmentBounds(root.segment);
        const mapped = cactusSpineSurfacePoint(root.face, root.px, root.py, root.segment, bounds);
        const uv = uvFromSurface(face, mapped.point, bounds.min, bounds.max);
        const texel = atlasTexelFromFaceUV(uv, tileForFace.get(root.face));
        const error = Math.hypot(texel[0] - root.px, texel[1] - root.py);
        maxTexelError = Math.max(maxTexelError, error);
        assert.ok(error <= 0.5 + 1e-7,
            `${root.face} root is ${error.toFixed(6)} texels from its source areola`);

        assert.deepEqual(root.normal, face.dir, `${root.face}: face normal comes from FACES`);
        assert.ok(Math.abs(mapped.point[0] - root.surface[0]) < 1e-12);
        assert.ok(Math.abs(mapped.point[1] - root.surface[1]) < 1e-12);
        assert.ok(Math.abs(mapped.point[2] - root.surface[2]) < 1e-12);
        assert.ok(root.surface[0] >= CACTUS_COLUMN_MIN[0] - 1e-9 && root.surface[0] <= CACTUS_COLUMN_MAX[0] + 1e-9);
        assert.ok(root.surface[2] >= CACTUS_COLUMN_MIN[2] - 1e-9 && root.surface[2] <= CACTUS_COLUMN_MAX[2] + 1e-9);
        assert.ok(root.surface[1] >= root.segment - 1e-9 && root.surface[1] <= root.segment + 1 + 1e-9);
        const inset = (root.surface[0] - root.root[0]) * root.normal[0]
            + (root.surface[1] - root.root[1]) * root.normal[1]
            + (root.surface[2] - root.root[2]) * root.normal[2];
        assert.ok(Math.abs(inset - CACTUS_SPINE_ROOT_INSET) < 1e-12);
        assert.ok(inset >= 0.003 && inset <= 0.005, 'needle roots are embedded in the stem');
    }
    assert.ok(maxTexelError <= 0.5, `maximum measured anchor error ${maxTexelError}`);
    assert.ok(mesh.roots.every(root => root.face !== '-Y'), 'the cream-free bottom tile has no 3D needles');
});

test('spines are closed, thin, tapered three-sided tufts within the requested silhouette bounds', () => {
    const mesh = buildCactusSpineMeshData(4);
    const tuftCounts = new Map();
    for (const needle of mesh.roots) {
        assert.ok(needle.baseWidth >= 0.007 && needle.baseWidth <= 0.012,
            `base width ${needle.baseWidth} is in block units`);
        assert.ok(needle.length >= 0.042 && needle.length <= 0.088,
            `needle length ${needle.length} is in block units`);
        assert.ok(needle.apexRadius <= 0.0012, 'tip is effectively pointed');
        assert.equal(needle.triangleCount, 4, 'each closed triangular needle has a four-triangle budget');
        assert.equal(needle.vertexCount, 12);
        assert.equal(needle.baseRing.length, 3, 'three-sided base');
        const group = `${needle.face}:${needle.segment}:${needle.clusterIndex}`;
        tuftCounts.set(group, (tuftCounts.get(group) ?? 0) + 1);
        checkClosedPyramid(mesh, needle);
    }
    assert.ok([...tuftCounts.values()].every(count => count === 2 || count === 3),
        'every areola is represented by a deterministic two- or three-needle tuft');
});

test('geometry generation and the seeded tuft layout are byte-for-byte deterministic', () => {
    const first = buildCactusSpineMeshData(4);
    const second = buildCactusSpineMeshData(4);
    for (const attribute of ['positions', 'normals', 'uvs', 'colors', 'caveOwnLight', 'cactusSpineFade', 'indices']) {
        assert.deepEqual(first[attribute], second[attribute], `${attribute} is reproducible`);
    }
    assert.deepEqual(first.roots, second.roots);
    assert.equal(first.anchorCount, 407);
    assert.equal(first.triangleCount, 3716);
});

test('muted straw/ivory palette stays warm and maps to linear vertex colors', () => {
    const paletteEntries = Object.entries(CACTUS_SPINE_PALETTE);
    assert.deepEqual(paletteEntries.map(([name]) => name), ['base', 'body', 'tip']);
    for (const [name, color] of paletteEntries) {
        assert.equal(color.length, 3);
        assert.ok(color.every(channel => channel >= 150 && channel <= 240), `${name} avoids black and pure white`);
        assert.ok(color[0] >= color[1] && color[1] >= color[2], `${name} is warm straw/ivory, not green`);
        assert.ok(color[0] - color[2] <= 70, `${name} stays muted`);
    }
    const expected = new Set(paletteEntries.map(([, color]) => color.map(sRGBToLinear).map(value => value.toFixed(6)).join(',')));
    const mesh = buildCactusSpineMeshData(1);
    const actual = new Set();
    for (let offset = 0; offset < mesh.colors.length; offset += 3) {
        const color = [...mesh.colors.slice(offset, offset + 3)];
        assert.ok(color.every(channel => Number.isFinite(channel) && channel >= 0 && channel <= 1));
        actual.add(color.map(value => value.toFixed(6)).join(','));
    }
    assert.deepEqual(actual, expected, 'the merged vertex buffer contains only the intentional straw/ivory palette');
});

test('merged mesh stays inside the triangle budget through the tallest displayed cactus', () => {
    for (const height of SUPPORTED_DISPLAY_HEIGHTS) {
        const mesh = buildCactusSpineMeshData(height);
        assert.equal(mesh.triangleCount, mesh.roots.length * 4);
        assert.ok(mesh.triangleCount < 6000, `height ${height}: ${mesh.triangleCount} triangles`);
    }
    const worldTallest = buildCactusSpineMeshData(4);
    assert.ok(worldTallest.triangleCount <= HEIGHT_BUDGET_TRIANGLES,
        `${worldTallest.triangleCount} <= ${HEIGHT_BUDGET_TRIANGLES} triangles at four blocks`);
});

class MockAttribute {
    constructor(array, itemSize) {
        this.array = array instanceof Float32Array ? array : Float32Array.from(array);
        this.itemSize = itemSize;
        this.count = this.array.length / itemSize;
    }
}
class MockGeometry {
    constructor() { this.attributes = {}; this.index = null; this.userData = {}; }
    setAttribute(name, value) { this.attributes[name] = value; return this; }
    getAttribute(name) { return this.attributes[name]; }
    setIndex(indices) { this.index = { array: Uint32Array.from(indices) }; return this; }
    getIndex() { return this.index; }
    computeBoundingBox() { return this; }
    computeBoundingSphere() { return this; }
    clone() {
        const copy = new MockGeometry();
        for (const [name, attribute] of Object.entries(this.attributes)) {
            copy.setAttribute(name, new MockAttribute(attribute.array.slice(), attribute.itemSize));
        }
        copy.index = this.index ? { array: this.index.array.slice() } : null;
        copy.userData = { ...this.userData };
        return copy;
    }
    scale() { return this; }
}

const MockTHREE = Object.freeze({ BufferGeometry: MockGeometry, Float32BufferAttribute: MockAttribute });

test('world, held, dropped and crafting cactus displays share one merged spine geometry', () => {
    const height = 4;
    const worldGeometry = createDesertFeatureGeometry({ THREE: MockTHREE, feature: 'cactus', height });
    const stats = worldGeometry.userData.cactusSpineStats;
    assert.ok(stats && stats.needles > 0);
    assert.equal(stats.triangles, buildCactusSpineMeshData(height).triangleCount);
    for (const [name, attribute] of Object.entries(worldGeometry.attributes)) {
        if (name === 'position') continue;
        assert.equal(attribute.count, worldGeometry.getAttribute('position').count, `${name} shares merged vertices`);
    }
    const displayGeometry = createDesertFeatureDisplayGeometry({
        THREE: MockTHREE, feature: 'cactus', height: 1, scale: 0.42,
    });
    assert.notEqual(displayGeometry, createDesertFeatureGeometry({ THREE: MockTHREE, feature: 'cactus', height: 1 }));
    assert.ok(displayGeometry.userData.cactusSpineStats.needles > 0, 'scaled display copy keeps its 3D spines');
    assert.equal(displayGeometry.getAttribute('cactusSpineFade').count, displayGeometry.getAttribute('position').count);
});

test('distance fade modifies only the marked spine vertices and exposes adjustable LOD', () => {
    const material = {
        onBeforeCompile: null,
        customProgramCacheKey: () => 'feature-material',
        userData: {},
    };
    configureCactusSpineFade(material);
    assert.deepEqual(material.userData.cactusSpineFadeRange, CACTUS_SPINE_LOD_DEFAULT);
    assert.match(material.customProgramCacheKey(), /cactus-spine-fade-v1/);
    const shader = {
        uniforms: {},
        vertexShader: '#include <common>\nvoid main(){\n#include <project_vertex>\n}',
        fragmentShader: '#include <common>\nvoid main(){\n#include <color_fragment>\n}',
    };
    material.onBeforeCompile(shader);
    assert.equal(shader.uniforms.uCactusSpineFadeNear.value, CACTUS_SPINE_LOD_DEFAULT.near);
    assert.equal(shader.uniforms.uCactusSpineFadeFar.value, CACTUS_SPINE_LOD_DEFAULT.far);
    assert.match(shader.vertexShader, /attribute float cactusSpineFade/);
    assert.match(shader.vertexShader, /vCactusSpineViewDistance = length\(mvPosition\.xyz\)/);
    assert.match(shader.fragmentShader, /if \(vCactusSpineFade > 0\.5\)/);
    assert.match(shader.fragmentShader, /discard/);
    assert.deepEqual(setCactusSpineFadeRange(material, 18, 37), { near: 18, far: 37 });
    assert.equal(shader.uniforms.uCactusSpineFadeNear.value, 18, 'range changes do not need a new geometry or shader');
});
