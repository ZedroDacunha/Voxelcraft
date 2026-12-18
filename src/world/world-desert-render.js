// Geometrias e material dos cactos/arbustos do deserto. A lógica que escolhe
// onde nascem permanece em world-desert.js, puro e serializável no Worker.
import { TILE } from '../../world-catalog.js';
import { createCactusContactShadowAssets } from '../../world-contact-shadows.js';
import { buildCaveBoxesGeometry, createCaveFeatureMaterial } from './world-cave-features-render.js';

const geometryCache = new WeakMap();

const CACTUS_TILES = Object.freeze({
    top: TILE.CACTUS_TOP, side: TILE.CACTUS, bottom: TILE.CACTUS_BOTTOM,
    directional: Object.freeze({
        '+Z': TILE.CACTUS, '+X': TILE.CACTUS_SIDE_X_POS, '+Y': TILE.CACTUS_TOP,
        '-Z': TILE.CACTUS_SIDE_Z_NEG, '-X': TILE.CACTUS_SIDE_X_NEG, '-Y': TILE.CACTUS_BOTTOM,
    }),
});
const BUSH_TILES = Object.freeze({ top: TILE.DRY_BUSH, side: TILE.DRY_BUSH, bottom: TILE.DRY_BUSH });
// O atlas já desenha os espinhos em pixel art. Cada face usa um texel claro do
// seu próprio tile direcional, sem introduzir outra paleta ou alterar o PNG.
const CACTUS_THORN_UV_PIXELS = Object.freeze({
    '+X': Object.freeze([6, 2]), '-X': Object.freeze([25, 2]),
    '+Z': Object.freeze([6, 2]), '-Z': Object.freeze([25, 2]),
    '+Y': Object.freeze([15, 2]), '-Y': Object.freeze([15, 2]),
});
const CACTUS_STEM_MIN = Object.freeze([0.29, 0, 0.29]);
const CACTUS_STEM_MAX = Object.freeze([0.71, 1, 0.71]);

function cacheFor(THREE) {
    let cache = geometryCache.get(THREE);
    if (!cache) { cache = new Map(); geometryCache.set(THREE, cache); }
    return cache;
}

function addCactusThorns(boxes, segment) {
    // Dois espinhos curtos por lado e por segmento. A posição alterna a cada
    // bloco para a silhueta não formar quatro costuras verticais perfeitas.
    const along = segment % 2 ? [0.55, 0.36] : [0.36, 0.55];
    const vertical = segment % 2 ? [0.66, 0.21] : [0.21, 0.66];
    const thickness = 0.045;
    const length = 0.13;
    const inset = 0.03;
    for (let i = 0; i < 2; i++) {
        const a = along[i], y = segment + vertical[i];
        const b = a + thickness, top = y + thickness;
        const base = Object.freeze({ tiles: CACTUS_TILES, uvPixels: CACTUS_THORN_UV_PIXELS, omitBottom: true });
        boxes.push(
            { ...base, min: [a, y, CACTUS_STEM_MAX[2] - inset], max: [b, top, CACTUS_STEM_MAX[2] + length] },
            { ...base, min: [a, y, CACTUS_STEM_MIN[2] - length], max: [b, top, CACTUS_STEM_MIN[2] + inset] },
            { ...base, min: [CACTUS_STEM_MAX[0] - inset, y, a], max: [CACTUS_STEM_MAX[0] + length, top, b] },
            { ...base, min: [CACTUS_STEM_MIN[0] - length, y, a], max: [CACTUS_STEM_MIN[0] + inset, top, b] },
        );
    }
}

function cactusBoxes(height) {
    const h = Math.max(1, Math.min(32, Math.floor(Number(height) || 1)));
    const boxes = [];
    // Um segmento por voxel: cada altura repete o tile em vez de esticá-lo ao
    // longo de toda a coluna. As faces internas são descartadas pelo builder.
    for (let segment = 0; segment < h; segment++) {
        boxes.push({
            min: [CACTUS_STEM_MIN[0], segment, CACTUS_STEM_MIN[2]],
            max: [CACTUS_STEM_MAX[0], segment + 1, CACTUS_STEM_MAX[2]],
            tiles: CACTUS_TILES,
            // Só o segmento terminal desenha o topo; tampas entre voxels
            // sobrepostos viravam emendas escuras em colunas empilhadas.
            omitTop: segment < h - 1,
        });
        addCactusThorns(boxes, segment);
    }
    // Braços só aparecem nos saguaros altos. Eles entram no tronco para não
    // deixar costura escura e nascem em alturas diferentes por porte.
    if (h >= 3) {
        const y = h - 1.5;
        boxes.push(
            { min: [0.62, y, 0.37], max: [1.02, y + 0.28, 0.63], tiles: CACTUS_TILES },
            { min: [0.84, y + 0.18, 0.39], max: [1.02, h - 0.16, 0.61], tiles: CACTUS_TILES },
        );
    }
    if (h >= 4) {
        const y = Math.max(1.05, h - 2.65);
        boxes.push(
            { min: [-0.02, y, 0.39], max: [0.38, y + 0.25, 0.61], tiles: CACTUS_TILES },
            { min: [-0.02, y + 0.17, 0.40], max: [0.16, h - 0.38, 0.60], tiles: CACTUS_TILES },
        );
    }
    return boxes;
}

function dryBushBoxes() {
    const tiles = BUSH_TILES;
    return [
        { min: [0.455, 0, 0.455], max: [0.545, 0.72, 0.545], tiles },
        { min: [0.12, 0.32, 0.455], max: [0.88, 0.42, 0.545], tiles },
        { min: [0.15, 0.33, 0.44], max: [0.25, 0.74, 0.56], tiles },
        { min: [0.75, 0.34, 0.44], max: [0.85, 0.68, 0.56], tiles },
        { min: [0.455, 0.48, 0.13], max: [0.545, 0.58, 0.87], tiles },
        { min: [0.43, 0.50, 0.15], max: [0.57, 0.83, 0.25], tiles },
        { min: [0.43, 0.50, 0.75], max: [0.57, 0.77, 0.85], tiles },
        { min: [0.32, 0.60, 0.43], max: [0.68, 0.68, 0.57], tiles },
    ];
}

/** Geometria compartilhada com UVs do atlas; feature é `cactus` ou `dry-bush`. */
export function createDesertFeatureGeometry({ THREE, feature = 'cactus', height = 3 } = {}) {
    if (!THREE?.BufferGeometry) throw new TypeError('createDesertFeatureGeometry precisa de THREE.');
    const key = feature === 'dry-bush' ? 'dry-bush' : `cactus:${Math.max(1, Math.floor(Number(height) || 1))}`;
    const cache = cacheFor(THREE);
    if (cache.has(key)) return cache.get(key);
    const geometry = buildCaveBoxesGeometry(THREE,
        feature === 'dry-bush' ? dryBushBoxes() : cactusBoxes(height));
    cache.set(key, geometry);
    return geometry;
}

/**
 * Cópia escalada para itens, mão e prévias. A geometria-base pertence ao lote
 * instanciado do mundo e nunca pode ser escalada in-place por um consumidor.
 */
export function createDesertFeatureDisplayGeometry({
    THREE, feature = 'cactus', height = 1, scale = 1,
} = {}) {
    const geometry = createDesertFeatureGeometry({ THREE, feature, height }).clone();
    const [sx, sy, sz] = Array.isArray(scale) ? scale : [scale, scale, scale];
    geometry.scale(sx, sy, sz);
    return geometry;
}

/** Assets compartilhados pelos lotes instanciados e pelos previews de item. */
export function createDesertFeatureAssets(THREE, atlas) {
    const cactus = new Map();
    for (let height = 1; height <= 6; height++) {
        cactus.set(height, createDesertFeatureGeometry({ THREE, feature: 'cactus', height }));
    }
    return {
        geometries: {
            cactus,
            dryBush: createDesertFeatureGeometry({ THREE, feature: 'dry-bush' }),
        },
        materials: {
            vegetation: createCaveFeatureMaterial(THREE, atlas),
        },
        contactShadow: createCactusContactShadowAssets(THREE),
    };
}
