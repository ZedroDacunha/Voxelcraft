// Espinhos 3D do cacto: cada raiz é extraída dos agrupamentos creme da folha
// original 3×2 e convertida com a mesma projeção UV das caixas do mundo.
//
// O fallback RGB de `world-cactus-textures.js` é amostrado do PNG 1248×832 a
// cada 13 px (offset 6), exatamente como `createAtlasTexture`; por isso a
// extração também é idêntica em Node, sem Image, canvas ou WebGL.
import { CACTUS_ATLAS_FACE_CELLS, cactusFacePixel } from '../../world-cactus-textures.js';
import { ATLAS_UV_PAD_PX, TILE_PX, atlasUV } from '../../world-catalog.js';
import { FACES } from '../../world-faces.js';
import { hash2 } from '../../world-math.js';

// Pegada já usada pelo cacto do mundo. Não altera volume, altura, colisão ou dano.
export const CACTUS_COLUMN_MIN = Object.freeze([0.29, 0, 0.29]);
export const CACTUS_COLUMN_MAX = Object.freeze([0.71, 1, 0.71]);

export const CACTUS_SPINE_ROOT_INSET = 0.004;
export const CACTUS_SPINE_PALETTE = Object.freeze({
    base: Object.freeze([190, 177, 151]), // #beb197 — palha sombreada
    body: Object.freeze([218, 204, 174]), // #daccae — palha clara
    tip: Object.freeze([235, 221, 194]),  // #ebddc2 — marfim quente, sem branco puro
});
export const CACTUS_SPINE_LOD_DEFAULT = Object.freeze({ near: 24, far: 42 });

export const CACTUS_SPINE_FACE_ORDER = Object.freeze(['+Z', '+X', '-Z', '-X', '+Y']);
const FACE_BY_NAME = new Map(FACES.map(face => [faceName(face.dir), face]));
const TILE_BY_FACE = new Map(CACTUS_ATLAS_FACE_CELLS.map(cell => [cell.face, cell.tile]));
const FACE_INDEX = new Map(CACTUS_SPINE_FACE_ORDER.map((face, index) => [face, index]));
const ANCHOR_CACHE = new Map();
const TAU = Math.PI * 2;

function faceName(dir) {
    if (dir[0]) return dir[0] > 0 ? '+X' : '-X';
    if (dir[1]) return dir[1] > 0 ? '+Y' : '-Y';
    return dir[2] > 0 ? '+Z' : '-Z';
}

function ivoryPixel(rgb) {
    const [r, g, b] = rgb;
    // Creme de baixa saturação: exclui os brilhos verdes das costelas e as
    // sombras oliva, sem depender de um único valor RGB exato do PNG.
    return r >= 200 && g >= 180 && b >= 150
        && r >= g && g >= b && r - g <= 40 && g - b <= 45 && r - b <= 72;
}

/**
 * Centros sub-pixel dos componentes creme 8-conectados da face real (32×32).
 * `px`/`py` usam coordenadas de texel com origem no canto superior esquerdo;
 * cada pixel contribui pelo seu centro (x + 0,5, y + 0,5).
 */
export function extractCactusSpineAnchors(faceNameValue) {
    if (ANCHOR_CACHE.has(faceNameValue)) return ANCHOR_CACHE.get(faceNameValue);
    if (!TILE_BY_FACE.has(faceNameValue)) return Object.freeze([]);

    const mask = new Uint8Array(TILE_PX * TILE_PX);
    for (let y = 0; y < TILE_PX; y++) for (let x = 0; x < TILE_PX; x++) {
        mask[y * TILE_PX + x] = ivoryPixel(cactusFacePixel(faceNameValue, x, y)) ? 1 : 0;
    }
    const visited = new Uint8Array(mask.length);
    const components = [];
    const queue = [];
    const pixels = [];

    for (let y = 0; y < TILE_PX; y++) for (let x = 0; x < TILE_PX; x++) {
        const start = y * TILE_PX + x;
        if (!mask[start] || visited[start]) continue;
        queue.length = 0;
        pixels.length = 0;
        queue.push(start);
        visited[start] = 1;
        for (let head = 0; head < queue.length; head++) {
            const index = queue[head];
            const px = index % TILE_PX;
            const py = Math.floor(index / TILE_PX);
            pixels.push([px, py]);
            for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
                if (dx === 0 && dy === 0) continue;
                const nx = px + dx, ny = py + dy;
                if (nx < 0 || nx >= TILE_PX || ny < 0 || ny >= TILE_PX) continue;
                const next = ny * TILE_PX + nx;
                if (!mask[next] || visited[next]) continue;
                visited[next] = 1;
                queue.push(next);
            }
        }

        let centerX = 0, centerY = 0;
        for (const [px, py] of pixels) { centerX += px + 0.5; centerY += py + 0.5; }
        centerX /= pixels.length;
        centerY /= pixels.length;
        let sample = pixels[0], sampleDistance = Infinity;
        const componentPixels = pixels.map(pixel => Object.freeze(pixel.slice()));
        for (const pixel of pixels) {
            const dx = pixel[0] + 0.5 - centerX, dy = pixel[1] + 0.5 - centerY;
            const distance = dx * dx + dy * dy;
            if (distance < sampleDistance) { sample = pixel; sampleDistance = distance; }
        }
        components.push(Object.freeze({
            face: faceNameValue,
            px: centerX,
            py: centerY,
            pixelCount: pixels.length,
            pixels: Object.freeze(componentPixels),
            sampleX: sample[0],
            sampleY: sample[1],
        }));
    }

    components.sort((a, b) => a.py - b.py || a.px - b.px);
    const result = Object.freeze(components);
    ANCHOR_CACHE.set(faceNameValue, result);
    return result;
}

function uvAxis(face, component) {
    for (let axis = 0; axis < 3; axis++) {
        if (face.dir[axis] !== 0) continue;
        if (face.corners.every(corner => corner.uv[component] === corner.pos[axis])) {
            return Object.freeze({ axis, sign: 1 });
        }
        if (face.corners.every(corner => corner.uv[component] === 1 - corner.pos[axis])) {
            return Object.freeze({ axis, sign: -1 });
        }
    }
    throw new Error(`Não foi possível derivar o eixo UV da face ${faceName(face.dir)}.`);
}

const FACE_UV = new Map([...FACE_BY_NAME].map(([name, face]) => [name, Object.freeze({
    face,
    u: uvAxis(face, 0),
    v: uvAxis(face, 1),
    normalAxis: face.dir.findIndex(component => component !== 0),
})]));

function unitAxis(axis, sign) {
    const vector = [0, 0, 0];
    vector[axis] = sign;
    return vector;
}

/**
 * Converte o centroide de textura na posição da superfície usando a tabela
 * `FACES` do renderizador: inclui flipY, sinal de cada face e dimensões reais
 * da caixa. `bounds` é a caixa do segmento (ou a própria coluna, por padrão).
 */
export function cactusSpineSurfacePoint(faceNameValue, px, py, segment = 0, bounds = null) {
    const layout = FACE_UV.get(faceNameValue);
    if (!layout) throw new RangeError(`Face de espinho inválida: ${faceNameValue}`);
    const min = bounds?.min ?? [CACTUS_COLUMN_MIN[0], segment, CACTUS_COLUMN_MIN[2]];
    const max = bounds?.max ?? [CACTUS_COLUMN_MAX[0], segment + 1, CACTUS_COLUMN_MAX[2]];
    // `buildCaveBoxesGeometry` usa o mesmo recuo nos quatro lados do tile;
    // inverter a interpolação (não assumir divisão por 32) mantém a raiz no
    // centroide real mesmo com o crop anti-vazamento de meio texel.
    const usableTexels = TILE_PX - 2 * ATLAS_UV_PAD_PX;
    const u = Math.max(0, Math.min(1, (px - ATLAS_UV_PAD_PX) / usableTexels));
    // O PNG/canvas começa no topo; FACES.v cresce do fundo para cima.
    const v = Math.max(0, Math.min(1,
        (TILE_PX - ATLAS_UV_PAD_PX - py) / usableTexels));
    const normalized = [0, 0, 0];
    normalized[layout.u.axis] = layout.u.sign > 0 ? u : 1 - u;
    normalized[layout.v.axis] = layout.v.sign > 0 ? v : 1 - v;
    normalized[layout.normalAxis] = layout.face.dir[layout.normalAxis] > 0 ? 1 : 0;
    const point = normalized.map((value, axis) => min[axis] + value * (max[axis] - min[axis]));
    return {
        face: faceNameValue,
        u,
        v,
        normalized,
        point,
        normal: layout.face.dir.slice(),
        uAxis: unitAxis(layout.u.axis, layout.u.sign),
        vAxis: unitAxis(layout.v.axis, layout.v.sign),
        min: min.slice(),
        max: max.slice(),
    };
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
];
const length = vector => Math.hypot(vector[0], vector[1], vector[2]);
const normalize = vector => {
    const size = length(vector);
    return size > 1e-12 ? vector.map(value => value / size) : [0, 0, 0];
};
const addScaled = (a, b, scale) => [a[0] + b[0] * scale, a[1] + b[1] * scale, a[2] + b[2] * scale];
const toRadians = degrees => degrees * Math.PI / 180;
const clampHeight = value => Math.max(1, Math.min(32, Math.floor(Number(value) || 1)));
const modelToGeometry = point => [point[0] - 0.5, point[1], point[2] - 0.5];
const colorUnit = color => color.map(channel => {
    const srgb = channel / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
});

function deterministic(anchor, segment, needle, salt) {
    const x = Math.round(anchor.px * 1024);
    const y = Math.round(anchor.py * 1024);
    const seed = 37931 + FACE_INDEX.get(anchor.face) * 104729 + segment * 7919 + needle * 131 + salt;
    return hash2(x, y, seed);
}

function orientTriangle(a, b, c, expected) {
    const points = [a, b, c];
    let normal = normalize(cross(
        [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
        [c[0] - a[0], c[1] - a[1], c[2] - a[2]],
    ));
    let reversed = false;
    if (dot(normal, expected) < 0) {
        [points[1], points[2]] = [points[2], points[1]];
        normal = normal.map(value => -value);
        reversed = true;
    }
    return { points, normal, reversed };
}

function projectOnPlane(vector, normal) {
    return [
        vector[0] - normal[0] * dot(vector, normal),
        vector[1] - normal[1] * dot(vector, normal),
        vector[2] - normal[2] * dot(vector, normal),
    ];
}

function needleCount(anchor) {
    // Cada areola recebe um tufo visível de duas agulhas; manchas de três ou
    // mais texels suportam uma terceira sem ultrapassar o orçamento da coluna.
    return anchor.pixelCount >= 3 ? 3 : 2;
}

function paletteForRing(palette) { return colorUnit(CACTUS_SPINE_PALETTE[palette]); }

function buildNeedle(data, anchor, segment, needleKind, needleIndex, frame) {
    const central = needleKind === 'central';
    const variation = deterministic(anchor, segment, needleIndex, 11);
    const baseRadius = central
        ? 0.00445 + deterministic(anchor, segment, needleIndex, 17) * 0.00035
        : 0.00365 + deterministic(anchor, segment, needleIndex, 23) * 0.00025;
    const spikeLength = central
        ? 0.069 + variation * 0.019
        : 0.042 + variation * 0.022;
    const normal = frame.normal;
    const up = frame.up;
    const side = frame.side;
    const tilt = toRadians((central ? 7 : 4) + deterministic(anchor, segment, needleIndex, 29) * 6);
    let axis;
    if (central) {
        axis = normalize(addScaled(normal.map(value => value * Math.cos(tilt)), up, Math.sin(tilt)));
    } else {
        const fanDegrees = 16 + deterministic(anchor, segment, needleIndex, 31) * 10;
        const fan = toRadians(fanDegrees) * (needleKind === 'lateral-left' ? -1 : 1);
        const horizontal = Math.cos(tilt);
        axis = normalize([
            normal[0] * Math.cos(fan) * horizontal + side[0] * Math.sin(fan) + up[0] * Math.sin(tilt),
            normal[1] * Math.cos(fan) * horizontal + side[1] * Math.sin(fan) + up[1] * Math.sin(tilt),
            normal[2] * Math.cos(fan) * horizontal + side[2] * Math.sin(fan) + up[2] * Math.sin(tilt),
        ]);
    }

    const root = frame.surface.map((value, axisIndex) => value - normal[axisIndex] * CACTUS_SPINE_ROOT_INSET);
    const reference = projectOnPlane(frame.uAxis, axis);
    const basisU = normalize(length(reference) > 1e-8 ? reference : projectOnPlane(frame.vAxis, axis));
    const basisV = normalize(cross(axis, basisU));
    const phase = deterministic(anchor, segment, needleIndex, 37) * TAU;
    const baseRing = [];
    for (let sideIndex = 0; sideIndex < 3; sideIndex++) {
        const angle = phase + sideIndex * TAU / 3;
        const radial = [
            basisU[0] * Math.cos(angle) + basisV[0] * Math.sin(angle),
            basisU[1] * Math.cos(angle) + basisV[1] * Math.sin(angle),
            basisU[2] * Math.cos(angle) + basisV[2] * Math.sin(angle),
        ];
        baseRing.push(addScaled(root, radial, baseRadius));
    }
    const tip = addScaled(root, axis, spikeLength);
    const baseColor = paletteForRing('base');
    const bodyColor = paletteForRing('body');
    const tipColor = paletteForRing('tip');
    const uvRect = atlasUV(TILE_BY_FACE.get(anchor.face));
    const uv = [
        uvRect.u0 + (anchor.sampleX + 0.5) / TILE_PX * uvRect.uWidth,
        uvRect.v0 + (1 - (anchor.sampleY + 0.5) / TILE_PX) * uvRect.vHeight,
    ];
    const vertexStart = data.positions.length / 3;
    const triangleStart = data.indices.length / 3;
    const push = (points, colors, expected) => {
        const oriented = orientTriangle(points[0], points[1], points[2], expected);
        const vertexColors = oriented.reversed ? [colors[0], colors[2], colors[1]] : colors;
        for (let vertex = 0; vertex < 3; vertex++) {
            const point = modelToGeometry(oriented.points[vertex]);
            data.positions.push(...point);
            data.normals.push(...oriented.normal);
            data.uvs.push(...uv);
            data.colors.push(...vertexColors[vertex]);
            data.caveOwnLight.push(0);
            data.cactusSpineFade.push(1);
            data.indices.push(data.indices.length);
        }
    };
    const outwardAt = points => {
        const center = [
            (points[0][0] + points[1][0] + points[2][0]) / 3,
            (points[0][1] + points[1][1] + points[2][1]) / 3,
            (points[0][2] + points[1][2] + points[2][2]) / 3,
        ];
        const fromRoot = [center[0] - root[0], center[1] - root[1], center[2] - root[2]];
        const axisPoint = addScaled(root, axis, dot(fromRoot, axis));
        return normalize([center[0] - axisPoint[0], center[1] - axisPoint[1], center[2] - axisPoint[2]]);
    };

    // Um cap triangular e três faces laterais: pirâmide de três lados, fechada,
    // com ápice matemático e só quatro triângulos por agulha.
    push([baseRing[0], baseRing[2], baseRing[1]], [baseColor, baseColor, baseColor], normal.map(value => -value));
    for (let sideIndex = 0; sideIndex < 3; sideIndex++) {
        const next = (sideIndex + 1) % 3;
        const face = [baseRing[sideIndex], baseRing[next], tip];
        push(face, [baseColor, bodyColor, tipColor], outwardAt(face));
    }

    data.roots.push(Object.freeze({
        face: anchor.face,
        tile: TILE_BY_FACE.get(anchor.face),
        segment,
        clusterIndex: anchor.clusterIndex,
        pixelCount: anchor.pixelCount,
        px: anchor.px,
        py: anchor.py,
        sampleX: anchor.sampleX,
        sampleY: anchor.sampleY,
        kind: needleKind,
        surface: frame.surface.slice(),
        root: root.slice(),
        normal: normal.slice(),
        axis: axis.slice(),
        length: spikeLength,
        rootInset: CACTUS_SPINE_ROOT_INSET,
        baseRadius,
        baseWidth: baseRadius * 2,
        apexRadius: 0,
        baseRing: baseRing.map(point => point.slice()),
        tip: tip.slice(),
        uv: uv.slice(),
        vertexStart,
        vertexCount: data.positions.length / 3 - vertexStart,
        triangleStart,
        triangleCount: data.indices.length / 3 - triangleStart,
    }));
}

function frameForAnchor(anchor, segment, bounds) {
    const mapped = cactusSpineSurfacePoint(anchor.face, anchor.px, anchor.py, segment, bounds);
    const normal = mapped.normal;
    let up, side;
    if (anchor.face === '+Y') {
        const centerX = (mapped.min[0] + mapped.max[0]) * 0.5;
        const centerZ = (mapped.min[2] + mapped.max[2]) * 0.5;
        up = normalize([mapped.point[0] - centerX, 0, mapped.point[2] - centerZ]);
        if (length(up) < 1e-8) up = normalize(mapped.uAxis);
        side = normalize(cross(normal, up));
    } else {
        up = [0, 1, 0];
        side = normalize(mapped.uAxis);
    }
    return {
        surface: mapped.point,
        normal,
        up,
        side,
        uAxis: mapped.uAxis,
        vAxis: mapped.vAxis,
    };
}

/**
 * Deterministic cone buffers for one cactus column. Each visible side face gets
 * one root per cream cluster on every segment; +Y gets its own roots only on the
 * terminal segment. Each areola gets a deterministic two-needle tuft; clusters
 * of three or more texels get a third needle.
 */
export function buildCactusSpineMeshData(height = 1) {
    const h = clampHeight(height);
    const data = { positions: [], normals: [], uvs: [], colors: [], caveOwnLight: [], cactusSpineFade: [], indices: [], roots: [] };
    for (let segment = 0; segment < h; segment++) {
        const bounds = {
            min: [CACTUS_COLUMN_MIN[0], segment, CACTUS_COLUMN_MIN[2]],
            max: [CACTUS_COLUMN_MAX[0], segment + 1, CACTUS_COLUMN_MAX[2]],
        };
        for (const face of CACTUS_SPINE_FACE_ORDER) {
            if (face === '+Y' && segment !== h - 1) continue;
            const anchors = extractCactusSpineAnchors(face);
            for (let clusterIndex = 0; clusterIndex < anchors.length; clusterIndex++) {
                const anchor = { ...anchors[clusterIndex], clusterIndex };
                const frame = frameForAnchor(anchor, segment, bounds);
                const count = needleCount(anchor);
                const kinds = count === 2
                    ? ['central', deterministic(anchor, segment, 1, 43) < 0.5 ? 'lateral-left' : 'lateral-right']
                    : ['central', 'lateral-left', 'lateral-right'];
                for (let needleIndex = 0; needleIndex < kinds.length; needleIndex++) {
                    buildNeedle(data, anchor, segment, kinds[needleIndex], needleIndex, frame);
                }
            }
        }
    }
    return Object.freeze({
        positions: Float32Array.from(data.positions),
        normals: Float32Array.from(data.normals),
        uvs: Float32Array.from(data.uvs),
        colors: Float32Array.from(data.colors),
        caveOwnLight: Float32Array.from(data.caveOwnLight),
        cactusSpineFade: Float32Array.from(data.cactusSpineFade),
        indices: Uint32Array.from(data.indices),
        roots: Object.freeze(data.roots.slice()),
        triangleCount: data.indices.length / 3,
        anchorCount: new Set(data.roots.map(root => `${root.face}:${root.segment}:${root.px}:${root.py}`)).size,
    });
}

/** Acrescenta agulhas na malha existente: um BufferGeometry por porte, nunca Mesh por espinho. */
export function appendCactusSpinesToGeometry(THREE, geometry, height = 1) {
    if (geometry.userData?.cactusSpineStats) return geometry;
    const data = buildCactusSpineMeshData(height);
    const position = geometry.getAttribute('position');
    const bodyVertices = position.count;
    const combine = (attribute, extra, itemSize) => {
        const current = geometry.getAttribute(attribute);
        const base = current ? current.array : new Float32Array(bodyVertices * itemSize);
        const merged = new Float32Array(base.length + extra.length);
        merged.set(base);
        merged.set(extra, base.length);
        geometry.setAttribute(attribute, new THREE.Float32BufferAttribute(merged, itemSize));
    };
    combine('position', data.positions, 3);
    combine('normal', data.normals, 3);
    combine('uv', data.uvs, 2);
    combine('color', data.colors, 3);
    combine('caveOwnLight', data.caveOwnLight, 1);
    combine('cactusSpineFade', data.cactusSpineFade, 1);

    const oldIndex = geometry.getIndex();
    const indices = oldIndex ? Array.from(oldIndex.array) : [];
    for (const index of data.indices) indices.push(bodyVertices + index);
    geometry.setIndex(indices);
    geometry.userData.cactusSpineStats = Object.freeze({
        anchors: data.anchorCount,
        needles: data.roots.length,
        triangles: data.triangleCount,
        firstVertex: bodyVertices,
        vertexCount: data.positions.length / 3,
    });
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return geometry;
}

function checkedFadeRange(near, far) {
    const start = Math.max(0, Number(near));
    const end = Math.max(0, Number(far));
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
        throw new RangeError('O fim do fade dos espinhos precisa ser maior que o início.');
    }
    return { near: start, far: end };
}

/** Fade de cobertura em espaço de tela; só atinge vértices marcados como espinho. */
export function configureCactusSpineFade(material, { near = CACTUS_SPINE_LOD_DEFAULT.near, far = CACTUS_SPINE_LOD_DEFAULT.far } = {}) {
    if (!material) throw new TypeError('configureCactusSpineFade precisa de um material.');
    const range = checkedFadeRange(near, far);
    const compile = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    material.userData ??= {};
    material.userData.cactusSpineFadeRange = range;
    material.customProgramCacheKey = () => `${key}-cactus-spine-fade-v1`;
    material.onBeforeCompile = function (shader, renderer) {
        compile?.call(this, shader, renderer);
        const current = this.userData.cactusSpineFadeRange;
        shader.uniforms.uCactusSpineFadeNear = { value: current.near };
        shader.uniforms.uCactusSpineFadeFar = { value: current.far };
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', '#include <common>\nattribute float cactusSpineFade;\nvarying float vCactusSpineFade;\nvarying float vCactusSpineViewDistance;')
            .replace('#include <project_vertex>', '#include <project_vertex>\nvCactusSpineFade = cactusSpineFade;\nvCactusSpineViewDistance = length(mvPosition.xyz);');
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', '#include <common>\nvarying float vCactusSpineFade;\nvarying float vCactusSpineViewDistance;\nuniform float uCactusSpineFadeNear;\nuniform float uCactusSpineFadeFar;')
            .replace('#include <color_fragment>', `#include <color_fragment>
                if (vCactusSpineFade > 0.5) {
                    float cactusSpineCoverage = 1.0 - smoothstep(uCactusSpineFadeNear, uCactusSpineFadeFar, vCactusSpineViewDistance);
                    float cactusSpineNoise = fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453);
                    if (cactusSpineNoise > cactusSpineCoverage) discard;
                }`);
        this.userData.cactusSpineFadeShader = shader;
    };
    return material;
}

/** Atualiza a faixa sem recompilar o programa (uniforms por material). */
export function setCactusSpineFadeRange(material, near, far) {
    const range = checkedFadeRange(near, far);
    if (!material?.userData) throw new TypeError('O material não possui a configuração LOD dos espinhos.');
    material.userData.cactusSpineFadeRange = range;
    const shader = material.userData.cactusSpineFadeShader;
    if (shader?.uniforms?.uCactusSpineFadeNear && shader?.uniforms?.uCactusSpineFadeFar) {
        shader.uniforms.uCactusSpineFadeNear.value = range.near;
        shader.uniforms.uCactusSpineFadeFar.value = range.far;
    }
    return range;
}
