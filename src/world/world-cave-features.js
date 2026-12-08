// Decoração subterrânea: estalactites, estalagmites e cogumelos luminosos.
//
// Módulo **puro e determinístico** — sem DOM, sem Three.js, sem estado global.
// Roda identicamente na thread principal e no Web Worker (o gerador de terreno
// serializa `generateCaveFeatures` com `.toString()`, então ela só pode usar o
// que entra por parâmetro, `hash2` e `CAVE_FEATURE_RULES`).
//
// As regras de navegabilidade são o coração do módulo:
//
// - formações só nascem em câmaras/salões com **pé-direito livre >= 5** blocos
//   entre piso e teto de `STONE`;
// - depois de colocadas, o vão vertical livre entre as pontas continua
//   **>= 3** blocos, que é o que o jogador precisa para andar e pular;
// - cogumelos só onde **não há luz do céu** (`y <= 28` e com pelo menos um
//   bloco sólido entre a célula e a superfície — a mesma condição que zera a
//   coluna de sky light em `src/world/world-lighting.js`);
// - nada é escrito em `y <= 2` (o fundo do mundo é intocável).
import { hash2 } from '../../world-math.js';
import { CAVE_MUSHROOM_LIGHT, TILE } from '../../world-catalog.js';

/**
 * Regras e proporções da decoração. Um objeto só (e congelado) para o worker
 * receber tudo numa linha de `JSON.stringify`, sem uma constante solta por
 * regra — é o mesmo contrato de `HALO`/`MIN_ANCHORED_COMPONENT_SIZE` da poda.
 *
 * `spireHeights` são as três variações de comprimento (curta, média, alongada),
 * em fração de bloco: a geometria é uma só e a variação entra na escala Y da
 * instância, então as três custam **um** draw call.
 */
export const CAVE_FEATURE_RULES = Object.freeze({
    minHeadroom: 5,
    minClearance: 3,
    spireHeights: Object.freeze([0.38, 0.62, 0.86]),
    // Densidade: fração das colunas elegíveis que realmente ganha formação.
    // Calibrada para a câmara ficar decorada sem virar floresta de pedra.
    spireDensity: 0.3,
    mushroomDensity: 0.04,
    mushroomMaxY: 28,
    mushroomClusterMax: 3,
    // Vizinhos candidatos ao aglomerado, na ordem em que são tentados.
    clusterOffsets: Object.freeze([[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1]]),
    // Luz artificial do cogumelo. A fonte única é o catálogo (`BLOCKS` lê o
    // mesmo número); aqui ela entra só para o teste e a documentação terem as
    // regras num lugar só.
    lightLevel: CAVE_MUSHROOM_LIGHT,
});

/** As três variações de comprimento, com o nome que a documentação usa. */
export const CAVE_SPIRE_VARIANTS = Object.freeze([
    Object.freeze({ name: 'curta', height: CAVE_FEATURE_RULES.spireHeights[0] }),
    Object.freeze({ name: 'média', height: CAVE_FEATURE_RULES.spireHeights[1] }),
    Object.freeze({ name: 'alongada', height: CAVE_FEATURE_RULES.spireHeights[2] }),
]);

/** As duas cores de chapéu, calibradas pelo GUIA-DE-ARTE (§14.3, anti-saturação). */
export const GLOW_MUSHROOM_VARIANTS = Object.freeze([
    Object.freeze({ name: 'turquesa', cap: TILE.GLOW_MUSHROOM_CAP }),
    Object.freeze({ name: 'âmbar', cap: TILE.GLOW_MUSHROOM_CAP_AMBER }),
]);

// Encaixe entre os degraus da formação: meio dezesseis-avo, como as peças da
// cama (`world-bed.js`). Sem ele, duas caixas terminavam no mesmo plano e as
// faces internas brigavam pelo mesmo pixel.
const ENCAIXE = 0.5 / 16;

/** Caixa em dezesseis-avos → caixa em 0..1, no formato que o mesher consome. */
function box(x0, y0, z0, x1, y1, z1, tiles) {
    return { min: [x0 / 16, y0 / 16, z0 / 16], max: [x1 / 16, y1 / 16, z1 / 16], tiles };
}

const STONE_TILES = Object.freeze({ top: TILE.STONE, side: TILE.STONE, bottom: TILE.STONE_ALT });

/**
 * Espira de pedra (estalagmite) em caixas voxel afiladas em degraus: base larga
 * na rocha, ponta fina no topo. Coordenadas locais `0..1`, base em `y = 0`.
 *
 * É **uma** geometria para as duas formações: a estalactite é a mesma espira
 * girada 180° em X e pendurada no teto. Mesmo material, mesmo lote, um draw
 * call — e a variação de comprimento entra na escala Y da instância.
 */
export function caveSpireBoxes() {
    return Object.freeze([
        box(3.0, 0.0, 3.0, 13.0, 5.0 + 0.5, 13.0, STONE_TILES),
        box(4.0, 4.5, 4.0, 12.0, 9.0 + 0.5, 12.0, STONE_TILES),
        box(5.0, 8.5, 5.0, 11.0, 12.5 + 0.5, 11.0, STONE_TILES),
        box(6.5, 12.0, 6.5, 9.5, 16.0, 9.5, STONE_TILES),
    ]);
}

/**
 * Cogumelo luminoso em caixas puras: haste fina e clara + chapéu em três
 * degraus que arredondam a silhueta. Altura total 0,58 bloco — nunca fecha o
 * vão por onde o jogador passa.
 */
export function glowMushroomBoxes(variant = 0) {
    const cap = (GLOW_MUSHROOM_VARIANTS[variant] ?? GLOW_MUSHROOM_VARIANTS[0]).cap;
    const stemTiles = Object.freeze({
        top: TILE.GLOW_MUSHROOM_STEM, side: TILE.GLOW_MUSHROOM_STEM, bottom: TILE.GLOW_MUSHROOM_STEM,
    });
    const capTiles = Object.freeze({ top: cap, side: cap, bottom: TILE.GLOW_MUSHROOM_STEM });
    return Object.freeze([
        box(6.0, 0.0, 6.0, 10.0, 5.0 + 0.5, 10.0, stemTiles),
        box(3.5, 4.5, 3.5, 12.5, 7.0 + 0.5, 12.5, capTiles),
        box(4.5, 6.5, 4.5, 11.5, 8.5 + 0.5, 11.5, capTiles),
        box(6.0, 8.0, 6.0, 10.0, 9.25, 10.0, capTiles),
    ]);
}

/** O bloco é uma decoração de caverna (espira ou cogumelo)? */
export function isCaveFeatureBlock(type, ID) {
    return type === ID.STALACTITE || type === ID.STALAGMITE || type === ID.GLOW_MUSHROOM;
}

/**
 * Superfícies onde o cogumelo pega: pedra e terra (inclusive grama e cascalho,
 * que são o mesmo "chão mineral" do ponto de vista do micélio).
 */
export function supportsGlowMushroom(type, ID) {
    return type === ID.STONE || type === ID.DIRT || type === ID.GRASS
        || type === ID.COBBLE || type === ID.GRAVEL;
}

/**
 * Regra de replantio: apoio válido **e** escuro. `skyLight` é o valor da célula
 * onde o cogumelo ficaria; qualquer luz do céu acima de zero mata o plantio,
 * porque o cogumelo é bioluminescente de subsolo, não de superfície.
 */
export function canPlantGlowMushroom({ support, skyLight = 0, below = 0 } = {}, ID) {
    if (!supportsGlowMushroom(support, ID)) return false;
    if (below !== 0) return false;
    return (skyLight | 0) === 0;
}

/** Variação de comprimento (0..2) de uma espira, sortida da seed do mundo. */
export function caveSpireVariantAt(wx, y, wz, seed) {
    const count = CAVE_FEATURE_RULES.spireHeights.length;
    return Math.min(count - 1, Math.floor(hash2(wx * 3 + y, wz * 3 - y, seed + 41011) * count));
}

/** Variação de cor (0..1) de um cogumelo, sortida da seed do mundo. */
export function glowMushroomVariantAt(wx, y, wz, seed) {
    return hash2(wx * 5 - y, wz * 5 + y, seed + 41023) < 0.5 ? 0 : 1;
}

/** Hash que decide se uma coluna abriga um aglomerado de cogumelos. */
export function mushroomAnchorHash(wx, wz, seed) {
    return hash2(wx, wz, seed + 41059);
}

/**
 * A coluna é a **âncora** de um aglomerado?
 *
 * Duas condições: o hash cai abaixo da densidade e é o menor da vizinhança 3×3.
 * Ser o mínimo local impede duas âncoras coladas (o aglomerado vizinho nasceria
 * dentro do primeiro) e — o que importa para o determinismo entre chunks — a
 * decisão depende só das coordenadas de mundo, nunca de qual chunk está sendo
 * gerado. O desempate por coordenada garante uma âncora só quando dois hashes
 * dão iguais.
 */
export function isMushroomAnchorAt(wx, wz, seed, density = CAVE_FEATURE_RULES.mushroomDensity) {
    const own = mushroomAnchorHash(wx, wz, seed);
    if (own >= density) return false;
    for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dz === 0) continue;
            const nx = wx + dx;
            const nz = wz + dz;
            const other = mushroomAnchorHash(nx, nz, seed);
            if (other < own || (other === own && (nx < wx || (nx === wx && nz < wz)))) return false;
        }
    }
    return true;
}

/**
 * Gera estalactites, estalagmites e cogumelos luminosos de um chunk.
 *
 * Roda **depois** da poda iterativa de pedras flutuantes: as decorações são
 * `solid: false` e nunca entram na conectividade da poda, e a poda nunca vê uma
 * célula que a decoração vai ocupar. Determinístico: só `chunk.data`, as
 * funções puras do terreno e `hash2`.
 *
 * Devolve quantas células foram decoradas (útil para testes e para o contador
 * de decorações do chunk).
 */
export function generateCaveFeatures(chunk, terrain, heights = null) {
    const rules = CAVE_FEATURE_RULES;
    const { CHUNK_SIZE, WORLD_HEIGHT, ID } = terrain.config;
    const data = chunk.data;
    const plane = CHUNK_SIZE * CHUNK_SIZE;
    const ox = chunk.cx * CHUNK_SIZE;
    const oz = chunk.cz * CHUNK_SIZE;
    const seed = terrain.caves ? terrain.caves.seed | 0 : 0;
    const hasHeight = typeof terrain.heightAt === 'function';
    const heights3 = rules.spireHeights;
    let placed = 0;

    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        for (let lx = 0; lx < CHUNK_SIZE; lx++) {
            const wx = ox + lx;
            const wz = oz + lz;
            const column = lx + lz * CHUNK_SIZE;
            const surface = heights
                ? heights[column]
                : (hasHeight ? terrain.heightAt(wx, wz) : WORLD_HEIGHT - 1);
            // Nunca decora a camada de superfície nem o topo do mundo.
            const top = Math.min(WORLD_HEIGHT - 2, surface - 1);
            if (top < 4) continue;
            let y = 3;
            while (y <= top) {
                const index = column + y * plane;
                if (data[index] !== 0) { y++; continue; }
                // Corrida de ar: y .. runTop, com piso em y-1 e teto em runTop+1.
                let runTop = y;
                while (runTop + 1 <= top && data[column + (runTop + 1) * plane] === 0) runTop++;
                const headroom = runTop - y + 1;
                const floorType = data[column + (y - 1) * plane];
                const ceilingType = runTop + 1 <= top ? data[column + (runTop + 1) * plane] : 0;

                // --- Estalactites e estalagmites ---------------------------
                if (headroom >= rules.minHeadroom && floorType === ID.STONE && ceilingType === ID.STONE) {
                    const wantStalagmite = hash2(wx, wz, seed + 41031) < rules.spireDensity;
                    const wantStalactite = hash2(wz, wx, seed + 41047) < rules.spireDensity;
                    const floorVariant = caveSpireVariantAt(wx, y, wz, seed);
                    const ceilVariant = caveSpireVariantAt(wx, runTop, wz, seed + 7);
                    const floorHeight = heights3[floorVariant];
                    const ceilHeight = heights3[ceilVariant];
                    // Vão livre que sobra entre as duas pontas, em blocos.
                    const bothClearance = headroom - floorHeight - ceilHeight;
                    if (wantStalagmite && bothClearance >= rules.minClearance) {
                        data[index] = ID.STALAGMITE;
                        placed++;
                    }
                    if (wantStalactite) {
                        const aloneClearance = headroom - ceilHeight - (data[index] === ID.STALAGMITE ? floorHeight : 0);
                        if (aloneClearance >= rules.minClearance) {
                            data[column + runTop * plane] = ID.STALACTITE;
                            placed++;
                        }
                    }
                }

                // --- Cogumelos luminosos -----------------------------------
                // A âncora depende só das coordenadas de mundo (nunca do chunk),
                // então o mesmo aglomerado nasce igual em qualquer ordem de
                // geração. O resto do teste é barato: piso de pedra, camada média
                // ou profunda e nenhuma luz do céu acima da célula.
                if (floorType === ID.STONE && y <= rules.mushroomMaxY
                    && data[index] === 0
                    && isMushroomAnchorAt(wx, wz, seed)
                    && columnHasNoSkylight(data, plane, column, y, surface, top)) {
                    const cluster = 1 + Math.floor(hash2(wx, wz, seed + 41071)
                        * rules.mushroomClusterMax);
                    placed += placeMushroomCluster(data, plane, CHUNK_SIZE, lx, lz, y, cluster,
                        wx, wz, seed, ID, surface, top, rules);
                }

                y = runTop + 1;
            }
        }
    }
    return placed;
}

/**
 * Há pelo menos um bloco sólido entre a célula e a superfície? Se houver, a
 * coluna de sky light chega zerada ali (`rebuildSkyLightColumn` zera a luz ao
 * atravessar qualquer bloco sólido) — é a condição "sem luz solar" sem precisar
 * do mapa de luz, que ainda não existe durante a geração.
 */
export function columnHasNoSkylight(data, plane, column, y, surface, top) {
    const limit = Math.min(surface, top);
    for (let level = y + 1; level <= limit; level++) {
        if (data[column + level * plane] !== 0) return true;
    }
    return false;
}

/**
 * Aglomerado orgânico de 1 a 3 cogumelos: o primeiro na coluna sorteada e os
 * demais nos vizinhos determinísticos que também têm piso de pedra, ar livre e
 * escuridão. Nunca sobrescreve uma célula ocupada (inclusive espinhas).
 */
export function placeMushroomCluster(data, plane, CHUNK_SIZE, lx, lz, y, cluster,
    wx, wz, seed, ID, surface, top, rules = CAVE_FEATURE_RULES) {
    let placed = 0;
    const column = lx + lz * CHUNK_SIZE;
    if (data[column + y * plane] === 0 && data[column + (y - 1) * plane] === ID.STONE) {
        data[column + y * plane] = ID.GLOW_MUSHROOM;
        placed++;
    }
    for (let step = 0; step < rules.clusterOffsets.length && placed < cluster; step++) {
        const [dx, dz] = rules.clusterOffsets[step];
        const nx = lx + dx;
        const nz = lz + dz;
        if (nx < 0 || nx >= CHUNK_SIZE || nz < 0 || nz >= CHUNK_SIZE) continue;
        const neighborColumn = nx + nz * CHUNK_SIZE;
        const neighborIndex = neighborColumn + y * plane;
        if (data[neighborIndex] !== 0) continue;
        if (data[neighborColumn + (y - 1) * plane] !== ID.STONE) continue;
        if (!columnHasNoSkylight(data, plane, neighborColumn, y, surface, top)) continue;
        data[neighborIndex] = ID.GLOW_MUSHROOM;
        placed++;
    }
    return placed;
}
