import { TreeShapes } from './world-tree-shapes.js';
import { hash2, Noise2D, smoothstep } from './world-math.js';
import { CaveGenerator, carveCavesForChunk } from './world-caves.js';
import { generateCaveFeatures } from './src/world/world-cave-features.js';
import { OreGenerator } from './world-ore-generation.js';
import { BlockCatalog, ID } from './world-catalog.js';
import {
    desertCactusHeightAt, desertDryBushAt, desertOasisAt,
    desertOasisHasWater, desertOasisHeight, desertOasisIsGreen,
} from './src/world/world-desert.js';

function validateGrid(grid) {
    const { width, height, depth } = grid;
    if (![width, height, depth].every(Number.isInteger) ||
        width < 0 || height < 0 || depth < 0 || typeof grid.getBlock !== 'function') {
        throw new TypeError('grid precisa de width, height, depth inteiros e getBlock(x, y, z).');
    }
    return [width, height, depth];
}

export function buildChunkGreedyGeometry(grid) {
    const dims = validateGrid(grid);
    const positions = [], normals = [], uvs = [], indices = [];
    let vertexIndex = 0;

    // A base (u, v) é escolhida para que u × v aponte para +d.
    for (let d = 0; d < 3; d++) {
        const u = (d + 1) % 3;
        const v = (d + 2) % 3;
        const maskWidth = dims[u];
        const maskHeight = dims[v];
        const mask = new Uint32Array(maskWidth * maskHeight);

        for (const sign of [-1, 1]) {
            for (let slice = 0; slice < dims[d]; slice++) {
                mask.fill(0);

                // Cria a máscara de faces visíveis para esta fatia orientada.
                for (let j = 0; j < maskHeight; j++) {
                    for (let i = 0; i < maskWidth; i++) {
                        const cell = [0, 0, 0];
                        cell[d] = slice;
                        cell[u] = i;
                        cell[v] = j;
                        const blockId = grid.getBlock(cell[0], cell[1], cell[2]);
                        if (!(blockId > 0)) continue;

                        const neighbor = [...cell];
                        neighbor[d] += sign;
                        const neighborInside = neighbor.every((coordinate, axis) =>
                            coordinate >= 0 && coordinate < dims[axis]);
                        const neighborId = neighborInside
                            ? grid.getBlock(neighbor[0], neighbor[1], neighbor[2])
                            : 0;
                        if (!BlockCatalog.isOpaque(neighborId)) mask[j * maskWidth + i] = blockId;
                    }
                }

                // Funde primeiro na largura e depois aumenta o retângulo por linhas.
                for (let j = 0; j < maskHeight; j++) {
                    for (let i = 0; i < maskWidth;) {
                        const blockId = mask[j * maskWidth + i];
                        if (blockId === 0) { i++; continue; }

                        let w = 1;
                        while (i + w < maskWidth && mask[j * maskWidth + i + w] === blockId) w++;

                        let h = 1;
                        let canGrow = true;
                        while (j + h < maskHeight && canGrow) {
                            for (let k = 0; k < w; k++) {
                                if (mask[(j + h) * maskWidth + i + k] !== blockId) {
                                    canGrow = false;
                                    break;
                                }
                            }
                            if (canGrow) h++;
                        }

                        const base = [0, 0, 0];
                        base[d] = slice + (sign > 0 ? 1 : 0);
                        base[u] = i;
                        base[v] = j;
                        const du = [0, 0, 0];
                        const dv = [0, 0, 0];
                        du[u] = w;
                        dv[v] = h;
                        const corners = [
                            base,
                            [base[0] + du[0], base[1] + du[1], base[2] + du[2]],
                            [base[0] + du[0] + dv[0], base[1] + du[1] + dv[1], base[2] + du[2] + dv[2]],
                            [base[0] + dv[0], base[1] + dv[1], base[2] + dv[2]],
                        ];
                        const faceVertex = vertexIndex;
                        for (let corner = 0; corner < 4; corner++) {
                            positions.push(...corners[corner]);
                            const normal = [0, 0, 0];
                            normal[d] = sign;
                            normals.push(...normal);
                        }
                        uvs.push(0, 0, w, 0, w, h, 0, h);

                        if (sign > 0) {
                            indices.push(faceVertex, faceVertex + 1, faceVertex + 2,
                                faceVertex, faceVertex + 2, faceVertex + 3);
                        } else {
                            indices.push(faceVertex, faceVertex + 2, faceVertex + 1,
                                faceVertex, faceVertex + 3, faceVertex + 2);
                        }
                        vertexIndex += 4;

                        for (let dy = 0; dy < h; dy++) {
                            for (let dx = 0; dx < w; dx++) mask[(j + dy) * maskWidth + i + dx] = 0;
                        }
                        i += w;
                    }
                }
            }
        }
    }

    return { positions, normals, uvs, indices };
}

export const buildChunkGeometry = buildChunkGreedyGeometry;

export function testOcclusionCulling() {
    const opacityChecks = [
        BlockCatalog.isOpaque(ID.GRASS) === true,
        BlockCatalog.isOpaque(ID.DIRT) === true,
        BlockCatalog.isOpaque(ID.STONE) === true,
        BlockCatalog.isOpaque(ID.WATER) === false,
        BlockCatalog.isOpaque(0) === false,
        BlockCatalog.isOpaque(null) === false,
        BlockCatalog.isOpaque(undefined) === false,
        BlockCatalog.isOpaque(-1) === false,
    ];
    const grid = {
        width: 3, height: 3, depth: 3,
        getBlock(x, y, z) {
            return x >= 0 && x < 3 && y >= 0 && y < 3 && z >= 0 && z < 3 ? ID.STONE : 0;
        },
    };
    const geometry = buildChunkGeometry(grid);
    const result = {
        passed: opacityChecks.every(Boolean) && geometry.positions.length / 3 === 24,
        opacityChecksPassed: opacityChecks.every(Boolean),
        vertices: geometry.positions.length / 3,
        expectedVertices: 24,
        faces: geometry.indices.length / 6,
        expectedFaces: 6,
    };
    if (!result.passed) throw new Error(`Falha em testOcclusionCulling: ${JSON.stringify(result)}`);
    return result;
}

export function testGreedyMeshing() {
    const grid = {
        width: 10, height: 1, depth: 10,
        getBlock(x, y, z) {
            return x >= 0 && x < 10 && y === 0 && z >= 0 && z < 10 ? ID.STONE : 0;
        },
    };
    const geometry = buildChunkGreedyGeometry(grid);
    let mergedFaceVertices = 0;
    for (let vertex = 0; vertex < geometry.normals.length / 3; vertex++) {
        if (geometry.normals[vertex * 3 + 1] === 1) mergedFaceVertices++;
    }
    let mergedFaceTriangles = 0;
    for (let index = 0; index < geometry.indices.length; index += 3) {
        const vertex = geometry.indices[index];
        if (geometry.normals[vertex * 3 + 1] === 1) mergedFaceTriangles++;
    }

    const uvs = [];
    for (let vertex = 0; vertex < geometry.normals.length / 3; vertex++) {
        if (geometry.normals[vertex * 3 + 1] === 1) {
            uvs.push(geometry.uvs[vertex * 2], geometry.uvs[vertex * 2 + 1]);
        }
    }
    const maxU = Math.max(...uvs.filter((_, index) => index % 2 === 0));
    const maxV = Math.max(...uvs.filter((_, index) => index % 2 === 1));
    const naiveFaceVertices = 10 * 10 * 4;
    const result = {
        passed: mergedFaceVertices === 4 && mergedFaceTriangles === 2 && maxU === 10 && maxV === 10,
        mergedFaceVertices,
        expectedMergedFaceVertices: 4,
        mergedFaceTriangles,
        expectedMergedFaceTriangles: 2,
        naiveFaceVertices,
        uvRepeat: [maxU, maxV],
        totalMeshVertices: geometry.positions.length / 3,
        totalMeshTriangles: geometry.indices.length / 3,
    };
    if (!result.passed) throw new Error(`Falha em testGreedyMeshing: ${JSON.stringify(result)}`);
    return result;
}

if (typeof window !== 'undefined') {
    window.testOcclusionCulling = testOcclusionCulling;
    window.testGreedyMeshing = testGreedyMeshing;
}

export class TerrainGenerator {
    constructor(seed, config) {
        this.seed = seed;
        this.config = config;
        this.treeShapes = new TreeShapes(config.ID);
        this.continents = new Noise2D(seed);
        this.hills = new Noise2D(seed + 1013);
        this.temperature = new Noise2D(seed + 2131);
        this.moisture = new Noise2D(seed + 3769);
        this.dunes = new Noise2D(seed + 11473);
        this.caves = new CaveGenerator(seed, config);
        this.rivers = new Noise2D(seed + 7109);
        this.oreGenerator = new OreGenerator(seed, config);
    }
    index(lx, y, lz) {
        const { CHUNK_SIZE } = this.config;
        return lx + lz * CHUNK_SIZE + y * CHUNK_SIZE * CHUNK_SIZE;
    }
    isCave(wx, y, wz) {
        return this.caves.shouldCarve(wx, y, wz);
    }
    biomeAt(wx, wz) {
        const { BIOME } = this.config;
        const temperature = this.temperature.fbm(wx * 0.002, wz * 0.002, 2);
        const moisture = this.moisture.fbm(wx * 0.0024, wz * 0.0024, 2);
        if (temperature > 0.12 && moisture < -0.05) return BIOME.DESERT;
        if (temperature < -0.14) return BIOME.ROCKY;
        if (moisture > 0.10) return BIOME.FOREST;
        return BIOME.PLAINS;
    }
    baseHeightAt(wx, wz) {
        const { WORLD_HEIGHT, BIOME } = this.config;
        const c = this.continents.fbm(wx * 0.006, wz * 0.006, 4);
        const h = this.hills.fbm(wx * 0.03, wz * 0.03, 3);
        const plateau = smoothstep(0.1, 0.8, c) * 14;
        let height = 27 + c * 9 + h * 4 + plateau;
        if (this.biomeAt(wx, wz) === BIOME.DESERT) {
            // Dunas largas alinhadas com o vento e ondulações secundárias, todas
            // amostradas em coordenadas absolutas para casar nas bordas do chunk.
            const drift = this.dunes.noise(wx * 0.004, wz * 0.004);
            const phase = (wx + wz * 0.38) * 0.052 + drift * 1.7;
            const ridge = Math.sin(phase) * 2.35;
            const rolling = this.dunes.fbm(wx * 0.014, wz * 0.014, 3) * 1.35;
            height += ridge + rolling;
        }
        return Math.max(3, Math.min(WORLD_HEIGHT - 4, height));
    }
    riverStrengthAt(wx, wz) {
        const distance = Math.abs(this.rivers.noise(wx * 0.015, wz * 0.015));
        return 1 - smoothstep(0.018, 0.04, distance);
    }
    /**
     * Material da margem/leito raso de água: alterna **areia e cascalho** em
     * mosaicos determinísticos. O hash da célula 2×2 decide (sem `Math.random`),
     * e a mesma decisão vale para a superfície e as camadas logo abaixo — a
     * margem fica coerente coluna a coluna.
     */
    shoreType(wx, wz) {
        const cell = hash2(Math.floor(wx / 2), Math.floor(wz / 2), this.seed + 7301);
        return cell < 0.32 ? this.config.ID.GRAVEL : this.config.ID.SAND;
    }
    /**
     * Pequenos bolsões subterrâneos de cascalho nas camadas de terra logo abaixo
     * da superfície. Variação 3D determinística (sem `Math.random`), rara — é o
     * cascalho que aparece escavando, não uma camada contínua.
     */
    gravelPocket(wx, y, wz) {
        return hash2(wx, y * 7 + wz, this.seed + 8301) < 0.09;
    }
    heightFrom(baseHeight, riverStrength) {
        const { WORLD_HEIGHT, WATER_LEVEL } = this.config;
        const naturalTop = Math.floor(baseHeight);
        const riverbed = Math.max(3, Math.min(naturalTop - 1, Math.max(WATER_LEVEL - 1, naturalTop - 3)));
        const height = baseHeight - (baseHeight - riverbed) * riverStrength;
        return Math.max(3, Math.min(WORLD_HEIGHT - 4, Math.floor(height)));
    }
    heightAt(wx, wz) {
        const { WATER_LEVEL, BIOME } = this.config;
        const base = this.baseHeightAt(wx, wz);
        const natural = this.heightFrom(base, this.riverStrengthAt(wx, wz));
        if (this.biomeAt(wx, wz) !== BIOME.DESERT) return natural;
        const oasis = desertOasisAt(wx, wz, this, WATER_LEVEL, BIOME.DESERT);
        return desertOasisHeight(natural, oasis);
    }
    fill(chunk) {
        const { CHUNK_SIZE, WORLD_HEIGHT, WATER_LEVEL, ID, BIOME } = this.config;
        const ox = chunk.cx * CHUNK_SIZE, oz = chunk.cz * CHUNK_SIZE;
        const coalVeins = this.oreGenerator.createCoalVeinMask(chunk);
        const heights = new Int16Array(CHUNK_SIZE * CHUNK_SIZE);
        const biomes = new Uint8Array(CHUNK_SIZE * CHUNK_SIZE);
        const waterTops = new Int16Array(CHUNK_SIZE * CHUNK_SIZE);
        for (let lx = 0; lx < CHUNK_SIZE; lx++) {
            for (let lz = 0; lz < CHUNK_SIZE; lz++) {
                const wx = ox + lx, wz = oz + lz;
                const baseHeight = this.baseHeightAt(wx, wz);
                const riverStrength = this.riverStrengthAt(wx, wz);
                const column = lx + lz * CHUNK_SIZE;
                const biome = this.biomeAt(wx, wz);
                const oasis = biome === BIOME.DESERT
                    ? desertOasisAt(wx, wz, this, WATER_LEVEL, BIOME.DESERT) : null;
                const naturalHeight = this.heightFrom(baseHeight, riverStrength);
                const h = desertOasisHeight(naturalHeight, oasis);
                const oasisGreen = desertOasisIsGreen(oasis);
                const oasisShore = oasis && oasis.distance <= oasis.waterRadius + 1.05;
                heights[column] = h;
                biomes[column] = biome;

                for (let y = 0; y <= h; y++) {
                    let type;
                    if (y === 0) type = ID.STONE;
                    else if (y === h) {
                        if (oasisGreen) type = ID.GRASS;
                        else if (oasisShore) type = ID.SAND;
                        else if (h <= WATER_LEVEL + 1) type = this.shoreType(wx, wz);
                        else if (biome === BIOME.DESERT) type = ID.SAND;
                        else type = biome === BIOME.ROCKY ? ID.STONE : ID.GRASS;
                    } else if (y >= h - 3) {
                        if (oasisGreen) type = ID.DIRT;
                        else if (oasisShore || (h <= WATER_LEVEL + 1 && biome !== BIOME.DESERT)) type = this.shoreType(wx, wz);
                        else if (biome === BIOME.DESERT) type = ID.SAND;
                        else if (biome === BIOME.ROCKY) type = ID.STONE;
                        else type = this.gravelPocket(wx, y, wz) ? ID.GRAVEL : ID.DIRT;
                    } else if (biome === BIOME.DESERT) {
                        // Dunas com areia rasa sobre rocha sedimentar: a base da
                        // faixa varia por mosaico largo, e a textura traz os estratos.
                        const sandstoneDepth = 5 + Math.floor(hash2(
                            Math.floor(wx / 6), Math.floor(wz / 6), this.seed + 7701,
                        ) * 6);
                        if (y >= h - sandstoneDepth) type = ID.SANDSTONE;
                        else {
                            type = ID.STONE;
                            const oreType = this.oreGenerator.getOreType(wx, y, wz, coalVeins[this.index(lx, y, lz)]);
                            if (oreType !== null) type = oreType;
                        }
                    } else {
                        type = ID.STONE;
                        const oreType = this.oreGenerator.getOreType(wx, y, wz, coalVeins[this.index(lx, y, lz)]);
                        if (oreType !== null) type = oreType;
                    }
                    chunk.data[this.index(lx, y, lz)] = type;
                }

                const riverWaterTop = riverStrength > 0.72 ? Math.max(WATER_LEVEL, Math.floor(baseHeight) - 2) : WATER_LEVEL;
                const oasisWaterTop = desertOasisHasWater(oasis) ? oasis.waterTop : WATER_LEVEL - 1;
                const waterTop = Math.max(riverWaterTop, oasisWaterTop);
                waterTops[column] = waterTop;
                if (h < waterTop) {
                    for (let y = h + 1; y <= waterTop; y++) {
                        const isShallowChannel = riverStrength > 0.72 && riverWaterTop > WATER_LEVEL
                            && y === riverWaterTop && !desertOasisHasWater(oasis);
                        const channelLevel = 7;
                        const flowingWater = ID.WATER_FLOW_1 + Math.max(1, Math.min(7, Math.round(channelLevel))) - 1;
                        chunk.data[this.index(lx, y, lz)] = isShallowChannel ? flowingWater : ID.WATER;
                    }
                }

                if (h > chunk.maxY) chunk.maxY = h;
                if (waterTop > chunk.maxY) chunk.maxY = waterTop;
            }
        }
        carveCavesForChunk(chunk, this, heights, waterTops);
        // Decoração subterrânea por último: ela ocupa células de ar que a poda já
        // deixou livres e é `solid: false`, então não entra na conectividade da
        // poda nem na colisão do jogador. O worker serializa esta classe inteira,
        // portanto main thread e worker decoram com as mesmas regras.
        generateCaveFeatures(chunk, this, heights);
        this.plantTrees(chunk, heights, biomes, waterTops, ox, oz);
        this.plantTallGrass(chunk, heights, biomes, ox, oz);
        this.plantDesertDecorations(chunk, heights, biomes, ox, oz);
    }
    plantTallGrass(chunk, heights, biomes, ox, oz) {
        const { CHUNK_SIZE, WORLD_HEIGHT, WATER_LEVEL, ID, BIOME } = this.config;
        for (let lx = 0; lx < CHUNK_SIZE; lx++) {
            for (let lz = 0; lz < CHUNK_SIZE; lz++) {
                const column = lx + lz * CHUNK_SIZE;
                const y = heights[column];
                const wx = ox + lx, wz = oz + lz;
                const biome = biomes[column];
                if (biome === BIOME.ROCKY || y <= WATER_LEVEL + 1) continue;
                const oasis = biome === BIOME.DESERT
                    ? desertOasisAt(wx, wz, this, WATER_LEVEL, BIOME.DESERT) : null;
                if (biome === BIOME.DESERT && !desertOasisIsGreen(oasis)) continue;
                const plantY = y + 1;
                if (plantY >= WORLD_HEIGHT || chunk.data[this.index(lx, plantY, lz)] !== 0) continue;
                if (hash2(wx, wz, this.seed + 901) >= 0.13) continue;
                chunk.data[this.index(lx, plantY, lz)] = ID.TALL_GRASS;
                if (plantY > chunk.maxY) chunk.maxY = plantY;
            }
        }
    }
    plantDesertDecorations(chunk, heights, biomes, ox, oz) {
        const { CHUNK_SIZE, WORLD_HEIGHT, WATER_LEVEL, ID, BIOME } = this.config;
        for (let lx = 0; lx < CHUNK_SIZE; lx++) {
            for (let lz = 0; lz < CHUNK_SIZE; lz++) {
                const column = lx + lz * CHUNK_SIZE;
                if (biomes[column] !== BIOME.DESERT) continue;
                const wx = ox + lx, wz = oz + lz;
                const oasis = desertOasisAt(wx, wz, this, WATER_LEVEL, BIOME.DESERT);
                if (oasis || heights[column] <= WATER_LEVEL + 1) continue;
                const ground = chunk.data[this.index(lx, heights[column], lz)];
                if (ground !== ID.SAND && ground !== ID.SANDSTONE) continue;
                const plantY = heights[column] + 1;
                if (plantY >= WORLD_HEIGHT || chunk.data[this.index(lx, plantY, lz)] !== 0) continue;
                const cactusHeight = desertCactusHeightAt(wx, wz, this.seed);
                if (cactusHeight > 0) {
                    let clear = true;
                    for (let dy = 0; dy < cactusHeight && plantY + dy < WORLD_HEIGHT; dy++) {
                        if (chunk.data[this.index(lx, plantY + dy, lz)] !== 0) { clear = false; break; }
                    }
                    if (!clear || plantY + cactusHeight > WORLD_HEIGHT) continue;
                    for (let dy = 0; dy < cactusHeight; dy++) {
                        chunk.data[this.index(lx, plantY + dy, lz)] = ID.CACTUS;
                    }
                    chunk.maxY = Math.max(chunk.maxY, plantY + cactusHeight - 1);
                    continue;
                }
                if (!desertDryBushAt(wx, wz, this.seed)) continue;
                chunk.data[this.index(lx, plantY, lz)] = ID.DRY_BUSH;
                if (plantY > chunk.maxY) chunk.maxY = plantY;
            }
        }
    }
    /**
     * Altura, bioma e "está debaixo d'água" de uma coluna em coordenadas de
     * mundo. `fill()` já calcula isso para as colunas do próprio chunk; esta
     * versão serve a margem, onde só existem as coordenadas.
     */
    columnSummary(wx, wz) {
        const { WATER_LEVEL, BIOME } = this.config;
        const baseHeight = this.baseHeightAt(wx, wz);
        const riverStrength = this.riverStrengthAt(wx, wz);
        const biome = this.biomeAt(wx, wz);
        const oasis = biome === BIOME.DESERT
            ? desertOasisAt(wx, wz, this, WATER_LEVEL, BIOME.DESERT) : null;
        const height = desertOasisHeight(this.heightFrom(baseHeight, riverStrength), oasis);
        const riverWaterTop = riverStrength > 0.72 ? Math.max(WATER_LEVEL, Math.floor(baseHeight) - 2) : WATER_LEVEL;
        const oasisWaterTop = desertOasisHasWater(oasis) ? oasis.waterTop : WATER_LEVEL - 1;
        const waterTop = Math.max(riverWaterTop, oasisWaterTop);
        return { height, biome, oasis, waterTop, submerged: height < waterTop };
    }
    // Cada chunk reconstrói também as árvores vizinhas que podem alcançá-lo.
    plantTrees(chunk, heights, biomes, waterTops, ox, oz) {
        const { CHUNK_SIZE, WORLD_HEIGHT, WATER_LEVEL, ID, BIOME, TREE_CHANCE_FOREST, TREE_CHANCE_PLAINS } = this.config;
        const canopy = TreeShapes.radius;
        // Maior chance entre os biomas: com ela o hash da coluna descarta ~96%
        // das posições antes de qualquer cálculo de ruído.
        const maxChance = Math.max(TREE_CHANCE_FOREST, TREE_CHANCE_PLAINS);
        const set = (lx, y, lz, type) => {
            const i = this.index(lx, y, lz);
            const current = chunk.data[i];
            // Tronco vence folha — sem isso a copa de uma árvore vizinha corta o
            // tronco de outra e a árvore nasce partida. Folha só ocupa ar e nada
            // sobrescreve o terreno.
            if (type === ID.LOG) { if (current !== 0 && current !== ID.LEAVES) return; }
            else if (current !== 0) return;
            chunk.data[i] = type;
            if (y > chunk.maxY) chunk.maxY = y;
        };
        for (let lx = -canopy; lx < CHUNK_SIZE + canopy; lx++) {
            for (let lz = -canopy; lz < CHUNK_SIZE + canopy; lz++) {
                const wx = ox + lx, wz = oz + lz;
                if (Math.abs(wx) < 4 && Math.abs(wz) < 4) continue;
                const roll = hash2(wx, wz, this.seed);
                if (roll > maxChance) continue;
                const inside = lx >= 0 && lx < CHUNK_SIZE && lz >= 0 && lz < CHUNK_SIZE;
                const column = lx + lz * CHUNK_SIZE;
                let h, biome, submerged, oasis;
                if (inside) {
                    h = heights[column];
                    biome = biomes[column];
                    submerged = h < waterTops[column];
                    oasis = biome === BIOME.DESERT
                        ? desertOasisAt(wx, wz, this, WATER_LEVEL, BIOME.DESERT) : null;
                } else {
                    const summary = this.columnSummary(wx, wz);
                    h = summary.height;
                    biome = summary.biome;
                    submerged = summary.submerged;
                    oasis = summary.oasis;
                }
                const oasisGrove = biome === BIOME.DESERT && desertOasisIsGreen(oasis);
                if ((biome === BIOME.DESERT && !oasisGrove) || biome === BIOME.ROCKY) continue;
                const treeChance = biome === BIOME.DESERT ? TREE_CHANCE_FOREST * 0.45
                    : biome === BIOME.FOREST ? TREE_CHANCE_FOREST : TREE_CHANCE_PLAINS;
                if (roll > treeChance) continue;
                if (h <= WATER_LEVEL + 1) continue;
                if (submerged) continue;
                const shape = this.treeShapes.at(wx, wz, this.seed,
                    biome === BIOME.FOREST || oasisGrove);
                if (h + shape.height >= WORLD_HEIGHT) continue;
                for (const [dx, dy, dz, type] of shape.cells) {
                    const x = lx + dx, z = lz + dz;
                    if (x < 0 || z < 0 || x >= CHUNK_SIZE || z >= CHUNK_SIZE) continue;
                    // Raízes laterais só aparecem sobre chão firme, inclusive em encostas.
                    if (type === ID.LOG && dy === 1 && (dx || dz) && heights[x + z * CHUNK_SIZE] !== h) continue;
                    set(x, h + dy, z, type);
                }
            }
        }
    }
}

export function findSpawn(generator, config) {
    const { WATER_LEVEL, TREE_CHANCE_FOREST, BIOME } = config;
    const step = 4, maxRadius = 512;
    const minHeight = WATER_LEVEL + 2;
    const noTreeNear = (x, z, height) => {
        // Mantém a clareira de três blocos e confere se uma copa mais
        // distante atravessa a cabeça ou os pés do jogador em uma encosta.
        for (let dx = -TreeShapes.radius; dx <= TreeShapes.radius; dx++) {
            for (let dz = -TreeShapes.radius; dz <= TreeShapes.radius; dz++) {
                if (hash2(x + dx, z + dz, generator.seed) > TREE_CHANCE_FOREST) continue;
                if (Math.abs(dx) <= 3 && Math.abs(dz) <= 3) return false;
                const root = generator.columnSummary(x + dx, z + dz);
                if (root.height > height + 1 || root.height <= WATER_LEVEL + 1 || root.submerged) continue;
                if (root.biome !== config.BIOME.FOREST && root.biome !== config.BIOME.PLAINS) continue;
                const shape = generator.treeShapes.at(x + dx, z + dz, generator.seed, root.biome === config.BIOME.FOREST);
                if (shape.cells.some(([sx, sy, sz]) => sx === -dx && sz === -dz &&
                    root.height + sy > height && root.height + sy <= height + 2)) return false;
            }
        }
        return true;
    };

    for (let radius = 0; radius <= maxRadius; radius += step) {
        for (let dx = -radius; dx <= radius; dx += step) {
            for (let dz = -radius; dz <= radius; dz += step) {
                if (Math.max(Math.abs(dx), Math.abs(dz)) !== radius) continue;
                if (generator.biomeAt(dx, dz) === BIOME.DESERT) continue;
                const height = generator.heightAt(dx, dz);
                if (height >= minHeight && noTreeNear(dx, dz, height)) return { x: dx + 0.5, y: height + 1, z: dz + 0.5 };
            }
        }
    }
    return { x: 0.5, y: Math.max(generator.heightAt(0, 0), WATER_LEVEL) + 1, z: 0.5 };
}
